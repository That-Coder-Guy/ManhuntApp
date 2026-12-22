// The new design (Settings, Appearance): the switch, and what it promises.
// It turns the design on itself, so it says the same whichever run it's in
import { BASE, SHOT, createLobby, exactPositions, join, showTagCode, startGame } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

let failures = 0;
const check = (ok, name, detail) => { console.log(`${ok ? '✓' : '✗'} ${name}${ok || detail === undefined ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const waitFor = (page, fn, arg = null, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const $ = (page, id) => page.locator(`[data-testid="${id}"]`);
const errors = [];
const listen = (page) => page.on('pageerror', (error) => errors.push(error.message));

const browser = await chromium.launch();

// --- The switch: off to begin with, on at once, remembered, and off again ---
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  listen(page);
  const isNew = () => page.evaluate(() => document.documentElement.classList.contains('design-new'));
  await page.goto(`${BASE}/settings`);
  await $(page, 'toggle-design').waitFor();
  check(!(await isNew()) && await $(page, 'toggle-design').evaluate((t) => !t.checked), 'the classic design is what a phone starts with');
  await $(page, 'toggle-design').click();
  check(await waitFor(page, () => document.documentElement.classList.contains('design-new')), 'the switch changes it at once, without a reload');
  await page.reload();
  await $(page, 'toggle-design').waitFor();
  check(await isNew() && await $(page, 'toggle-design').evaluate((t) => t.checked), 'and it is remembered');
  await page.goto(BASE);
  check(await page.locator('.nd-home').isVisible().catch(() => false) || await waitFor(page, () => !!document.querySelector('.nd-home')), 'the first page is the new one');
  await page.goto(`${BASE}/settings`);
  await $(page, 'toggle-design').click();
  await page.goto(BASE);
  await $(page, 'create-btn').waitFor();
  check(await page.locator('.nd-home').count() === 0 && !(await isNew()), 'switched off, the classic one is back');
  await page.close();
}

const SEEKER = { latitude: 39.19, longitude: -96.58 };
const EAST = { latitude: 39.19, longitude: -96.5785 };       // ~129 m
const FAR_EAST = { latitude: 39.19, longitude: -96.5765 };   // ~302 m
const AREA = { points: [[39.188, -96.584], [39.193, -96.584], [39.193, -96.574], [39.188, -96.574]].map(([latitude, longitude]) => ({ latitude, longitude })) };
const send = (page, event, data) => page.evaluate(([e, d]) => window.__manhuntSocket.timeout(4000).emitWithAck(e, d), [event, data]);
// Walks there and stays a while: fixes are steadied, so one alone isn't believed
const goTo = async (player, { latitude, longitude }) => {
  for (let i = 0; i < 12; i++) {
    await player.ctx.setGeolocation({ latitude: latitude + (i % 2) * 0.000002, longitude });
    await player.page.waitForTimeout(500);
  }
};
const turnOn = async (page) => {
  await page.evaluate(() => localStorage.setItem('manhunt.design', 'new'));
  await page.reload();
  await page.waitForSelector('.nd-dock', { timeout: 15000 });
  await page.waitForSelector('[data-testid="gate-continue"]', { timeout: 2500 }).then(() => page.locator('[data-testid="gate-continue"]').click(), () => {});
  await page.waitForTimeout(500);
};
/** Where the dock's three buttons are */
const dock = (page) => page.evaluate(() => [...document.querySelectorAll('.nd-dock > button, .nd-dock ion-button')].map((b) => {
  const r = b.getBoundingClientRect();
  return [r.left, r.top, r.width, r.height].map(Math.round).join(',');
}).join(' | '));
/** Every button too small to hit, off the screen, or whose words don't fit it */
const unfit = (page) => page.evaluate(() => {
  const scrolls = document.querySelector('.nd-home')?.scrollHeight > innerHeight; // (the first page may, lying down)
  const root = [...document.querySelectorAll('ion-modal.show-modal')].at(-1) ?? document.querySelector('.ion-page:not(.ion-page-hidden)');
  const bad = [];
  for (const b of root.querySelectorAll('.nd-dock > button, .nd-dock ion-button, .nd-context button, .nd-context ion-item, .nd-context ion-segment-button, .nd-home button, .nd-home ion-button, .replay-controls button')) {
    const r = b.getBoundingClientRect();
    if (!r.width) continue;
    const says = (b.getAttribute('aria-label') || b.innerText || b.dataset.testid || '').trim().slice(0, 30);
    if (r.height < 44 || r.width < 44) bad.push(`${says}: ${Math.round(r.width)}×${Math.round(r.height)}`);
    if (r.left < -1 || r.right > innerWidth + 1 || (r.bottom > innerHeight + 1 && !scrolls)) bad.push(`${says}: off the screen`);
    // (an ion-button's words are clipped by the button inside it)
    if (b.scrollWidth > Math.ceil(r.width) + 1) bad.push(`${says}: ${b.scrollWidth} wide in ${Math.round(r.width)}`);
  }
  for (const hint of root.querySelectorAll('.nd-dock ion-button + .phase-footer-hint')) {
    if (getComputedStyle(hint).display === 'none') continue;
    const label = hint.previousElementSibling;
    const words = document.createRange();
    words.selectNodeContents(hint);
    const line = words.getBoundingClientRect();
    words.selectNodeContents(label);
    const labelBottom = words.getBoundingClientRect().bottom - parseFloat(getComputedStyle(label).fontSize) * 0.25; // (the space under its letters)
    if (line.top < labelBottom - 1) bad.push(`"${hint.innerText}" runs into the label over it`);
    if (line.bottom > label.getBoundingClientRect().bottom + 1) bad.push(`"${hint.innerText}" runs out of the button`);
  }
  return bad;
});

const id = await createLobby('New design');
const hank = await join(browser, id, SEEKER, { name: 'Hank', host: true, seeker: true });
const maya = await join(browser, id, EAST, { name: 'Maya' });
const priya = await join(browser, id, FAR_EAST, { name: 'Priya' });
for (const p of [hank, maya, priya]) { listen(p.page); }
await exactPositions(hank.page);
await send(hank.page, 'update-settings', { settings: { geofence: AREA, head_start_s: 0, time_limit_s: 1800 } });
await turnOn(hank.page);
await turnOn(maya.page);

// --- The dock stays put, whatever the screen ---
check(await $(hank.page, 'lobby-title').innerText() === 'New design', 'switched on in the middle of a lobby, it is the same lobby');
const before = await dock(hank.page);
check(before.split('|').length === 3, 'three buttons along the bottom', before);
const { wantSeeker } = await import('../lib/helpers.mjs');
await wantSeeker(hank.page, id); // (the reload gave Hank a new connection)
await startGame(hank.page, maya.page, priya.page);
await hank.page.waitForTimeout(600);
const places = [before, await dock(hank.page)];

// --- The list, nearest first; the dial; the map ---
check(await waitFor(hank.page, () => document.querySelectorAll('[data-testid="target-card"]').length === 2), 'the seeker has both hiders');
const names = () => hank.page.locator('[data-testid="target-name"]').allInnerTexts();
check(await waitFor(hank.page, () => document.querySelector('[data-testid="target-name"]')?.innerText === 'Maya'), 'the nearest first', JSON.stringify(await names()));
await goTo(maya, { latitude: 39.19, longitude: -96.5745 });
check(await waitFor(hank.page, () => document.querySelector('[data-testid="target-name"]')?.innerText === 'Priya', null, 20000), 'and whoever is nearer now goes over her', JSON.stringify(await names()));
await goTo(maya, EAST);
await waitFor(hank.page, () => document.querySelector('[data-testid="target-name"]')?.innerText === 'Maya', null, 20000);
await hank.page.locator('[data-testid="target-card"]', { hasText: 'Maya' }).click();
await $(hank.page, 'compass-dial').waitFor();
await hank.page.evaluate(() => {
  window.__face = 0;
  window.__compass = setInterval(() => window.dispatchEvent(Object.assign(new Event('deviceorientationabsolute'), { alpha: -window.__face, beta: 0, gamma: 0 })), 40);
});
const angle = () => hank.page.evaluate(() => (((parseFloat(/rotate\(([-\d.]+)deg/.exec(document.querySelector('.compass-arrow')?.style.transform ?? '')?.[1]) % 360) + 360) % 360));
await hank.page.waitForTimeout(1200);
check(Math.abs(await angle() - 90) < 8, 'facing north, the arrow points right to the hider in the east', String(await angle()));
await hank.page.evaluate(() => { window.__face = 90; });
await hank.page.waitForTimeout(1500);
const ahead = await angle();
check(Math.min(ahead, 360 - ahead) < 8, 'turned to face them, it points straight ahead', String(ahead));
check(await hank.page.locator('.nd-dial--on-course').count() === 1, 'and the mark at the top lights up');
const upright = await hank.page.evaluate(() => { const r = new DOMMatrix(getComputedStyle(document.querySelector('.nd-dial-face')).transform); return Math.round((Math.atan2(r.b, r.a) * 180) / Math.PI); });
check(Math.abs(upright) <= 1, 'the face on the rim stays upright', String(upright));
check(await waitFor(hank.page, () => /^1[1-4]\d\s?m$/.test(document.querySelector('[data-testid="target-readout-distance"]').innerText.trim()), null, 25000), 'the distance is in the middle', await $(hank.page, 'target-readout-distance').innerText());
await hank.page.screenshot({ path: `${SHOT}/new-dial.png` });
places.push(await dock(hank.page));
await $(hank.page, 'track-map-btn').click();
await $(hank.page, 'track-map').waitFor();
await hank.page.waitForTimeout(500);
places.push(await dock(hank.page));
await hank.page.screenshot({ path: `${SHOT}/new-map.png` });
check(new Set(places).size === 1, 'the bottom buttons are in the same place in the lobby, on the list, the dial and the map', JSON.stringify(places));

// --- Opened again, the dial already points the right way ---
await $(hank.page, 'compass-back').click();
await $(hank.page, 'targets-list').waitFor();
await hank.page.waitForTimeout(600);
await hank.page.evaluate(() => {
  window.__arrows = [];
  const watch = () => {
    const arrow = document.querySelector('.compass-arrow');
    if (document.querySelector('[data-testid="compass-dial"]')) window.__arrows.push(arrow ? (((parseFloat(/rotate\(([-\d.]+)deg/.exec(arrow.style.transform)?.[1]) % 360) + 540) % 360) - 180 : null);
    if (window.__arrows.length < 30) requestAnimationFrame(watch);
  };
  localStorage.setItem('manhunt.trackMode', 'compass');
  watch();
});
await hank.page.locator('[data-testid="target-card"]', { hasText: 'Maya' }).click();
await $(hank.page, 'track-compass').click();
await waitFor(hank.page, () => window.__arrows.length >= 30);
const arrows = await hank.page.evaluate(() => window.__arrows);
check(arrows.every((a) => a !== null && Math.abs(a) < 12), 'opened again, the dial points the right way from its first frame', JSON.stringify(arrows.map((a) => a && Math.round(a))));
await $(hank.page, 'track-map-btn').click();
await $(hank.page, 'track-map').waitFor();
await hank.page.waitForTimeout(500);

// --- Changing view twice in a hurry ends where the last tap says ---
await $(hank.page, 'track-compass').click();
await hank.page.waitForTimeout(100); // (in the middle of the change, which takes 300 ms)
await $(hank.page, 'track-map-btn').click({ force: true });
await hank.page.waitForTimeout(700);
check(await $(hank.page, 'compass-screen').getAttribute('data-mode') === 'map' && await $(hank.page, 'track-map').count() === 1, 'two quick changes end on the last one');
await $(hank.page, 'compass-back').click();
await $(hank.page, 'targets-list').waitFor();

// --- A sheet leaves the clock in sight ---
await showTagCode(hank.page);
await hank.page.waitForTimeout(600);
const sheet = await hank.page.evaluate(() => {
  const box = document.querySelector('ion-modal.show-modal').shadowRoot.querySelector('.modal-wrapper').getBoundingClientRect();
  const code = document.querySelector('ion-modal.show-modal [data-testid="tag-code-img"]').getBoundingClientRect();
  return { top: box.top, bottom: box.bottom, clock: document.querySelector('[data-testid="game-clock"]').getBoundingClientRect().bottom, code: code.bottom, view: innerHeight };
});
check(sheet.top >= sheet.clock && Math.round(sheet.bottom) === sheet.view && sheet.code <= sheet.view, 'the code comes up from the bottom, whole, with the clock still showing', JSON.stringify(sheet));
await hank.page.locator('ion-modal.show-modal [data-testid="tag-code-close"]').click();
await hank.page.waitForSelector('ion-modal.show-modal', { state: 'detached', timeout: 5000 }).catch(() => {});

// --- The hider's ring closes as the seeker does ---
const filled = () => maya.page.evaluate(() => parseFloat(document.querySelector('.nd-near').style.strokeDasharray));
await maya.page.waitForSelector('[data-testid="seeker-info"]');
const far = await filled();
await goTo(maya, { latitude: 39.19, longitude: -96.5796 }); // ~34 m
check(await waitFor(maya.page, (was) => parseFloat(document.querySelector('.nd-near').style.strokeDasharray) > was + 15, far, 20000), 'the hider\'s ring closes as the seeker gets nearer', `${far} → ${await filled()}`);
check(await waitFor(maya.page, () => !!document.querySelector('.nd-dial--danger')), 'and lights up when they are close');
await maya.page.screenshot({ path: `${SHOT}/new-hider.png` });

// --- Outside the play area ---
// (where the dial and the row at the bottom are, frame by frame)
await maya.page.evaluate(() => {
  window.__row = new Set();
  window.__dial = new Set();
  const look = () => {
    const top = (sel) => Math.round(document.querySelector(sel)?.getBoundingClientRect().top ?? 0);
    window.__row.add(top('.nd-context'));
    window.__dial.add(top('.nd-view .nd-dial'));
    window.__looking = requestAnimationFrame(look);
  };
  look();
});
await goTo(maya, { latitude: 39.1945, longitude: -96.58 });
check(await waitFor(maya.page, () => /Outside the play area[\s\S]*head S/.test(document.querySelector('[data-testid="out-of-bounds"]')?.innerText ?? ''), null, 60000), 'outside the play area, how far back and which way');
await maya.page.waitForTimeout(500);
const moved = await maya.page.evaluate(() => { cancelAnimationFrame(window.__looking); return { row: [...window.__row], dial: [...window.__dial] }; });
check(moved.row.length === 1, 'the row at the bottom stays where it was as that comes in', JSON.stringify(moved.row));
check(moved.dial.length > 3, 'while the dial glides out of its way', JSON.stringify(moved.dial));
await maya.page.screenshot({ path: `${SHOT}/new-outside.png` });
const walk = goTo(maya, EAST);
check(await waitFor(maya.page, () => !document.querySelector('[data-testid="out-of-bounds"]'), null, 60000), 'back inside, that goes');
check(await $(maya.page, 'back-in-bounds').count() === 1, 'and it says so, for a moment');
await walk;
check(await waitFor(maya.page, () => !document.querySelector('[data-testid="back-in-bounds"]'), null, 8000), 'before the band goes');

// --- Everything fits: small, large and sideways, at every text size ---
const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [667, 375], [844, 390]];
const TEXT = { default: '', large: '112.5%', larger: '125%' };
const fits = async (page, what) => {
  const bad = [];
  for (const text of Object.keys(TEXT)) {
    await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, TEXT[text]);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      for (const problem of await unfit(page)) bad.push(`${width}×${height} ${text}: ${problem}`);
    }
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await page.setViewportSize({ width: 390, height: 844 });
  check(bad.length === 0, `${what}: every button can be hit and read, on every screen and at every text size`, `\n    ${bad.join('\n    ')}`);
};
await fits(hank.page, 'the seeker\'s list');
await hank.page.locator('[data-testid="target-card"]').first().click();
await $(hank.page, 'track-map').waitFor();
check(true, 'a hider opens on the map, as the last one was left');
await $(hank.page, 'track-compass').click();
await $(hank.page, 'compass-dial').waitFor();
await fits(hank.page, 'the dial');
await fits(maya.page, 'the hider\'s screen');

// --- Motion reduced: nothing moves by itself, and everything still works ---
await hank.page.evaluate(() => {
  localStorage.setItem('manhunt.reduceMotion', 'on');
});
await hank.page.reload();
await hank.page.waitForSelector('.nd-dock', { timeout: 15000 });
await hank.page.waitForSelector('[data-testid="gate-continue"]', { timeout: 2500 }).then(() => $(hank.page, 'gate-continue').click(), () => {});
await hank.page.waitForTimeout(600);
const reduced = await hank.page.evaluate(() => ({ on: document.documentElement.classList.contains('reduce-motion'), stage: getComputedStyle(document.querySelector('.nd-stage')).animationName }));
check(reduced.on && reduced.stage === 'none', 'with motion reduced, a screen is just there', JSON.stringify(reduced));

// --- The results and the replay ---
await send(hank.page, 'end-game', {});
await waitFor(hank.page, () => !!document.querySelector('[data-phase="ended"]'));
await hank.page.waitForTimeout(500);
await fits(hank.page, 'the results');
await $(hank.page, 'replay-row').click();
await $(hank.page, 'replay').waitFor();
await hank.page.waitForTimeout(500);
await fits(hank.page, 'the replay');
await hank.page.screenshot({ path: `${SHOT}/new-replay.png` });
await $(hank.page, 'replay-back').click();
await $(hank.page, 'game-over-result').waitFor();
await $(hank.page, 'reset-game').click();
await waitFor(hank.page, () => !!document.querySelector('[data-phase="lobby"]'));
await hank.page.waitForTimeout(500);
await fits(hank.page, 'the lobby');
await priya.ctx.close();
await maya.ctx.close();
await waitFor(hank.page, () => /at least/.test(document.querySelector('[data-testid="start-hint"]')?.innerText ?? ''), null, 15000);
await fits(hank.page, 'a lobby that can\'t start yet');
await hank.page.goto(BASE);
await hank.page.waitForSelector('.nd-home');
await fits(hank.page, 'the first page');

check(errors.length === 0, 'and no errors on any page', JSON.stringify(errors));
await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
