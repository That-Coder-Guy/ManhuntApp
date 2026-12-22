import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { formatClock } from '../src/utils/game.js';
import {
    positionAt, seekingAt, jammingAt, trailsUntil, replayEvents, replayLength, replayClock, replaySpeed, REPLAY_SPEEDS
} from '../src/utils/replay.js';

const require = createRequire(import.meta.url);
const { REPLAY, newTrack, recordFix, recordSide, trackForReplay, distanceMeters } = require('../server/game.js');

const START = { latitude: 39.19, longitude: -96.58 };
const METRES_PER_DEGREE = 111_195;
// `metres` north of START
const north = (metres) => ({ latitude: START.latitude + metres / METRES_PER_DEGREE, longitude: START.longitude });

// ---- What the server keeps ----

test('a track keeps where a player went, and not every fix of them standing still', () => {
    const track = newTrack('Maya', false, 0);
    recordFix(track, START, 0);
    // Half a minute on the spot, the phone drifting a metre or two
    for (let second = 1; second <= 30; second++) recordFix(track, north(second % 3), second * 1000);
    assert.equal(track.points.length, 1, 'none of those is kept as a point');

    // Then off: the last fix on the spot goes in, so the replay has them stay until then
    recordFix(track, north(20), 31_000);
    assert.deepEqual(track.points.map(([at]) => at), [0, 30_000, 31_000]);
    assert.ok(distanceMeters({ latitude: track.points[1][1], longitude: track.points[1][2] }, START) < REPLAY.move_m);

    // Walking: every fix is far enough from the last
    for (let step = 1; step <= 5; step++) recordFix(track, north(20 + step * 4), 31_000 + step * 1000);
    assert.equal(track.points.length, 8);
    for (const [at, latitude, longitude] of track.points)
    {
        assert.ok(Number.isInteger(at));
        assert.equal(latitude, Math.round(latitude * 1e6) / 1e6, 'to six places: 0.1 m');
        assert.equal(longitude, Math.round(longitude * 1e6) / 1e6);
    }
});

test('what is sent has the fix a still player ended on, and nothing else of the bookkeeping', () => {
    const track = newTrack('Maya', false, 0);
    recordFix(track, START, 0);
    recordFix(track, north(1), 60_000);
    const sent = trackForReplay(7, track);
    assert.deepEqual(Object.keys(sent).sort(), ['jams', 'name', 'player_id', 'points', 'sides']);
    assert.deepEqual(sent.points.map(([at]) => at), [0, 60_000], 'still there a minute later');
    assert.equal(track.points.length, 1, 'the track itself is left as it was');
    assert.deepEqual([sent.player_id, sent.name], [7, 'Maya']);
});

test('a very long track is thinned, keeping its start, its end and its shape', () => {
    const track = newTrack('Maya', false, 0);
    const fixes = REPLAY.max_points * 4;
    for (let i = 0; i < fixes; i++) recordFix(track, north(i * 5), i * 1000);
    assert.ok(track.points.length <= REPLAY.max_points, `${track.points.length} points`);
    assert.ok(track.points.length > REPLAY.max_points / 2 - 1);
    assert.equal(track.points[0][0], 0);
    assert.equal(track.points[track.points.length - 1][0], (fixes - 1) * 1000);
    for (let i = 1; i < track.points.length; i++) assert.ok(track.points[i][0] > track.points[i - 1][0], 'in order');
    // Anywhere along it, the replay is within a few metres of where they were
    for (const at of [1000, 777_000, 2_500_500, (fixes - 2) * 1000])
    {
        const where = positionAt(track.points, at);
        assert.ok(distanceMeters(where, north((at / 1000) * 5)) < 1, `at ${at}`);
    }
});

test('a side is noted only when it changes', () => {
    const track = newTrack('Maya', false, 0);
    recordSide(track, false, 5000);
    assert.deepEqual(track.sides, [[0, false]]);
    recordSide(track, true, 90_000);
    recordSide(track, true, 95_000);
    assert.deepEqual(track.sides, [[0, false], [90_000, true]]);
    // (the host puts them back)
    recordSide(track, false, 120_000);
    assert.deepEqual(track.sides, [[0, false], [90_000, true], [120_000, false]]);
});

// ---- What the phone makes of it ----

const POINTS = [[10_000, 39.19, -96.58], [20_000, 39.191, -96.58], [20_000, 39.191, -96.579], [40_000, 39.193, -96.579]];

test('a player is on the line between the fixes either side of a moment', () => {
    assert.equal(positionAt(POINTS, 9999), null, 'nowhere before their first fix');
    assert.equal(positionAt([], 5000), null);
    assert.deepEqual(positionAt(POINTS, 10_000), { latitude: 39.19, longitude: -96.58 });
    const halfway = positionAt(POINTS, 15_000);
    assert.ok(Math.abs(halfway.latitude - 39.1905) < 1e-9 && halfway.longitude === -96.58);
    // Two fixes at one moment: the later one, and no dividing by zero
    assert.deepEqual(positionAt(POINTS, 20_000), { latitude: 39.191, longitude: -96.579 });
    const later = positionAt(POINTS, 30_000);
    assert.ok(Math.abs(later.latitude - 39.192) < 1e-9);
    assert.deepEqual(positionAt(POINTS, 999_000), { latitude: 39.193, longitude: -96.579 }, 'after the last fix: where it left them');
});

