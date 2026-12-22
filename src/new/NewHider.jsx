import { IonLabel, IonSegment, IonSegmentButton } from '@ionic/react';
import TrackMap from '../components/TrackMap';
import { AbilitiesMenu } from '../components/GamePanels';
import useHiderInfo from '../hooks/useHiderInfo';
import Figure from './Figure';
import { morph } from './motion';

/**
 * How much of the ring a seeker this far off fills: little while they're a
 * long way off, half at 100 m, nearly all beside you. (Drawn evenly over a
 * kilometre, a seeker who was no threat already filled most of it)
 */
const closeness = (distance) => (distance == null ? 0 : 1 / (1 + distance / 100));

/**
 * The hider's screen: a ring that closes as the nearest seeker does, with
 * the distance in it (or whatever the host lets hiders know), or the map of
 * the hiders' own side. Under it the jammer and the switch between the two.
 */
function NewHider({ mode, chooseMode, seekerInfo, seenWithin = null, jammedUntil = null, clockOffset = 0, self = null, players = [],
    currentLocation = null, playArea = null, avatars = {}, jam = null, startJam })
{
    const { now, view, jamLeft, seen } = useHiderInfo({ seekerInfo, seenWithin, jammedUntil, clockOffset });
    const fellows = players.filter((player) => !player.is_seeker);
    const filled = view.mode === 'distance' ? closeness(view.distance) : view.danger ? 1 : 0;

    return (
        <div className={`nd-track nd-track--${mode === 'map' ? 'map' : 'compass'}`} data-testid="hider-screen" data-mode={mode}>
            <div className="nd-view">
                {mode === 'map' ? (
                    <>
                        <TrackMap you={currentLocation} youAre="hider" self={self} hiders={fellows} avatars={avatars} playArea={playArea} now={now} resumeCompass />
                        <p className={`nd-hint${view.danger ? ' nd-hint--danger' : ''}`} data-testid="hider-map-note">
                            {/* The map doesn't show the seekers, so this says how near they are, if the host lets it */}
                            {view.distance != null
                                ? `Nearest seeker ${view.figure} · not on the map`
                                : view.danger ? `${view.status} · ${view.caption.toLowerCase()}`
                                : `${fellows.length === 0 ? 'You’re the only hider' : `You and ${fellows.length} other ${fellows.length === 1 ? 'hider' : 'hiders'}`} · seekers aren’t shown`}
                        </p>
                    </>
                ) : (
                    <>
                        <div className="nd-dial-room">
                            <div className={`nd-dial nd-dial--hider${view.danger ? ' nd-dial--danger' : ''}`} data-testid="seeker-info" data-mode={view.mode}>
                                <svg viewBox="0 0 200 200" aria-hidden="true">
                                    <circle className="nd-near-fill" cx="100" cy="100" r="85" />
                                    <circle className="nd-near-track" cx="100" cy="100" r="92" />
                                    {/* From the top, both ways round */}
                                    <circle className="nd-near" cx="100" cy="100" r="92" pathLength="100"
                                        style={{ strokeDasharray: `${filled * 100} ${100 - filled * 100}`, strokeDashoffset: filled * 50, opacity: filled ? 1 : 0 }} />
                                </svg>
                                <div className="nd-dial-middle">
                                    <p className="nd-dial-label">{view.label}</p>
                                    {view.figure !== undefined
                                        ? <p className="nd-figure" data-testid="seeker-info-value"><Figure text={view.figure} /></p>
                                        : <p className="nd-dial-words" data-testid="seeker-info-value">{view.status}</p>}
                                    {view.caption && <p className="nd-dial-note" data-testid="seeker-info-caption">{view.caption}</p>}
                                </div>
                            </div>
                        </div>
                        <p className={`nd-hint${jamLeft > 0 ? ' nd-hint--hidden' : ''}`}>
                            {seen && <span data-testid="hider-seen" data-jamming={jamLeft > 0}>{seen}</span>}
                        </p>
                    </>
                )}
            </div>
            <div className="nd-context">
                {jam?.enabled && <AbilitiesMenu jam={jam} clockOffset={clockOffset} startJam={startJam} side="top" />}
                <IonSegment
                    className={`role-segment track-mode--${mode === 'map' ? 'map' : 'compass'}`}
                    value={mode}
                    onIonChange={(e) => { const next = e.detail.value; morph(() => chooseMode(next)); }}
                    aria-label="Show"
                >
                    <IonSegmentButton value="info" data-testid="hider-info-btn"><IonLabel>Seekers</IonLabel></IonSegmentButton>
                    <IonSegmentButton value="map" data-testid="hider-map-btn"><IonLabel>Map</IonLabel></IonSegmentButton>
                </IonSegment>
            </div>
        </div>
    );
}

export default NewHider;
