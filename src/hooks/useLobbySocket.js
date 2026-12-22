import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN, SOCKET_PATH } from '../utils/api.js';
import { currentSubscription } from '../utils/push.js';
import { withMessage, withReactions, CHAT_HISTORY } from '../utils/chat.js';

// High-level join state of the lobby connection
export const JOIN_STATE = {
    CONNECTING: 'connecting',
    JOINED: 'joined',
    LOBBY_NOT_FOUND: 'lobby_not_found',
    PLAYER_TIMED_OUT: 'invalid_player_token',
    KICKED: 'kicked',
    ERROR: 'error'
};

// Live transport state once joined
export const CONNECTION_STATE = {
    CONNECTED: 'connected',
    RECONNECTING: 'reconnecting'
};

// Session phase, decided by the server
export const PHASE = {
    LOBBY: 'lobby',
    PLAYING: 'playing',
    ENDED: 'ended'
};

// Give up on the *initial* join after this many failed attempts.
// After a successful join, reconnection retries forever.
const MAX_INITIAL_CONNECT_ATTEMPTS = 5;

// At most one location upload per interval; newer fixes replace queued ones
const LOCATION_SEND_INTERVAL_MS = 2000;

const ACK_TIMEOUT_MS = 8000;
const IMAGE_ACK_TIMEOUT_MS = 30_000;
const LEAVE_TIMEOUT_MS = 3000;

const FATAL_STATES = {
    lobby_not_found: JOIN_STATE.LOBBY_NOT_FOUND,
    invalid_player_token: JOIN_STATE.PLAYER_TIMED_OUT,
    kicked: JOIN_STATE.KICKED
};

function networkError(message)
{
    const error = new Error(message);
    error.status = 'network_error';
    return error;
}

/**
 * Emit and wait for the server's acknowledgement. Rejects with
 * status 'network_error' when offline or timed out, or with the server's
 * status (and its description as the message) for anything but success.
 */
async function emitWithAck(socket, event, payload, timeoutMs = ACK_TIMEOUT_MS)
{
    if (!socket?.connected) throw networkError('Not connected');

    let response;
    try {
        response = await socket.timeout(timeoutMs).emitWithAck(event, payload);
    } catch {
        throw networkError('Request timed out');
    }

    if (response?.status !== 'success')
    {
        const error = new Error(response?.description || 'Request failed');
        error.status = response?.status || 'error';
        throw error;
    }
    return response;
}

const EMPTY_LOBBY = { phase: PHASE.LOBBY, hostId: null, settings: null, game: null, players: [], seekerInfo: null, jam: null, tagCode: null };

/**
 * The Socket.IO connection for one lobby: join or resume with a player token
 * (and the host key, for the creator), receive pushed lobby state and
 * pictures, and send updates. Transient disconnects are handled here with
 * automatic reconnection; only fatal outcomes (lobby gone, token expired,
 * removed by the host, can't connect at all) surface through joinState.
 */
