import { useState } from 'react';
import { IonItem, IonLabel, IonCard, IonCardHeader, IonCardTitle, IonCardContent, IonButton, IonIcon, IonToast, IonAlert, IonPopover } from '@ionic/react';
import { qrCodeOutline, scanOutline, playCircleOutline, warningOutline, flash, flashOutline, chevronDown } from 'ionicons/icons';
import useNow from '../hooks/useNow';
import { formatDistance } from '../utils/geo';
import {
    formatClock, formatDuration, describeSettings, playAreaStatus, gameClock, foundStatus, jamView, jamSettings, formatSeekers,
    FOUND_RANGE_DEFAULT_M, SEEKER_INFO_DEFAULT, JAM_DEFAULTS, HIDER_BLUR_DEFAULT_M, RESULT_TEXT
} from '../utils/game';
import { playerName } from '../utils/players';

/** One fixed-height row summarising the rules; opens the settings sheet. `icon` stands in for its title (the new design) */
export function SettingsRow({ settings, isHost, onOpen, icon = null })
{
    const { seekers, playArea, timeLimit, headStart, foundRange, seekerInfo, jamming, hiderBlur } = describeSettings(settings);
    // The found range, seeker info, jamming and hider positions only show when the host changed them, to keep the line short
    const customBlur = (settings?.hider_blur_m ?? HIDER_BLUR_DEFAULT_M) !== HIDER_BLUR_DEFAULT_M;
    const customRange = (settings?.found_range_m ?? FOUND_RANGE_DEFAULT_M) !== FOUND_RANGE_DEFAULT_M;
    const customInfo = (settings?.seeker_info ?? SEEKER_INFO_DEFAULT) !== SEEKER_INFO_DEFAULT;
    const jam = jamSettings(settings);
    const customJam = ['enabled', 'duration_s', 'charge_s'].some((key) => jam[key] !== JAM_DEFAULTS[key]);
    return (
        <IonItem
            button
            detail
            className="name-card settings-row"
            data-testid="settings-row"
            aria-label={isHost ? 'Edit game settings' : 'View game settings'}
            onClick={onOpen}
        >
            {icon && <IonIcon className="settings-row-icon" icon={icon} aria-hidden="true" />}
            <IonLabel>
                {!icon && <h2>Game settings</h2>}
                <p className="player-freshness" data-testid="settings-summary">
                    {[seekers, playArea, timeLimit, headStart !== 'None' && `${headStart} head start`, customRange && `tag range ${foundRange}`, customInfo && seekerInfo,
                        customBlur && hiderBlur, customJam && jamming]
                        .filter(Boolean).join(' · ')}
                </p>
            </IonLabel>
        </IonItem>
    );
}

/**
 * In-game status: the clock (head start, time left, or time played) and where
 * this player stands against the play area. Fixed height.
 */
export function GameStatusCard({ game, settings, isSeeker, location, clockOffset, onOpenMap })
{
    const now = useNow(500);
    const clock = gameClock(game, now + clockOffset);
    const area = playAreaStatus(settings?.geofence, location);

    let label = 'Time played';
    let value = formatClock(clock?.elapsedMs ?? 0);
    if (clock?.kind === 'head_start')
    {
        label = isSeeker ? 'Head start' : 'Head start · hide';
        value = formatClock(clock.remainingMs);
    }
    else if (clock?.kind === 'limit')
    {
        label = 'Time left';
        value = formatClock(clock.remainingMs);
    }

    return (
        <IonItem
            lines="none"
            button={!!onOpenMap}
            detail={false}
            className="name-card status-card"
            data-testid="game-status"
            onClick={onOpenMap}
            aria-label={onOpenMap ? 'View play area map' : undefined}
        >
            <div className="status-row">
                <div className="status-clock">
                    <span className="status-label">{label}</span>
                    <span className="status-value" data-testid="game-clock">{value}</span>
                </div>
                <div className="status-side">
                    <span className={isSeeker ? "status-role status-role--seeker" : "status-role"} data-testid="game-role">{isSeeker ? 'Seeker' : 'Hider'}</span>
                    {!settings?.geofence ? (
                        <span className="status-area">No boundary</span>
                    ) : !area ? (
                        <span className="status-area">Locating you…</span>
                    ) : area.outside ? (
                        <span className="status-area status-area--out" data-testid="out-of-bounds">
                            <IonIcon icon={warningOutline} aria-hidden="true" />
                            Outside · {formatDistance(area.distanceToEdge)} back, head {area.directionBack}
                        </span>
                    ) : (
                        <span className="status-area">In play area · {formatDistance(area.distanceToEdge)} to edge</span>
                    )}
                </div>
            </div>
        </IonItem>
    );
}

