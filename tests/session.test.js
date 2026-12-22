// The lobbies a phone remembers (src/utils/session.js)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Enough of localStorage: the entries are its own keys, as in a browser
class Storage {
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
    setItem(key, value) { this[key] = String(value); }
    removeItem(key) { delete this[key]; }
}
beforeEach(() => { globalThis.localStorage = new Storage(); });

const { listSessions, loadSession, updateSession, clearSession } = await import('../src/utils/session.js');
const store = (id, data) => globalThis.localStorage.setItem(`manhunt_lobby_${id}`, JSON.stringify(data));

test('lists the lobbies this phone has been in, newest first', () => {
    const now = Date.now();
    store('old', { playerToken: 'a', timestamp: now - 5000 });
    store('new', { playerToken: 'b', hostKey: 'k', timestamp: now });
    store('expired', { playerToken: 'c', timestamp: now - 25 * 60 * 60 * 1000 });
    globalThis.localStorage.setItem('manhunt_lobby_broken', '{');
    globalThis.localStorage.setItem('manhunt.textSize', 'large');
    assert.deepEqual(listSessions(), [{ lobbyId: 'new', playerToken: 'b' }, { lobbyId: 'old', playerToken: 'a' }]);
});

test('a dead token is forgotten, but not the lobby or the host key', () => {
    updateSession('one', { playerToken: 'a' });
    updateSession('two', { playerToken: 'b', hostKey: 'k' });
    clearSession('one');
    clearSession('two');
    assert.deepEqual(listSessions().map((s) => s.lobbyId).sort(), ['one', 'two'], 'still offered on the home page');
    assert.deepEqual(loadSession('one'), { playerToken: null, hostKey: null });
    assert.deepEqual(loadSession('two'), { playerToken: null, hostKey: 'k' });
    clearSession('two', { everything: true });
    assert.deepEqual(listSessions().map((s) => s.lobbyId), ['one']);
});

test('storage that throws is an empty list', () => {
    globalThis.localStorage = new Proxy({}, { ownKeys() { throw new Error('denied'); }, get() { throw new Error('denied'); } });
    assert.deepEqual(listSessions(), []);
});
