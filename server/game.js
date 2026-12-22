// Pure game rules: session settings, play-area checks, jamming and avatar checks.
// No I/O here, so everything is unit-testable. The polygon geometry is the
// same module the app uses (shared/geofence.js), so both agree on "inside".

const crypto = require('crypto');

const { polygonProblem, pointInPolygon, nearestBoundaryPoint } = require('../shared/geofence.js');

const PHASE = Object.freeze({
    LOBBY: 'lobby',     // pregame: players join, set profiles, host sets rules
    PLAYING: 'playing',
    ENDED: 'ended',
});

const LIMITS = Object.freeze({
    seekerCountMax: 10,
    timeLimitMaxS: 3 * 60 * 60,
    headStartMaxS: 10 * 60,
    foundRangeMinM: 10,   // tighter than phone GPS can tell apart
    foundRangeMaxM: 500,
    seekerAlertMinM: 10,
    seekerAlertMaxM: 1000,
    // A seeker's position older than this can't count toward a find: they
    // may have moved anywhere since
    foundFixMaxAgeMs: 2 * 60 * 1000,
    avatarMaxChars: 40_000, // ~30 KB image; a 96px JPEG is a few KB
    jamDurationMinS: 10,
    jamDurationMaxS: 10 * 60,
    jamChargeMinS: 10,
    jamChargeMaxS: 60 * 60,
    hiderBlurMinM: 20,
    hiderBlurMaxM: 500,
    chatMaxChars: 280,
    chatHistory: 200,        // messages a lobby keeps, for players who join or reconnect
    // No more than this many messages from one player in this long
    chatBurst: 5,
    chatBurstMs: 5000,
    // A picture in the chat: shrunk and compressed on the phone before it's sent
    chatImageMaxBytes: 72_000,
    chatImageMaxSide: 4096,
    chatImagesKept: 40,      // pictures a lobby keeps; older ones are dropped, their messages stay
    // No more than this many pictures from one player in this long
    chatImageBurst: 4,
    chatImageBurstMs: 30_000,
    // No more than this many reactions from one player in this long
    chatReactBurst: 12,
    chatReactBurstMs: 5000,
});

const DEFAULT_SETTINGS = Object.freeze({
    // How many players seek. Nobody picks a side: when the host starts the
    // game this many are chosen at random, and everyone else hides
    seeker_count: 1,
    geofence: null,       // { points: [{ latitude, longitude }, ...] } or null for no play area
    time_limit_s: 0,      // 0 = no limit
    head_start_s: 0,      // seekers wait this long after the start
    found_range_m: 50,    // a hider may declare themselves found this close to a seeker
    // What hiders learn about the seekers during a game:
    //   'distance' — how far away the nearest seeker is
    //   'nearby'   — only whether a seeker is within seeker_alert_m
    //   'none'     — nothing
    seeker_info: 'distance',
    seeker_alert_m: 100,
    // Jamming: a hider can stop the seekers' tracking of them for a while.
    // The seekers keep the position from the moment the jam started
    jam_enabled: true,
    jam_duration_s: 60,       // how long one jam lasts
    jam_charge_s: 15 * 60,    // how long a jam takes to charge: from the seekers' release, and after each jam
    // The radius, in metres, of the circle seekers see every hider in; 0 is
    // exactly where they are
    hider_blur_m: 25,
});

const SEEKER_INFO_MODES = ['distance', 'nearby', 'none'];

const isWholeInRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

/**
 * Merge a partial settings update into the current settings and validate the
 * result. Returns { settings } or { error }.
 */