/**
 * The hider's jammer: how charged it is, and the button that sets it off.
 * While it runs, the seekers keep the position this hider had when it
 * started. Nothing is drawn when the host has turned jamming off. Fixed height.
 */
export function JamCard({ jam, clockOffset, startJam })
{
    const now = useNow(500);
    const view = jamView(jam, now + clockOffset);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState('');
    if (!view) return null;

    const status = {
        charging: `Ready in ${formatClock(view.remainingMs)}`,
        // (short enough for one line on a narrow phone)
        ready: `Ready · hides you for ${formatDuration(jam.duration_s)}`,
        active: `Hidden from seekers · ${formatClock(view.remainingMs)} left`
    }[view.state];

    async function run()
    {
        setIsBusy(true);
        try {
            await startJam();
        } catch (err) {
            setError(err.status === 'network_error'
                ? "Can’t reach the server. Check your connection."
                : err.message || 'That didn’t work. Try again.');
        } finally {
            setIsBusy(false);
        }
    }

    return (
        <IonItem lines="none" className={`name-card jam-card jam-card--${view.state}`} data-testid="jam-card" data-state={view.state}>
            <div className="jam-row">
                <div className="jam-text">
                    <span className="jam-title">Jammer</span>
                    <span className="jam-status" data-testid="jam-status">{status}</span>
                    {/* Fills as it charges, empties as a jam runs out */}
                    <span className="jam-bar" aria-hidden="true">
                        <span className="proximity-bar-fill" style={{ transform: `scaleX(${view.progress})` }} />
                    </span>
                </div>
                <IonButton
                    size="small"
                    className="jam-btn"
                    data-testid="jam-btn"
                    disabled={view.state !== 'ready' || isBusy}
                    onClick={run}
                >
                    {view.state === 'active' ? 'Jamming' : 'Jam'}
                </IonButton>
            </div>
            <IonToast isOpen={!!error} message={error} duration={4000} onDidDismiss={() => setError('')} />
        </IonItem>
    );
}

/**
 * The Abilities button on the game screen, under the clock, and the menu it
 * opens: what this player's side can do during a game. For a hider that is
 * the jammer; seekers have none yet, and get no button (nor does a hider in
 * a lobby with jamming off). The button says how the jammer stands without
 * being opened. The menu stays open after Jam is pressed, so the hider sees
 * it take. It opens below its button, or above with `side="top"`.
 */
