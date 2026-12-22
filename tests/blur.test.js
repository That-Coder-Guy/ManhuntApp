import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { createPositionFilter } from '../src/utils/positionFilter.js';
import { formatHiderDistance } from '../src/utils/geo.js';
import { describeSettings, HIDER_BLUR_DEFAULT_M } from '../src/utils/game.js';

const require = createRequire(import.meta.url);
const {
    DEFAULT_SETTINGS, LIMITS, BLUR_MARGIN, applySettings, distanceMeters, blurredPosition, settledPosition, seenOutOfBounds, SETTLE
} = require('../server/game.js');

const START = { latitude: 39.19, longitude: -96.58 };
// The same "random" numbers every run
function seeded(seed)
{
    const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // (a small seed's first numbers are small too: skip them)
    for (let i = 0; i < 10; i++) next();
    return next;
}
const METRES_PER_DEGREE = 111_195;
// `metres` north of START
const north = (metres, from = START) => ({ latitude: from.latitude + metres / METRES_PER_DEGREE, longitude: from.longitude });
const east = (metres, from = START) => ({ latitude: from.latitude, longitude: from.longitude + metres / (METRES_PER_DEGREE * Math.cos((from.latitude * Math.PI) / 180)) });
test('hiders are seen within 25 m by default, and the host can change or drop that', () => {
    assert.equal(DEFAULT_SETTINGS.hider_blur_m, 25);
    assert.equal(applySettings(DEFAULT_SETTINGS, { hider_blur_m: 0 }).settings.hider_blur_m, 0, '0: always exact');
    assert.equal(applySettings(DEFAULT_SETTINGS, { hider_blur_m: 250 }).settings.hider_blur_m, 250);
    for (const bad of [LIMITS.hiderBlurMinM - 1, LIMITS.hiderBlurMaxM + 1, 99.5, -100, '100', null, true]) {
        assert.ok(applySettings(DEFAULT_SETTINGS, { hider_blur_m: bad }).error, JSON.stringify(bad));
    }
});

test('the point seekers get is always within the radius of the hider', () => {
    const random = seeded(7);
    for (let i = 0; i < 400; i++) {
        const radius = [20, 25, 50, 100, 500][i % 5];
        const position = { latitude: START.latitude + (random() - 0.5) * 0.02, longitude: START.longitude + (random() - 0.5) * 0.02 };
        const first = blurredPosition(position, radius, { random });
        assert.equal(first.radius, radius);
        assert.ok(distanceMeters(position, first) <= radius, `fresh: ${distanceMeters(position, first)} of ${radius}`);
        // Wherever they go next, the circle they're given holds them
        const moved = east((random() - 0.5) * 3 * radius, north((random() - 0.5) * 3 * radius, position));
        const next = blurredPosition(moved, radius, { shown: first, random });
        assert.ok(distanceMeters(moved, next) <= radius, `moved: ${distanceMeters(moved, next)} of ${radius}`);
    }
});

test('the hider may be anywhere in their circle, not only near its middle', () => {
    const random = seeded(3);
    const radius = 25;
    // Where the hider is, measured from the centre of the circle they were given
    const offsets = Array.from({ length: 4000 }, () => {
        const circle = blurredPosition(START, radius, { random });
        const northM = (START.latitude - circle.latitude) * METRES_PER_DEGREE;
        const eastM = (START.longitude - circle.longitude) * METRES_PER_DEGREE * Math.cos((START.latitude * Math.PI) / 180);
        return { out: Math.hypot(northM, eastM) / radius, eastM, northM };
    });
    const share = (test) => offsets.filter(test).length / offsets.length;
    const reach = 1 / (1 + BLUR_MARGIN);
    assert.ok(offsets.every((o) => o.out <= reach + 0.001), 'a new circle is put down with the hider inside the margin');
    assert.ok(Math.max(...offsets.map((o) => o.out)) > reach - 0.02, 'right up to it');
    // Evenly by area: a quarter of the time within half the reach, and so on
    assert.ok(Math.abs(share((o) => o.out <= reach / 2) - 0.25) < 0.03, `inner half: ${share((o) => o.out <= reach / 2)}`);
    assert.ok(Math.abs(share((o) => o.out <= reach * 0.8) - 0.64) < 0.03);
    // In every direction alike, the corners a square would leave out included
    for (const [name, test] of [['north-east', (o) => o.eastM > 0 && o.northM > 0], ['north-west', (o) => o.eastM < 0 && o.northM > 0],
        ['south-east', (o) => o.eastM > 0 && o.northM < 0], ['south-west', (o) => o.eastM < 0 && o.northM < 0]]) {
        assert.ok(Math.abs(share(test) - 0.25) < 0.03, `${name}: ${share(test)}`);
    }
    // Further out than any square inside the circle reaches along its sides (0.71 of the radius)
    assert.ok(share((o) => Math.abs(o.eastM) > 0.75 * radius || Math.abs(o.northM) > 0.75 * radius) > 0.05, 'out past where a square\'s sides would be');
});

