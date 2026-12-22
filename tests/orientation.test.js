import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    headingFromEuler,
    applyScreenRotation,
    smoothHeading,
    smoothDamp,
    bearingToCardinal
} from '../src/utils/orientation.js';

function assertClose(actual, expected, message, tolerance = 1e-9)
{
    assert.ok(actual != null, `${message} (got null)`);
    // Compare on the circle so 359.9999 ≈ 0
    let diff = Math.abs(actual - expected) % 360;
    if (diff > 180) diff = 360 - diff;
    assert.ok(diff < tolerance, `${message}: expected ~${expected}, got ${actual}`);
}

test('headingFromEuler: flat device pointing north (alpha=0) → heading 0', () => {
    assertClose(headingFromEuler(0, 0), 0, 'north');
});

test('headingFromEuler: alpha is counterclockwise — alpha=90 means top points WEST (heading 270)', () => {
    // This is the classic Android bug: using alpha directly would say 90 (east)
    assertClose(headingFromEuler(90, 0), 270, 'west');
});

test('headingFromEuler: alpha=270 → heading 90 (east)', () => {
    assertClose(headingFromEuler(270, 0), 90, 'east');
});

test('headingFromEuler: alpha=180 → heading 180 (south)', () => {
    assertClose(headingFromEuler(180, 0), 180, 'south');
});

test('headingFromEuler: pitch does not change azimuth while below vertical', () => {
    assertClose(headingFromEuler(0, 45), 0, 'tilted north');
    assertClose(headingFromEuler(90, 45), 270, 'tilted west');
    assertClose(headingFromEuler(90, -45), 270, 'tilted toward user');
});

// What a phone reports when the person holding it faces `heading`, with the
// screen raised by `tilt` (0 flat, 90 upright) and the phone turned on its side by `screenAngle`
function held(heading, tilt, screenAngle = 0)
{
    const rad = Math.PI / 180;
    const [h, t, q] = [heading * rad, tilt * rad, screenAngle * rad];
    // The screen's own axes, as [east, north, up]
    const up = [Math.sin(h) * Math.cos(t), Math.cos(h) * Math.cos(t), Math.sin(t)];
    const right = [Math.cos(h), -Math.sin(h), 0];
    const out = [-Math.sin(h) * Math.sin(t), -Math.cos(h) * Math.sin(t), Math.cos(t)];
    // The phone's: its top is the screen's left when it lies at 90 degrees
    const x = right.map((part, i) => part * Math.cos(q) + up[i] * Math.sin(q));
    const y = up.map((part, i) => part * Math.cos(q) - right[i] * Math.sin(q));
    // Back to the spec's angles: Z(alpha)·X(beta)·Y(gamma), gamma within ±90
    let [alpha, beta, gamma] = [Math.atan2(-y[0], y[1]), Math.asin(Math.max(-1, Math.min(1, y[2]))), Math.atan2(-x[2], out[2])];
    if (out[2] < 0)
    {
        alpha = Math.atan2(y[0], -y[1]);
        beta = (beta >= 0 ? Math.PI : -Math.PI) - beta;
        gamma = Math.atan2(x[2], -out[2]);
    }
    return [((alpha / rad) + 360) % 360, beta / rad, gamma / rad, screenAngle];
}

test('headingFromEuler: however steeply the phone is held, the heading is the way you face', () => {
    for (const screenAngle of [0, 90, 270]) {
        for (let tilt = 0; tilt <= 150; tilt += 3) {
            for (let heading = 0; heading < 360; heading += 15) {
                // (exactly upright, the spec's angles have no one answer; a phone is never exactly anything)
                const at = tilt === 90 ? 90.5 : tilt;
                assertClose(headingFromEuler(...held(heading, at, screenAngle)), heading, `facing ${heading}, raised ${at}, screen at ${screenAngle}`, 0.01);
            }
        }
    }
});