export function AbilitiesMenu({ jam, clockOffset, startJam, side = 'bottom' })
{
    const now = useNow(500);
    const view = jamView(jam, now + clockOffset);
    // The tap that opened the menu, which is also where it's shown
    const [tap, setTap] = useState(null);
    if (!view) return null;

    const [standing, left] = {
        charging: ['Jammer charging', formatClock(view.remainingMs)],
        ready: ['Jammer ready'],
        active: ['Jamming', `${formatClock(view.remainingMs)} left`]
    }[view.state];
    return (
        <>
            {/* (the menu first: the button must be the last thing here, for the
                space the page leaves under this part of the screen. It is placed
                by its button, whichever part of the button was tapped) */}
            <IonPopover
                isOpen={!!tap}
                event={tap}
                onDidDismiss={() => setTap(null)}
                arrow={false}
                side={side}
                alignment="center"
                // As wide as its button, unless (the new design) that's a small one
                size={side === 'top' ? 'auto' : 'cover'}
                className="lobby-menu abilities-menu"
                data-testid="abilities-menu"
            >
                <div className="abilities">
                    <h2 className="abilities-title">Hider abilities</h2>
                    <JamCard jam={jam} clockOffset={clockOffset} startJam={startJam} />
                </div>
            </IonPopover>
            <button
                type="button"
                className={`abilities-btn abilities-btn--${view.state}`}
                data-testid="abilities-btn"
                data-state={view.state}
                onClick={(event) => setTap(new CustomEvent('abilities', { detail: { ionShadowTarget: event.currentTarget } }))}
                aria-haspopup="dialog"
                aria-expanded={!!tap}
            >
                <IonIcon icon={view.state === 'charging' ? flashOutline : flash} aria-hidden="true" />
                <span className="abilities-btn-title">Abilities</span>
                <span className="abilities-btn-status" data-testid="abilities-status">
                    {/* ("Jammer" can go where there's no room: the bolt says that) */}
                    {standing.startsWith('Jammer ') && <span className="abilities-btn-what">Jammer </span>}
                    <span className="abilities-btn-standing">{standing.replace('Jammer ', '')}</span>{left && <><span className="abilities-btn-dot"> · </span><span className="abilities-btn-left">{left}</span></>}
                </span>
                <IonIcon className="abilities-btn-more" icon={chevronDown} aria-hidden="true" />
            </button>
        </>
    );
}

export function GameOverCard({ game, players = [] })
{
    const played = game?.ended_at && game?.head_start_ends_at ? Math.max(0, game.ended_at - game.head_start_ends_at) : 0;
    const found = game?.found ?? [];
    // Their name now, while they're in the lobby. Someone who has left keeps
    // their place and their time, under the name they left with (which the
    // server puts on the find: this phone can no longer look it up)
    const nameOf = (one) => playerName(players.find((p) => p.player_id === one.player_id) ?? one);
    return (
        <IonCard className="game-over-card" data-testid="game-over">
            <IonCardHeader>
                <IonCardTitle>Game over</IonCardTitle>
            </IonCardHeader>
            <IonCardContent>
                <p className="game-over-result" data-testid="game-over-result">{RESULT_TEXT[game?.result?.reason] ?? 'The game has ended.'}</p>
                <p className="player-freshness">Played {formatClock(played)}</p>
                {found.length > 0 && (
                    <>
                        <h3 className="found-list-title">Found</h3>
                        <ol className="found-list" data-testid="found-list">
                            {found.map((one) => (
                                <li key={one.player_id}>
                                    <span className="found-list-name">{nameOf(one)}</span>
                                    {/* When, on the game clock (from the seekers' release) */}
                                    <span className="found-list-time">{formatClock(Math.max(0, one.at - game.head_start_ends_at))}</span>
                                </li>
                            ))}
                        </ol>
                    </>
                )}
            </IonCardContent>
        </IonCard>
    );
}

/** Under the results: opens the replay of the game (Replay.jsx) */
export function ReplayRow({ onOpen })
{
    return (
        <IonItem button detail className="name-card settings-row replay-row" data-testid="replay-row" onClick={onOpen}>
            <IonIcon slot="start" icon={playCircleOutline} aria-hidden="true" />
            <IonLabel><h2>Match replay</h2></IonLabel>
        </IonItem>
    );
}

/** The hint under a footer's button. The new design puts it inside the button, and makes room for a long one */
const hintClass = (text) => `phase-footer-hint${text.length > 30 ? ' phase-footer-hint--long' : ''}`;

/**
 * The seeker's footer during the game: shows the code that the hider they
 * caught has to scan (Tagging.jsx).
 */
export function TagFooter({ game, clockOffset, onShowCode })
{
    const now = useNow(1000);
    const waiting = !!game && now + clockOffset < game.head_start_ends_at;
    return (
        <div className="phase-footer tag-footer" data-testid="tag-footer">
            <IonButton expand="block" data-testid="tag-btn" disabled={waiting} onClick={onShowCode}>
                <IonIcon slot="start" icon={qrCodeOutline} aria-hidden="true" />
                Tag a hider
            </IonButton>
            <p className="phase-footer-hint" data-testid="tag-hint">
                {waiting ? 'Unlocks after the head start' : 'Show your QR code to the hider'}
            </p>
        </div>
    );
}

