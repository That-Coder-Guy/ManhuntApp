import { useEffect, useRef } from 'react';
import useNow from './useNow';
import { formatDistance } from '../utils/geo';
import { formatClock } from '../utils/game';

// Closer than this, the nearest seeker is flagged
const DANGER_DISTANCE_M = 100;
// The proximity bar is empty at this distance and full at zero
const PROXIMITY_RANGE_M = 1000;

const proximityFill = (distance) =>
    distance == null ? 0 : Math.min(1, Math.max(0.03, 1 - distance / PROXIMITY_RANGE_M));

/**
 * What this hider may know about the seekers, as the host set it. The server
 * works it out (seekers' positions never reach a hider's phone):
 *   distance — how far away the nearest seeker is
 *   nearby   — only whether one is within the alert distance
 *   none     — nothing
 */
function describe(info)
{
    const mode = info?.mode ?? 'distance';
    if (mode === 'none')
    {
        return {
            mode, label: 'Seeker info is off', status: 'Stay sharp',
            caption: 'Watch and listen for seekers.'
        };
    }
    if (mode === 'nearby')
    {
        const within = formatDistance(info.alert_m);
        if (info.nearby == null) return { mode, label: 'Seeker alert', status: '—', caption: 'Locating you…' };
        return info.nearby
            ? { mode, label: 'Seeker alert', status: 'Seeker nearby', danger: true, caption: `Within ${within}` }
            : { mode, label: 'Seeker alert', status: 'All clear', caption: `No seeker within ${within}` };
    }
    const distance = info?.distance_m ?? null;
    const danger = distance != null && distance < DANGER_DISTANCE_M;
    return {
        mode: 'distance', label: 'Nearest seeker', figure: formatDistance(distance), danger,
        distance,
        proximity: proximityFill(distance),
        caption: distance == null ? 'No recent seeker locations' : danger ? 'Close · stay out of sight' : null
    };
}

/**
 * The hider's screen in either design: what is said about the seekers, how
 * the seekers see this hider (`seen`), and how long their jam has left
 */
function useHiderInfo({ seekerInfo, seenWithin, jammedUntil, clockOffset })
{
    const now = useNow();
    const view = describe(seekerInfo);
    const jamLeft = jammedUntil == null ? 0 : jammedUntil - (now + clockOffset);
    const seen = jamLeft > 0 ? `Hidden from seekers for ${formatClock(jamLeft)}`
        // The radius the server is giving the seekers, if it isn't showing them exactly
        : seenWithin > 0 ? `Seekers see you within ${formatDistance(seenWithin)}` : null;

    // A buzz when a seeker comes into alert range, for a phone in a pocket
    // (Android; iPhones don't vibrate for web pages)
    const wasNearby = useRef(false);
    const nearbyNow = view.mode === 'nearby' && view.danger === true;
    useEffect(() =>
    {
        if (nearbyNow && !wasNearby.current) navigator.vibrate?.([200, 100, 200]);
        wasNearby.current = nearbyNow;
    }, [nearbyNow]);

    return { now, view, jamLeft, seen };
}

export default useHiderInfo;
