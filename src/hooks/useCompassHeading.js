import { useCallback, useEffect, useRef, useState } from 'react';
import { headingFromEuler, applyScreenRotation, smoothHeading } from '../utils/orientation';

export const COMPASS_STATUS = {
    UNKNOWN: 'unknown',         // iOS: waiting for a user tap to request permission
    GRANTED: 'granted',
    DENIED: 'denied',
    UNSUPPORTED: 'unsupported'  // no usable orientation source on this device
};

export const PERMISSION_STORAGE_KEY = 'manhunt_compass_permission';

// Remembered iOS grant, so later visits can re-request silently; storage
// can be unavailable, which just means "ask"
export function readSavedPermission()
{
    try { return localStorage.getItem(PERMISSION_STORAGE_KEY); } catch { return null; }
}

export function savePermission(value)
{
    try { localStorage.setItem(PERMISSION_STORAGE_KEY, value); } catch { /* not remembered */ }
}

// If listeners are attached but no usable event arrives in this window, the
// device is taken to have no absolute orientation source (e.g. no
// magnetometer), until one does arrive after all
const DETECTION_TIMEOUT_MS = 3000;

// iOS webkitCompassHeading is already sensor-fused and filtered; raw Android
// magnetometer output is noisy and needs heavier smoothing
const SMOOTHING_WEBKIT = 0.8;
const SMOOTHING_STANDARD = 0.35;

// Heading sources in priority order. Once a better source produces data,
// events from lesser sources are ignored so they can never fight each other.
const SOURCE_PRIORITY = {
    none: 0,
    'fallback-absolute': 1, // deviceorientation events flagged absolute (Firefox Android)
    absolute: 2,            // deviceorientationabsolute (Chrome/Samsung on Android)
    webkit: 3               // webkitCompassHeading (iOS)
};

function getScreenAngle()
{
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
        return screen.orientation.angle;
    }
    if (typeof window !== 'undefined' && typeof window.orientation === 'number') {
        return window.orientation;
    }
    return 0;
}

// iOS 13+ is the only platform with a permission gate for orientation events
export function permissionRequestRequired()
{
    return typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function';
}

// One request at a time: a tap on a button that asks is also the tap that
// "ask at the next tap" (below) is waiting for
let asking = null;
// Once allowed, it stays so until the page is closed: nothing more to ask
let allowed = false;
function askPermission()
{
    if (allowed) return Promise.resolve('granted');
    asking ??= Promise.resolve()
        .then(() => DeviceOrientationEvent.requestPermission())
        .then((answer) => { allowed = answer === 'granted'; return answer; })
        .finally(() => { asking = null; });
    return asking;
}

// The last reading anywhere on the page, for a view that opens where another
// just closed (`resume`). An old one would point the wrong way, then swing
const last = { heading: null, at: 0, status: null };
const LAST_READING_MS = 3000;
const recentHeading = () => (performance.now() - last.at < LAST_READING_MS ? last.heading : null);

/**
 * Cross-platform compass heading (degrees clockwise from north, screen-
 * rotation compensated and smoothed), hiding every platform difference:
 *
 * - iOS: `webkitCompassHeading` from `deviceorientation`, behind the iOS
 *   permission prompt (requested via the returned `requestPermission`, which
 *   must be called from a user gesture the first time).
 * - Android/standard: tilt-compensated heading computed from
 *   `deviceorientationabsolute` Euler angles; `deviceorientation` events are
 *   used only when flagged `absolute` (Firefox). Relative orientation events
 *   are NEVER used — their alpha has an arbitrary zero.
 * - Capability is detected at runtime: if no usable event arrives shortly
 *   after listening starts, status becomes 'unsupported' (and 'granted'
 *   again if one comes later: a sensor can be slow to wake).
 *
 * `resume`: start from what the last view knew (whether there is a compass,
 * and a heading a moment old), so the first frame already points the right
 * way. `quiet`: only keep that up to date, without rendering for each reading.
 */