test('the side and the jammer at a moment', () => {
    const sides = [[0, false], [90_000, true]];
    assert.equal(seekingAt(sides, 0), false);
    assert.equal(seekingAt(sides, 89_999), false);
    assert.equal(seekingAt(sides, 90_000), true);
    assert.equal(seekingAt(sides, 500_000), true);
    // Someone who came in late is on their first side before that, too
    assert.equal(seekingAt([[30_000, true]], 0), true);

    const jams = [[10_000, 20_000], [50_000, 60_000]];
    assert.deepEqual([9999, 10_000, 19_999, 20_000, 55_000, 70_000].map((at) => jammingAt(jams, at)), [false, true, true, false, true, false]);
    assert.equal(jammingAt([], 5000), false);
});

test('the way a player came is one line for each stretch on a side', () => {
    const track = { sides: [[0, false], [30_000, true]], jams: [], points: POINTS };
    assert.deepEqual(trailsUntil(track, 5000), [], 'no line before they were anywhere');

    // As a hider, part of the way
    const early = trailsUntil(track, 15_000);
    assert.equal(early.length, 1);
    assert.equal(early[0].seeker, false);
    assert.deepEqual(early[0].path[0], [39.19, -96.58]);
    assert.ok(Math.abs(early[0].path[1][0] - 39.1905) < 1e-9, 'the line ends where they are now');

    // Caught at 30 s: a hider's line to there and a seeker's from it, meeting
    const whole = trailsUntil(track, 40_000);
    assert.deepEqual(whole.map((trail) => trail.seeker), [false, true]);
    assert.deepEqual(whole[0].path[whole[0].path.length - 1], whole[1].path[0]);
    assert.ok(Math.abs(whole[1].path[0][0] - 39.192) < 1e-9);
    assert.deepEqual(whole[1].path[whole[1].path.length - 1], [39.193, -96.579]);
    // Every fix is on one line or the other
    assert.equal(whole[0].path.length + whole[1].path.length, POINTS.length + 2);

    // Going back in the replay takes the seeker's line away again
    assert.equal(trailsUntil(track, 29_000).length, 1);
});

test('what happened in a game, in order, on the clock of the replay', () => {
    const game = {
        started_at: 1_000_000,
        head_start_ends_at: 1_060_000,
        ended_at: 1_400_000,
        found: [{ player_id: 2, name: 'Maya', at: 1_200_000 }, { player_id: 3, name: 'Priya', at: 1_400_000 }]
    };
    const replay = { players: [{ player_id: 3, name: 'Priya', sides: [[0, false]], jams: [[100_000, 160_000]], points: [] }] };
    const names = new Map([[2, 'Maya M']]);
    const events = replayEvents(game, replay, (id) => names.get(id) ?? null);
    assert.equal(replayLength(game), 400_000);
    assert.deepEqual(events.map((event) => [event.at, event.kind]), [
        [0, 'start'], [60_000, 'release'], [100_000, 'jam'], [200_000, 'found'], [400_000, 'found'], [400_000, 'end']
    ]);
    assert.equal(events[3].name, 'Maya M', 'the name they have now');
    assert.equal(events[4].name, 'Priya', 'or the one they left with');
    assert.equal(events[2].name, 'Priya');

    // No head start, nobody found, no replay yet: the start and the end
    assert.deepEqual(replayEvents({ started_at: 5, head_start_ends_at: 5, ended_at: 1005, found: [] }, null).map((event) => event.kind), ['start', 'end']);
    assert.equal(replayLength(null), 0);
    assert.equal(replayLength({ started_at: 10, ended_at: null }), 0);
});

test('the clock is the one the results use: from when the seekers set off', () => {
    // A minute's head start: it counts down to the release, then up
    assert.deepEqual([0, 500, 59_000, 59_999].map((at) => replayClock(at, 60_000)), ['−1:00', '−1:00', '−0:01', '−0:01']);
    assert.deepEqual([60_000, 60_999, 61_000, 125_400, 3_725_000].map((at) => replayClock(at, 60_000)), ['0:00', '0:01', '0:01', '1:06', '1:01:05']);
    // A find 65.4 s after the release reads as the results list has it
    assert.equal(replayClock(125_400, 60_000), formatClock(65_400));
    // No head start
    assert.deepEqual([0, 999, 1000, 600_000].map((at) => replayClock(at, 0)), ['0:00', '0:01', '0:01', '10:00']);
});

test('a replay opens fast enough to show the whole game in under a minute', () => {
    assert.equal(replaySpeed(30_000), 1, 'a short game plays as it was');
    assert.equal(replaySpeed(0), 1);
    for (const minutes of [2, 5, 10, 20, 45, 90])
    {
        const length = minutes * 60_000;
        const speed = replaySpeed(length);
        assert.ok(REPLAY_SPEEDS.includes(speed));
        assert.ok(length / speed <= 46_000, `${minutes} min at ${speed}×`);
        assert.ok(length / speed > 20_000, `${minutes} min at ${speed}×: not over in a blink`);
    }
    assert.equal(replaySpeed(10 * 3_600_000), REPLAY_SPEEDS[REPLAY_SPEEDS.length - 1], 'the fastest there is, for a very long one');
});