function useLobbySocket(lobbyId, credentials, onJoined)
{
    const { playerToken: initialToken, hostKey } = credentials || {};
    const socketRef = useRef(null);
    const onJoinedRef = useRef(onJoined);
    onJoinedRef.current = onJoined;

    const [joinState, setJoinState] = useState(JOIN_STATE.CONNECTING);
    const [lobbyName, setLobbyName] = useState(null);
    const [selfId, setSelfId] = useState(null);
    const [lobby, setLobby] = useState(EMPTY_LOBBY);
    const [avatars, setAvatars] = useState({});
    // The lobby's chat, oldest first (utils/chat.js)
    const [chat, setChat] = useState([]);
    // The latest "someone was found" notice: { player_id, name, seeker_id, hiders_left, at }
    const [foundNotice, setFoundNotice] = useState(null);
    // The latest "a hider started jamming" notice: { player_id, name, until, at }
    const [jamNotice, setJamNotice] = useState(null);
    // The server's key for push notifications (null when it sends none)
    const [pushKey, setPushKey] = useState(null);
    // Server clock minus ours, so countdowns agree across phones
    const [clockOffset, setClockOffset] = useState(0);
    const [connectionState, setConnectionState] = useState(CONNECTION_STATE.RECONNECTING);
    const [lastSyncTime, setLastSyncTime] = useState(null);

    // Location upload: the newest fix, when one was last sent, and a pending send
    const latestLocationRef = useRef(null);
    const lastSendAttemptRef = useRef(0);
    const sendTimerRef = useRef(null);

    const sendLatestLocation = useCallback(() =>
    {
        const socket = socketRef.current;
        const location = latestLocationRef.current;
        // While disconnected, nothing is queued: the newest fix is re-sent on rejoin
        if (!socket?.connected || !location) return;

        lastSendAttemptRef.current = Date.now();
        emitWithAck(socket, 'update-location', location).catch(() => { /* the next fix or rejoin retries */ });
    }, []);

    useEffect(() =>
    {
        if (!lobbyId) return undefined;

        // Per-connection state: a new lobby or token starts from scratch
        let hasJoined = false;
        let stopped = false; // gave up, or the server ended this session
        let failedAttempts = 0;
        setJoinState(JOIN_STATE.CONNECTING);
        setLobby(EMPTY_LOBBY);
        setAvatars({});
        setChat([]);

        const applyState = (state) =>
        {
            if (!state) return;
            setLobby({
                phase: state.phase,
                hostId: state.host_id,
                settings: state.settings,
                game: state.game,
                players: Array.isArray(state.players) ? state.players : [],
                // A hider's view of the seekers during a game (server/game.js seekerInfoFor)
                seekerInfo: state.seeker_info ?? null,
                // A hider's own jammer (server/game.js jamStatus)
                jam: state.jam ?? null,
                // A seeker's own code during a game, for a hider they catch to scan
                tagCode: state.tag_code ?? null
            });
            if (Number.isFinite(state.server_time)) setClockOffset(state.server_time - Date.now());
            setLastSyncTime(Date.now());
        };

        // Empty API_ORIGIN means this server also serves the frontend
        const socket = io(API_ORIGIN || window.location.origin, {
            path: SOCKET_PATH,
            auth: { lobby_id: lobbyId, player_token: initialToken || undefined, host_key: hostKey || undefined },
            reconnectionDelayMax: 10000,
            timeout: 10000
        });
        socketRef.current = socket;
        window.__manhuntSocket = socket; // debug handle for field testing and e2e

        socket.on('connect', () => setConnectionState(CONNECTION_STATE.CONNECTED));
        socket.on('disconnect', () => setConnectionState(CONNECTION_STATE.RECONNECTING));

        socket.on('connect_error', () =>
        {
            setConnectionState(CONNECTION_STATE.RECONNECTING);
            // Before the first join there is nothing to resume, so stop
            // retrying and say so rather than spin forever
            if (!hasJoined && ++failedAttempts >= MAX_INITIAL_CONNECT_ATTEMPTS)
            {
                stopped = true;
                setJoinState(JOIN_STATE.ERROR);
                socket.disconnect();
            }
        });

        // Sent on every (re)connection
        socket.on('joined', (data) =>
        {
            // Reconnections must resume this identity, not create a new player
            socket.auth.player_token = data.player_token;
            hasJoined = true;

            setLobbyName(data.lobby_name);
            setSelfId(data.player_id);
            setPushKey(data.push_public_key ?? null);
            applyState(data.state);
            setJoinState(JOIN_STATE.JOINED);
            onJoinedRef.current?.(data);

            // A stationary phone may not report a new GPS fix for a long time;
            // re-send the last one so the server isn't left with a stale position
            sendLatestLocation();

            // Notifications: whether the app is on screen, and (if this phone
            // turned them on) where to send them. Each lobby is a new player
            reportVisibility();
            currentSubscription(data.push_public_key).then((subscription) =>
            {
                // None (turned off, or never on) clears any the server kept from before
                if (!stopped) emitWithAck(socket, 'push-subscribe', { subscription }).catch(() => {});
            });
        });

        socket.on('lobby-state', applyState);

        // Pictures arrive apart from the per-second state: all on join, then each change
        socket.on('avatars', (data) => setAvatars(data?.avatars && typeof data.avatars === 'object' ? data.avatars : {}));
        socket.on('avatar', ({ player_id: playerId, avatar } = {}) =>
            setAvatars((current) => ({ ...current, [playerId]: avatar || undefined })));
        // The chat: all of it on (re)joining, then each message as it's sent
        socket.on('chat-history', (data) => setChat(Array.isArray(data?.messages) ? data.messages.slice(-CHAT_HISTORY) : []));
        socket.on('chat-message', (message) => setChat((current) => withMessage(current, message)));
        // Somebody put an emoji on a message, or took theirs off
        socket.on('chat-reaction', (change) => setChat((current) => withReactions(current, change)));
        socket.on('player-found', (data) => { if (data) setFoundNotice({ ...data, at: Date.now() }); });
        socket.on('player-jammed', (data) => { if (data) setJamNotice({ ...data, at: Date.now() }); });

        socket.on('fatal-error', (data) =>
        {
            stopped = true;
            setJoinState(FATAL_STATES[data?.status] ?? JOIN_STATE.ERROR);
            socket.disconnect();
        });

        // Players looking at the app get the in-app notice, not a push
        function reportVisibility()
        {
            if (!socket.connected) return;
            emitWithAck(socket, 'set-visibility', { visible: document.visibilityState === 'visible' }).catch(() => {});
        }
        document.addEventListener('visibilitychange', reportVisibility);

        // Reconnect as soon as the browser is back online, not after the backoff
        const handleOnline = () => { if (!socket.connected && !stopped) socket.connect(); };
        window.addEventListener('online', handleOnline);

        return () =>
        {
            document.removeEventListener('visibilitychange', reportVisibility);
            window.removeEventListener('online', handleOnline);
            clearTimeout(sendTimerRef.current);
            sendTimerRef.current = null;
            socket.disconnect();
            socketRef.current = null;
            if (window.__manhuntSocket === socket) delete window.__manhuntSocket;
        };
    }, [lobbyId, initialToken, hostKey, sendLatestLocation]);

    const updateLocation = useCallback((latitude, longitude) =>
    {
        latestLocationRef.current = { latitude, longitude };
        if (sendTimerRef.current) return; // a send is already scheduled and will pick this up

        const wait = Math.max(0, LOCATION_SEND_INTERVAL_MS - (Date.now() - lastSendAttemptRef.current));
        sendTimerRef.current = setTimeout(() =>
        {
            sendTimerRef.current = null;
            sendLatestLocation();
        }, wait);
    }, [sendLatestLocation]);

    const send = useCallback((event, payload = {}) => emitWithAck(socketRef.current, event, payload), []);

    const updatePlayer = useCallback((updates) => send('update-player', updates), [send]);
    const setAvatar = useCallback((avatar) => send('set-avatar', { avatar }), [send]);
    // Hand the server this phone's push subscription (see utils/push.js)
    const registerPush = useCallback((subscription) => send('push-subscribe', { subscription }), [send]);
    // A hider a seeker caught: the code scanned off that seeker's phone, with
    // this phone's current position, and the server decides (it rejects with
    // status 'wrong_code', 'too_far', 'head_start', …)
    const declareFound = useCallback((location, code) => send('found', {
        code,
        ...(location ? { latitude: location.latitude, longitude: location.longitude } : {})
    }), [send]);

    // A message to everyone in the lobby; it comes back with the rest of the chat
    // With a picture ({ data: bytes, width, height }, see utils/chatImage.js),
    // which gets longer to arrive: it's far bigger than anything else sent
    // `channel` is who it's for: 'all', or the sender's own side ('seekers',
    // 'hiders'), which the server checks. `replyTo` is the id of the message
    // it answers, if any
    const sendChat = useCallback((text, image = null, channel = 'all', replyTo = null) => (image
        ? emitWithAck(socketRef.current, 'chat-send', { text, image, channel, reply_to: replyTo }, IMAGE_ACK_TIMEOUT_MS)
        : send('chat-send', { text, channel, reply_to: replyTo })), [send]);
    // Put one of the set emoji on a message (utils/chat.js CHAT_REACTIONS),
    // or take this player's off with null. It comes back as 'chat-reaction'
    const reactChat = useCallback((messageId, emoji) => send('chat-react', { message_id: messageId, emoji }), [send]);

    // A hider's jammer: the server decides (it rejects with 'charging', 'jam_off', …)
    const startJam = useCallback(() => send('jam'), [send]);
    // Where everyone went in the game just over ({ replay }); refused until it is
    const getReplay = useCallback(() => send('get-replay'), [send]);

    // Refused by the server unless this player is the host
    const hostActions = useMemo(() => ({
        updateSettings: (settings) => send('update-settings', { settings }),
        startGame: () => send('start-game'),
        endGame: () => send('end-game'),
        resetGame: () => send('reset-game'),
        setRole: (playerId, isSeeker) => send('set-role', { player_id: playerId, is_seeker: isSeeker }),
        transferHost: (playerId) => send('transfer-host', { player_id: playerId }),
        kickPlayer: (playerId) => send('kick-player', { player_id: playerId })
    }), [send]);

    // Best effort: leaving must work offline too, so it never rejects
    const leaveLobby = useCallback(async () =>
    {
        const socket = socketRef.current;
        try {
            await emitWithAck(socket, 'leave-lobby', {}, LEAVE_TIMEOUT_MS);
        } catch {
            // Offline or no answer: the server sees the player drop instead, and remembers them all the same
        } finally {
            socket?.disconnect();
        }
    }, []);

    const selfPlayer = lobby.players.find((p) => p.player_id === selfId) ?? null;
    const players = useMemo(() => lobby.players.filter((p) => p.player_id !== selfId), [lobby.players, selfId]);

    return {
        joinState,
        lobbyName,
        selfPlayer,
        players,
        phase: lobby.phase,
        hostId: lobby.hostId,
        isHost: selfId !== null && lobby.hostId === selfId,
        settings: lobby.settings,
        game: lobby.game,
        seekerInfo: lobby.seekerInfo,
        jam: lobby.jam,
        tagCode: lobby.tagCode,
        avatars,
        chat,
        sendChat,
        reactChat,
        clockOffset,
        connectionState,
        lastSyncTime,
        updateLocation,
        updatePlayer,
        setAvatar,
        declareFound,
        foundNotice,
        startJam,
        jamNotice,
        getReplay,
        pushKey,
        registerPush,
        hostActions,
        leaveLobby
    };
}

export default useLobbySocket;
