// How exactly seekers see a hider: a circle of the size the host chose, whether she stands still or runs
import { SHOT, createLobby, join, startGame } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const sheet = (id) => `ion-modal.show-modal [data-testid="${id}"]`;
const send = (page, event, payload) => page.evaluate(([e, p]) => window.__manhuntSocket.timeout(4000).emitWithAck(e, p), [event, payload]);
// What reaches the seeker's phone about a player, not just what it shows
const tap = (page) => page.evaluate(() => { window.__states = []; window.__manhuntSocket.on('lobby-state', (s) => window.__states.push(s)); });
const lastSeen = (page, name) => page.evaluate((n) => window.__states.filter((s) => s.phase === 'playing').at(-1)?.players.find((p) => p.name === n) ?? null, name);
const allSeen = (page, name) => page.evaluate((n) => window.__states.filter((s) => s.phase === 'playing')
  .map((s) => s.players.find((p) => p.name === n)).filter((p) => p && p.latitude !== null), name);

const SEEKER = { latitude: 39.19, longitude: -96.58 };
const HIDER = { latitude: 39.1918, longitude: -96.58 };   // 200 m north
const METRES = 111_195;
const metresBetween = (a, b) => Math.hypot((a.latitude - b.latitude) * METRES, (a.longitude - b.longitude) * METRES * Math.cos((a.latitude * Math.PI) / 180));

// --- The host's setting: one row ---
{
  const id = await createLobby('Blur settings');
  const host = await join(browser, id, SEEKER, { name: 'Hank', host: true, seeker: true });
  check(!/hider/i.test(await text(host.page, '[data-testid="settings-summary"]')), 'the summary row says nothing at the default', await text(host.page, '[data-testid="settings-summary"]'));
  await host.page.locator('[data-testid="settings-row"]').click();
  await host.page.waitForSelector(sheet('hider-blur'));
  await host.page.locator(sheet('hider-blur-note')).scrollIntoViewIfNeeded();
  await host.page.waitForTimeout(400);
  check(await host.page.locator(sheet('hider-blur')).evaluate((s) => s.value) === 25, 'hiders are shown within 25 m by default');
  check(/approximate location.*radius stays fixed/.test(await text(host.page, sheet('hider-blur-note'))), 'and the note says how it works', await text(host.page, sheet('hider-blur-note')));
  await host.page.screenshot({ path: `${SHOT}/blur-settings.png` });
  await host.page.locator(sheet('hider-blur')).click();
  await host.page.locator('ion-action-sheet:not(.overlay-hidden) button').filter({ hasText: /^Exact$/ }).click();
  await host.page.waitForTimeout(400);
  check(/visible hider’s exact GPS position/.test(await text(host.page, sheet('hider-blur-note'))), 'set to Exact, the note says so', await text(host.page, sheet('hider-blur-note')));
  await host.page.locator('[data-testid="settings-save"]').click();
  await host.page.waitForTimeout(600);
  check(/Exact hider positions/.test(await text(host.page, '[data-testid="settings-summary"]')), 'and the summary row names the change', await text(host.page, '[data-testid="settings-summary"]'));
  await host.ctx.close();
}

