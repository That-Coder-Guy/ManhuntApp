const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const compression = require('compression');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');

const { isAllowedOrigin } = require('./origins');
const {
    PHASE, LIMITS, DEFAULT_SETTINGS, applySettings, isOutOfBounds, seenOutOfBounds, isValidAvatar, nearestSeeker, seekerInfoFor, jamStatus, isJamming,
    blurredPosition, settledPosition, cleanChatText, cleanChatImage,
    chatSide, cleanChatChannel, seesChatMessage, pickSeekers, playersNeeded, CHAT_REACTIONS, withReaction,
    newTrack, recordFix, recordSide, trackForReplay
} = require('./game');
const { cleanSubscription, createPushSender } = require('./push');

const API_PREFIX = '/manhunt-api';
// Which update this server is running: read from git once, at start-up
const VERSION = require('../shared/version.js').readVersion(path.join(__dirname, '..'));
const SOCKET_PATH = `${API_PREFIX}/socket.io`;
// What a seeker's phone shows as a QR code, for the hider they catch to scan.
// Too long to guess, and a new one for every seeker in every game
const newTagCode = () => crypto.randomBytes(10).toString('hex').toUpperCase();
// A phone keeps its newest 10 (src/utils/session.js)
const MAX_SESSIONS_ASKED = 20;

const DEFAULTS = {
    // Between rounds a dropped player is taken off the list after this long
    // (and still remembered); a lobby everyone has dropped from is lost
    disconnectGraceMs: 5 * 60 * 1000,
    awayWarningMs: 2 * 60 * 1000,     // a player is sent a reminder this long before that
    lobbyGraceMs: 10 * 1000,          // a new, empty lobby waits this long for its creator
    cleanupIntervalMs: 30 * 1000,     // sweep for expired players and lobbies
    broadcastIntervalMs: 1000,        // at most one lobby-state push per lobby per second
    maxPlayersPerLobby: 50,
    maxNameLength: 30,
    // (players, count, lobbyId) => the players to seek, or nothing to leave
    // it to chance. Only tests set this: a game's seekers are picked at random
    pickSeekers: null,
};

// cors' `origin` option takes (origin, callback); Socket.IO uses the same package
function corsOrigin(origin, callback)
{
    callback(null, isAllowedOrigin(origin));
}

const isString = (value) => typeof value === 'string' && value.length > 0;
const isCoordinate = (value, limit) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;

// Call a Socket.IO acknowledgement if the client sent one
function reply(ack, payload)
{
    if (typeof ack === 'function') ack(payload);
}

/**
 * Build the game server without listening, so tests can run it on a random
 * port and shut it down cleanly.
 *
 * State lives in Maps, never plain objects: lobby IDs and player tokens come
 * straight from clients, and a key like "__proto__" or "constructor" must look
 * up nothing rather than Object.prototype.
 *
 * Authority: whoever holds the lobby's host key (returned only to the creator)
 * is the host. Settings, starting and ending the game, roles of other players,
 * removing players and handing over the host role are host-only, checked here.
 */
