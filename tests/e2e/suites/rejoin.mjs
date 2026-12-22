// Coming back: a player who drops out of a game or leaves it is the same
// player again, by themselves or through "Rejoin a game" on the home page
import { BASE, SHOT, createLobby, join, passGate, startGame, tag, NEW } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const shot = (page, name) => page.screenshot({ path: `${SHOT}/rejoin-${name}.png` });
const HERE = { latitude: 39.19, longitude: -96.58 };
const NEAR = { latitude: 39.1903, longitude: -96.58 };

// Everyone who is disconnected has been for this long
const away = async (lobby_id, away_min) => {
  const res = await fetch(process.env.E2E_CONTROL, { method: 'POST', body: JSON.stringify({ lobby_id, away_min }) });
  if (!res.ok) throw new Error(`Couldn't age the lobby: ${res.status}`);
};
const send = (page, event, payload) => page.evaluate(([e, p]) => window.__manhuntSocket.timeout(4000).emitWithAck(e, p), [event, payload]);
// Who this page's player is, as the server says when it joins
const self = async (page) => {
  await page.waitForFunction(() => window.__manhuntSocket?.connected, null, { timeout: 8000 });
  const answer = await send(page, 'update-player', { name: 'Maya' });
  return { id: answer.player_data?.player_id, seeker: answer.player_data?.is_seeker };
};
const playersSeen = (page) => page.evaluate(() => new Promise((resolve) => {
  window.__manhuntSocket.once('lobby-state', (s) => resolve(s.players.map((p) => [p.name, p.connected])));
}));
const rows = (page) => page.locator('[data-testid="rejoin-row"]').evaluateAll((items) => items.map((li) => [li.dataset.lobby, li.querySelector('.rejoin-name').innerText, li.querySelector('.rejoin-about').innerText]));
const leave = async (page) => {
  await page.locator('[data-testid="menu-btn"]').click();
  await page.waitForSelector('ion-popover.lobby-menu [data-testid="leave-btn"]');
  await page.waitForTimeout(400);
  await page.locator('[data-testid="leave-btn"]').click();
  await page.waitForSelector('ion-alert.leave-alert button');
  await page.waitForTimeout(300);
};

const id = await createLobby('Riverside Park');
const host = await join(browser, id, HERE, { name: 'Hank', host: true, seeker: true });
const maya = await join(browser, id, NEAR, { name: 'Maya' });
const priya = await join(browser, id, NEAR, { name: 'Priya' });
await startGame(host.page, maya.page, priya.page);
await tag(maya.page, host.page);
await waitFor(maya.page, () => document.querySelector('[data-testid="game-role"]')?.innerText === 'Seeker');
const was = await self(maya.page);
check(was.seeker === true, 'Maya is found, and seeks');

// --- Gone for half an hour of the game, then back on the home page ---
await maya.page.goto('about:blank');
await host.page.waitForTimeout(500);
await away(id, 30);
check(JSON.stringify(await playersSeen(host.page)).includes('["Maya",false]'), 'half an hour later she is still in the game, offline');
await maya.page.goto(BASE);
await maya.page.waitForSelector('[data-testid="rejoin-row"]');
let list = await rows(maya.page);
check(list.length === 1 && list[0][0] === id && list[0][1] === 'Riverside Park' && list[0][2] === 'Game in progress', 'the home page offers the game', JSON.stringify(list));
await maya.page.waitForTimeout(400);
await shot(maya.page, 'home');
await maya.page.locator('[data-testid="home-rejoin-btn"]').click();
await passGate(maya.page);
check(await waitFor(maya.page, () => document.querySelector('[data-phase="playing"]')), 'one tap puts her back in it');
let now = await self(maya.page);
check(now.id === was.id && now.seeker, 'as the same player, still a seeker', JSON.stringify([was, now]));

// --- Leaving by mistake ---
await leave(maya.page);
check(/rejoin from Home/i.test(await maya.page.locator('ion-alert.leave-alert').innerText()), 'the question says leaving can be undone');
await maya.page.locator('ion-alert.leave-alert button', { hasText: /^Leave$/ }).click();
await maya.page.waitForSelector('[data-testid="rejoin-row"]');
check((await rows(maya.page))[0][2] === 'Game in progress', 'having left, the home page offers it at once');

// --- Two lobbies at once, newest first, and no others' ---
const second = await createLobby('Campus');
await maya.page.goto(`${BASE}/lobby/${second}`);
await passGate(maya.page);
await maya.page.waitForSelector('[data-testid="lobby-page"]');
await maya.page.goto(BASE);
await maya.page.waitForSelector('[data-testid="rejoin-row"]');
list = await rows(maya.page);
check(JSON.stringify(list.map((r) => r[1])) === JSON.stringify(['Campus', 'Riverside Park']), 'every lobby she left that is still going is there', JSON.stringify(list));
check(/Waiting to start/.test(list[0][2]), 'each says how it stands', list[0][2]);
await maya.page.waitForTimeout(400);
await shot(maya.page, 'home-two');