// --- A game at the default: still, then running ---
{
  const id = await createLobby('Blur game');
  const host = await join(browser, id, SEEKER, { name: 'Hank', host: true, seeker: true });
  const maya = await join(browser, id, HIDER, { name: 'Maya' });
  // (with a play area, which the map draws again on every update)
  await send(host.page, 'update-settings', { settings: { geofence: { points: [
    { latitude: 39.1960, longitude: -96.5860 }, { latitude: 39.1960, longitude: -96.5740 },
    { latitude: 39.1860, longitude: -96.5740 }, { latitude: 39.1860, longitude: -96.5860 }] } } });
  await tap(host.page);
  await startGame(host.page, maya.page);

  // Still: an area, on the seeker's phone and on the wire
  check(await waitFor(host.page, () => !!document.querySelector('[data-testid="row-vague"]')), 'a hider\'s row is marked as an area');
  check(/^±25\sm/.test(await text(host.page, '[data-testid="row-vague"]')), 'of 25 m', await text(host.page, '[data-testid="row-vague"]'));
  check(/^≈\s?\d+\s?m$/.test(await text(host.page, '[data-testid="target-distance"]')), 'and the distance is approximate', await text(host.page, '[data-testid="target-distance"]'));
  const still = await lastSeen(host.page, 'Maya');
  const off = metresBetween(still, HIDER);
  check(still.uncertainty_m === 25 && off > 0.01 && off <= 25, 'the seeker\'s phone is given a point within 25 m of her, not her position', `${off.toFixed(1)} m off, ±${still.uncertainty_m}`);
  check(/Seekers see you within 25\sm/.test(await text(maya.page, '[data-testid="hider-seen"]')), 'the hider is told how she is seen', await text(maya.page, '[data-testid="hider-seen"]'));
  await host.page.screenshot({ path: `${SHOT}/blur-seeker-list.png` });
  await maya.page.screenshot({ path: `${SHOT}/blur-hider-still.png` });

  // The map draws the area
  await host.page.locator('[data-testid="target-card"]').first().click();
  await host.page.waitForSelector('[data-testid="target-readout"]');
  check(/^±25\sm/.test(await text(host.page, '[data-testid="target-vague"]')), 'the compass readout says ±25 m', await text(host.page, '[data-testid="target-vague"]'));
  await host.page.locator('[data-testid="track-map-btn"]').click();
  check(await waitFor(host.page, () => !!document.querySelector('[data-testid="track-area"]')), 'the map draws the area she is in');
  await host.page.waitForTimeout(1200);
  await host.page.screenshot({ path: `${SHOT}/blur-seeker-map.png` });
  await host.page.waitForTimeout(2500);
  check(await host.page.locator('[data-testid="track-area"]').count() === 1, 'and keeps it, beside the play area, as updates come in');

  // She wobbles on the spot for a while (a couple of metres: less than the
  // margin her circle was put down with): the seeker's point never moves
  for (let i = 0; i < 6; i++) {
    await maya.ctx.setGeolocation({ latitude: HIDER.latitude + (i % 2 ? 0.000015 : -0.00001), longitude: HIDER.longitude + (i % 3 ? 0.00001 : -0.000015) });
    await maya.page.waitForTimeout(1500);
  }
  const points = new Set((await allSeen(host.page, 'Maya')).map((p) => `${p.latitude},${p.longitude}`));
  check(points.size === 1, 'wobbling on the spot, she is one unmoving point to the seeker', `${points.size} points`);

  // She runs north at 3 m/s: the circle moves on with her, and stays the same size
  await host.page.evaluate(() => { window.__states = []; });
  const MOVE_M = 6;
  for (let i = 1; i <= 15; i++) {
    await maya.ctx.setGeolocation({ latitude: HIDER.latitude + (i * MOVE_M) / METRES, longitude: HIDER.longitude });
    await maya.page.waitForTimeout(2000);
  }
  const end = { latitude: HIDER.latitude + (15 * MOVE_M) / METRES, longitude: HIDER.longitude };
  const ran = await allSeen(host.page, 'Maya');
  check(ran.length > 5 && ran.every((p) => p.uncertainty_m === 25), 'running, her circle is the same 25 m', [...new Set(ran.map((p) => p.uncertainty_m))].join(', '));
  check(new Set(ran.map((p) => `${p.latitude},${p.longitude}`)).size > 1, 'and it moves on as she leaves it');
  // (her phone steadies its fixes, so it can be a little behind the test's own figure)
  check(metresBetween(ran.at(-1), end) <= 25 + 15, 'and still holds her at the end', `${metresBetween(ran.at(-1), end).toFixed(1)} m from its middle`);
  check(await host.page.locator('[data-testid="track-area"]').count() === 1, 'the map still draws an area');
  check(/≈/.test(await text(host.page, '[data-testid="target-readout-distance"]')), 'the seeker\'s distance is still approximate', await text(host.page, '[data-testid="target-readout-distance"]'));
  check(/Seekers see you within 25\sm/.test(await text(maya.page, '[data-testid="hider-seen"]')), 'and the hider is still told the same', await text(maya.page, '[data-testid="hider-seen"]'));
  await host.page.screenshot({ path: `${SHOT}/blur-seeker-map-running.png` });
  await Promise.all([host, maya].map((p) => p.ctx.close()));
}

// --- Set to exact: no area anywhere ---
{
  const id = await createLobby('Exact game');
  const host = await join(browser, id, SEEKER, { name: 'Hank', host: true, seeker: true });
  const maya = await join(browser, id, HIDER, { name: 'Maya' });
  await send(host.page, 'update-settings', { settings: { hider_blur_m: 0 } });
  await tap(host.page);
  await startGame(host.page, maya.page);
  check(await waitFor(host.page, () => /^2\d\d\s?m$/.test(document.querySelector('[data-testid="target-distance"]')?.innerText || '')), 'in an exact game the seeker sees a hider\'s real distance', await text(host.page, '[data-testid="target-distance"]'));
  const seen = await lastSeen(host.page, 'Maya');
  check(seen.uncertainty_m === 0 && seen.latitude === HIDER.latitude, 'and is given her real position');
  check(await host.page.locator('[data-testid="row-vague"]').count() === 0, 'with no ± on her row');
  await maya.page.waitForSelector('[data-testid="seeker-info"]');
  check(await maya.page.locator('[data-testid="hider-seen"]').count() === 0, 'and the hider has no line about it');
  await Promise.all([host, maya].map((p) => p.ctx.close()));
}

await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
