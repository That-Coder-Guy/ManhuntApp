import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { IonIcon, IonLabel, IonSegment, IonSegmentButton } from '@ionic/react';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import Avatar from '../components/Avatar';
import TargetReadout from '../components/TargetReadout';
import TrackMap from '../components/TrackMap';
import useCompassHeading from '../hooks/useCompassHeading';
import useTracking from '../hooks/useTracking';
import { calculateBearing, formatDistance, formatHiderDistance } from '../utils/geo';
import { bearingToCardinal } from '../utils/orientation';
import { playerFreshness, playerName } from '../utils/players';
import Figure from './Figure';
import SeekerDial from './SeekerDial';
import { morph, useGlide } from './motion';
import { nearestFirst } from './order';

/** One hider: who, how sure and how fresh, which way, and how far in figures as large as the list has room for */
function HiderRow({ hider, avatar, distance, bearing, now, travels, onClick })
{
    const { fresh, offline, label } = playerFreshness(hider, now);
    const age = label.replace('updated ', '');
    return (
        <button
            type="button"
            className={`nd-hider${fresh ? '' : ' nd-hider--stale'}${travels ? ' nd-travels' : ''}`}
            data-testid="target-card"
            data-glide={hider.player_id}
            onClick={onClick}
        >
            <Avatar name={playerName(hider)} src={avatar} dot={{ fresh, offline }} className="nd-face" />
            <span className="nd-hider-words">
                <span className="nd-name" data-testid="target-name">{playerName(hider)}</span>
                <span className="nd-meta">
                    {/* The warning leads the line, so it is never the part cut off */}
                    {hider.out_of_bounds && <span className="nd-warning" data-testid="row-out-of-bounds">Outside · </span>}
                    {bearing !== null && <span>{bearingToCardinal(bearing)} · </span>}
                    {hider.uncertainty_m > 0
                        ? <span data-testid="row-vague">{`±${formatDistance(hider.uncertainty_m)} · ${age}`}</span>
                        : age}
                </span>
            </span>
            <span className={`nd-figure${distance === null ? ' nd-figure--none' : ''}`} data-testid="target-distance"><Figure text={formatHiderDistance(distance, hider.uncertainty_m)} /></span>
            <IonIcon className="nd-chevron" icon={chevronForwardOutline} aria-hidden="true" />
        </button>
    );
}

/** Follows the compass while the list is up, so the dial opens already pointing the right way */
function WarmCompass()
{
    useCompassHeading({ resume: true, quiet: true });
    return null;
}

/** The seeker's screen: the hiders, nearest first; then the one picked, on the dial or the map */
function NewSeeker({ players, avatars = {}, currentLocation, playArea = null })
{
    const { now, everyHider, hiders, seekers, distanceTo, selected, setSelectedId, mode, chooseMode } = useTracking(players, currentLocation);

    // Whose row the dial opens from, and closes back into
    const [travelsId, setTravelsId] = useState(null);
    // How far down the list was, to come back to
    const scrollerRef = useRef(null);
    const scrolledRef = useRef(0);
    function open(id)
    {
        scrolledRef.current = scrollerRef.current?.scrollTop ?? 0;
        flushSync(() => setTravelsId(id));
        morph(() => setSelectedId(id));
    }

    // Nearest first, but nothing moves while a finger is on the list
    const listRef = useGlide();
    const orderRef = useRef([]);
    const heldRef = useRef(false);
    // (a finger that was down when the list went away can't be seen lifting)
    if (selected || !hiders.length) heldRef.current = false;
    const distances = new Map(hiders.map((hider) => [hider.player_id, distanceTo(hider)]));
    orderRef.current = heldRef.current
        ? [...orderRef.current.filter((id) => distances.has(id)), ...[...distances.keys()].filter((id) => !orderRef.current.includes(id))]
        : nearestFirst(orderRef.current, distances);
    const byId = new Map(hiders.map((hider) => [hider.player_id, hider]));
    const bearingTo = (player) => calculateBearing(currentLocation.latitude, currentLocation.longitude, player.latitude, player.longitude);

    const showList = !selected && hiders.length > 0;
    useLayoutEffect(() =>
    {
        const scroller = scrollerRef.current;
        if (!showList || !scroller) return;
        scroller.scrollTop = scrolledRef.current;
        // (the order may have changed since, or the map may have led to another hider)
        scroller.querySelector('.nd-travels')?.scrollIntoView({ block: 'nearest' });
    }, [showList]);

    if (selected)
    {
        const bearing = bearingTo(selected);
        return (
            <div className={`nd-track nd-track--${mode}`} data-testid="compass-screen" data-mode={mode}>
                <div className="nd-view">
                    {mode === 'compass' ? (
                        <SeekerDial target={selected} avatar={avatars[selected.player_id]} you={currentLocation} distance={distanceTo(selected)} />
                    ) : (
                        <>
                            <TargetReadout
                                target={selected}
                                name={playerName(selected)}
                                distance={distanceTo(selected)}
                                direction={bearing === null ? null : bearingToCardinal(bearing)}
                                Figure={Figure}
                            />
                            <TrackMap
                                you={currentLocation}
                                target={selected}
                                hiders={hiders}
                                seekers={seekers}
                                avatars={avatars}
                                playArea={playArea}
                                onSelect={(id) => { setTravelsId(id); setSelectedId(id); }}
                                now={now}
                                resumeCompass
                            />
                        </>
                    )}
                </div>
                <div className="nd-context">
                    <button type="button" className="nd-context-btn" data-testid="compass-back" onClick={() => morph(() => setSelectedId(null))}>
                        <IonIcon icon={chevronBackOutline} aria-hidden="true" />
                        <span className="nd-word">Hiders</span>
                    </button>
                    <IonSegment
                        className={`role-segment track-mode--${mode}`}
                        value={mode}
                        onIonChange={(e) => { const next = e.detail.value; morph(() => chooseMode(next)); }}
                        aria-label="Track with"
                    >
                        <IonSegmentButton value="compass" data-testid="track-compass"><IonLabel>Compass</IonLabel></IonSegmentButton>
                        <IonSegmentButton value="map" data-testid="track-map-btn"><IonLabel>Map</IonLabel></IonSegmentButton>
                    </IonSegment>
                </div>
            </div>
        );
    }

    if (!hiders.length)
    {
        return (
            <div className="nd-empty" data-testid="targets-card">
                <p data-testid="no-targets">{everyHider.length ? 'No hiders to track right now' : 'No hiders yet'}</p>
            </div>
        );
    }

    return (
        <div
            className="nd-hiders"
            ref={scrollerRef}
            data-size={hiders.length <= 3 ? 'large' : hiders.length <= 5 ? 'medium' : 'small'}
            data-testid="targets-card"
            onPointerDown={() => { heldRef.current = true; }}
            onPointerUp={() => { heldRef.current = false; }}
            onPointerCancel={() => { heldRef.current = false; }}
            onPointerLeave={() => { heldRef.current = false; }}
        >
            <WarmCompass />
            <div className="nd-hiders-list" ref={listRef} data-testid="targets-list">
                {orderRef.current.map((id) => byId.get(id)).filter(Boolean).map((hider) => (
                    <HiderRow
                        key={hider.player_id}
                        hider={hider}
                        avatar={avatars[hider.player_id]}
                        distance={distances.get(hider.player_id)}
                        bearing={bearingTo(hider)}
                        now={now}
                        travels={hider.player_id === travelsId}
                        onClick={() => open(hider.player_id)}
                    />
                ))}
            </div>
        </div>
    );
}

export default NewSeeker;