// --- The card grows into the room on the screen, and no further: then they scroll ---
// (the new design has the two fields under the list, not two cards over it; the list is still measured last)
const cards = () => maya.page.evaluate((parts) => parts.flatMap((part) => [...document.querySelectorAll(part)]).map((card) => {
  const box = card.getBoundingClientRect();
  return { rejoin: card.dataset.testid === 'rejoin-card', top: Math.round(box.top), height: Math.round(box.height), width: Math.round(box.width), bottom: Math.round(box.bottom) };
}), NEW ? ['.nd-way', '[data-testid="rejoin-card"]'] : ['.home-cards > ion-card']);
const thumb = () => maya.page.locator('[data-testid="scroll-thumb"]').evaluate((el) => {
  const [bar, list] = [el.getBoundingClientRect(), el.parentElement.getBoundingClientRect()];
  return { shown: getComputedStyle(el).display !== 'none', width: bar.width, top: Math.round(bar.top - list.top), left: Math.round(list.bottom - bar.bottom) };
});
const pageScrolls = () => maya.page.evaluate(async () => {
  const el = await document.querySelector('[data-testid="home-page"] ion-content').getScrollElement();
  return el.scrollHeight > el.clientHeight;
});
let sizes = await cards();
check(sizes.length === 3 && sizes[2].rejoin && sizes.every((c) => c.width === sizes[0].width) && sizes[0].height === sizes[1].height, 'it is as wide as the other two', JSON.stringify(sizes));
check(sizes[2].height >= sizes[0].height && !(await thumb()).shown, 'with room for both lobbies, and no scroll bar', JSON.stringify([sizes, await thumb()]));
const others = sizes[0].height;
const more = [];
for (let i = 1; i <= 7; i++) more.push(await createLobby(`Extra lobby number ${i}`));
await maya.page.evaluate((ids) => ids.forEach((one) => localStorage.setItem(`manhunt_lobby_${one}`, JSON.stringify({ timestamp: Date.now() - 60 * 60 * 1000 }))), more);
await maya.page.reload();
await waitFor(maya.page, () => document.querySelectorAll('[data-testid="rejoin-row"]').length === 9);
sizes = await cards();
const versionTop = await maya.page.locator('[data-testid="app-version"] p').first().evaluate((el) => Math.round(el.getBoundingClientRect().top));
check(sizes[2].height > others && sizes[2].bottom <= (NEW ? sizes[0].top : versionTop) && (!NEW || sizes[2].top >= 0) && !(await pageScrolls()), 'with nine it takes the room that is left, and no more', JSON.stringify([sizes, versionTop]));
check(sizes[0].height === others && sizes[1].height === others, 'and the other two are as they were', JSON.stringify(sizes));
let bar = await thumb();
check(bar.shown && bar.width <= 4 && bar.top === 0 && bar.left > 0, 'a thin bar says there are more', JSON.stringify(bar));
const last = maya.page.locator('[data-testid="home-rejoin-btn"]').last();
await maya.page.waitForTimeout(400);
await shot(maya.page, 'home-many');
await last.scrollIntoViewIfNeeded();
const scrolled = await maya.page.locator('.rejoin-list').evaluate((el) => {
  const list = el.getBoundingClientRect();
  const button = el.querySelector('.rejoin-row:last-child ion-button').getBoundingClientRect();
  return { top: el.scrollTop, inside: button.top >= list.top - 1 && button.bottom <= list.bottom + 1 };
});
check(scrolled.top > 0 && scrolled.inside, 'they scroll inside it, down to the last', JSON.stringify(scrolled));
await maya.page.locator('.rejoin-list').evaluate((el) => { el.scrollTop = el.scrollHeight; });
await maya.page.waitForTimeout(200);
bar = await thumb();
check(bar.top > 0 && bar.left === 0, 'and the bar goes down with them', JSON.stringify(bar));
// A short screen: no room left, so the card is the size of the others
await maya.page.setViewportSize({ width: 320, height: 568 });
await maya.page.waitForTimeout(300);
sizes = await cards();
check((NEW ? sizes[2].height >= 56 && sizes[2].bottom <= sizes[0].top && sizes[1].bottom <= 568 : sizes.every((c) => c.height === sizes[0].height)) && (await thumb()).shown, 'on a small phone it gives way to the other two', JSON.stringify(sizes));
await maya.page.setViewportSize({ width: 390, height: 844 });
await maya.page.evaluate((ids) => ids.forEach((one) => localStorage.removeItem(`manhunt_lobby_${one}`)), more);

// --- A lobby everybody has gone from closes, and goes from the list ---
await maya.page.waitForTimeout(500);
await away(second, 6);
await maya.page.reload();
check(await waitFor(maya.page, () => document.querySelectorAll('[data-testid="rejoin-row"]').length === 1), 'a lobby that has closed is gone from it');
check(await maya.page.evaluate((key) => localStorage.getItem(key), `manhunt_lobby_${second}`) === null, 'and from the phone');

// --- The round ends without her: the screen, closed by accident, and the way back ---
await away(id, 6);
await host.page.evaluate(() => window.__manhuntSocket.timeout(4000).emitWithAck('end-game', {}));
await maya.page.goto(`${BASE}/lobby/${id}`);
await maya.page.waitForSelector('[data-testid="timeout-page"]');
await shot(maya.page, 'expired');
await maya.page.locator('[data-testid="home-btn"]').click();
await maya.page.waitForSelector('[data-testid="rejoin-row"]');
list = await rows(maya.page);
check(list.length === 1 && list[0][2] === 'Round over', 'after "Session expired" and Go home, the lobby is still offered', JSON.stringify(list));
await maya.page.locator('[data-testid="home-rejoin-btn"]').click();
await passGate(maya.page);
check(await waitFor(maya.page, () => document.querySelector('[data-testid="lobby-page"]')), 'and goes straight in');
now = await self(maya.page);
check(now.id !== was.id, 'as a new player', JSON.stringify(now));

// --- Removed by the host: not offered ---
await send(host.page, 'kick-player', { player_id: now.id });
await maya.page.waitForSelector('[data-testid="kicked-page"]');
await maya.page.locator('[data-testid="home-btn"]').click();
await maya.page.waitForSelector('[data-testid="home-page"]');
await maya.page.waitForTimeout(1000);
check(await maya.page.locator('[data-testid="rejoin-card"]').count() === 0, 'a player the host removed is not offered the lobby');

await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
