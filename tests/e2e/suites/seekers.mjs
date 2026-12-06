// Nobody picks a side: the host sets how many seek, and the game picks them at random when it starts
import { SHOT, createLobby, join } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const sheet = (id) => `ion-modal.show-modal [data-testid="${id}"]`;
const hint = (page) => text(page, '[data-testid="start-hint"]');
const hintIs = (page, re) => waitFor(page, (src) => new RegExp(src).test(document.querySelector('[data-testid="start-hint"]')?.innerText || ''), re.source);
const startDisabled = (page) => page.locator('[data-testid="start-game"]').evaluate((button) => button.disabled || button.classList.contains('button-disabled'));
const listed = async (page) => (await text(page, '[data-testid="lobby-players"]')).replace(/\s+/g, ' ');
const role = (page) => text(page, '[data-testid="game-role"]');
// Every toast a phone shows, kept: the one at the start is gone again in a few seconds
const keepToasts = (page) => page.evaluate(() =>
{
  window.__toasts = [];
  const note = () => document.querySelectorAll('ion-toast').forEach((toast) => { if (toast.message && !window.__toasts.includes(toast.message)) window.__toasts.push(toast.message); });
  new MutationObserver(note).observe(document.body, { childList: true, subtree: true, attributes: true });
});
const toasts = (page) => page.evaluate(() => window.__toasts);

// (no player here is named as a seeker, so the test server leaves the pick to chance, as the real one does)
const HERE = { latitude: 39.19, longitude: -96.58 };
const id = await createLobby('Random seekers');
const hank = await join(browser, id, HERE, { name: 'Hank', host: true });

// --- The lobby: no side to pick, and one player can't play ---
check(await hank.page.locator('[data-testid="role-seeker"], [data-testid="role-hider"], .role-switcher').count() === 0, 'the lobby has no role switch');
check(/^1 seeker ·/.test(await text(hank.page, '[data-testid="settings-summary"]')), 'the settings row starts with how many seek', await text(hank.page, '[data-testid="settings-summary"]'));
check(await startDisabled(hank.page), 'one player alone can\'t start');
check(/Needs at least 2 players/.test(await hint(hank.page)), 'and is told why', await hint(hank.page));

const maya = await join(browser, id, { latitude: 39.1903, longitude: -96.58 }, { name: 'Maya' });
check(await hintIs(hank.page, /1 seeker will be picked at random/), 'with two, the host is told one will be picked', await hint(hank.page));
check(!(await startDisabled(hank.page)), 'and can start');
check(/1 seeker will be picked at random/.test(await hint(maya.page)), 'a guest is told too', await hint(maya.page));
check(/Waiting for Hank to start the game/.test(await text(maya.page, '[data-testid="waiting-for-host"]')), 'under who they are waiting for');
check(!/Seeker|Hider/.test(await listed(hank.page)), 'nobody in the list has a side yet', await listed(hank.page));
await hank.page.screenshot({ path: `${SHOT}/seekers-lobby-host.png` });
await maya.page.screenshot({ path: `${SHOT}/seekers-lobby-guest.png` });

// The host's menu for a player: no moving anyone to a side before the game
await hank.page.locator('[data-testid="player-menu"]').first().click();
await hank.page.waitForSelector('ion-action-sheet.player-actions button');
await hank.page.waitForTimeout(400);
const lobbyActions = await hank.page.locator('ion-action-sheet.player-actions button').allInnerTexts();
check(!lobbyActions.some((label) => /seeker|hider/i.test(label)) && lobbyActions.some((label) => /Make host/.test(label)), 'the host\'s player menu offers no side in the lobby', JSON.stringify(lobbyActions));
await hank.page.locator('ion-action-sheet.player-actions button', { hasText: 'Cancel' }).click();
await waitFor(hank.page, () => !document.querySelector('ion-action-sheet.player-actions:not(.overlay-hidden)'));

