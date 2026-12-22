// The QR code a seeker shows (src/utils/tagCode.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagCodeText, parseTagCode } from '../src/utils/tagCode.js';

test('a tag code reads back, and nothing else passes for one', () => {
    assert.equal(parseTagCode(tagCodeText('0F3A')), '0F3A');
    assert.equal(parseTagCode(` ${tagCodeText('0F3A')}\n`), '0F3A');
    for (const other of [null, '', '0F3A', 'MANHUNT:TAG:', 'MANHUNT:TAG:xyz', 'https://manhunt.example/lobby/0F3A']) assert.equal(parseTagCode(other), null, String(other));
    assert.match(tagCodeText('0F3A'), /^[0-9A-Z:]+$/, 'only what a QR code packs tightly');
});
