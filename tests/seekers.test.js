import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { describeSettings, seekerCount, playersNeeded as playersNeededOnPhone, formatSeekers, SEEKER_COUNT_DEFAULT } from '../src/utils/game.js';

const require = createRequire(import.meta.url);
const { DEFAULT_SETTINGS, LIMITS, applySettings, pickSeekers, playersNeeded } = require('../server/game.js');

// A random() that plays back the numbers it is given
const replay = (...values) => { let i = 0; return () => values[i++ % values.length]; };
// Mulberry32: the same sequence every run
function seeded(seed)
{
    return () =>
    {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

test('the host sets how many seek: one by default, a whole number up to the limit', () => {
    assert.equal(DEFAULT_SETTINGS.seeker_count, 1);
    assert.equal(applySettings(DEFAULT_SETTINGS, { seeker_count: 3 }).settings.seeker_count, 3);
    assert.equal(applySettings(DEFAULT_SETTINGS, { seeker_count: LIMITS.seekerCountMax }).settings.seeker_count, LIMITS.seekerCountMax);
    // Changing something else leaves it alone
    const three = applySettings(DEFAULT_SETTINGS, { seeker_count: 3 }).settings;
    assert.equal(applySettings(three, { head_start_s: 60 }).settings.seeker_count, 3);
    for (const bad of [0, -1, LIMITS.seekerCountMax + 1, 2.5, '2', null, true, NaN]) {
        assert.equal(applySettings(DEFAULT_SETTINGS, { seeker_count: bad }).error, 'Number of seekers is invalid', JSON.stringify(bad));
    }
    // A game needs its seekers and one player for them to find
    assert.deepEqual([playersNeeded(1), playersNeeded(2), playersNeeded(5)], [2, 3, 6]);
});

test('the seekers are that many of the players, each a different one', () => {
    const players = ['Hank', 'Maya', 'Priya', 'Sam', 'Theo'];
    for (let count = 1; count <= 4; count++) {
        const chosen = pickSeekers(players, count, seeded(count));
        assert.equal(chosen.length, count);
        assert.equal(new Set(chosen).size, count, 'nobody twice');
        assert.ok(chosen.every((name) => players.includes(name)));
    }
    assert.deepEqual(players, ['Hank', 'Maya', 'Priya', 'Sam', 'Theo'], 'the list given is left as it was');

    // Which ones is down to the random numbers alone: the first number picks
    // from all five, the next from the four left
    assert.deepEqual(pickSeekers(players, 1, replay(0)), ['Hank']);
    assert.deepEqual(pickSeekers(players, 1, replay(0.99)), ['Theo']);
    assert.deepEqual(pickSeekers(players, 2, replay(0.5, 0)), ['Priya', 'Maya']);
    // (a random() that returns exactly 1, which Math.random never does, still picks someone)
    assert.deepEqual(pickSeekers(players, 1, replay(1)), ['Theo']);
});

test('someone is always left to hide', () => {
    const players = ['Hank', 'Maya', 'Priya'];
    assert.equal(pickSeekers(players, 3, seeded(1)).length, 2, 'asked for everyone: one is left');
    assert.equal(pickSeekers(players, 10, seeded(2)).length, 2);
    assert.deepEqual(pickSeekers(['Hank'], 1, seeded(3)), [], 'one player has nobody to find');
    assert.deepEqual(pickSeekers([], 1, seeded(4)), []);
    assert.deepEqual(pickSeekers(players, 0, seeded(5)), []);
});

test('every player is as likely to seek as the next', () => {
    const players = ['Hank', 'Maya', 'Priya', 'Sam'];
    const random = seeded(2026);
    const games = 8000;

    // One seeker: a quarter of the games each
    const once = new Map(players.map((name) => [name, 0]));
    for (let i = 0; i < games; i++) for (const name of pickSeekers(players, 1, random)) once.set(name, once.get(name) + 1);
    for (const [name, times] of once) assert.ok(Math.abs(times / games - 0.25) < 0.02, `${name} sought in ${times} of ${games}`);

    // Two seekers: half the games each, and every pair as often as any other
    const twice = new Map(players.map((name) => [name, 0]));
    const pairs = new Map();
    for (let i = 0; i < games; i++)
    {
        const chosen = pickSeekers(players, 2, random);
        for (const name of chosen) twice.set(name, twice.get(name) + 1);
        const pair = [...chosen].sort().join('+');
        pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
    for (const [name, times] of twice) assert.ok(Math.abs(times / games - 0.5) < 0.02, `${name} sought in ${times} of ${games}`);
    assert.equal(pairs.size, 6, 'all six pairs came up');
    for (const [pair, times] of pairs) assert.ok(Math.abs(times / games - 1 / 6) < 0.02, `${pair}: ${times} of ${games}`);
});

test('the phone says how many will seek, and how many players that takes', () => {
    assert.equal(SEEKER_COUNT_DEFAULT, DEFAULT_SETTINGS.seeker_count);
    assert.equal(seekerCount(null), 1);
    assert.equal(seekerCount({}), 1, 'settings from before there was a count');
    assert.equal(seekerCount({ seeker_count: 4 }), 4);
    assert.deepEqual([playersNeededOnPhone(null), playersNeededOnPhone({ seeker_count: 3 })], [2, 4]);
    for (const count of [1, 2, 7]) assert.equal(playersNeededOnPhone({ seeker_count: count }), playersNeeded(count), 'as the server has it');
    assert.deepEqual([formatSeekers(1), formatSeekers(2)], ['1 seeker', '2 seekers']);
    assert.equal(describeSettings(null).seekers, '1 seeker');
    assert.equal(describeSettings({ seeker_count: 3 }).seekers, '3 seekers');
});
