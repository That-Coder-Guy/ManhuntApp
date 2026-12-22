import { IonButton, IonIcon, IonSegment, IonSegmentButton, IonLabel } from '@ionic/react';
import { chevronBackOutline } from 'ionicons/icons';
import CompassArrow from './CompassArrow';
import TrackMap from './TrackMap';
import TargetReadout from './TargetReadout';
import useTracking from '../hooks/useTracking';
import { calculateBearing } from '../utils/geo';
import { bearingToCardinal } from '../utils/orientation';
import { PlayerListCard, PlayerRow } from './PlayerList';
import { playerName } from '../utils/players';

const TEST_IDS = {
    card: 'targets-card', title: 'targets-title', list: 'targets-list', empty: 'no-targets',
    row: 'target-card', name: 'target-name', distance: 'target-distance'
};

function SeekerView({ players, avatars = {}, currentLocation, playArea = null })
{
    const { now, everyHider, hiders, seekers, distanceTo, selected, setSelectedId, mode, chooseMode } = useTracking(players, currentLocation);

    if (selected)
    {
        const bearing = calculateBearing(currentLocation.latitude, currentLocation.longitude, selected.latitude, selected.longitude);
        return (
            <div className={`compass-screen track-screen track-screen--${mode}`} data-testid="compass-screen" data-mode={mode}>
                <div className="track-bar">
                    <IonButton
                        data-testid="compass-back"
                        fill="clear"
                        size="small"
                        className="compass-back-btn"
                        onClick={() => setSelectedId(null)}
                    >
                        <IonIcon slot="start" icon={chevronBackOutline} />
                        Hiders
                    </IonButton>
                    <IonSegment
                        className={`role-segment track-mode track-mode--${mode}`}
                        value={mode}
                        onIonChange={(e) => chooseMode(e.detail.value)}
                        aria-label="Track with"
                    >
                        <IonSegmentButton value="compass" data-testid="track-compass">
                            <IonLabel>Compass</IonLabel>
                        </IonSegmentButton>
                        <IonSegmentButton value="map" data-testid="track-map-btn">
                            <IonLabel>Map</IonLabel>
                        </IonSegmentButton>
                    </IonSegment>
                </div>
                {mode === 'compass' ? (
                    <CompassArrow
                        target={selected}
                        targetName={playerName(selected)}
                        currentLocation={currentLocation}
                        distance={distanceTo(selected)}
                        onClick={() => setSelectedId(null)}
                    />
                ) : (
                    <>
                        <TrackMap
                            you={currentLocation}
                            target={selected}
                            hiders={hiders}
                            seekers={seekers}
                            playArea={playArea}
                            onSelect={setSelectedId}
                            now={now}
                        />
                        {/* North is up unless the map is turned with the phone, so the direction in words helps */}
                        <TargetReadout
                            target={selected}
                            name={playerName(selected)}
                            distance={distanceTo(selected)}
                            direction={bearing === null ? null : bearingToCardinal(bearing)}
                        />
                    </>
                )}
            </div>
        );
    }

    return (
        <PlayerListCard
            title="Hiders"
            count={hiders.length}
            emptyText={everyHider.length ? 'No hiders to track right now' : 'No hiders yet'}
            testIds={TEST_IDS}
        >
            {hiders.map((hider) => (
                <PlayerRow
                    key={hider.player_id}
                    player={hider}
                    avatar={avatars[hider.player_id]}
                    distance={distanceTo(hider)}
                    now={now}
                    onClick={() => setSelectedId(hider.player_id)}
                    testIds={TEST_IDS}
                />
            ))}
        </PlayerListCard>
    );
}

export default SeekerView;