/**
 * The hider's footer during the game: "Scan seeker’s code", unlocked while a
 * seeker is within the lobby's found range. Opens the camera for the
 * seeker's code (Tagging.jsx); with it the server checks the distance again
 * and moves the hider to the seekers.
 */
export function FoundFooter({ onMap, game, settings, location, seekerInfo, clockOffset, isBusy, onScan })
{
    const now = useNow(1000);
    const status = foundStatus({ game, settings, location, seekerInfo, serverNow: now + clockOffset });

    const range = formatDistance(status.range);
    const hint = {
        head_start: 'Unlocks after the head start',
        no_fix: 'Locating you…',
        no_seeker: `Unlocks when a seeker is within ${range}`,
        out_of_range: onMap ? `Seeker ${formatDistance(status.distance)} away · range ${range}` : `Unlocks within ${range}`,
        in_range: onMap ? `A seeker is ${formatDistance(status.distance)} away` : 'Scan when you’re caught',
        unknown: `Scan within ${range} of a seeker`
    }[status.state];

    return (
        <div className="phase-footer" data-testid="found-footer">
            <IonButton
                expand="block"
                data-testid="found-btn"
                disabled={!['in_range', 'unknown'].includes(status.state) || isBusy}
                onClick={onScan}
            >
                <IonIcon slot="start" icon={scanOutline} aria-hidden="true" />
                {isBusy ? 'Sending…' : 'Scan seeker’s code'}
            </IonButton>
            <p className={hintClass(hint)} data-testid="found-hint">{hint}</p>
        </div>
    );
}

/**
 * The bar under the lobby and the game-over screen: the host's next action,
 * or what everyone else is waiting for. Always the same height.
 */
export function PhaseFooter({ phase, isHost, hostName, canStart, seekerCount = 1, playersNeeded = 2, hostActions })
{
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState('');

    async function run(action)
    {
        setIsBusy(true);
        try {
            await action();
        } catch (err) {
            setError(err.status === 'network_error'
                ? "Can’t reach the server. Check your connection."
                : err.message || 'That didn’t work. Try again.');
        } finally {
            setIsBusy(false);
        }
    }

    const waitingFor = hostName ? `Waiting for ${hostName}` : 'Waiting for the host';
    // Nobody picks a side: the seekers are drawn when the game starts
    const picked = `${formatSeekers(seekerCount)} will be picked at random`;
    const tooFew = seekerCount === 1
        ? 'Needs at least 2 players'
        : `Needs at least ${playersNeeded} players for ${formatSeekers(seekerCount)}`;

    return (
        <div className="phase-footer lobby-actions" data-testid="phase-footer">
            {isHost && phase === 'lobby' && (
                <>
                    <IonButton expand="block" data-testid="start-game" disabled={!canStart || isBusy} onClick={() => run(hostActions.startGame)}>
                        {isBusy ? 'Starting…' : 'Start game'}
                    </IonButton>
                    <p className={hintClass(canStart ? picked : tooFew)} data-testid="start-hint">{canStart ? picked : tooFew}</p>
                </>
            )}
            {isHost && phase === 'ended' && (
                <>
                    <IonButton expand="block" data-testid="reset-game" disabled={isBusy} onClick={() => run(hostActions.resetGame)}>
                        Back to lobby
                    </IonButton>
                </>
            )}
            {!isHost && (
                <>
                    <p className="phase-footer-waiting" data-testid="waiting-for-host">
                        {phase === 'lobby' ? `${waitingFor} to start` : `${waitingFor} to reopen the lobby`}
                    </p>
                    {phase === 'lobby' && <p className="phase-footer-hint" data-testid="start-hint">{picked}</p>}
                </>
            )}
            <IonToast isOpen={!!error} message={error} duration={4000} onDidDismiss={() => setError('')} />
        </div>
    );
}
