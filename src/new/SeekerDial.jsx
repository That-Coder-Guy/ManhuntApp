import { useCallback, useEffect, useRef } from 'react';
import useCompassHeading, { COMPASS_STATUS } from '../hooks/useCompassHeading';
import useSmoothAngle from '../hooks/useSmoothAngle';
import useNow from '../hooks/useNow';
import { calculateBearing, formatDistance, formatHiderDistance } from '../utils/geo';
import { bearingToCardinal } from '../utils/orientation';
import { playerFreshness, playerName } from '../utils/players';
import Avatar from '../components/Avatar';
import FixDot from '../components/FixDot';
import Figure from './Figure';

const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);
const CARDINALS = [['N', 0], ['E', 90], ['S', 180], ['W', 270]];
// Facing the hider this closely, the dial lights up; and it stays lit until
// this far off, so a hand that shakes doesn't make it flicker
const ON_COURSE_DEG = 10;
const OFF_COURSE_DEG = 16;
// The ring the uncertainty is drawn on, in the dial's own units
const RIM = 95;

/** The part of the rim, `half` degrees either side of the top, as a path */
function arc(half)
{
    if (half >= 179) return `M100 ${100 - RIM} A${RIM} ${RIM} 0 1 1 99.9 ${100 - RIM} Z`;
    const x = RIM * Math.sin((half * Math.PI) / 180);
    const y = RIM * Math.cos((half * Math.PI) / 180);
    return `M${100 - x} ${100 - y} A${RIM} ${RIM} 0 ${half > 90 ? 1 : 0} 1 ${100 + x} ${100 - y}`;
}

/**
 * The seeker's dial: how far in the middle, which way round the rim, both
 * read in one look. The arrow points at the tracked hider's face, which sits
 * on the rim where they are. A hider only placed to within some distance is
 * somewhere in the lit part of the rim (all of it, once you're inside their
 * circle). The ring turns with the phone, so the top is the way you face;
 * without a compass north is up and the way is also said in words.
 */