function useCompassHeading({ resume = false, quiet = false } = {})
{
    const [heading, setHeading] = useState(() => (resume ? recentHeading() : null));
    const [status, setStatus] = useState(() =>
    {
        if (typeof window === 'undefined') return COMPASS_STATUS.UNSUPPORTED;
        if (!window.DeviceOrientationEvent) return COMPASS_STATUS.UNSUPPORTED;
        if (resume && last.status) return last.status;
        // A denial is never remembered across visits: one mis-tap must not
        // lock the compass away for good, so iOS always starts at 'unknown'
        if (permissionRequestRequired()) return COMPASS_STATUS.UNKNOWN;
        return COMPASS_STATUS.GRANTED; // no permission gate — listen immediately
    });
    // 'webkit' | 'absolute' | 'fallback-absolute' | 'none' — which event source won
    const [source, setSource] = useState('none');

    const headingRef = useRef(null);
    const sourceRef = useRef('none');
    const detectionTimerRef = useRef(null);

    const applyReading = useCallback((eventSource, newHeading) =>
    {
        if (newHeading == null) return; // unusable reading (face down) — hold last heading

        if (SOURCE_PRIORITY[eventSource] < SOURCE_PRIORITY[sourceRef.current]) return;
        if (sourceRef.current !== eventSource) {
            sourceRef.current = eventSource;
            setSource(eventSource);
        }

        if (detectionTimerRef.current) {
            clearTimeout(detectionTimerRef.current);
            detectionTimerRef.current = null;
        }

        const factor = eventSource === 'webkit' ? SMOOTHING_WEBKIT : SMOOTHING_STANDARD;
        const smoothed = smoothHeading(headingRef.current, newHeading, factor);
        last.heading = smoothed;
        last.at = performance.now();

        // Skip sub-half-degree changes to avoid re-rendering at sensor rate
        if (headingRef.current !== null) {
            let delta = Math.abs(smoothed - headingRef.current) % 360;
            if (delta > 180) delta = 360 - delta;
            if (delta < 0.5) return;
        }

        headingRef.current = smoothed;
        if (!quiet) setHeading(smoothed);
        setStatus(COMPASS_STATUS.GRANTED);
    }, [quiet]);

    // (a refusal isn't remembered: the next view asks again)
    useEffect(() =>
    {
        if (status === COMPASS_STATUS.GRANTED || status === COMPASS_STATUS.UNSUPPORTED) last.status = status;
    }, [status]);

    // Attach orientation listeners unless the phone has yet to allow it
    const listening = typeof window !== 'undefined' && !!window.DeviceOrientationEvent
        && (status === COMPASS_STATUS.GRANTED || status === COMPASS_STATUS.UNSUPPORTED);
    useEffect(() =>
    {
        if (!listening) return undefined;

        const handleOrientation = (event) =>
        {
            if (event.webkitCompassHeading !== undefined && event.webkitCompassHeading !== null) {
                // Already a heading, clockwise from north, however the phone
                // is held. (A negative accuracy: the phone says it isn't one)
                if (event.webkitCompassAccuracy < 0) return;
                applyReading('webkit', applyScreenRotation(event.webkitCompassHeading, getScreenAngle()));
            } else if (event.absolute === true && event.alpha !== null) {
                applyReading('fallback-absolute', headingFromEuler(event.alpha, event.beta, event.gamma, getScreenAngle()));
            }
            // Relative readings are ignored entirely: alpha's zero is arbitrary
        };

        const handleOrientationAbsolute = (event) =>
        {
            if (event.alpha !== null) {
                applyReading('absolute', headingFromEuler(event.alpha, event.beta, event.gamma, getScreenAngle()));
            }
        };

        const attachListeners = () =>
        {
            window.addEventListener('deviceorientation', handleOrientation, true);
            window.addEventListener('deviceorientationabsolute', handleOrientationAbsolute, true);
        };

        const detachListeners = () =>
        {
            window.removeEventListener('deviceorientation', handleOrientation, true);
            window.removeEventListener('deviceorientationabsolute', handleOrientationAbsolute, true);
        };

        attachListeners();

        // Runtime capability detection: listeners attached but silent means no
        // absolute orientation source exists on this device
        if (sourceRef.current === 'none') {
            detectionTimerRef.current = setTimeout(() =>
            {
                detectionTimerRef.current = null;
                if (sourceRef.current === 'none') {
                    setStatus(COMPASS_STATUS.UNSUPPORTED);
                }
            }, DETECTION_TIMEOUT_MS);
        }

        const handleVisibilityChange = () =>
        {
            if (document.visibilityState === 'visible') {
                detachListeners();
                attachListeners();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () =>
        {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            detachListeners();
            if (detectionTimerRef.current) {
                clearTimeout(detectionTimerRef.current);
                detectionTimerRef.current = null;
            }
        };
    }, [listening, applyReading]);

    const requestPermission = useCallback(async () =>
    {
        if (!permissionRequestRequired()) {
            return;
        }

        try {
            const permissionState = await askPermission();
            if (permissionState === 'granted') {
                savePermission('granted');
                setStatus(COMPASS_STATUS.GRANTED);
            } else {
                setStatus(COMPASS_STATUS.DENIED);
            }
        } catch (error) {
            // Requires a user gesture — stay in 'unknown' so the tap prompt shows
            console.warn('Device orientation permission request failed:', error);
        }
    }, []);

    // Previously-granted iOS permission: try a silent re-request on mount.
    // If iOS insists on a gesture it rejects, and we remain in 'unknown'
    // showing the tap-to-activate prompt.
    useEffect(() =>
    {
        if (status === COMPASS_STATUS.UNKNOWN &&
            readSavedPermission() === 'granted') {
            requestPermission();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // An iPhone forgets between openings of the app, and won't be asked again
    // except by a tap. Someone who has allowed it before isn't left to work
    // out which: whatever they tap next asks
    useEffect(() =>
    {
        if (status !== COMPASS_STATUS.UNKNOWN || readSavedPermission() !== 'granted') return undefined;
        const ask = () => requestPermission();
        document.addEventListener('click', ask, true);
        return () => document.removeEventListener('click', ask, true);
    }, [status, requestPermission]);

    return { heading, status, source, requestPermission };
}

export default useCompassHeading;