function applySettings(current, update)
{
    if (!update || typeof update !== 'object' || Array.isArray(update)) return { error: 'Settings must be an object' };

    const next = { ...current };

    if ('geofence' in update)
    {
        const fence = update.geofence;
        if (fence === null)
        {
            next.geofence = null;
        }
        else
        {
            const points = fence && typeof fence === 'object' ? fence.points : undefined;
            const problem = polygonProblem(points);
            if (problem) return { error: problem };
            // Keep only the coordinates, whatever else the client sent
            next.geofence = { points: points.map(({ latitude, longitude }) => ({ latitude, longitude })) };
        }
    }

    if ('seeker_count' in update)
    {
        if (!isWholeInRange(update.seeker_count, 1, LIMITS.seekerCountMax)) return { error: 'Number of seekers is invalid' };
        next.seeker_count = update.seeker_count;
    }

    if ('time_limit_s' in update)
    {
        if (!isWholeInRange(update.time_limit_s, 0, LIMITS.timeLimitMaxS)) return { error: 'Time limit is invalid' };
        next.time_limit_s = update.time_limit_s;
    }

    if ('head_start_s' in update)
    {
        if (!isWholeInRange(update.head_start_s, 0, LIMITS.headStartMaxS)) return { error: 'Head start is invalid' };
        next.head_start_s = update.head_start_s;
    }

    if ('found_range_m' in update)
    {
        if (!isWholeInRange(update.found_range_m, LIMITS.foundRangeMinM, LIMITS.foundRangeMaxM)) return { error: 'Found range is invalid' };
        next.found_range_m = update.found_range_m;
    }

    if ('seeker_info' in update)
    {
        if (!SEEKER_INFO_MODES.includes(update.seeker_info)) return { error: 'Seeker info setting is invalid' };
        next.seeker_info = update.seeker_info;
    }

    if ('seeker_alert_m' in update)
    {
        if (!isWholeInRange(update.seeker_alert_m, LIMITS.seekerAlertMinM, LIMITS.seekerAlertMaxM)) return { error: 'Alert distance is invalid' };
        next.seeker_alert_m = update.seeker_alert_m;
    }

    if ('jam_enabled' in update)
    {
        if (typeof update.jam_enabled !== 'boolean') return { error: 'Jamming setting is invalid' };
        next.jam_enabled = update.jam_enabled;
    }

    if ('jam_duration_s' in update)
    {
        if (!isWholeInRange(update.jam_duration_s, LIMITS.jamDurationMinS, LIMITS.jamDurationMaxS)) return { error: 'Jam length is invalid' };
        next.jam_duration_s = update.jam_duration_s;
    }

    if ('jam_charge_s' in update)
    {
        if (!isWholeInRange(update.jam_charge_s, LIMITS.jamChargeMinS, LIMITS.jamChargeMaxS)) return { error: 'Jam charge time is invalid' };
        next.jam_charge_s = update.jam_charge_s;
    }

    if ('hider_blur_m' in update)
    {
        const blur = update.hider_blur_m;
        if (blur !== 0 && !isWholeInRange(blur, LIMITS.hiderBlurMinM, LIMITS.hiderBlurMaxM)) return { error: 'Hider position setting is invalid' };
        next.hider_blur_m = blur;
    }

    // Where the alert is all a hider is told of the seekers, it never
    // reaches further than the found range: whichever of the two the host
    // changed, the alert distance is brought down to fit. (In the other
    // modes it isn't used, and is left as it was.)
    if (next.seeker_info === 'nearby') next.seeker_alert_m = Math.min(next.seeker_alert_m, next.found_range_m);

    return { settings: next };
}

/**
 * Who seeks: `count` of the players, chosen at random, every player as
 * likely as the next. Always leaves someone to hide: with too few players
 * for that, fewer are chosen (none of one player, or of nobody).
 * `random` is Math.random or a stand-in, for tests.
 */
function pickSeekers(players, count, random = Math.random)
{
    const pool = [...players];
    const wanted = Math.max(0, Math.min(Math.floor(count) || 0, pool.length - 1));
    // The first steps of a Fisher-Yates shuffle: each place is filled from
    // those not yet chosen
    for (let i = 0; i < wanted; i++)
    {
        const j = i + Math.min(pool.length - i - 1, Math.floor(random() * (pool.length - i)));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, wanted);
}

/** How many players a game with this many seekers needs: them, and one to find */
const playersNeeded = (seekerCount) => seekerCount + 1;

