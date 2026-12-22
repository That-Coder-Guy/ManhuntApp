import { IonCard, IonCardContent, IonSegment, IonSegmentButton, IonLabel } from '@ionic/react';
import TrackMap from './TrackMap';
import useHiderInfo from '../hooks/useHiderInfo';

/**
 * The hider's screen during a game, in two modes:
 *   Seekers — what the host lets hiders know about the seekers
 *   Map     — where this hider and their fellow hiders are, and the play
 *             area. Hiders see each other as the seekers see them (an area,
 *             and nothing while jamming), so that one who is caught
 *             joins the seekers knowing no more than they do. No seeker is
 *             on it
 */
function HiderView({ mode, chooseMode, seekerInfo, seenWithin = null, jammedUntil = null, clockOffset = 0, self = null, players = [], currentLocation = null, playArea = null })
{
    const { now, view, jamLeft, seen } = useHiderInfo({ seekerInfo, seenWithin, jammedUntil, clockOffset });
    const fellows = players.filter((player) => !player.is_seeker);

    return (
        <div className={`hider-screen track-screen track-screen--${mode === 'map' ? 'map' : 'compass'}`} data-testid="hider-screen" data-mode={mode}>
            <IonSegment
                className={`role-segment hider-mode track-mode--${mode === 'map' ? 'map' : 'compass'}`}
                value={mode}
                onIonChange={(e) => chooseMode(e.detail.value)}
                aria-label="Show"
            >
                <IonSegmentButton value="info" data-testid="hider-info-btn">
                    <IonLabel>Seekers</IonLabel>
                </IonSegmentButton>
                <IonSegmentButton value="map" data-testid="hider-map-btn">
                    <IonLabel>Map</IonLabel>
                </IonSegmentButton>
            </IonSegment>
            {mode === 'map' ? (
                <>
                    <TrackMap
                        you={currentLocation}
                        youAre="hider"
                        self={self}
                        hiders={fellows}
                        playArea={playArea}
                        now={now}
                    />
                    <p className="hider-map-note" data-testid="hider-map-note">
                        {fellows.length === 0 ? 'You’re the only hider' : `You and ${fellows.length} other ${fellows.length === 1 ? 'hider' : 'hiders'}`}
                        {' · seekers aren’t shown'}
                    </p>
                </>
            ) : (
        <IonCard className="targets-card seeker-info-card" data-testid="seeker-info" data-mode={view.mode}>
            <IonCardContent className="seeker-info-content">
                <div className="seeker-info-label">{view.label}</div>
                {view.figure !== undefined ? (
                    <div className={`seeker-info-figure${view.danger ? ' seeker-info--danger' : ''}`} data-testid="seeker-info-value">{view.figure}</div>
                ) : (
                    <div className={`seeker-info-status${view.danger ? ' seeker-info--danger' : ''}`} data-testid="seeker-info-value">{view.status}</div>
                )}
                {view.caption && <p className="seeker-info-caption" data-testid="seeker-info-caption">{view.caption}</p>}
                {view.mode === 'distance' && (
                    <span className={`seeker-info-bar${view.danger ? ' seeker-info--danger' : ''}`} aria-hidden="true">
                        <span className="proximity-bar-fill" style={{ transform: `scaleX(${view.proximity})` }} />
                    </span>
                )}
                {seen && (
                    <p className={`hider-seen${jamLeft > 0 ? ' hider-seen--jamming' : ''}`} data-testid="hider-seen" data-jamming={jamLeft > 0}>{seen}</p>
                )}
            </IonCardContent>
        </IonCard>
            )}
        </div>
    );
}

export default HiderView;