// And the chat has no sides to switch between
await maya.page.locator('[data-testid="chat-btn"]').click();
await maya.page.waitForSelector('ion-modal.show-modal [data-testid="chat-close"]');
check(await maya.page.locator('[data-testid="chat-tabs"]').count() === 0, 'before the game the chat has no side tab');
await maya.page.locator('[data-testid="chat-close"]').click();
await waitFor(maya.page, () => !document.querySelector('ion-modal.show-modal [data-testid="chat-close"]'));

// --- The setting: how many seek ---
await hank.page.locator('[data-testid="settings-row"]').click();
await hank.page.waitForSelector(sheet('seeker-count'));
await hank.page.waitForTimeout(400);
check(await hank.page.locator(sheet('seeker-count')).evaluate((select) => select.value) === 1, 'one seeker by default');
check(/One player is picked at random.*at least 2 players/s.test(await text(hank.page, sheet('seeker-count-note'))), 'the note says how they are chosen', await text(hank.page, sheet('seeker-count-note')));
await hank.page.screenshot({ path: `${SHOT}/seekers-setting.png` });
await hank.page.locator(sheet('seeker-count')).click();
await hank.page.locator('ion-action-sheet:not(.overlay-hidden) button').filter({ hasText: /^2$/ }).click();
check(await waitFor(hank.page, () => /2 players are picked at random.*at least 3 players/s.test(document.querySelector('ion-modal.show-modal [data-testid="seeker-count-note"]')?.innerText || '')), 'changed to two, the note follows');
await hank.page.locator('[data-testid="settings-save"]').click();
check(await waitFor(maya.page, () => /^2 seekers ·/.test(document.querySelector('[data-testid="settings-summary"]')?.innerText || '')), 'everyone\'s settings row says two seekers');

// Two seekers need a third player to find
check(await hintIs(hank.page, /Needs at least 3 players for 2 seekers/), 'two players are too few for two seekers', await hint(hank.page));
check(await startDisabled(hank.page), 'so the game can\'t start');
const priya = await join(browser, id, { latitude: 39.1906, longitude: -96.58 }, { name: 'Priya' });
check(await hintIs(hank.page, /2 seekers will be picked at random/), 'a third player makes it possible', await hint(hank.page));
check(!(await startDisabled(hank.page)), 'and Start game comes on');
// A guest can see the setting, not change it
await priya.page.locator('[data-testid="settings-row"]').click();
await priya.page.waitForSelector(sheet('seeker-count'));
check(await priya.page.locator(sheet('seeker-count')).evaluate((select) => select.disabled), 'only the host can change how many seek');
await priya.page.locator('[data-testid="settings-cancel"]').click();
await waitFor(priya.page, () => !document.querySelector('ion-modal.show-modal [data-testid="seeker-count"]'));

// --- Starting: the game picks two of the three ---
const phones = [['Hank', hank.page], ['Maya', maya.page], ['Priya', priya.page]];
for (const [, page] of phones) await keepToasts(page);
await hank.page.locator('[data-testid="start-game"]').click();
for (const [, page] of phones) await page.waitForSelector('[data-phase="playing"]', { timeout: 8000 });
await hank.page.waitForTimeout(800);
const roles = new Map();
for (const [name, page] of phones) roles.set(name, (await role(page)).trim());
const seekers = [...roles].filter(([, side]) => side === 'Seeker').map(([name]) => name);
const hiders = [...roles].filter(([, side]) => side === 'Hider').map(([name]) => name);
check(seekers.length === 2 && hiders.length === 1, 'two phones are seekers and one is a hider', JSON.stringify([...roles]));
for (const [name, page] of phones) {
  const told = await toasts(page);
  const wanted = roles.get(name) === 'Seeker' ? /You were picked to seek/ : /You’re hiding/;
  check(told.some((message) => wanted.test(message)), `${name} is told which side they are on`, JSON.stringify(told));
}
const hider = phones.find(([name]) => name === hiders[0])?.[1] ?? priya.page;
const seeker = phones.find(([name]) => name === seekers[0])?.[1] ?? hank.page;
check(await hider.locator('[data-testid="hider-screen"]').count() === 1, 'the hider gets the hider\'s screen');
check(await seeker.locator('[data-testid="hider-screen"]').count() === 0, 'and a seeker the seeker\'s');
await seeker.screenshot({ path: `${SHOT}/seekers-picked-seeker.png` });
await hider.screenshot({ path: `${SHOT}/seekers-picked-hider.png` });

