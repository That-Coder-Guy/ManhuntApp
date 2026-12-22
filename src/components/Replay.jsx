import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { IonButton, IonIcon, IonSpinner } from '@ionic/react';
import { chevronBackOutline, play, pause } from 'ionicons/icons';
import { createMap, showView, watchSize, toLatLng, drawPlayArea } from '../utils/leafletBase';
import { initials } from '../utils/avatar';
import { playerName } from '../utils/players';
import { formatClock, RESULT_TEXT } from '../utils/game';
import { getReduceMotion } from '../utils/accessibility';
import { useNewDesign } from '../utils/design';
import {
    positionAt, seekingAt, jammingAt, trailsUntil, replayEvents, replayLength, replayClock, replaySpeed, REPLAY_SPEEDS
} from '../utils/replay';

// The two sides, as everywhere in the game: hiders green, seekers orange
const HIDER_COLOUR = '#4cc38a';
const SEEKER_COLOUR = '#ff7b2c';
// While it plays, the lines behind the players are redrawn this often
const TRAIL_EVERY_MS = 100;

/**
 * A player's pin: initials in a disc and their name under it. Its colour is
 * its side's, set by a class as the replay runs (a hider who is caught turns
 * into a seeker). Built with textContent, never HTML strings: names are
 * typed by players.
 */
function pinIcon(name, label)
{
    const root = document.createElement('div');
    const disc = document.createElement('span');
    disc.className = 'replay-pin-disc';
    disc.textContent = initials(name);
    const text = document.createElement('span');
    text.className = 'track-pin-label';
    text.textContent = label;
    root.append(disc, text);
    return L.divIcon({ className: 'replay-pin', html: root, iconSize: [30, 30], iconAnchor: [15, 15] });
}

/**
 * The replay of a finished game: a map on which everyone moves as they did,
 * hiders in one colour and seekers in the other, each with the way they
 * came drawn behind them, and a slider to move through it. It plays by
 * itself when opened (unless motion is reduced), fast enough to show the
 * whole game in under a minute; the speed button changes that.
 *
 * `getReplay()` asks the server for the tracks, which it gives only once the
 * game is over (during it they would give every hider away). `game` is the
 * lobby's record of the game, `players` whoever is here now (for their names
 * as they are now) and `selfId` this phone's player.
 */