test('a hider who stays put gives seekers one point, however their position wobbles', () => {
    const random = seeded(5);
    const spot = blurredPosition(north(40), 100, { random });
    const seen = new Set();
    for (let i = 0; i < 50; i++) {
        const wobbled = east(Math.sin(i) * 6, north(40 + Math.cos(i * 1.7) * 6));
        const again = blurredPosition(wobbled, 100, { shown: spot, random });
        seen.add(`${again.latitude},${again.longitude}`);
    }
    assert.equal(seen.size, 1, 'nothing to average');
    assert.ok(distanceMeters(spot, north(40)) > 1, 'and that point is not where they are');
});

test('only walking out of a circle gets a new one', () => {
    const random = seeded(9);
    const circle = blurredPosition(START, 25, { random });
    // Anywhere inside it, edge included: the same circle
    for (const bearing of [0, 45, 90, 135, 180, 225, 270, 315]) {
        const radians = (bearing * Math.PI) / 180;
        const nearEdge = east(Math.sin(radians) * 24.5, north(Math.cos(radians) * 24.5, circle));
        assert.equal(blurredPosition(nearEdge, 25, { shown: circle, random }), circle, `at ${bearing}°`);
    }
    // Just outside: another, which holds them, with them back inside the margin
    const outside = north(26, circle);
    const next = blurredPosition(outside, 25, { shown: circle, random });
    assert.notEqual(next, circle);
    assert.ok(distanceMeters(outside, next) <= 25 / (1 + BLUR_MARGIN) + 0.01);
    assert.ok(distanceMeters(next, circle) > 1, 'somewhere else');
});

test('a hider on the move is shown in circles of the one size, and no oftener than they walk out of them', () => {
    const random = seeded(11);
    // 600 m north in a straight line, a fix every 3 m (a run, at one a second)
    let circle = null;
    let circles = 0;
    for (let metres = 0; metres <= 600; metres += 3) {
        const at = north(metres);
        const next = blurredPosition(at, 25, { shown: circle, random });
        assert.equal(next.radius, 25, 'the same size all the way');
        assert.ok(distanceMeters(at, next) <= 25);
        if (next !== circle) circles++;
        circle = next;
    }
    assert.ok(circles > 8 && circles < 80, `${circles} circles in 200 fixes`);
});

test('two hiders standing together are not shown at one point', () => {
    const random = seeded(13);
    const a = blurredPosition(START, 25, { random });
    const b = blurredPosition(START, 25, { random });
    assert.ok(distanceMeters(a, b) > 1);
});

// ---- What a seeker can work out about a hider who stands still ----

