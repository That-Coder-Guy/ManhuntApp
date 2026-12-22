import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { checkmarkCircleOutline, warningOutline } from 'ionicons/icons';
import useCompassHeading from '../hooks/useCompassHeading';
import useNow from '../hooks/useNow';
import useSmoothAngle from '../hooks/useSmoothAngle';
import { formatDistance } from '../utils/geo';
import { formatClock, gameClock, playAreaStatus } from '../utils/game';
import { slide } from './motion';

// How long the band stays once you're back in. (Fixes wander: along the edge
// it would otherwise come and go, and move the screen each time)
const BACK_MS = 5000;

// What gives way to the band: the dial, the map's readout, the hiders' rows
const MOVED = '.nd-view .nd-dial, .nd-view > .compass-readout, .nd-hider';

/**
 * Along the top of a game: the clock, the side you're on, and how far the
 * edge of the play area is; a line under it runs out with the time. A tap
 * opens the play area's map, where there is one.
 */
export function GameStrip({ game, settings, isSeeker, location, clockOffset, onOpenMap })
{
    const now = useNow(500) + clockOffset;
    const clock = gameClock(game, now);
    const area = playAreaStatus(settings?.geofence, location);
    const [ms, word, whole] = {
        head_start: [clock?.remainingMs, 'head start', game?.head_start_ends_at - game?.started_at],
        limit: [clock?.remainingMs, 'left', game?.ends_at - game?.head_start_ends_at]
    }[clock?.kind] ?? [clock?.elapsedMs ?? 0, 'played', 0];
    const share = whole > 0 ? Math.min(1, Math.max(0, ms / whole)) : 1;
    const Row = onOpenMap ? 'button' : 'div';

    return (
        <div className={`nd-strip nd-strip--${isSeeker ? 'seeker' : 'hider'}`}>
            <Row
                className="nd-strip-row"
                data-testid="game-status"
                {...(onOpenMap ? { type: 'button', onClick: onOpenMap, title: 'View play area map' } : {})}
            >
                <span className="nd-clock" data-testid="game-clock">{formatClock(ms)}</span>
                <span className="nd-clock-word">{word}</span>
                <span className="nd-role" data-testid="game-role">{isSeeker ? 'Seeker' : 'Hider'}</span>
                {settings?.geofence && !area?.outside && (
                    <span className="nd-edge">{area ? `${formatDistance(area.distanceToEdge)} to edge` : 'Locating you…'}</span>
                )}
            </Row>
            {/* (it glides only through the head start: over a game each step is too small to see) */}
            <span className={`nd-time-rule${clock?.kind === 'head_start' ? ' nd-time-rule--glides' : ''}`} aria-hidden="true"><span style={{ transform: `scaleX(${share})` }} /></span>
        </div>
    );
}

/** Points straight back to the play area, turning as the phone does */
function WayBack({ bearing, heading })
{
    const ref = useRef(null);
    const paint = useSmoothAngle(bearing - heading, (angle) =>
    {
        if (ref.current) ref.current.style.transform = `rotate(${angle}deg)`;
    });
    const setRef = useCallback((node) => { ref.current = node; paint(); }, [paint]);
    return (
        <svg ref={setRef} className="nd-way-back" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 L20 21 L12 16.5 L4 21 Z" />
        </svg>
    );
}

/** Under the strip while you're outside the play area: how far back, and which way */
export function OutsideBand({ settings, location, onOpenMap })
{
    const area = playAreaStatus(settings?.geofence, location);
    const outside = !!area?.outside;
    const [lingers, setLingers] = useState(outside);
    useEffect(() =>
    {
        if (outside) { setLingers(true); return undefined; }
        const timer = setTimeout(() => setLingers(false), BACK_MS);
        return () => clearTimeout(timer);
    }, [outside]);
    const back = !!area && !outside && lingers;
    const shown = outside || back;

    // What it moves glides there, rather than jumping; what stays where it was
    // (the row and the hint at the bottom) stays still. So each thing is
    // measured with the room the band takes and without it
    const spaceRef = useRef(null);
    const heightRef = useRef(0);
    const wasShown = useRef(shown);
    useLayoutEffect(() =>
    {
        const space = spaceRef.current;
        if (shown) heightRef.current = space.offsetHeight;
        if (shown === wasShown.current) return;
        wasShown.current = shown;
        const parts = [...document.querySelectorAll(MOVED)];
        const tops = () => parts.map((part) => part.getBoundingClientRect().top);
        const now = tops();
        if (shown) space.style.display = 'none';
        else space.style.height = `${heightRef.current}px`;
        const was = tops();
        space.style.display = '';
        space.style.height = '';
        parts.forEach((part, i) => slide(part, was[i] - now[i]));
    }, [shown]);

    return (
        <>
            {/* Said once on the way out and once back in, without the metres, which keep changing */}
            <span className="nd-heard" role="status">
                {outside ? 'You are outside the play area' : back ? 'Back in the play area' : ''}
            </span>
            <div ref={spaceRef} className="nd-band-space">
                {shown && (
                    <div className="nd-band">
                        {outside ? <Outside area={area} onOpenMap={onOpenMap} /> : (
                            <p className="nd-outside nd-outside--back" data-testid="back-in-bounds" aria-hidden="true">
                                <IonIcon icon={checkmarkCircleOutline} />
                                <strong>Back in the play area</strong>
                            </p>
                        )}
                    </div>
                )}
            </div>
        </>
    );
}

// (on its own, so the compass is only read while you're outside)
function Outside({ area, onOpenMap })
{
    const { heading } = useCompassHeading({ resume: true });
    return (
        <button type="button" className="nd-outside" data-testid="out-of-bounds" onClick={onOpenMap}>
            {heading !== null && area.bearingBack !== null
                ? <WayBack bearing={area.bearingBack} heading={heading} />
                : <IonIcon icon={warningOutline} aria-hidden="true" />}
            <span className="nd-outside-words">
                <span className="nd-outside-what">Outside the play area</span>
                <strong>{formatDistance(area.distanceToEdge)} back, head {area.directionBack}</strong>
            </span>
        </button>
    );
}