test('headingFromEuler: raising the phone past upright does not turn the heading round', () => {
    let last = null;
    for (let tilt = 40; tilt <= 130; tilt += 0.7) {
        const heading = headingFromEuler(...held(200, tilt));
        assert.notEqual(heading, null, `raised ${tilt}`);
        if (last !== null) assertClose(heading, last, `raised ${tilt}`, 0.5);
        last = heading;
    }
});

test('headingFromEuler: face down is unusable → null', () => {
    assert.equal(headingFromEuler(0, 180), null);
    assert.equal(headingFromEuler(120, 175), null);
});

test('headingFromEuler: missing alpha → null', () => {
    assert.equal(headingFromEuler(null, 0), null);
    assert.equal(headingFromEuler(undefined, 0), null);
});

test('applyScreenRotation wraps correctly', () => {
    assertClose(applyScreenRotation(350, 90), 80, 'wrap');
    assertClose(applyScreenRotation(10, 0), 10, 'identity');
    assertClose(applyScreenRotation(0, 270), 270, 'landscape');
    assert.equal(applyScreenRotation(null, 90), null);
});

test('smoothHeading crosses the 0/360 seam the short way', () => {
    assertClose(smoothHeading(359, 1, 0.5), 0, 'seam midpoint');
    // Vector interpolation is not exactly linear in angle — assert it moved
    // partway toward the seam (into (350, 360)) rather than the long way round
    const nearSeam = smoothHeading(350, 10, 0.25);
    assert.ok(nearSeam > 350 && nearSeam < 360,
        `expected partway across the seam (350..360), got ${nearSeam}`);
});

test('smoothHeading edge behavior', () => {
    assertClose(smoothHeading(null, 45), 45, 'no previous → take next');
    assert.equal(smoothHeading(10, null), 10, 'no next → keep previous');
    assertClose(smoothHeading(0, 90, 1), 90, 'factor 1 → no smoothing');
    // Exactly opposite headings can't be averaged — takes the new one
    assertClose(smoothHeading(0, 180, 0.5), 180, 'opposite headings');
});

test('smoothHeading interpolates on the circle', () => {
    const s = smoothHeading(0, 90, 0.3);
    const expected = Math.atan2(0.3, 0.7) * 180 / Math.PI; // ≈ 23.2°
    assertClose(s, expected, 'vector interpolation');
});

test('bearingToCardinal buckets', () => {
    assert.equal(bearingToCardinal(0), 'N');
    assert.equal(bearingToCardinal(359), 'N');
    assert.equal(bearingToCardinal(22), 'N');
    assert.equal(bearingToCardinal(23), 'NE');
    assert.equal(bearingToCardinal(44), 'NE');
    assert.equal(bearingToCardinal(90), 'E');
    assert.equal(bearingToCardinal(135), 'SE');
    assert.equal(bearingToCardinal(180), 'S');
    assert.equal(bearingToCardinal(225), 'SW');
    assert.equal(bearingToCardinal(270), 'W');
    assert.equal(bearingToCardinal(315), 'NW');
    assert.equal(bearingToCardinal(null), null);
});

test('smoothDamp settles on the target without overshooting', () => {
    let value = 0;
    let velocity = 0;
    let max = 0;
    for (let i = 0; i < 120; i++) { // 2 s at 60 fps
        [value, velocity] = smoothDamp(value, 90, velocity, 0.3, 1 / 60);
        max = Math.max(max, value);
    }
    assertClose(value, 90, 'settled', 0.01);
    assert.ok(max <= 90, `overshot to ${max}`);
});

test('smoothDamp eases in rather than jumping', () => {
    const [first] = smoothDamp(0, 90, 0, 0.3, 1 / 60);
    assert.ok(first > 0 && first < 5, `first frame moved ${first}°`);
});

test('smoothDamp takes about the same path at 30 and 120 fps', () => {
    const run = (fps) => {
        let value = 0;
        let velocity = 0;
        for (let i = 0; i < fps * 0.3; i++) [value, velocity] = smoothDamp(value, 100, velocity, 0.3, 1 / fps);
        return value;
    };
    assertClose(run(30), run(120), 'after 0.3 s', 4);
});