function SeekerDial({ target, avatar, you, distance })
{
    const now = useNow();
    const { heading, status, source, requestPermission } = useCompassHeading({ resume: true });
    const bearing = calculateBearing(you.latitude, you.longitude, target.latitude, target.longitude);
    const isLive = status === COMPASS_STATUS.GRANTED;
    const isFallback = status === COMPASS_STATUS.UNSUPPORTED;
    const mustAsk = status === COMPASS_STATUS.UNKNOWN || status === COMPASS_STATUS.DENIED;

    // Turned by the compass; without one, north is up. Until it's known which,
    // nothing is drawn: a guess would have to swing round
    const north = isLive ? (heading !== null ? -heading : null) : isFallback ? 0 : null;
    const pointer = north !== null && bearing !== null ? bearing + north : null;
    const showPointer = pointer !== null;
    const turned = isLive && heading !== null;

    // Both are painted frame by frame, not by React; the face stays upright
    const roseRef = useRef(null);
    const arrowRef = useRef(null);
    const faceRef = useRef(null);
    const paintRose = useSmoothAngle(north, (angle) =>
    {
        if (roseRef.current) roseRef.current.style.transform = `rotate(${angle}deg)`;
    });
    const paintPointer = useSmoothAngle(pointer, (angle) =>
    {
        if (arrowRef.current) arrowRef.current.style.transform = `rotate(${angle}deg)`;
        if (faceRef.current) faceRef.current.style.transform = `rotate(${angle}deg) translateY(var(--rim)) rotate(${-angle}deg)`;
    });
    const setRose = useCallback((node) => { roseRef.current = node; paintRose(); }, [paintRose]);
    const setArrow = useCallback((node) => { arrowRef.current = node; paintPointer(); }, [paintPointer]);
    const setFace = useCallback((node) => { faceRef.current = node; paintPointer(); }, [paintPointer]);

    const { fresh, offline, label } = playerFreshness(target, now);
    const vague = target.uncertainty_m > 0;
    const spread = !vague || !distance ? 0
        : distance <= target.uncertainty_m ? 180 : (Math.asin(target.uncertainty_m / distance) * 180) / Math.PI;
    const off = turned && showPointer ? Math.abs(((pointer % 360) + 540) % 360 - 180) : 180;
    const onCourseRef = useRef(false);
    const onCourse = off <= (onCourseRef.current ? OFF_COURSE_DEG : ON_COURSE_DEG);
    useEffect(() => { onCourseRef.current = onCourse; }, [onCourse]);
    const way = bearing !== null ? `Head ${bearingToCardinal(bearing)}` : null;

    return (
        <>
            <div className="nd-dial-room">
                <div className={`nd-dial${onCourse ? ' nd-dial--on-course' : ''}${fresh ? '' : ' nd-dial--stale'}`} data-testid="compass-dial">
                    <svg viewBox="0 0 200 200" aria-hidden="true">
                        <g className="compass-rose" ref={setRose}>
                            {TICKS.map((angle) => (
                                <line key={angle} className={angle % 30 ? 'nd-tick' : 'nd-tick nd-tick--major'}
                                    x1="100" x2="100" y1="3" y2={angle % 30 ? 8 : 10} transform={`rotate(${angle} 100 100)`} />
                            ))}
                            {CARDINALS.map(([letter, angle]) => (
                                <text key={letter} className={`nd-cardinal${letter === 'N' ? ' nd-cardinal--north' : ''}`} x="100" y="20"
                                    transform={`rotate(${angle} 100 100)`}>{letter}</text>
                            ))}
                        </g>
                        {showPointer && (
                            <g className="compass-arrow" ref={setArrow}>
                                {spread > 0 && <path className="nd-spread" d={arc(spread)} />}
                                <path className="nd-arrow" d="M100 27 L115 50 L100 44 L85 50 Z" />
                            </g>
                        )}
                        {/* The way the phone faces, where that is known */}
                        {turned && <path className="nd-ahead" d="M100 0 V13" />}
                    </svg>
                    {showPointer && (
                        <span className="nd-dial-face" ref={setFace}>
                            <Avatar name={playerName(target)} src={avatar} className="nd-face" />
                        </span>
                    )}
                    <div className="nd-dial-middle" data-testid="target-readout">
                        <p className="nd-dial-label compass-player-name">
                            <FixDot fresh={fresh} offline={offline} />
                            <span className="nd-name compass-player-name-text">{playerName(target)}</span>
                        </p>
                        <p className="nd-figure" data-testid="target-readout-distance"><Figure text={formatHiderDistance(distance, target.uncertainty_m)} /></p>
                        <p className="nd-dial-note">
                            {/* In words where the dial can't turn, and always for a screen reader */}
                            {way && (isFallback || mustAsk) && <><strong className="compass-cardinal-direction">{way}</strong><span className="nd-dial-way-dot"> · </span></>}
                            {way && isLive && <span className="nd-heard">{way} · </span>}
                            {vague && <span data-testid="target-vague">±{formatDistance(target.uncertainty_m)}</span>}
                            {/* (the green dot already says it's fresh) */}
                            {(!vague || !fresh) && `${vague ? ' · ' : ''}${label.replace('updated ', '')}`}
                        </p>
                    </div>
                    {/* iOS asks for motion access on a tap */}
                    {mustAsk && (
                        <button type="button" className="nd-dial-ask" onClick={requestPermission}>Enable compass</button>
                    )}
                </div>
            </div>
            <p className="nd-hint">
                {status === COMPASS_STATUS.DENIED && 'Allow motion access in browser settings'}
                {isLive && heading === null && <span className="nd-hint-wait">Finding north…</span>}
                {turned && source !== 'webkit' && source !== 'none' && 'Needle off? Move your phone in a figure 8'}
                {isFallback && 'Compass unavailable · north is up'}
            </p>
        </>
    );
}

export default SeekerDial;