function createGameServer(options = {})
{
    const config = { ...DEFAULTS, ...options };
    // Push notifications: { publicKey, send(subscription, payload) }. Tests
    // pass a stand-in; null turns pushes off
    const push = options.push === undefined ? createPushSender() : options.push;

    const app = express();
    app.use(cors({
        origin: corsOrigin,
        methods: ['GET', 'POST', 'OPTIONS'],
        allowedHeaders: ['Content-Type'],
        credentials: true
    }));
    app.use(express.json({ limit: '10kb' }));

    const server = http.createServer(app);
    const io = new Server(server, {
        path: SOCKET_PATH,
        maxHttpBufferSize: 100_000, // avatars are the largest messages (~40 KB max)
        cors: { origin: corsOrigin, methods: ['GET', 'POST'], credentials: true }
    });

    const lobbies = new Map();

    // ---- Views ----

    /**
     * Where a player is as everyone else is told during a game. A seeker's
     * position is exact. A hider's is the centre of a circle they are
     * somewhere in (game.js, "How exactly seekers see a hider"), kept on the
     * player (`blur`) with all those before it: `uncertainty_m` is its
     * radius, the same for every hider, and 0 when the host shows them
     * exactly. Nothing here may come straight from a hider's own position:
     * `out_of_bounds`, too, goes by where they settled, or a fix wandering
     * over the play area's edge and back would put them on that line.
     */
    function seenPosition(lobby, player)
    {
        const exact = {
            latitude: player.latitude,
            longitude: player.longitude,
            location_last_updated: player.location_last_updated,
            uncertainty_m: 0,
            out_of_bounds: isOutOfBounds(lobby.settings.geofence, player),
        };
        const radius = lobby.settings.hider_blur_m ?? DEFAULT_SETTINGS.hider_blur_m;
        if (lobby.phase !== PHASE.PLAYING || player.is_seeker || !radius || player.latitude == null || player.longitude == null) return exact;

        const where = player.track ?? player;
        const blur = player.blur ?? (player.blur = { shown: null, before: [], out: null });
        const circle = blurredPosition(where, radius, blur);
        if (circle !== blur.shown && !blur.before.includes(circle)) blur.before.push(circle);
        blur.shown = circle;
        blur.out = seenOutOfBounds(lobby.settings.geofence, where, blur.out);
        return {
            ...exact,
            latitude: circle.latitude,
            longitude: circle.longitude,
            uncertainty_m: radius,
            out_of_bounds: blur.out,
        };
    }

    // A player's phone says where they are
    function moveTo(lobby, player, latitude, longitude, now)
    {
        player.latitude = latitude;
        player.longitude = longitude;
        player.location_last_updated = now;
        player.track = settledPosition(player.track, player, now);
        if (lobby.phase === PHASE.PLAYING) recordFix(replayTrack(lobby, player, now), player, now - lobby.game.started_at);
    }

    // ---- The replay ----

    // A player's track in the replay of the game that is running (game.js,
    // "The replay of a game"), begun if they have none: on the side they
    // are on now, and where they were last known to be
    function replayTrack(lobby, player, now)
    {
        const at = now - lobby.game.started_at;
        let track = lobby.replay.get(player.player_id);
        if (!track)
        {
            track = newTrack(player.name, player.is_seeker, at);
            lobby.replay.set(player.player_id, track);
        }
        recordSide(track, player.is_seeker, at);
        return track;
    }

    // The replay as phones get it, once the game is over
    function replayFor(lobby)
    {
        return {
            started_at: lobby.game.started_at,
            players: [...lobby.replay].map(([playerId, track]) => trackForReplay(playerId, track)),
        };
    }

    // What everyone else is told of a player: of a hider, what `seenPosition`
    // gives. `own`: the copy for the player themselves, which has their real
    // position, from the moment the game starts
    function publicPlayerData(lobby, token, player, now, { own = false } = {})
    {
        const game = lobby.game;
        const playing = lobby.phase === PHASE.PLAYING;
        // Positions are only shared while a game runs, and hiders stay hidden
        // until the head start is over: the server, not the client, decides
        const shownToOthers = playing && (player.is_seeker || !game || now >= game.head_start_ends_at);
        const showPosition = own ? playing : shownToOthers;
        // A hider who is jamming has vanished for everyone else: no position,
        // vague or old, and nothing that goes with one (its age, how vague,
        // which side of the play area's edge). Only that they are jamming,
        // and until when
        const jamming = playing && isJamming(player, now);
        const hidden = jamming && !own;
        const seen = seenPosition(lobby, player);
        const at = own
            ? { ...seen, latitude: player.latitude, longitude: player.longitude, out_of_bounds: isOutOfBounds(lobby.settings.geofence, player) }
            : seen;

        return {
            player_id: player.player_id,
            name: player.name,
            is_seeker: player.is_seeker,
            is_host: token === lobby.host_token,
            connected: player.connected,
            avatar_rev: player.avatar_rev,
            latitude: showPosition && !hidden ? at.latitude : null,
            longitude: showPosition && !hidden ? at.longitude : null,
            location_last_updated: hidden ? null : at.location_last_updated,
            out_of_bounds: playing && !hidden && at.out_of_bounds,
            // How vaguely everyone else is being told where this player is.
            // (Their own copy says it too, so they know how they are seen)
            uncertainty_m: shownToOthers && !hidden ? seen.uncertainty_m : null,
            jammed_until: jamming ? player.jam_until : null,
        };
    }

    function snapshot(lobby)
    {
        const now = Date.now();
        const host = lobby.players.get(lobby.host_token);
        return {
            phase: lobby.phase,
            host_id: host ? host.player_id : null,
            settings: lobby.settings,
            game: lobby.game,
            server_time: now,
            players: [...lobby.players].map(([token, player]) => publicPlayerData(lobby, token, player, now)),
        };
    }

    /**
     * The snapshot as one player may see it. During a game a hider gets no
     * seeker's position: instead, whatever the lobby's seeker_info setting
     * allows (distance, a nearby alert, or nothing), so a hider's phone never
     * holds what the host chose to keep from it. Of the other hiders they get
     * exactly what the seekers get, vague or frozen as it may be, and no
     * more: a hider who is caught joins the seekers, and must not arrive
     * knowing better than them where the rest are. A hider also gets their
     * own real position, and where their own jammer stands (`jam`: game.js
     * jamStatus). A seeker gets their own tag code, which goes to nobody
     * else: a hider can only have it from the seeker's screen.
     */
    function viewFor(lobby, token, full)
    {
        const me = lobby.players.get(token);
        if (lobby.phase !== PHASE.PLAYING) return full;
        if (me?.is_seeker) return { ...full, tag_code: me.tag_code };
        // (no player: a socket the lobby no longer has gets no positions at all)
        if (!me) return { ...full, players: full.players.map((p) => ({ ...p, latitude: null, longitude: null })) };
        const now = full.server_time;
        const players = full.players.map((p) =>
        {
            if (p.player_id === me.player_id) return publicPlayerData(lobby, token, me, now, { own: true });
            // A fellow hider: the seekers' copy, as it is. A seeker: no position
            return p.is_seeker ? { ...p, latitude: null, longitude: null } : p;
        });
        return {
            ...full,
            players,
            seeker_info: seekerInfoFor(lobby.settings, me, [...lobby.players.values()], now),
            jam: jamStatus(lobby.settings, lobby.game, me, now)
        };
    }

    // Everyone in the lobby's room gets the state, each their own view of it
    function emitState(lobbyId, lobby)
    {
        const full = snapshot(lobby);
        if (lobby.phase !== PHASE.PLAYING) return io.to(lobbyId).emit('lobby-state', full);
        for (const socketId of io.sockets.adapter.rooms.get(lobbyId) ?? [])
        {
            const socket = io.sockets.sockets.get(socketId);
            if (socket) socket.emit('lobby-state', viewFor(lobby, socket.data.token, full));
        }
    }

    // Push the lobby now, or — if a push went out within the interval — once
    // more when the interval ends, so bursts collapse into one update
    function scheduleBroadcast(lobbyId)
    {
        const lobby = lobbies.get(lobbyId);
        if (!lobby) return;

        if (lobby.broadcastTimer)
        {
            lobby.broadcastPending = true;
            return;
        }

        emitState(lobbyId, lobby);
        lobby.broadcastTimer = setTimeout(() =>
        {
            lobby.broadcastTimer = null;
            if (lobby.broadcastPending)
            {
                lobby.broadcastPending = false;
                scheduleBroadcast(lobbyId);
            }
        }, config.broadcastIntervalMs);
    }

    // ---- Lifecycle ----

    function clearGameTimers(lobby)
    {
        clearTimeout(lobby.headStartTimer);
        clearTimeout(lobby.endTimer);
        for (const timer of lobby.jamTimers ?? []) clearTimeout(timer);
        lobby.headStartTimer = null;
        lobby.endTimer = null;
        lobby.jamTimers = new Set();
    }

    // ---- Jamming ----

    // Forget a player's jammer, and the circles their position was being
    // reported in: back in the lobby, or no longer a hider
    function clearJam(player)
    {
        delete player.jam_until;
        delete player.jam_ready_at;
        delete player.blur;
    }

    // Someone who becomes a hider part-way through a game (a late joiner, or
    // moved there by the host) charges from that moment, like everyone did
    // from the seekers' release
    function armJam(lobby, player, now)
    {
        clearJam(player);
        if (lobby.phase !== PHASE.PLAYING || player.is_seeker) return;
        player.jam_ready_at = Math.max(now, lobby.game.head_start_ends_at) + lobby.settings.jam_charge_s * 1000;
    }

    function startJam(lobbyId, lobby, player, now)
    {
        const { jam_duration_s: durationS, jam_charge_s: chargeS } = lobby.settings;
        player.jam_until = now + durationS * 1000;
        player.jam_ready_at = player.jam_until + chargeS * 1000;
        replayTrack(lobby, player, now).jams.push([now - lobby.game.started_at, player.jam_until - lobby.game.started_at]);

        // The moment it ends, the seekers get the hider back (what they are
        // told of a player is worked out as each state goes out)
        const timer = setTimeout(() =>
        {
            lobby.jamTimers.delete(timer);
            scheduleBroadcast(lobbyId);
        }, durationS * 1000);
        lobby.jamTimers.add(timer);

        io.to(lobbyId).emit('player-jammed', { player_id: player.player_id, name: player.name, until: player.jam_until });
        scheduleBroadcast(lobbyId);
    }

    function deleteLobby(lobbyId)
    {
        const lobby = lobbies.get(lobbyId);
        if (!lobby) return;
        clearTimeout(lobby.broadcastTimer);
        clearGameTimers(lobby);
        lobbies.delete(lobbyId);
    }

    // Earliest-joined player, preferring someone currently connected. Called
    // when the host is gone: the role is theirs again if they come back
    // (`host_owed`: the first to lose it that way, not whoever stood in)
    function passHostOn(lobby)
    {
        lobby.host_owed ??= lobby.host_token;
        chooseNewHost(lobby);
    }

    function chooseNewHost(lobby)
    {
        const candidates = [...lobby.players].sort(([, a], [, b]) =>
            (b.connected - a.connected) || (a.player_id - b.player_id));
        lobby.host_token = candidates.length ? candidates[0][0] : null;
    }

    /**
     * Take a player off the list but remember all of them, so that coming
     * back with their token is coming back as they were (bringBack). For a
     * player who leaves, and one who is away too long between rounds.
     */
    function setAside(lobbyId, token)
    {
        const lobby = lobbies.get(lobbyId);
        const player = lobby?.players.get(token);
        if (!player) return;
        player.connected = false;
        player.disconnected_at ??= Date.now();
        player.socket_id = null;
        player.round = lobby.round; // whether the side they were on still means anything
        lobby.away.set(token, player);
        // No more than a full lobby's worth: the longest-gone goes first
        if (lobby.away.size > config.maxPlayersPerLobby) forget(lobby, lobby.away.keys().next().value);
        if (lobby.host_token === token) passHostOn(lobby);
        takeOffList(lobbyId, lobby, token, player);
    }

    // A remembered player, back on the list as they were. If the round they
    // left is over they are on no side of the one running now, if one is:
    // they come into it as anyone joining late does, hiding
    function bringBack(lobby, token)
    {
        const player = lobby.away.get(token);
        lobby.away.delete(token);
        if (player.round !== lobby.round)
        {
            player.is_seeker = false;
            player.side_from = lobby.next_message_id;
            armJam(lobby, player, Date.now());
        }
        if (lobby.phase === PHASE.PLAYING) replayTrack(lobby, player, Date.now());
        // Back in their old place: the list goes by who joined first
        const players = [...lobby.players, [token, player]].sort(([, a], [, b]) => a.player_id - b.player_id);
        lobby.players.clear();
        for (const [key, one] of players) lobby.players.set(key, one);
        return player;
    }

    function forget(lobby, token)
    {
        lobby.away.delete(token);
        if (lobby.host_owed === token) lobby.host_owed = null;
    }

    // Gone for good: removed by the host, or away when the round ended
    function removePlayer(lobbyId, token)
    {
        const lobby = lobbies.get(lobbyId);
        const player = lobby?.players.get(token);
        if (!player) return;
        forget(lobby, token);
        takeOffList(lobbyId, lobby, token, player);
    }

    // The one way off the list: the host role moves on, and a lobby with
    // nobody in it or remembered by it goes
    function takeOffList(lobbyId, lobby, token, player)
    {
        lobby.players.delete(token);

        if (lobby.players.size === 0 && lobby.away.size === 0) return deleteLobby(lobbyId);
        // (the replay shows them under the name they left with, too)
        const track = lobby.replay?.get(player.player_id);
        if (track) track.name = player.name;
        // Their place in the game's results stays theirs. The phones show a
        // found hider's name from the list of players, which no longer has
        // them: so the record of the find takes the name they left with
        if (lobby.game?.found?.some((one) => one.player_id === player.player_id))
        {
            const found = lobby.game.found.map((one) => (one.player_id === player.player_id ? { ...one, name: player.name } : one));
            lobby.game = { ...lobby.game, found };
        }
        if (lobby.host_token === token) chooseNewHost(lobby);
        endIfNoHiders(lobbyId, lobby, { reason: 'no_hiders', winner: null });
        scheduleBroadcast(lobbyId);
    }

    /**
     * Push "Maya was found" to everyone else in the lobby who asked for
     * notifications and isn't looking at the app right now (they get the
     * in-app notice instead). A subscription the browser dropped is forgotten.
     */
    // Push to one player; a subscription the push service says is gone is forgotten
    function pushTo(player, payload, options)
    {
        const subscription = player.push_subscription;
        if (!push || !subscription) return;
        push.send(subscription, payload, options).then((result) =>
        {
            if (result?.gone && player.push_subscription === subscription) player.push_subscription = null;
        });
    }

    /**
     * A player who left the app (closed, or the phone locked and dropped the
     * connection) is reminded once: opening the app (or tapping the notice)
     * puts them back. `leftMs` is how long until something happens if they
     * don't: the lobby closes, if everyone is away (`closing`), or between
     * rounds they go off the list. During a round nothing does.
     */
    function warnAway(lobbyId, lobby, player, leftMs, { closing = false } = {})
    {
        player.away_warned = true;
        const minutes = Math.max(1, Math.round(leftMs / 60_000));
        const within = `Open Manhunt within ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} or`;
        let body = `${within} you’ll be removed from the player list.`;
        if (closing) body = `Everyone is away. ${within} the lobby will close.`;
        else if (lobby.phase === PHASE.PLAYING) body = 'Your spot is saved this round. Open Manhunt to rejoin.';
        pushTo(player, {
            title: `Still playing in ${lobby.lobby_name}?`,
            body,
            url: `/lobby/${lobbyId}`,
            tag: `manhunt-${lobbyId}-away`,
        }, { ttl: Math.max(1, Math.floor(leftMs / 1000)) });
    }

    function notifyFound(lobbyId, lobby, found, hidersLeft)
    {
        if (!push) return;
        const name = found.name || 'A hider';
        const payload = hidersLeft === 0
            ? { title: 'Everyone was found', body: `${name} was the last. The seekers win.` }
            : { title: `${name} was found`, body: `${hidersLeft} ${hidersLeft === 1 ? 'hider' : 'hiders'} left · ${lobby.lobby_name}` };
        payload.url = `/lobby/${lobbyId}`;
        payload.tag = `manhunt-${lobbyId}`; // a newer notice replaces an older one

        for (const p of lobby.players.values())
        {
            if (p === found) continue;
            if (p.connected && p.visible !== false) continue;
            pushTo(p, payload);
        }
    }

    // A running game ends once nobody is left hiding
    function endIfNoHiders(lobbyId, lobby, result)
    {
        if (lobby.phase !== PHASE.PLAYING) return;
        if ([...lobby.players.values()].some((p) => !p.is_seeker)) return;
        endGame(lobbyId, result);
    }

    /**
     * Who seeks this game: as many as the host set, chosen at random from
     * the players who are here now (one away from the app isn't sent off to
     * seek while there are enough who aren't). `config.pickSeekers` can
     * choose instead: tests use it to say who seeks.
     */
    function chooseSeekers(lobbyId, lobby)
    {
        const everyone = [...lobby.players.entries()].map(([token, player]) => ({ token, player }));
        const count = Math.min(lobby.settings.seeker_count, everyone.length - 1);
        const asked = config.pickSeekers?.(everyone.map(({ token, player }) => ({ token, player_id: player.player_id, name: player.name })), count, lobbyId);
        if (Array.isArray(asked))
        {
            const tokens = new Set(asked.map((one) => one?.token));
            const chosen = everyone.filter(({ token }) => tokens.has(token));
            if (chosen.length && chosen.length < everyone.length) return chosen.map(({ player }) => player);
        }
        const here = everyone.filter(({ player }) => player.connected);
        return pickSeekers(here.length > count ? here : everyone, count).map(({ player }) => player);
    }

    function startGame(lobbyId, lobby)
    {
        const now = Date.now();
        const headStartEnds = now + lobby.settings.head_start_s * 1000;
        const seekers = new Set(chooseSeekers(lobbyId, lobby));
        lobby.round++;
        for (const p of lobby.players.values())
        {
            changeSide(lobby, p, seekers.has(p));
            p.tag_code = p.is_seeker ? newTagCode() : null;
            clearJam(p); // every jammer starts uncharged
        }
        lobby.phase = PHASE.PLAYING;
        lobby.game = {
            started_at: now,
            head_start_ends_at: headStartEnds,
            // The clock runs from when seekers are released
            ends_at: lobby.settings.time_limit_s ? headStartEnds + lobby.settings.time_limit_s * 1000 : null,
            ended_at: null,
            result: null,
            // [{ player_id, name, at }] in the order hiders were found. The
            // name is the one they had then; a phone shows their name now
            // while they're still in the lobby, and this one once they've left
            found: [],
        };
        // Everyone starts the replay where they were last known to be
        lobby.replay = new Map();
        for (const p of lobby.players.values())
        {
            const track = replayTrack(lobby, p, now);
            if (p.latitude != null && p.longitude != null) recordFix(track, p, 0);
        }

        clearGameTimers(lobby);
        if (lobby.settings.head_start_s)
        {
            // Hider positions become visible the moment the head start ends
            lobby.headStartTimer = setTimeout(() => scheduleBroadcast(lobbyId), headStartEnds - now);
        }
        if (lobby.game.ends_at)
        {
            lobby.endTimer = setTimeout(() => endGame(lobbyId, { reason: 'time_up', winner: 'hiders' }),
                lobby.game.ends_at - now);
        }
        scheduleBroadcast(lobbyId);
    }

    function endGame(lobbyId, result)
    {
        const lobby = lobbies.get(lobbyId);
        if (!lobby || lobby.phase !== PHASE.PLAYING) return;
        clearGameTimers(lobby);
        lobby.phase = PHASE.ENDED;
        lobby.game = { ...lobby.game, ended_at: Date.now(), result };
        // The replay names everyone as they are called now
        for (const player of [...lobby.players.values(), ...lobby.away.values()])
        {
            const track = lobby.replay.get(player.player_id);
            if (track) track.name = player.name;
        }
        // Players who dropped were kept until now, the end of the round.
        // (Not one who has only just gone: they have their few minutes)
        const longGone = (player) => !player.connected && Date.now() - player.disconnected_at >= config.disconnectGraceMs;
        for (const [token, player] of [...lobby.away]) if (longGone(player)) forget(lobby, token);
        for (const [token, player] of [...lobby.players]) if (longGone(player)) removePlayer(lobbyId, token);
        scheduleBroadcast(lobbyId);
    }

    function cleanupExpired()
    {
        const now = Date.now();
        for (const [lobbyId, lobby] of lobbies)
        {
            const everyone = [...lobby.players.values(), ...lobby.away.values()];
            // Lobbies nobody ever joined
            if (!everyone.length)
            {
                if (now - lobby.created_at >= config.lobbyGraceMs) deleteLobby(lobbyId);
                continue;
            }
            // Nobody is here: in a round or not, the lobby has a few minutes
            // from when the last of them went
            if (!everyone.some((player) => player.connected))
            {
                const leftMs = Math.max(...everyone.map((player) => player.disconnected_at)) + config.disconnectGraceMs - now;
                if (leftMs <= 0)
                {
                    deleteLobby(lobbyId);
                }
                else if (!lobby.closing_warned && leftMs <= config.awayWarningMs)
                {
                    lobby.closing_warned = true;
                    for (const player of lobby.players.values()) warnAway(lobbyId, lobby, player, leftMs, { closing: true });
                }
                continue;
            }
            for (const [token, player] of [...lobby.players])
            {
                if (player.connected) continue;
                const leftMs = player.disconnected_at + config.disconnectGraceMs - now;
                if (leftMs > 0)
                {
                    if (!player.away_warned && leftMs <= config.awayWarningMs) warnAway(lobbyId, lobby, player, leftMs);
                }
                // Between rounds: off the list, so the next game doesn't
                // count on someone who isn't there
                else if (lobby.phase !== PHASE.PLAYING) setAside(lobbyId, token);
                // During one they stay in it, offline, until it ends. But the
                // game needs a host who is there
                else if (lobby.host_token === token)
                {
                    passHostOn(lobby);
                    scheduleBroadcast(lobbyId);
                }
            }
        }
    }
    // The chat as one player is given it: everyone's, and their own side's
    // since they came onto it (game.js seesChatMessage)
    const chatFor = (lobby, player) => lobby.chat.filter((message) => seesChatMessage(message, player));

    // Something about a chat message, to the phones that were given the
    // message and no others: the whole lobby for everyone's chat, and for a
    // side's each of its players' own phones (never the lobby's room)
    function emitAboutMessage(lobbyId, lobby, message, event, payload)
    {
        if ((message.channel ?? 'all') === 'all') return void io.to(lobbyId).emit(event, payload);
        for (const other of lobby.players.values())
        {
            if (other.socket_id && seesChatMessage(message, other)) io.to(other.socket_id).emit(event, payload);
        }
    }

    /**
     * Put a player on a side. Their side's chat starts again from now, and
     * their phone is sent the chat afresh: the side they left goes from it,
     * and nothing the side they join said before is in it. Returns whether
     * anything changed.
     */
    function changeSide(lobby, player, isSeeker, now = Date.now())
    {
        if (player.is_seeker === isSeeker) return false;
        player.is_seeker = isSeeker;
        player.tag_code = isSeeker ? newTagCode() : null;
        player.side_from = lobby.next_message_id;
        if (lobby.phase === PHASE.PLAYING) replayTrack(lobby, player, now);
        const socket = player.socket_id && io.sockets.sockets.get(player.socket_id);
        if (socket) socket.emit('chat-history', { messages: chatFor(lobby, player) });
        return true;
    }

    // Keep the chat within its limits: the newest messages, and the newest
    // pictures. A picture can go while its message stays; the message then
    // says so (`image.gone`), for anyone who gets the history later
    function forgetOldChat(lobby)
    {
        const dropped = lobby.chat.length > LIMITS.chatHistory ? lobby.chat.splice(0, lobby.chat.length - LIMITS.chatHistory) : [];
        for (const message of dropped) if (message.image) lobby.chat_images.delete(message.image.id);

        // A Map keeps the order things were added in: the first are the oldest
        for (const imageId of lobby.chat_images.keys())
        {
            if (lobby.chat_images.size <= LIMITS.chatImagesKept) break;
            lobby.chat_images.delete(imageId);
            const index = lobby.chat.findIndex((message) => message.image?.id === imageId);
            // A new object: the one already sent to phones is left as it was
            if (index !== -1) lobby.chat[index] = { ...lobby.chat[index], image: { ...lobby.chat[index].image, gone: true } };
        }
    }

    const cleanupTimer = setInterval(cleanupExpired, config.cleanupIntervalMs);
    cleanupTimer.unref();

    // ---- REST: lobby creation happens before any socket exists ----
    app.post(`${API_PREFIX}/create-lobby`, (req, res) =>
    {
        const lobbyName = req.body?.lobby_name;
        if (typeof lobbyName !== 'string' || !lobbyName.trim())
        {
            return res.status(400).json({ status: 'missing_parameter', description: 'Enter a lobby name.' });
        }

        const lobbyId = uuidv4();
        const hostKey = crypto.randomBytes(24).toString('base64url');
        lobbies.set(lobbyId, {
            lobby_name: lobbyName.trim().slice(0, config.maxNameLength),
            host_key: hostKey,
            host_token: null,
            // The player the host role goes back to when they return
            host_owed: null,
            next_player_id: 1,
            players: new Map(),
            // Players who left, or were away too long between rounds, by
            // token: off the list, but as they were if they come back
            away: new Map(),
            // Goes up whenever everyone's side changes: a game starting, and
            // the return to the lobby after one
            round: 0,
            closing_warned: false,
            created_at: Date.now(),
            phase: PHASE.LOBBY,
            settings: { ...DEFAULT_SETTINGS },
            game: null,
            broadcastTimer: null,
            broadcastPending: false,
            headStartTimer: null,
            endTimer: null,
            jamTimers: new Set(),
            // The tracks of the game running, or just over: player_id → track
            // (game.js, "The replay of a game"). Null between games
            replay: null,
            // The lobby's chats, in one list: [{ id, player_id, name, channel,
            // text, at, image? }], oldest first. `channel` is 'all', or the
            // side a message is for ('seekers', 'hiders'). One may also carry
            // `reply_to`, the id of the message it answers, and `reactions`:
            // { emoji: [player_id, …] }
            chat: [],
            next_message_id: 1,
            // Pictures sent in the chat, by ID: { bytes, type }. Fetched one
            // at a time (below), never sent with the messages
            chat_images: new Map(),
        });
        // The host key goes only to the creator; whoever presents it is host
        res.json({ status: 'success', lobby_id: lobbyId, host_key: hostKey });
    });

    // Which of a phone's lobbies are still going, for "Rejoin a game" on the
    // home page: those it has been in, each with the player token it was
    // given there. Lobbies that are gone are left out of the answer. POST, so
    // that no token is in an address
    app.post(`${API_PREFIX}/sessions`, (req, res) =>
    {
        const asked = Array.isArray(req.body?.sessions) ? req.body.sessions.slice(0, MAX_SESSIONS_ASKED) : [];
        const sessions = [];
        for (const { lobby_id: lobbyId, player_token: token } of asked.filter((one) => one && typeof one === 'object'))
        {
            const lobby = isString(lobbyId) ? lobbies.get(lobbyId) : undefined;
            if (!lobby) continue;
            sessions.push({
                lobby_id: lobbyId,
                lobby_name: lobby.lobby_name,
                phase: lobby.phase,
                // Whether they'd be the same player again, or join as a new one
                remembered: isString(token) && (lobby.players.has(token) || lobby.away.has(token)),
            });
        }
        res.set('Cache-Control', 'no-store').json({ status: 'success', sessions });
    });

    // A picture from a lobby's chat. Whoever has the lobby's ID (the invite)
    // and the picture's own random ID may fetch it; it never changes, so
    // phones keep their copy
    app.get(`${API_PREFIX}/chat-image/:lobbyId/:imageId`, (req, res) =>
    {
        const image = lobbies.get(req.params.lobbyId)?.chat_images.get(req.params.imageId);
        if (!image) return res.status(404).json({ status: 'not_found', description: 'Picture unavailable.' });
        res.set({
            'Content-Type': image.type,
            'Cache-Control': 'private, max-age=86400, immutable',
            'X-Content-Type-Options': 'nosniff',
        }).send(image.bytes);
    });

    // The version lets the landing page spot an app and server out of step
    app.get(`${API_PREFIX}/health`, (req, res) => res.json({ status: 'success', version: VERSION }));

    // Malformed JSON and the like: answer in the API's own shape, not HTML
    app.use(API_PREFIX, (err, req, res, next) =>
    {
        if (res.headersSent) return next(err);
        res.status(err.status || 400).json({ status: 'bad_request', description: 'Invalid request.' });
    });

    // ---- Socket.IO: join/resume, then live updates ----
    io.on('connection', (socket) =>
    {
        const { lobby_id: lobbyId, player_token: providedToken, host_key: hostKey } = socket.handshake.auth || {};

        function fail(status, description)
        {
            socket.emit('fatal-error', { status, description });
            socket.disconnect(true);
        }

        const lobby = isString(lobbyId) ? lobbies.get(lobbyId) : undefined;
        if (!lobby) return fail('lobby_not_found', 'Lobby does not exist.');

        let token;
        let player;
        if (providedToken)
        {
            player = isString(providedToken) ? lobby.players.get(providedToken) : undefined;
            // Left, or was away too long between rounds: back as they were
            if (!player && isString(providedToken) && lobby.away.has(providedToken)) player = bringBack(lobby, providedToken);
            // Forgotten when a round ended without them, or removed by the host
            if (!player) return fail('invalid_player_token', 'This session has expired.');
            token = providedToken;
        }
        else
        {
            if (lobby.players.size >= config.maxPlayersPerLobby) return fail('lobby_full', 'This lobby is full.');

            token = uuidv4();
            const playerId = lobby.next_player_id++;
            player = {
                player_id: playerId,
                name: `Player ${playerId}`,
                is_seeker: false,
                // The first message that could be theirs in their side's chat:
                // none sent before they came onto it
                side_from: lobby.next_message_id,
                avatar: null,
                avatar_rev: 0,
                latitude: null,
                longitude: null,
                location_last_updated: null,
                connected: true,
                disconnected_at: null,
                socket_id: null
            };
            lobby.players.set(token, player);
            armJam(lobby, player, Date.now());
        }

        // The creator's key always (re)claims the host role, and so does a host
        // who lost it by being away; a lobby without a host (key never used)
        // gives it to whoever is there
        if ((isString(hostKey) && hostKey === lobby.host_key) || lobby.host_owed === token)
        {
            lobby.host_token = token;
            lobby.host_owed = null;
        }
        else if (!lobby.players.has(lobby.host_token)) lobby.host_token = token;

        player.connected = true;
        player.disconnected_at = null;
        player.away_warned = false;
        lobby.closing_warned = false;
        player.socket_id = socket.id;
        socket.data.token = token;
        socket.join(lobbyId);

        socket.emit('joined', {
            lobby_name: lobby.lobby_name,
            player_token: token,
            player_id: player.player_id,
            state: viewFor(lobby, token, snapshot(lobby)),
            // What a phone needs to subscribe to this server's notifications
            push_public_key: push ? push.publicKey : null,
        });
        // Pictures travel separately from the per-second state, once each
        const avatars = {};
        for (const p of lobby.players.values()) if (p.avatar) avatars[p.player_id] = p.avatar;
        socket.emit('avatars', { avatars });
        // The chat so far, on every (re)connection: what was said while this
        // phone was away is there when it comes back
        socket.emit('chat-history', { messages: chatFor(lobby, player) });
        scheduleBroadcast(lobbyId);

        // The player can be gone (left elsewhere, kicked)
        // while this socket is open, so every event re-resolves it
        const currentPlayer = () => lobbies.get(lobbyId)?.players.get(token);

        // Register a handler that always gets (data, ack), never throws past
        // here, and is refused once this player is gone
        function on(event, handler, { hostOnly = false } = {})
        {
            socket.on(event, (...args) =>
            {
                const ack = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;
                const data = args[0] && typeof args[0] === 'object' ? args[0] : {};
                const currentLobby = lobbies.get(lobbyId);
                const p = currentPlayer();
                if (!currentLobby || !p) return reply(ack, { status: 'invalid_player_token' });
                if (hostOnly && currentLobby.host_token !== token)
                {
                    return reply(ack, { status: 'forbidden', description: 'Only the host can do that.' });
                }
                try {
                    handler(data, ack, currentLobby, p);
                } catch (error) {
                    console.error(`Error handling ${event}:`, error);
                    reply(ack, { status: 'error', description: 'Something went wrong.' });
                }
            });
        }

        // Find another player by public ID
        function findPlayer(currentLobby, playerId)
        {
            for (const [t, p] of currentLobby.players) if (p.player_id === playerId) return [t, p];
            return [null, null];
        }

        // ---- Everyone ----

        on('update-location', ({ latitude, longitude }, ack, currentLobby, p) =>
        {
            if (!isCoordinate(latitude, 90) || !isCoordinate(longitude, 180))
            {
                return reply(ack, { status: 'validation_error' });
            }
            moveTo(currentLobby, p, latitude, longitude, Date.now());
            // Nobody sees positions outside a game, so no need to push then
            if (currentLobby.phase === PHASE.PLAYING) scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success' });
        });

        // A player's name. Not their side: nobody picks that (the seekers
        // are chosen at random when the game starts), and one sent is ignored
        on('update-player', ({ name }, ack, currentLobby, p) =>
        {
            const hasName = typeof name === 'string' && name.trim().length > 0;
            if (!hasName) return reply(ack, { status: 'validation_error' });

            p.name = name.trim().slice(0, config.maxNameLength);
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success', player_data: publicPlayerData(currentLobby, token, p, Date.now(), { own: true }) });
        });

        on('set-avatar', ({ avatar }, ack, currentLobby, p) =>
        {
            if (avatar === undefined || !isValidAvatar(avatar)) return reply(ack, { status: 'validation_error' });
            p.avatar = avatar;
            p.avatar_rev += 1;
            io.to(lobbyId).emit('avatar', { player_id: p.player_id, avatar });
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success' });
        });

        // This phone's push subscription (or null to stop), for notifications
        on('push-subscribe', ({ subscription } = {}, ack, currentLobby, p) =>
        {
            if (subscription === null) p.push_subscription = null;
            else
            {
                const clean = cleanSubscription(subscription);
                if (!clean) return reply(ack, { status: 'validation_error', description: 'Invalid notification subscription.' });
                p.push_subscription = clean;
            }
            reply(ack, { status: 'success' });
        });

        // The lobby's chat: one conversation for everyone in it, seekers and
        // hiders alike, before, during and after a game. A message carries
        // the name its sender had when it was sent. It is words, a picture
        // ({ data: bytes, width, height }, compressed on the phone), or both.
        // Each side also has a chat of its own: `channel` 'seekers' or
        // 'hiders' reaches only who is on that side, and only its own
        // players may write to it. `reply_to` is the id of a message this
        // one answers: one in the same chat, that the sender was given
        on('chat-send', ({ text, image, channel, reply_to: replyTo } = {}, ack, currentLobby, p) =>
        {
            const to = cleanChatChannel(channel);
            if (!to) return reply(ack, { status: 'validation_error', description: 'Chat unavailable.' });
            // Named, never worked out from the sender's side: a hider caught
            // while writing must not have their message land with the seekers
            if (to !== 'all' && currentLobby.phase === PHASE.LOBBY)
            {
                return reply(ack, { status: 'wrong_side', description: 'Team chats open when play starts.' });
            }
            if (to !== 'all' && to !== chatSide(p))
            {
                return reply(ack, { status: 'wrong_side', description: `Message not sent. You’ve switched sides.` });
            }
            let answered = null;
            if (replyTo !== undefined && replyTo !== null)
            {
                answered = Number.isInteger(replyTo) ? currentLobby.chat.find((m) => m.id === replyTo) : null;
                // The same chat: an answer in everyone's must not point into
                // a side's. And one the sender has: nobody can name a message
                // from before they came onto their side
                if (!answered || (answered.channel ?? 'all') !== to || !seesChatMessage(answered, p))
                {
                    return reply(ack, { status: 'validation_error', description: 'You can’t reply to this message anymore.' });
                }
            }
            const hasImage = image !== undefined && image !== null;
            const picture = hasImage ? cleanChatImage(image) : null;
            if (hasImage && !picture)
            {
                return reply(ack, { status: 'validation_error', description: 'Can’t send picture. Choose another.' });
            }
            // With a picture the words are optional, but still checked if given
            const wordless = picture && (text === undefined || text === null || (typeof text === 'string' && !text.trim()));
            const clean = wordless ? '' : cleanChatText(text);
            if (clean === null)
            {
                return reply(ack, { status: 'validation_error', description: `Enter 1–${LIMITS.chatMaxChars} characters.` });
            }
            const now = Date.now();
            p.chat_times = (p.chat_times ?? []).filter((at) => now - at < LIMITS.chatBurstMs);
            p.chat_image_times = (p.chat_image_times ?? []).filter((at) => now - at < LIMITS.chatImageBurstMs);
            if (p.chat_times.length >= LIMITS.chatBurst)
            {
                return reply(ack, { status: 'too_fast', description: 'Wait before sending more messages.' });
            }
            if (picture && p.chat_image_times.length >= LIMITS.chatImageBurst)
            {
                return reply(ack, { status: 'too_fast', description: 'Wait before sending more pictures.' });
            }
            p.chat_times.push(now);

            const message = { id: currentLobby.next_message_id++, player_id: p.player_id, name: p.name, channel: to, text: clean, at: now };
            if (answered) message.reply_to = answered.id;
            if (picture)
            {
                p.chat_image_times.push(now);
                const imageId = crypto.randomBytes(9).toString('base64url');
                currentLobby.chat_images.set(imageId, { bytes: picture.bytes, type: picture.type });
                message.image = { id: imageId, type: picture.type, width: picture.width, height: picture.height };
            }
            currentLobby.chat.push(message);
            forgetOldChat(currentLobby);
            // (one side's: to each of its players' own phones, the sender's included)
            emitAboutMessage(lobbyId, currentLobby, message, 'chat-message', message);
            reply(ack, { status: 'success', message });
        });

        // A reaction to a chat message: one of the set emoji, or null to take
        // this player's off. Each player has one on a message at most, so a
        // second replaces the first. Whoever was given the message is told
        on('chat-react', ({ message_id: messageId, emoji } = {}, ack, currentLobby, p) =>
        {
            if (emoji !== null && !CHAT_REACTIONS.includes(emoji))
            {
                return reply(ack, { status: 'validation_error', description: 'Unsupported reaction.' });
            }
            const index = Number.isInteger(messageId) ? currentLobby.chat.findIndex((m) => m.id === messageId) : -1;
            const message = currentLobby.chat[index];
            // One this player was never given is no more there than one that
            // has gone: the other side's messages can't be felt for by number
            if (!message || !seesChatMessage(message, p))
            {
                return reply(ack, { status: 'not_found', description: 'Message unavailable.' });
            }
            const now = Date.now();
            p.chat_react_times = (p.chat_react_times ?? []).filter((at) => now - at < LIMITS.chatReactBurstMs);
            if (p.chat_react_times.length >= LIMITS.chatReactBurst)
            {
                return reply(ack, { status: 'too_fast', description: 'Wait before reacting again.' });
            }
            p.chat_react_times.push(now);

            const reactions = withReaction(message.reactions, p.player_id, emoji);
            // A new object: the one already sent to phones is left as it was
            const next = { ...message, reactions };
            if (Object.keys(reactions).length === 0) delete next.reactions;
            currentLobby.chat[index] = next;
            emitAboutMessage(lobbyId, currentLobby, next, 'chat-reaction', { id: next.id, reactions });
            reply(ack, { status: 'success', reactions });
        });

        // Whether the app is on screen: notifications skip players looking at it
        on('set-visibility', ({ visible } = {}, ack, currentLobby, p) =>
        {
            if (typeof visible !== 'boolean') return reply(ack, { status: 'validation_error' });
            p.visible = visible;
            reply(ack, { status: 'success' });
        });

        // A hider a seeker has caught: they scan the code on that seeker's
        // phone, and join the seekers. Both must still be within the lobby's
        // found range by a recent fix, so a picture of the code is no use
        on('found', ({ latitude, longitude, code } = {}, ack, currentLobby, p) =>
        {
            const now = Date.now();
            const game = currentLobby.game;
            if (currentLobby.phase !== PHASE.PLAYING) return reply(ack, { status: 'wrong_phase', description: 'No game is running.' });
            if (p.is_seeker) return reply(ack, { status: 'already_seeker', description: "You're already a seeker." });
            if (now < game.head_start_ends_at) return reply(ack, { status: 'head_start', description: 'Wait until the head start ends.' });

            // The freshest position: the one the phone sends with the request
            if (isCoordinate(latitude, 90) && isCoordinate(longitude, 180))
            {
                moveTo(currentLobby, p, latitude, longitude, now);
            }
            // (no code at all: a phone with an older version of the app)
            if (!isString(code)) return reply(ack, { status: 'code_required', description: 'Scan the seeker’s code. If unavailable, reload the app.' });
            const seeker = [...currentLobby.players.values()].find((q) => q.is_seeker && q.tag_code === code);
            if (!seeker) return reply(ack, { status: 'wrong_code', description: 'Scan a seeker’s code from this game.' });
            const range = currentLobby.settings.found_range_m;
            const nearest = nearestSeeker(p, [seeker], now);
            if (!nearest || nearest.distance > range)
            {
                return reply(ack, { status: 'too_far', description: `Get within ${range} m of the seeker. Wait for GPS updates, then rescan.` });
            }

            // The replay changes colour at the same instant the results record.
            changeSide(currentLobby, p, true, now);
            clearJam(p);
            game.found = [...(game.found || []), { player_id: p.player_id, name: p.name, at: now }];
            const hidersLeft = [...currentLobby.players.values()].filter((q) => !q.is_seeker).length;
            // (`seeker_id`: whose code it was, so their phone can put it away)
            io.to(lobbyId).emit('player-found', { player_id: p.player_id, name: p.name, seeker_id: seeker.player_id, hiders_left: hidersLeft });
            notifyFound(lobbyId, currentLobby, p, hidersLeft);
            endIfNoHiders(lobbyId, currentLobby, { reason: 'all_found', winner: 'seekers' });
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success' });
        });

        // A hider jams the seekers' tracking of them: for the lobby's jam
        // length the seekers keep the position they had when it started
        on('jam', (data, ack, currentLobby, p) =>
        {
            const now = Date.now();
            if (currentLobby.phase !== PHASE.PLAYING) return reply(ack, { status: 'wrong_phase', description: 'No game is running.' });
            if (p.is_seeker) return reply(ack, { status: 'not_a_hider', description: 'Only hiders can jam.' });
            if (now < currentLobby.game.head_start_ends_at)
            {
                return reply(ack, { status: 'head_start', description: 'The seekers haven’t set off yet.' });
            }
            const status = jamStatus(currentLobby.settings, currentLobby.game, p, now);
            if (!status.enabled) return reply(ack, { status: 'jam_off', description: 'The host disabled jamming.' });
            if (status.state === 'active') return reply(ack, { status: 'already_jamming', description: 'You’re already jamming.' });
            if (status.state === 'charging') return reply(ack, { status: 'charging', description: 'Your jammer is still charging.' });

            startJam(lobbyId, currentLobby, p, now);
            reply(ack, { status: 'success', jam: jamStatus(currentLobby.settings, currentLobby.game, p, now) });
        });

        // Where everyone went, for the results screen. Only once the game is
        // over: until then it would give every hider away
        on('get-replay', (data, ack, currentLobby) =>
        {
            if (currentLobby.phase !== PHASE.ENDED || !currentLobby.replay)
            {
                return reply(ack, { status: 'wrong_phase', description: 'Replay opens after the game.' });
            }
            reply(ack, { status: 'success', replay: replayFor(currentLobby) });
        });

        // Off the list at once, but not forgotten: leaving by mistake can be
        // undone from the home page
        on('leave-lobby', (data, ack) =>
        {
            setAside(lobbyId, token);
            reply(ack, { status: 'success' });
            socket.disconnect(true);
        });

        // ---- Host only ----

        on('update-settings', ({ settings }, ack, currentLobby) =>
        {
            if (currentLobby.phase !== PHASE.LOBBY)
            {
                return reply(ack, { status: 'wrong_phase', description: 'Settings can only change before the game.' });
            }
            const result = applySettings(currentLobby.settings, settings);
            if (result.error) return reply(ack, { status: 'validation_error', description: result.error });
            currentLobby.settings = result.settings;
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success', settings: currentLobby.settings });
        }, { hostOnly: true });

        on('start-game', (data, ack, currentLobby) =>
        {
            if (currentLobby.phase !== PHASE.LOBBY) return reply(ack, { status: 'wrong_phase', description: 'The game has already started.' });
            // Enough players for the seekers the host asked for, and someone for them to find
            const seekerCount = currentLobby.settings.seeker_count;
            const needed = playersNeeded(seekerCount);
            if (currentLobby.players.size < needed)
            {
                return reply(ack, {
                    status: 'need_more_players',
                    description: seekerCount === 1
                        ? 'You need at least 2 players: one to seek and one to hide.'
                        : `You need at least ${needed} players for ${seekerCount} seekers.`
                });
            }
            startGame(lobbyId, currentLobby);
            reply(ack, { status: 'success' });
        }, { hostOnly: true });

        on('end-game', (data, ack, currentLobby) =>
        {
            if (currentLobby.phase !== PHASE.PLAYING) return reply(ack, { status: 'wrong_phase', description: 'No game is running.' });
            endGame(lobbyId, { reason: 'host_ended', winner: null });
            reply(ack, { status: 'success' });
        }, { hostOnly: true });

        on('reset-game', (data, ack, currentLobby) =>
        {
            if (currentLobby.phase === PHASE.LOBBY) return reply(ack, { status: 'success' });
            clearGameTimers(currentLobby);
            currentLobby.phase = PHASE.LOBBY;
            currentLobby.game = null;
            currentLobby.replay = null;
            currentLobby.round++;
            // Nobody is on a side between games: the next one picks its seekers
            // afresh, and what either side said in this one stays with it
            for (const p of currentLobby.players.values())
            {
                p.is_seeker = false;
                p.side_from = currentLobby.next_message_id;
                clearJam(p);
                const socket = p.socket_id && io.sockets.sockets.get(p.socket_id);
                if (socket) socket.emit('chat-history', { messages: chatFor(currentLobby, p) });
            }
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success' });
        }, { hostOnly: true });

        on('set-role', ({ player_id: playerId, is_seeker: isSeeker }, ack, currentLobby) =>
        {
            const [, target] = findPlayer(currentLobby, playerId);
            if (!target || typeof isSeeker !== 'boolean') return reply(ack, { status: 'validation_error' });
            // Before a game there are no sides to move anyone between
            if (currentLobby.phase !== PHASE.PLAYING)
            {
                return reply(ack, { status: 'wrong_phase', description: 'Seekers are picked at random when the game starts.' });
            }
            if (changeSide(currentLobby, target, isSeeker)) armJam(currentLobby, target, Date.now());
            endIfNoHiders(lobbyId, currentLobby, { reason: 'all_found', winner: 'seekers' });
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success' });
        }, { hostOnly: true });

        on('transfer-host', ({ player_id: playerId }, ack, currentLobby) =>
        {
            const [targetToken] = findPlayer(currentLobby, playerId);
            if (!targetToken) return reply(ack, { status: 'validation_error' });
            currentLobby.host_token = targetToken;
            currentLobby.host_owed = null; // given on purpose: nobody's to take back
            scheduleBroadcast(lobbyId);
            reply(ack, { status: 'success' });
        }, { hostOnly: true });

        on('kick-player', ({ player_id: playerId }, ack, currentLobby) =>
        {
            const [targetToken, target] = findPlayer(currentLobby, playerId);
            if (!target || targetToken === token) return reply(ack, { status: 'validation_error' });

            const targetSocket = target.socket_id && io.sockets.sockets.get(target.socket_id);
            removePlayer(lobbyId, targetToken);
            if (targetSocket)
            {
                targetSocket.emit('fatal-error', { status: 'kicked', description: 'The host removed you from the lobby.' });
                targetSocket.disconnect(true);
            }
            reply(ack, { status: 'success' });
        }, { hostOnly: true });

        socket.on('disconnect', () =>
        {
            const p = currentPlayer();
            // Ignore a stale socket that a newer connection already replaced
            if (!p || p.socket_id !== socket.id) return;

            p.connected = false;
            p.disconnected_at = Date.now();
            p.away_warned = false;
            p.socket_id = null;
            scheduleBroadcast(lobbyId);
        });
    });

    // Serve the built frontend (single-origin deployment) when dist/ exists
    const distDir = options.distDir === undefined ? path.join(__dirname, '..', 'dist') : options.distDir;
    if (distDir && fs.existsSync(distDir))
    {
        // Compressed on the way out (the app's script is a quarter the size):
        // a phone fetches the whole app once per update, often on mobile data
        app.use(compression());
        app.use(express.static(distDir));
        app.get(/^\/(?!manhunt-api).*/, (req, res) => res.sendFile(path.join(distDir, 'index.html')));
    }

    function close()
    {
        clearInterval(cleanupTimer);
        for (const lobbyId of [...lobbies.keys()]) deleteLobby(lobbyId);
        return new Promise((resolve) => io.close(() => resolve()));
    }

    return { app, server, io, lobbies, cleanupExpired, close, distDir };
}

if (require.main === module)
{
    const { server, distDir, close } = createGameServer();
    const port = Number(process.env.PORT) || 3001;

    server.listen(port, '0.0.0.0', () =>
    {
        console.log(`API listening on http://0.0.0.0:${port}`);
        if (distDir && fs.existsSync(distDir)) console.log(`Serving frontend from ${distDir}`);
    });

    // Let in-flight sockets close cleanly on Ctrl-C / container stop
    for (const signal of ['SIGINT', 'SIGTERM'])
    {
        process.on(signal, () => close().finally(() => process.exit(0)));
    }
}

module.exports = { createGameServer, SOCKET_PATH, DEFAULTS };
