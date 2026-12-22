/**
 * Device-orientation math for the compass.
 *
 * Terminology: a *compass heading* is degrees clockwise from north (0 = north,
 * 90 = east). DeviceOrientation `alpha` is degrees COUNTERclockwise, so it is
 * not a heading by itself — it must be converted, and tilt must be accounted
 * for. These are pure functions so they can be unit tested.
 */

const DEG = Math.PI / 180;

// Shorter than this, a direction's shadow on the ground is too small to trust
const SHORTEST_SHADOW = 0.2;
// How steeply the screen is held, as the sine of its tilt. Up to the first
// (50°) the top of the screen says which way you face; from the second (75°)
// it points at the sky, and the back of the phone does. In between, both
const TILTING = 0.77;
const UPRIGHT = 0.966;

/**
 * The way the person holding the phone faces, as a compass heading, from an
 * *absolute* deviceorientation event's Euler angles (degrees).
 *
 * Held flat or at a slant, that is where the top of the screen points. Held
 * upright, the top points at the sky, and past upright it points behind you:
 * then it is where the back of the phone points. The two agree in between,
 * so raising the phone to look through it doesn't turn the heading.
 *
 * The axes are the columns of the spec's rotation, Z(alpha)·X(beta)·Y(gamma),
 * as [east, north, up]. `screenAngle` is `screen.orientation.angle`: turned
 * on its side, the top of the screen is the phone's long edge.
 *
 * Returns degrees in [0, 360), or null when the reading is unusable (missing
 * alpha, or the phone face down or upside down; callers should hold the last
 * good heading).
 */
export function headingFromEuler(alpha, beta, gamma = 0, screenAngle = 0)
{
    if (alpha == null) return null;

    const [sinA, cosA] = [Math.sin(alpha * DEG), Math.cos(alpha * DEG)];
    const [sinB, cosB] = [Math.sin((beta ?? 0) * DEG), Math.cos((beta ?? 0) * DEG)];
    const [sinG, cosG] = [Math.sin((gamma ?? 0) * DEG), Math.cos((gamma ?? 0) * DEG)];
    const right = [cosA * cosG - sinA * sinB * sinG, sinA * cosG + cosA * sinB * sinG, -cosB * sinG];
    const top = [-sinA * cosB, cosA * cosB, sinB];
    const back = [-cosA * sinG - sinA * sinB * cosG, -sinA * sinG + cosA * sinB * cosG, -cosB * cosG];

    const turn = (screenAngle || 0) * DEG;
    const up = top.map((part, i) => part * Math.cos(turn) + right[i] * Math.sin(turn));

    // How much the back of the phone counts: eased in as the screen is
    // raised, and alone once it leans past upright (the back points up)
    const raised = Math.min(1, Math.max(0, (up[2] - TILTING) / (UPRIGHT - TILTING)));
    const share = up[2] > 0 && back[2] > 0 ? 1 : raised * raised * (3 - 2 * raised);
    const east = up[0] * (1 - share) + back[0] * share;
    const north = up[1] * (1 - share) + back[1] * share;

    if (Math.hypot(east, north) < SHORTEST_SHADOW) return null;
    return (Math.atan2(east, north) / DEG + 360) % 360;
}

/**
 * Compensate a device-frame heading for browser screen rotation so the arrow
 * is drawn relative to the top of the *screen*, not the top of the device.
 * screenAngle is `screen.orientation.angle` (0 | 90 | 180 | 270).
 */
export function applyScreenRotation(heading, screenAngle)
{
    if (heading == null) return null;
    return ((heading + (screenAngle || 0)) % 360 + 360) % 360;
}

/**
 * Circular exponential smoothing between two headings (degrees). Averages on
 * the unit circle so 359° → 1° moves through 0°, not through 180°.
 * factor ∈ (0, 1]: 1 = no smoothing (take next), small = heavy smoothing.
 * Returns degrees in [0, 360).
 */
export function smoothHeading(previous, next, factor = 0.3)
{
    if (next == null) return previous;
    if (previous == null) return ((next % 360) + 360) % 360;

    const p = previous * DEG;
    const n = next * DEG;

    const x = (1 - factor) * Math.cos(p) + factor * Math.cos(n);
    const y = (1 - factor) * Math.sin(p) + factor * Math.sin(n);

    // Opposite headings cancel out; just take the new value
    if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) {
        return ((next % 360) + 360) % 360;
    }

    const smoothed = Math.atan2(y, x) / DEG;
    return (smoothed + 360) % 360;
}

/**
 * One step of a critically damped spring ("smooth damp"): moves `current`
 * toward `target` like a compass needle settling, without overshoot, in about
 * `smoothTime` seconds. Stable for any frame time `dt` (seconds). Angles here
 * are continuous (unwrapped), so there is no 0/360 seam to cross.
 * Returns [next value, next velocity].
 */
export function smoothDamp(current, target, velocity, smoothTime, dt)
{
    const omega = 2 / Math.max(smoothTime, 1e-4);
    const x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = current - target;
    const temp = (velocity + omega * change) * dt;
    let next = target + (change + temp) * decay;
    let nextVelocity = (velocity - omega * temp) * decay;
    // Never shoot past the target
    if ((target - current > 0) === (next > target)) {
        next = target;
        nextVelocity = 0;
    }
    return [next, nextVelocity];
}

/**
 * Compass point ("N", "NE", ...) for a bearing in degrees — used by the
 * no-compass fallback to describe the direction in words.
 */
export function bearingToCardinal(bearing)
{
    if (bearing == null) return null;
    const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const index = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
    return points[index];
}