// In the game the list says who is who, and the host can move a player across
await hank.page.locator('[data-testid="players-btn"]').click();
await hank.page.waitForSelector('ion-modal.show-modal [data-testid="lobby-players"]');
const inGame = (await text(hank.page, 'ion-modal.show-modal [data-testid="lobby-players"]')).replace(/\s+/g, ' ');
check((inGame.match(/Seeker/g) ?? []).length === 2 && (inGame.match(/Hider/g) ?? []).length === 1, 'the player list now shows the sides', inGame);
await hank.page.locator('ion-modal.show-modal [data-testid="player-menu"]').first().click();
await hank.page.waitForSelector('ion-action-sheet.player-actions button');
await hank.page.waitForTimeout(400);
const gameActions = await hank.page.locator('ion-action-sheet.player-actions button').allInnerTexts();
check(gameActions.some((label) => /Make a (seeker|hider)/.test(label)), 'during a game the host can move a player to the other side', JSON.stringify(gameActions));
await hank.page.locator('ion-action-sheet.player-actions button', { hasText: 'Cancel' }).click();
await waitFor(hank.page, () => !document.querySelector('ion-action-sheet.player-actions:not(.overlay-hidden)'));
await hank.page.locator('[data-testid="players-close"]').click();
await waitFor(hank.page, () => !document.querySelector('ion-modal.show-modal [data-testid="players-close"]'));

// The chat has its side tab now
await hider.locator('[data-testid="chat-btn"]').click();
await hider.waitForSelector('ion-modal.show-modal [data-testid="chat-tabs"]');
check(await hider.locator('[data-testid="chat-tabs"]').getAttribute('data-side') === 'hiders', 'in the game the chat has the side\'s own tab');
await hider.locator('[data-testid="chat-close"]').click();
await waitFor(hider, () => !document.querySelector('ion-modal.show-modal [data-testid="chat-close"]'));

// --- The next game picks again ---
await hank.page.locator('[data-testid="menu-btn"]').click();
await hank.page.locator('ion-popover.lobby-menu [data-testid="end-game-btn"]').click();
await hank.page.locator('ion-alert.end-alert button', { hasText: 'End game' }).click();
await hank.page.waitForSelector('[data-phase="ended"]');
await hank.page.locator('[data-testid="reset-game"]').click();
for (const [, page] of phones) await page.waitForSelector('[data-phase="lobby"]', { timeout: 8000 });
check(!/Seeker|Hider/.test(await listed(maya.page)), 'back in the lobby nobody is on a side', await listed(maya.page));
check(await hintIs(hank.page, /2 seekers will be picked at random/), 'and two will be picked again', await hint(hank.page));

// Over a few games it isn't always the same two (three players, two seekers: three ways to fall)
const seen = new Set([[...seekers].sort().join('+')]);
for (let round = 0; round < 14 && seen.size < 2; round++) {
  await hank.page.locator('[data-testid="start-game"]').click();
  for (const [, page] of phones) await page.waitForSelector('[data-phase="playing"]', { timeout: 8000 });
  const now = [];
  for (const [name, page] of phones) if ((await role(page)).trim() === 'Seeker') now.push(name);
  if (now.length !== 2) check(false, 'every game has two seekers', JSON.stringify(now));
  seen.add(now.sort().join('+'));
  await hank.page.evaluate(async () => {
    await window.__manhuntSocket.timeout(4000).emitWithAck('end-game');
    await window.__manhuntSocket.timeout(4000).emitWithAck('reset-game');
  });
  for (const [, page] of phones) await page.waitForSelector('[data-phase="lobby"]', { timeout: 8000 });
}
check(seen.size >= 2, 'the seekers aren\'t the same every game', JSON.stringify([...seen]));

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