// The circle the server shows for each fix in turn: { circles: the different ones, held }
function shownFor(fixes, radius, { random, settle = true } = {}) {
    let track = null;
    const blur = { shown: null, before: [] };
    for (const { at, ...fix } of fixes) {
        track = settledPosition(track, fix, at);
        const circle = blurredPosition(settle ? track : fix, radius, { ...blur, random });
        if (!blur.before.includes(circle)) blur.before.push(circle);
        blur.shown = circle;
    }
    return blur.before;
}
// What the phone of someone standing at START sends for `minutes`: GPS that
// drifts and jitters, through the app's own steadying
function standing(minutes, { accuracy, drift, jitter, overS }, random) {
    const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const filter = createPositionFilter();
    const keep = Math.exp(-2 / overS);
    const push = drift * Math.sqrt(1 - keep * keep);
    let [x, y] = [drift * gauss(), drift * gauss()];
    return Array.from({ length: minutes * 30 }, (_, i) => {
        x = keep * x + push * gauss();
        y = keep * y + push * gauss();
        const { latitude, longitude } = filter.update({ ...east(x + jitter * gauss(), north(y + jitter * gauss())), accuracy, timestamp: i * 2000 });
        return { latitude, longitude, at: i * 2000 };
    });
}
const SKIES = {
    'open sky': { accuracy: 5, drift: 2, jitter: 1, overS: 120 },
    street: { accuracy: 12, drift: 5, jitter: 3, overS: 90 },
};
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
// The seeker's best guess: the middle of all the circles, which the hider is in every one of
const guess = (circles) => ({
    latitude: circles.reduce((sum, c) => sum + c.latitude, 0) / circles.length,
    longitude: circles.reduce((sum, c) => sum + c.longitude, 0) / circles.length,
});

test('standing still for 20 minutes tells a seeker no more than the first circle did', () => {
    // With one circle, half of all hiders are further from its middle than this
    const oneCircle = Math.SQRT1_2 * (25 / (1 + BLUR_MARGIN));
    for (const [name, sky] of Object.entries(SKIES)) {
        const random = seeded(21);
        const games = Array.from({ length: 250 }, () => standing(20, sky, random));
        const off = games.map((fixes) => distanceMeters(guess(shownFor(fixes, 25, { random })), START));
        assert.ok(median(off) > 0.8 * oneCircle, `${name}: guessed to ${median(off).toFixed(1)} m, ${oneCircle.toFixed(1)} from one circle`);
        // Nor are some given away: a tenth are within a third of the way by luck alone
        assert.ok(off.filter((m) => m < 5).length / off.length < 0.15, `${name}: ${off.filter((m) => m < 5).length} of ${off.length} guessed to 5 m`);
        // The attack is a real one: without settling, a street's GPS gives them away
        if (name === 'street') {
            const plain = games.map((fixes) => distanceMeters(guess(shownFor(fixes, 25, { random, settle: false })), START));
            assert.ok(median(plain) < median(off) - 2, `without settling: ${median(plain).toFixed(1)} m`);
        }
    }
});

test('a circle points nowhere: every direction and every part of it is as likely, and the last says nothing of the next', () => {
    // With the randomness the server really uses, so the limits are ones chance passes about once in a million runs
    const N = 40_000;
    const reach = 25 / (1 + BLUR_MARGIN);
    const points = Array.from({ length: N }, () => {
        const c = blurredPosition(START, 25);
        const [e, n] = [(c.longitude - START.longitude) * METRES_PER_DEGREE * Math.cos((START.latitude * Math.PI) / 180), (c.latitude - START.latitude) * METRES_PER_DEGREE];
        return { share: Math.min(0.999999, (Math.hypot(e, n) / reach) ** 2), turn: (Math.atan2(e, n) / (2 * Math.PI) + 1) % 1 };
    });
    const chiSquare = (cells, count) => {
        const seen = new Array(count).fill(0);
        for (const cell of cells) seen[cell]++;
        return seen.reduce((sum, n) => sum + (n - cells.length / count) ** 2 / (cells.length / count), 0);
    };
    // 99 degrees of freedom: chance goes over 180 about once in a million
    const ten = (x) => Math.floor(x * 10);
    const tests = {
        'where in the circle': points.map((p) => ten(p.share) * 10 + ten(p.turn)),
        'how far out, one circle to the next': points.slice(1).map((p, i) => ten(points[i].share) * 10 + ten(p.share)),
        'which way, one circle to the next': points.slice(1).map((p, i) => ten(points[i].turn) * 10 + ten(p.turn)),
    };
    for (const [what, cells] of Object.entries(tests)) {
        const x = chiSquare(cells, 100);
        assert.ok(x < 185, `${what}: ${x.toFixed(0)}`);
    }
    // And the guess "the middle of it" isn't off to one side
    assert.ok(distanceMeters(guess(Array.from({ length: N }, () => blurredPosition(START, 25))), START) < 0.5);
});