/**
 * Where a hider's jammer stands. A jam charges from the moment the seekers
 * set off, and again from the end of each jam. `player.jam_until` is when
 * their running jam ends and `player.jam_ready_at` when their next one is
 * charged (unset: they have been a hider since the start).
 *   { enabled: false }
 *   { enabled: true, state: 'charging' | 'ready' | 'active', until, ready_at, duration_s, charge_s }
 * `until` is null unless a jam is running. The phone works the state out
 * again from the times as its clock moves on (src/utils/game.js jamView).
 */
function jamStatus(settings, game, player, now)
{
    if (!(settings.jam_enabled ?? DEFAULT_SETTINGS.jam_enabled) || !game) return { enabled: false };
    const durationS = settings.jam_duration_s ?? DEFAULT_SETTINGS.jam_duration_s;
    const chargeS = settings.jam_charge_s ?? DEFAULT_SETTINGS.jam_charge_s;
    const active = player.jam_until != null && now < player.jam_until;
    const readyAt = player.jam_ready_at ?? game.head_start_ends_at + chargeS * 1000;
    return {
        enabled: true,
        state: active ? 'active' : now < readyAt ? 'charging' : 'ready',
        until: active ? player.jam_until : null,
        ready_at: readyAt,
        duration_s: durationS,
        charge_s: chargeS
    };
}