function Replay({ game, playArea, players, selfId, getReplay, onBack })
{
    const [newDesign] = useNewDesign();
    const length = replayLength(game);
    const release = Math.min(length, Math.max(0, game.head_start_ends_at - game.started_at));

    const [replay, setReplay] = useState(null);
    const [problem, setProblem] = useState('');
    const [attempt, setAttempt] = useState(0);
    useEffect(() =>
    {
        let gone = false;
        getReplay()
            .then((answer) => { if (!gone) setReplay(answer.replay); })
            .catch((error) =>
            {
                if (gone) return;
                setProblem(error.status === 'network_error' ? 'Couldn’t reach the server.' : error.message || 'Couldn’t load replay.');
            });
        return () => { gone = true; };
    }, [getReplay, game.started_at, attempt]);

    // Only those who were somewhere: a player with no fix all game has no pin
    const tracks = useMemo(() => (replay?.players ?? []).filter((track) => track.points.length > 0), [replay]);
    const nameOf = useMemo(() =>
    {
        const now = new Map(players.map((player) => [player.player_id, playerName(player)]));
        const then = new Map((replay?.players ?? []).map((track) => [track.player_id, track.name]));
        return (playerId) => now.get(playerId) ?? then.get(playerId) ?? null;
    }, [players, replay]);
    const events = useMemo(() => replayEvents(game, replay, nameOf), [game, replay, nameOf]);

    // ---- Where the replay is, and whether it is running ----
    const [at, setAt] = useState(0);
    const atRef = useRef(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(() => replaySpeed(length));
    const speedRef = useRef(speed);
    speedRef.current = speed;

    function moveTo(next)
    {
        atRef.current = next;
        setAt(next);
    }

    // It starts by itself once there is something to show
    const started = useRef(false);
    useEffect(() =>
    {
        if (started.current || !tracks.length || length <= 0) return;
        started.current = true;
        if (!getReduceMotion()) setPlaying(true);
    }, [tracks, length]);

    useEffect(() =>
    {
        if (!playing) return undefined;
        let frame = 0;
        let last = performance.now();
        const step = (now) =>
        {
            // (a tab that was hidden mustn't leap ahead)
            const passed = Math.min(now - last, 250);
            last = now;
            const next = Math.min(length, atRef.current + passed * speedRef.current);
            moveTo(next);
            if (next >= length) setPlaying(false);
            else frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
        return () => cancelAnimationFrame(frame);
    }, [playing, length]);

    function togglePlaying()
    {
        // From the end, play starts over
        if (!playing && atRef.current >= length) moveTo(0);
        setPlaying(!playing);
    }

    // The arrow keys on the slider: a fiftieth of the game at a time. (The
    // slider itself has no steps, so that it reaches the very end of any game)
    function onSliderKey(event)
    {
        const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (!way) return;
        event.preventDefault();
        moveTo(Math.min(length, Math.max(0, atRef.current + (way * length) / 50)));
    }

    function nextSpeed()
    {
        setSpeed(REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(speed) + 1) % REPLAY_SPEEDS.length]);
    }

    // ---- The map ----
    const containerRef = useRef(null);
    const mapRef = useRef(null);
    const layersRef = useRef(null);
    const pendingViewRef = useRef(null);
    const pinsRef = useRef(new Map());   // player_id → { marker, seeker, jamming }
    const trailsRef = useRef(new Map()); // "player_id:stretch" → polyline
    const spotsRef = useRef(new Map());  // player_id → the mark where they were found
    const trailsDrawnRef = useRef(-Infinity);

    useEffect(() =>
    {
        const container = containerRef.current;
        const map = createMap(container);
        layersRef.current = {
            area: L.layerGroup().addTo(map),
            trails: L.layerGroup().addTo(map),
            spots: L.layerGroup().addTo(map),
            pins: L.layerGroup().addTo(map)
        };
        const stopWatching = watchSize(map, container, pendingViewRef);
        mapRef.current = map;
        const pins = pinsRef.current;
        const trails = trailsRef.current;
        const spots = spotsRef.current;
        return () =>
        {
            stopWatching();
            map.remove();
            mapRef.current = null;
            pins.clear();
            trails.clear();
            spots.clear();
        };
    }, []);

    useEffect(() =>
    {
        const layer = layersRef.current?.area;
        if (!layer) return;
        layer.clearLayers();
        drawPlayArea(layer, playArea);
    }, [playArea]);

    // Frame everywhere anyone went, and the play area, once
    useEffect(() =>
    {
        const map = mapRef.current;
        if (!map) return;
        const everywhere = [
            ...tracks.flatMap((track) => track.points.map(([, latitude, longitude]) => [latitude, longitude])),
            ...(playArea ?? []).map(toLatLng)
        ];
        if (everywhere.length) showView(map, containerRef.current, pendingViewRef, { bounds: L.latLngBounds(everywhere), padding: [36, 36] });
    }, [tracks, playArea]);

    // Everyone where they were at this moment
    useEffect(() =>
    {
        const layers = layersRef.current;
        if (!layers) return;
        const pins = pinsRef.current;

        for (const track of tracks)
        {
            const where = positionAt(track.points, at);
            let pin = pins.get(track.player_id);
            if (!where)
            {
                // Before their first fix: nobody knew where they were
                pin?.marker.remove();
                pins.delete(track.player_id);
                continue;
            }
            if (!pin)
            {
                const name = nameOf(track.player_id) ?? `Player ${track.player_id}`;
                const marker = L.marker(toLatLng(where), {
                    icon: pinIcon(name, track.player_id === selfId ? 'You' : name),
                    keyboard: false, interactive: false,
                    zIndexOffset: track.player_id === selfId ? 1000 : 0
                }).addTo(layers.pins);
                marker.getElement()?.setAttribute('data-testid', 'replay-pin');
                marker.getElement()?.setAttribute('data-player', String(track.player_id));
                pin = { marker, seeker: null, jamming: null };
                pins.set(track.player_id, pin);
            }
            pin.marker.setLatLng(toLatLng(where));
            const seeker = seekingAt(track.sides, at);
            const jamming = !seeker && jammingAt(track.jams, at);
            if (pin.seeker !== seeker || pin.jamming !== jamming)
            {
                const element = pin.marker.getElement();
                element?.classList.toggle('replay-pin--seeker', seeker);
                element?.classList.toggle('replay-pin--hider', !seeker);
                element?.classList.toggle('replay-pin--jamming', jamming);
                element?.setAttribute('data-side', seeker ? 'seeker' : 'hider');
                pin.seeker = seeker;
                pin.jamming = jamming;
            }
        }

        // Where each hider was caught, marked from the moment they were
        const spots = spotsRef.current;
        for (const event of events)
        {
            if (event.kind !== 'found') continue;
            const track = tracks.find((one) => one.player_id === event.player_id);
            const where = track && positionAt(track.points, event.at);
            const shown = spots.get(event.player_id);
            if (where && at >= event.at && !shown)
            {
                spots.set(event.player_id, L.circleMarker(toLatLng(where), {
                    radius: 9, weight: 2, color: SEEKER_COLOUR, fill: false, dashArray: '3 4', interactive: false, className: 'replay-found-spot'
                }).addTo(layers.spots));
            }
            else if (shown && at < event.at)
            {
                shown.remove();
                spots.delete(event.player_id);
            }
        }

        // The way each came. Redrawn less often while it plays: these are the
        // long lines, and nobody misses a tenth of a second of them
        const now = performance.now();
        if (playing && at < length && now - trailsDrawnRef.current < TRAIL_EVERY_MS) return;
        trailsDrawnRef.current = now;
        const trails = trailsRef.current;
        const drawn = new Set();
        for (const track of tracks)
        {
            trailsUntil(track, at).forEach(({ seeker, path }, stretch) =>
            {
                const key = `${track.player_id}:${stretch}`;
                drawn.add(key);
                let line = trails.get(key);
                if (!line)
                {
                    line = L.polyline(path, {
                        color: seeker ? SEEKER_COLOUR : HIDER_COLOUR, weight: 3, opacity: 0.8, interactive: false,
                        className: `replay-trail replay-trail--${seeker ? 'seeker' : 'hider'}`
                    }).addTo(layers.trails);
                    trails.set(key, line);
                }
                else
                {
                    line.setLatLngs(path);
                }
            });
        }
        for (const [key, line] of trails)
        {
            if (drawn.has(key)) continue;
            line.remove();
            trails.delete(key);
        }
    }, [at, tracks, events, nameOf, selfId, playing, length]);

    // ---- What is said about this moment ----
    const latest = events.filter((event) => event.at <= at).pop() ?? events[0];
    const said = {
        start: release > 0 ? 'Head start' : 'The seekers set off',
        release: 'The seekers set off',
        found: `${latest.name ?? 'A hider'} was found`,
        jam: `${latest.name ?? 'A hider'} jammed`,
        end: RESULT_TEXT[game?.result?.reason] ?? 'The game ended.'
    }[latest.kind];
    // (everyone who played, with a position or not)
    const playingNow = (replay?.players ?? []).filter((track) => track.sides[0][0] <= at);
    const hiding = playingNow.filter((track) => !seekingAt(track.sides, at)).length;
    const seeking = playingNow.length - hiding;

    const clock = replayClock(at, release);
    const marks = events.filter((event) => event.kind === 'found' || event.kind === 'release');

    return (
        <div className="replay-screen" data-testid="replay">
            <div className="track-bar">
                {!newDesign && (
                    <IonButton data-testid="replay-back" fill="clear" size="small" className="compass-back-btn" onClick={onBack}>
                        <IonIcon slot="start" icon={chevronBackOutline} />
                        Results
                    </IonButton>
                )}
                <p className="replay-legend" data-testid="replay-legend">
                    <span className="replay-key replay-key--hider">Hiders</span>
                    <span className="replay-key replay-key--seeker">Seekers</span>
                </p>
            </div>

            <div className="replay-map-wrap">
                <div ref={containerRef} className="play-area-map replay-map" data-testid="replay-map" />
                {!replay && !problem && (
                    <div className="replay-waiting" data-testid="replay-loading">
                        <IonSpinner name="crescent" />
                    </div>
                )}
                {problem && !replay && (
                    <div className="replay-waiting" data-testid="replay-problem">
                        <p>{problem}</p>
                        <IonButton size="small" fill="outline" onClick={() => { setProblem(''); setAttempt(attempt + 1); }}>Try again</IonButton>
                    </div>
                )}
                {replay && tracks.length === 0 && (
                    <div className="replay-waiting" data-testid="replay-empty">
                        <p>No locations recorded. Replay unavailable.</p>
                    </div>
                )}
            </div>

            <p className="replay-caption">
                <span className="replay-event" data-testid="replay-event">{said}</span>
                <span className="replay-count" data-testid="replay-count">{hiding} hiding · {seeking} seeking</span>
            </p>

            <div className="replay-slider">
                <input
                    type="range"
                    data-testid="replay-slider"
                    min={0}
                    max={Math.max(1, length)}
                    step="any"
                    value={at}
                    disabled={!tracks.length}
                    onChange={(event) => moveTo(Number(event.target.value))}
                    onKeyDown={onSliderKey}
                    style={{ '--done': `${length ? (at / length) * 100 : 0}%` }}
                    aria-label="Replay position"
                    aria-valuetext={`${clock} of ${formatClock(length - release)}`}
                />
                {/* When the seekers set off, and each time a hider was found */}
                <div className="replay-marks" aria-hidden="true">
                    {marks.map((event, index) => (
                        <span
                            key={index}
                            className={`replay-mark replay-mark--${event.kind}`}
                            data-testid="replay-mark"
                            style={{ left: `${length ? (event.at / length) * 100 : 0}%` }}
                        />
                    ))}
                </div>
            </div>

            <div className="replay-controls">
                {/* (at the thumb in the new design, like every way back) */}
                {newDesign && (
                    <button type="button" className="nd-context-btn" data-testid="replay-back" onClick={onBack}>
                        <IonIcon icon={chevronBackOutline} aria-hidden="true" />
                        <span className="nd-word">Results</span>
                    </button>
                )}
                <button
                    type="button"
                    className="replay-play"
                    data-testid="replay-play"
                    onClick={togglePlaying}
                    disabled={!tracks.length}
                    aria-label={playing ? 'Pause replay' : 'Play replay'}
                    aria-pressed={playing}
                >
                    <IonIcon icon={playing ? pause : play} aria-hidden="true" />
                </button>
                <span className="replay-clock">
                    <span data-testid="replay-clock">{clock}</span>
                    <span className="replay-clock-of"> / {formatClock(length - release)}</span>
                </span>
                <button
                    type="button"
                    className="replay-speed"
                    data-testid="replay-speed"
                    onClick={nextSpeed}
                    disabled={!tracks.length}
                    aria-label={`Change speed, currently ${speed}×`}
                >
                    {speed}×
                </button>
            </div>
        </div>
    );
}

export default Replay;