test('circles do not come from Math.random, which can be predicted', () => {
    const real = Math.random;
    Math.random = () => { throw new Error('Math.random was used'); };
    try {
        const circles = new Set(Array.from({ length: 1000 }, () => JSON.stringify(blurredPosition(START, 25))));
        assert.equal(circles.size, 1000, 'never the same one twice');
    } finally {
        Math.random = real;
    }
});

test('hiding in the same place again brings the same circle back', () => {
    const random = seeded(17);
    const blur = { shown: null, before: [] };
    const show = (at) => {
        blur.shown = blurredPosition(at, 25, { ...blur, random });
        if (!blur.before.includes(blur.shown)) blur.before.push(blur.shown);
        return blur.shown;
    };
    const home = show(START);
    for (let i = 0; i < 30; i++) {
        assert.notEqual(show(north(200)), home);
        assert.equal(show(START), home, `visit ${i}`);
    }
    assert.equal(blur.before.length, 2);
});

test('a hider settles after half a minute in one place, and is followed at once when they move on', () => {
    let track = null;
    const at = (point, s) => (track = settledPosition(track, point, s * 1000));
    for (let s = 0; s < 30; s += 2) assert.equal(at(START, s).settled, false);
    assert.equal(at(START, 30).settled, true);
    // A fix that wanders 15 m is the GPS, and hardly moves them
    assert.ok(distanceMeters(at(north(15), 32), START) < 2);
    // Walking: once 20 m from the average of where they were, they are wherever their phone says
    let away = 0;
    for (let s = 34, m = 3; m <= 60; s += 2, m += 3) {
        const { settled } = at(north(m), s);
        if (m >= SETTLE.leaves_m + 10) { assert.equal(settled, false, `${m} m`); assert.ok(distanceMeters(track, north(m)) < 0.01, `${m} m`); away++; }
    }
    assert.ok(away > 5);
    // Having shifted by less than that, they are caught up with in minutes
    track = null;
    for (let s = 0; s <= 120; s += 2) at(START, s);
    for (let s = 122; s <= 122 + 15 * 60; s += 2) at(north(15), s);
    assert.ok(distanceMeters(track, north(15)) < 2, `${distanceMeters(track, north(15))}`);
    // Across the line where longitude goes from 180 to -180
    track = null;
    for (let s = 0; s <= 60; s += 2) at({ latitude: 0, longitude: s % 4 ? 179.99999 : -179.99999 }, s);
    assert.ok(distanceMeters(track, { latitude: 0, longitude: 180 }) < 3);
});

test('a hider wavering on the play area\'s edge is not given away by the flag for being out of it', () => {
    const corner = (n, e) => east(e, north(n));
    const fence = { points: [corner(0, -300), corner(0, 300), corner(-300, 300), corner(-300, -300)] }; // START is on its north edge
    for (const first of [-2, 2]) {
        let told = null;
        const seen = new Set();
        for (let i = 0; i < 60; i++) seen.add(told = seenOutOfBounds(fence, north(first * (-1) ** i + Math.sin(i)), told));
        assert.equal(seen.size, 1, 'one answer, however they waver');
    }
    assert.equal(seenOutOfBounds(fence, north(6), false), true, 'clearly out is out');
    assert.equal(seenOutOfBounds(fence, north(-6), true), false, 'and clearly back in is in');
    assert.equal(seenOutOfBounds(null, START, null), false);
});

test('the phone marks a vague position as one, and the summary names the setting', () => {
    assert.equal(HIDER_BLUR_DEFAULT_M, DEFAULT_SETTINGS.hider_blur_m, 'the phone and the server agree on the default');
    assert.equal(formatHiderDistance(120.4, 100), '≈\u202F120\u202Fm');
    assert.equal(formatHiderDistance(120.4, 0), '120\u202Fm');
    assert.equal(formatHiderDistance(120.4, undefined), '120\u202Fm', 'a server from before this');
    assert.equal(formatHiderDistance(null, 100), '—');
    assert.equal(describeSettings({}).hiderBlur, 'Hiders ±25\u202Fm');
    assert.equal(describeSettings({ hider_blur_m: 250 }).hiderBlur, 'Hiders ±250\u202Fm');
    assert.equal(describeSettings({ hider_blur_m: 0 }).hiderBlur, 'Exact hider positions');
});