/** True while this hider's jam is running */
const isJamming = (player, now) => !player.is_seeker && player.jam_until != null && now < player.jam_until;

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in metres between two { latitude, longitude } */
function distanceMeters(a, b)
{
    const dLat = toRad(b.latitude - a.latitude);
    const dLon = toRad(b.longitude - a.longitude);
    const h = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

const hasPosition = (p) => p.latitude != null && p.longitude != null;

/**
 * The closest seeker to a hider, counting only seekers with a recent fix:
 * { seeker, distance } or null when no seeker has one.
 */
function nearestSeeker(hider, players, now)
{
    if (!hasPosition(hider)) return null;
    let best = null;
    for (const p of players)
    {
        if (!p.is_seeker || !hasPosition(p)) continue;
        if (!(now - p.location_last_updated <= LIMITS.foundFixMaxAgeMs)) continue;
        const distance = distanceMeters(hider, p);
        if (!best || distance < best.distance) best = { seeker: p, distance };
    }
    return best;
}

/**
 * What one hider is told about the seekers, as the lobby's seeker_info
 * setting allows. Worked out here so seekers' positions never leave the
 * server for a hider's phone:
 *   { mode: 'distance', distance_m }   metres to the nearest seeker, or null
 *   { mode: 'nearby', alert_m, nearby } true / false, or null without a fix
 *   { mode: 'none' }
 * Counts only seekers with a recent fix, as finding does.
 */
function seekerInfoFor(settings, hider, players, now)
{
    const mode = settings.seeker_info ?? DEFAULT_SETTINGS.seeker_info;
    if (mode === 'none') return { mode };
    const nearest = hasPosition(hider) ? nearestSeeker(hider, players, now) : null;
    if (mode === 'nearby')
    {
        // (never further than the found range: applySettings sees to that, and so does this)
        const alertM = Math.min(settings.seeker_alert_m ?? DEFAULT_SETTINGS.seeker_alert_m, settings.found_range_m ?? DEFAULT_SETTINGS.found_range_m);
        return { mode, alert_m: alertM, nearby: hasPosition(hider) ? Boolean(nearest && nearest.distance <= alertM) : null };
    }
    return { mode: 'distance', distance_m: nearest ? Math.round(nearest.distance) : null };
}

// ---- How exactly seekers see a hider ----
//
// Every hider is shown as a circle of the lobby's one size (hider_blur_m),
// standing still or running. What seekers get is the centre of a circle that
// stays where it is, not a point near the hider, because anything that
// shifted with the hider's true position could be averaged back to it:
//   - the circle is put down at random around the hider, so they may be
//     anywhere in it, and while they stay in it its centre is all seekers
//     ever see;
//   - only leaving it gets another: one they were shown in before, if they
//     are back in it, or else a new one.
//
// Every new circle is a clue, since the hider is in all of them, so someone
// standing still must not get new ones. GPS is what would give them: it
// wanders by metres on a phone that doesn't move, and near a circle's edge
// that is in and out all the time. So a hider who has settled somewhere is
// judged by the average of their fixes there, until one is too far from it
// to be anything but moving (settledPosition).

// A new circle is put down so the hider starts at least this share of the
// radius inside it, for the same reason
const BLUR_MARGIN = 0.15;

const SETTLE = Object.freeze({
    // Settled: this long without getting this far from where it began
    after_ms: 30_000,
    within_m: 10,
    // Moving again: a fix this far from where they settled. A street's GPS
    // seldom wanders that far; someone walking has gone it in 15 seconds
    leaves_m: 20,
    // The average goes back about this long, so that someone who shifts by
    // less than that is still followed, in minutes
    memory_ms: 5 * 60_000,
});

// Circles must not be predictable, by someone who has seen many of them
// either: so not Math.random, whose next numbers follow from its last ones
const RANDOM_STEPS = 2 ** 48 - 1;
const secureRandom = () => crypto.randomInt(RANDOM_STEPS) / RANDOM_STEPS;

const METRES_PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS_M;

// A point `east` and `north` metres from another
function offsetBy(point, east, north)
{
    return {
        latitude: point.latitude + north / METRES_PER_DEGREE,
        longitude: point.longitude + east / (METRES_PER_DEGREE * Math.cos(toRad(point.latitude))),
    };
}

/**
 * Follow a player's fixes to tell standing still from moving. `track` is
 * what this returned for the fix before (null: none). In the one it returns,
 * { latitude, longitude } is where to take them to be: the fix itself while
 * they move, and once they have settled the average of their fixes there.
 */
function settledPosition(track, { latitude, longitude }, now)
{
    const fix = { latitude, longitude };
    const begin = () => ({ ...fix, settled: false, from: fix, mean: fix, since: now, last: now });
    if (!track) return begin();
    if (track.settled ? distanceMeters(fix, track.mean) >= SETTLE.leaves_m : distanceMeters(fix, track.from) >= SETTLE.within_m) return begin();

    // Each fix counts for the time since the last, so that one on its own
    // after a silence isn't outvoted by a burst before it
    const weight = Math.min(1, (now - track.last) / Math.min(SETTLE.memory_ms, Math.max(1, now - track.since)));
    // (the short way round, where longitude goes from 180 to -180)
    const east = ((longitude - track.mean.longitude + 540) % 360) - 180;
    const mean = {
        latitude: track.mean.latitude + weight * (latitude - track.mean.latitude),
        longitude: track.mean.longitude + weight * east,
    };
    const settled = track.settled || now - track.since >= SETTLE.after_ms;
    return { ...(settled ? mean : fix), settled, from: track.from, mean, since: track.since, last: now };
}

/**
 * The circle a hider is shown in: { latitude, longitude, radius }, its
 * centre and how far from it they may be. `shown` is the circle shown last
 * (null: none), and `before` all those of this game. `random` gives numbers
 * in [0, 1), like Math.random.
 *
 * While the hider is inside the circle, it stays. If they are inside one
 * from before, that one is back: hiding in the same place twice tells no
 * more than hiding there once. Otherwise a new one is put
 * down at random around them: evenly, so that they are as likely to be in
 * one part of it as another, anywhere up to its edge less the margin.
 */
function blurredPosition(position, radiusM, { shown = null, before = [], random = secureRandom } = {})
{
    const holds = (circle) => circle?.radius === radiusM && distanceMeters(position, circle) <= radiusM;
    if (holds(shown)) return shown;
    const again = before.find(holds);
    if (again) return again;

    // Evenly over the disc: the square root spreads points by area
    const distance = (radiusM / (1 + BLUR_MARGIN)) * Math.sqrt(random());
    const bearing = 2 * Math.PI * random();
    return { ...offsetBy(position, Math.sin(bearing) * distance, Math.cos(bearing) * distance), radius: radiusM };
}

/** True when a player with a known position is outside the play area */
function isOutOfBounds(geofence, player)
{
    if (!geofence || player.latitude == null || player.longitude == null) return false;
    return !pointInPolygon(player, geofence.points);
}

// How far over the play area's edge a hider has to be for seekers to be told
const EDGE_M = 5;

/**
 * The same, as seekers are told it of a hider shown in a circle. `was` is
 * what they were told last (null: nothing yet), which stands until the hider
 * is clearly over the edge: one whose position wavers across it would
 * otherwise be given away as standing on that line.
 */
function seenOutOfBounds(geofence, player, was = null)
{
    const out = isOutOfBounds(geofence, player);
    if (was === null || out === was || !geofence) return out;
    return nearestBoundaryPoint(player, geofence.points).distance >= EDGE_M ? out : was;
}

/**
 * A chat message as it will be kept: one line, trimmed, with anything that
 * isn't printable (control characters, stray line breaks) turned into a
 * space. Null if that leaves nothing, or it is too long or isn't text.
 */
function cleanChatText(text)
{
    if (typeof text !== 'string') return null;
    // eslint-disable-next-line no-control-regex
    const clean = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean || [...clean].length > LIMITS.chatMaxChars) return null;
    return clean;
}

