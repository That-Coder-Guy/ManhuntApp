import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearestFirst } from '../src/new/order.js';
import { playAreaStatus } from '../src/utils/game.js';

const at = (distances) => new Map(Object.entries(distances));

test('the seeker\'s list starts nearest first, the unknown last', () =>
{
    assert.deepEqual(nearestFirst([], at({ a: 90, b: null, c: 12, d: 40 })), ['c', 'd', 'a', 'b']);
});

test('two at about the same distance don\'t swap back and forth', () =>
{
    assert.deepEqual(nearestFirst(['a', 'b'], at({ a: 43, b: 40 })), ['a', 'b']);
    assert.deepEqual(nearestFirst(['a', 'b'], at({ a: 46, b: 40 })), ['b', 'a']);
});

test('a row of small differences never leaves the nearest at the bottom', () =>
{
    // Each only 4 m nearer than the one above, yet the last by 12 m
    assert.deepEqual(nearestFirst(['a', 'b', 'c', 'd'], at({ a: 16, b: 12, c: 8, d: 4 })), ['d', 'c', 'b', 'a']);
});

test('someone new goes to their place, and someone gone leaves the rest be', () =>
{
    assert.deepEqual(nearestFirst(['a', 'b'], at({ a: 20, b: 60, c: 30 })), ['a', 'c', 'b']);
    assert.deepEqual(nearestFirst(['a', 'b', 'c'], at({ a: 22, c: 20 })), ['a', 'c']);
});

test('losing a hider\'s position moves them down; two unknown stay as they were', () =>
{
    assert.deepEqual(nearestFirst(['a', 'b'], at({ a: null, b: 300 })), ['b', 'a']);
    assert.deepEqual(nearestFirst(['b', 'a'], at({ a: null, b: null })), ['b', 'a']);
});

test('outside the play area, the way back is a bearing as well as a word', () =>
{
    const fence = { points: [[39.19, -96.581], [39.191, -96.581], [39.191, -96.579], [39.19, -96.579]].map(([latitude, longitude]) => ({ latitude, longitude })) };
    const north = playAreaStatus(fence, { latitude: 39.193, longitude: -96.58 });
    assert.equal(north.directionBack, 'S');
    assert.ok(Math.abs(north.bearingBack - 180) < 1, String(north.bearingBack));
    const east = playAreaStatus(fence, { latitude: 39.1905, longitude: -96.575 });
    assert.ok(Math.abs(east.bearingBack - 270) < 1, String(east.bearingBack));
});