// The chats a lobby has: one for everyone, and one for each side
const CHAT_CHANNELS = Object.freeze(['all', 'seekers', 'hiders']);

/** The side's chat a player is in: 'seekers' or 'hiders' */
const chatSide = (player) => (player.is_seeker ? 'seekers' : 'hiders');

/** The chat a message is meant for: 'all' when none is named, null if it names one that doesn't exist */
function cleanChatChannel(channel)
{
    if (channel === undefined || channel === null) return 'all';
    return CHAT_CHANNELS.includes(channel) ? channel : null;
}

/**
 * Whether a player is given a chat message. Everyone gets what's said to
 * everyone. What's said to one side goes to who is on that side, and only
 * what was said since they came onto it: `side_from` is the number the next
 * message had at that moment (numbers, not times: two things in the same
 * millisecond still have an order). Changing sides, or joining late, never
 * hands over what a side said before. So a hider who is caught joins the
 * seekers with none of their talk, and loses the hiders'; and when a game is
 * over, what its sides said doesn't carry into the next one's.
 */
function seesChatMessage(message, player)
{
    const channel = message.channel ?? 'all';
    if (channel === 'all') return true;
    return channel === chatSide(player) && message.id >= (player.side_from ?? 0);
}

// What a message can be answered with at a tap. A set list, in the order
// they're offered and shown: nothing a phone sends is ever put on a message
// but one of these
const CHAT_REACTIONS = Object.freeze(['👍', '❤️', '😂', '😮', '😢', '👀']);

/**
 * A message's reactions with one player's changed: to `emoji`, or taken off
 * (null). `reactions` is { emoji: [player_id, …] }, the players in the order
 * they reacted; a player has at most one on a message, so a new one replaces
 * the old. Returns a new object, in the list's order, with no empty entries.
 */
function withReaction(reactions, playerId, emoji)
{
    const next = {};
    for (const each of CHAT_REACTIONS)
    {
        const players = (Array.isArray(reactions?.[each]) ? reactions[each] : []).filter((id) => id !== playerId);
        if (each === emoji) players.push(playerId);
        if (players.length) next[each] = players;
    }
    return next;
}

/** What kind of picture these bytes are, by how they begin: only the two the app sends */
function chatImageType(bytes)
{
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
    return null;
}

/**
 * A picture for the chat, as sent: { data: bytes, width, height }. Returns
 * { bytes, type, width, height }, or null if it isn't one this server keeps:
 * a JPEG or WebP no bigger than the limit. The type is read from the bytes,
 * never taken from the sender; the size is only used to lay the message out.
 */
function cleanChatImage(image)
{
    if (!image || typeof image !== 'object') return null;
    const { data, width, height } = image;
    if (!(data instanceof Uint8Array) || data.length === 0 || data.length > LIMITS.chatImageMaxBytes) return null;
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const type = chatImageType(bytes);
    const isSide = (value) => Number.isInteger(value) && value >= 1 && value <= LIMITS.chatImageMaxSide;
    if (!type || !isSide(width) || !isSide(height)) return null;
    return { bytes, type, width, height };
}

// ---- The replay of a game ----
//
// Where everyone went, kept for the round and shown when it is over. One
// track for each player: { name, sides, jams, points }, with every time in
// milliseconds from the start of the game.
//   points  [[at, latitude, longitude]], oldest first
//   sides   [[at, is_seeker]]: the side they were on from then
//   jams    [[from, until]]: when their jammer ran
// These are real positions, hiders' included. They leave the server only
// once the game has ended (server.js `get-replay`).

const REPLAY = Object.freeze({
    // A fix this near the last one kept isn't kept: someone standing still
    // adds nothing to their track
    move_m: 3,
    // The most points kept for one player. A track that gets there loses
    // every other point, so a long game is kept whole, a little more coarsely
    max_points: 1500,
});

// To 0.1 m: what a phone knows, in a third fewer characters
const sixPlaces = (degrees) => Math.round(degrees * 1e6) / 1e6;

/** A track for someone who is on `isSeeker`'s side from `at` */
function newTrack(name, isSeeker, at)
{
    return { name, sides: [[at, isSeeker]], jams: [], points: [], waiting: null };
}

/** Add a fix to a track. `at` is in milliseconds from the start of the game */
function recordFix(track, { latitude, longitude }, at)
{
    const point = [at, sixPlaces(latitude), sixPlaces(longitude)];
    const last = track.points[track.points.length - 1];
    const here = { latitude: point[1], longitude: point[2] };
    if (last && distanceMeters({ latitude: last[1], longitude: last[2] }, here) < REPLAY.move_m)
    {
        // Still about where they were: remember only the latest such fix
        track.waiting = point;
        return;
    }
    // That one goes in first, now that they have moved on: it says how long
    // they stayed, so the replay doesn't have them drifting off all the while
    if (track.waiting) track.points.push(track.waiting);
    track.waiting = null;
    track.points.push(point);
    if (track.points.length > REPLAY.max_points)
    {
        track.points = track.points.filter((one, index, all) => index % 2 === 0 || index === all.length - 1);
    }
}

/** Note which side a track's player is on from `at`, if that is a change */
function recordSide(track, isSeeker, at)
{
    if (track.sides[track.sides.length - 1][1] !== isSeeker) track.sides.push([at, isSeeker]);
}

/** A track as it is sent to phones: `player_id` with it, and its last fix */
function trackForReplay(playerId, track)
{
    return {
        player_id: playerId,
        name: track.name,
        sides: track.sides,
        jams: track.jams,
        points: track.waiting ? [...track.points, track.waiting] : track.points,
    };
}

/** A small profile picture as a base64 data URL, or null to clear it */
function isValidAvatar(avatar)
{
    if (avatar === null) return true;
    return typeof avatar === 'string'
        && avatar.length <= LIMITS.avatarMaxChars
        && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar);
}

module.exports = {
    PHASE, LIMITS, DEFAULT_SETTINGS, SEEKER_INFO_MODES, applySettings, pickSeekers, playersNeeded,
    isOutOfBounds, seenOutOfBounds, isValidAvatar, distanceMeters,
    nearestSeeker, seekerInfoFor, jamStatus, isJamming,
    BLUR_MARGIN, SETTLE, blurredPosition, settledPosition, cleanChatText, cleanChatImage,
    CHAT_CHANNELS, chatSide, cleanChatChannel, seesChatMessage, CHAT_REACTIONS, withReaction,
    REPLAY, newTrack, recordFix, recordSide, trackForReplay
};
