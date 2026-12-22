// The map turns with the phone like the compass dial, on both sides, however the phone is held; Align turns that off and on
import { BASE, SHOT, createLobby, join, startGame, exactPositions, makePlayer, passGate, hostKeyFor, wantSeeker } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';
const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };

const SEEKER = { latitude: 39.19, longitude: -96.58 };
const EAST = { latitude: 39.19, longitude: -96.5782 };   // ~155 m due east
const id = await createLobby('Turning');

const ctx = await makePlayer(browser, SEEKER);
// An iPhone-style compass reporting window.__heading at 60 Hz
await ctx.addInitScript(() => {
  window.__heading = null;
  setInterval(() => {
    if (window.__heading === null) return;
    const e = new Event('deviceorientation');
    Object.defineProperty(e, 'webkitCompassHeading', { value: window.__heading });
    window.dispatchEvent(e);
  }, 16);
});
const page = await ctx.newPage();
await page.goto(BASE);
await page.evaluate(([lobby, key]) => localStorage.setItem(`manhunt_lobby_${lobby}`, JSON.stringify({ hostKey: key, timestamp: Date.now() })), [id, hostKeyFor(id)]);
await page.goto(`${BASE}/lobby/${id}`);
await passGate(page);
await wantSeeker(page, id);
const hider = await join(browser, id, EAST, { name: 'Eastwood' });
await exactPositions(page); // where the pin sits is what this checks
await startGame(page, hider.page);
await page.waitForSelector('[data-testid="target-card"]');
await page.waitForTimeout(1200);
await page.locator('[data-testid="target-card"]').first().click();
await page.locator('[data-testid="track-map-btn"]').click();
await page.waitForSelector('[data-testid="track-map"] .leaflet-tile-loaded');
await page.waitForTimeout(1200);

const rotation = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.track-map-wrap')).getPropertyValue('--map-rotation')) || 0);
// (the drawn angle is continuous: after a full turn, north is -360)
const near = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180) < 1.5;
const centre = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const layout = () => page.evaluate(() => {
  const r = (el) => el && JSON.parse(JSON.stringify(el.getBoundingClientRect()));
  const you = [...document.querySelectorAll('.track-map path')].find((p) => p.getAttribute('fill') === '#ff7b2c');
  return { pin: r(document.querySelector('.track-pin--tracked .track-pin-disc')), label: r(document.querySelector('.track-pin-label')),
    you: r(you), wrap: r(document.querySelector('.track-map-wrap')), zoom: r(document.querySelector('.track-map .leaflet-control-zoom')) };
});
const relative = (l) => { const p = centre(l.pin), y = centre(l.you); return { dx: p.x - y.x, dy: p.y - y.y }; };

// No compass reading yet (as on a computer): north up, no align button
const align = page.locator('[data-testid="track-map-align"]');
check(Math.abs(await rotation()) < 0.5 && await align.count() === 0, 'without a compass: north up, no align button');
let rel = relative(await layout());
check(rel.dx > 40 && Math.abs(rel.dy) < 15, 'north up: the hider due east shows to the right', JSON.stringify(rel));

// The phone faces east: the map turns to match by itself, smoothly, so east is up
await page.evaluate(() => { window.__heading = 90; });
await page.waitForTimeout(1500);
check(await align.count() === 1 && await align.getAttribute('aria-pressed') === 'true', 'with a compass there is an Align button, on');
const shape = await align.boundingBox();
check(Math.abs(shape.width - shape.height) < 0.5 && shape.width >= 36, 'and it is square', JSON.stringify(shape));
check(Math.abs((await rotation()) + 90) < 1, `and the map is turned the way the phone faces: -90° (${(await rotation()).toFixed(1)}°)`);
let l = await layout();
rel = relative(l);
check(rel.dy < -40 && Math.abs(rel.dx) < 15, 'and the hider ahead of you shows above you', JSON.stringify(rel));
check(l.label.width > l.label.height * 2, 'the name stays upright', JSON.stringify(l.label));
check(l.zoom.x >= l.wrap.x && l.zoom.y >= l.wrap.y && l.zoom.width < l.zoom.height, 'zoom buttons upright, in the view', JSON.stringify(l.zoom));
// The turned map still covers the whole view: tiles in every corner
// (tiles ignore hit-testing, so: is every corner of the view inside the turned square?)
const corners = await page.evaluate(() => {
  const w = document.querySelector('.track-map-wrap').getBoundingClientRect();
  const m = document.querySelector('[data-testid="track-map"]');
  const side = m.offsetWidth;
  const angle = -parseFloat(getComputedStyle(document.querySelector('.track-map-wrap')).getPropertyValue('--map-rotation')) * Math.PI / 180;
  const cx = w.left + w.width / 2, cy = w.top + w.height / 2;
  return [[w.left, w.top], [w.right, w.top], [w.left, w.bottom], [w.right, w.bottom]].map(([x, y]) => {
    const dx = x - cx, dy = y - cy;
    const u = dx * Math.cos(angle) - dy * Math.sin(angle), v = dx * Math.sin(angle) + dy * Math.cos(angle);
    return Math.abs(u) <= side / 2 && Math.abs(v) <= side / 2;
  });
});
check(corners.every(Boolean), 'the turned map covers every corner of the view', JSON.stringify(corners));
await page.screenshot({ path: `${SHOT}/maprotate-east.png` });

// Turning further: south-west
await page.evaluate(() => { window.__heading = 225; });
await page.waitForTimeout(1500);
check(Math.abs((await rotation()) + 225) < 1 || Math.abs((await rotation()) - 135) < 1, `facing south-west: turned to match (${(await rotation()).toFixed(1)}°)`);
await page.screenshot({ path: `${SHOT}/maprotate-sw.png` });

// Dragging moves the map with the finger, turned or not
await page.evaluate(() => { window.__heading = 90; });
await page.waitForTimeout(1500);
l = await layout();
const before = centre(l.pin);
const start = { x: l.wrap.x + l.wrap.width / 2, y: l.wrap.y + l.wrap.height * 0.7 };
await page.mouse.move(start.x, start.y);
await page.mouse.down();
for (let i = 1; i <= 10; i++) await page.mouse.move(start.x + i * 8, start.y + i * 3);
await page.mouse.up();
await page.waitForTimeout(600);
const after = centre((await layout()).pin);
const moved = { dx: after.x - before.x, dy: after.y - before.y };
check(Math.abs(moved.dx - 80) < 12 && Math.abs(moved.dy - 30) < 12, 'a drag on the turned map moves it with the finger (80, 30)', JSON.stringify(moved));

// It follows the phone as it turns, and survives a reload
await page.evaluate(() => { window.__heading = 180; });
await page.waitForTimeout(1500);
check(Math.abs(Math.abs(await rotation()) - 180) < 1, `turning to face south, the map follows (${(await rotation()).toFixed(1)}°)`);
await page.evaluate(() => { window.__heading = 90; });
await page.waitForTimeout(1500);

// A full turn on the spot, a step at a time: the map keeps up all the way round, through north too
let worst = 0;
for (let turn = 90; turn <= 450; turn += 30) {
  await page.evaluate((h) => { window.__heading = h % 360; }, turn);
  await page.waitForTimeout(1300);
  const off = (((await rotation()) + turn) % 360 + 540) % 360 - 180;
  worst = Math.max(worst, Math.abs(off));
}
check(worst < 1, 'turning right round on the spot, the map stays aligned', `${worst.toFixed(1)}° out`);

// Align: north back up, remembered
await align.click();
await page.waitForTimeout(1500);
check(near(await rotation(), 0) && await align.getAttribute('aria-pressed') === 'false', 'pressed again, north is back up');
check(await page.evaluate(() => localStorage.getItem('manhunt.mapTurns')) === '0', 'and that is remembered too');
await page.screenshot({ path: `${SHOT}/maprotate-north.png` });
rel = relative(await layout());
check(Math.abs(rel.dx) > 40 && Math.abs(rel.dy) < 15, 'with the hider due east level with you again', JSON.stringify(rel));
await page.evaluate(() => { window.__heading = 200; });
await page.waitForTimeout(1200);
check(near(await rotation(), 0), 'and turning the phone leaves the map alone');
await page.evaluate(() => { window.__heading = 90; });
await page.waitForTimeout(1200);
await align.click();
await page.waitForTimeout(1200);
check(near(await rotation(), -90) && await page.evaluate(() => localStorage.getItem('manhunt.mapTurns')) === '1', 'pressed once more, it turns with the phone again');
await align.click();
await page.waitForTimeout(1200);

// Centre on me lines the map up with the phone too
await page.locator('[data-testid="track-map-me"]').click();
await page.waitForTimeout(1500);
check(near(await rotation(), -90) && await align.getAttribute('aria-pressed') === 'true', 'Centre on me turns the map the way you face', String(await rotation()));
check(await page.evaluate(() => localStorage.getItem('manhunt.mapTurns')) === '1', 'and that is remembered');
const centred = await layout();
check(Math.hypot(centre(centred.you).x - centre(centred.wrap).x, centre(centred.you).y - centre(centred.wrap).y) < 4, 'with you in the middle', JSON.stringify(centred.you));

// The compass view still works alongside
await page.locator('[data-testid="track-compass"]').click();
await page.waitForTimeout(800);
const rose = await page.evaluate(() => document.querySelector('.compass-rose')?.style.transform);
const roseAngle = ((parseFloat(/rotate\(([-\d.]+)deg/.exec(rose || '')?.[1]) % 360) + 360) % 360;
check(Math.abs(roseAngle - 270) < 1, 'the compass dial still turns too', rose);

// ----- Other phones, on a hider's map -----
// `setup` runs before the page does; the hider opens their map
async function hiderMap(name, setup) {
  const lobby = await createLobby(name);
  const seeker = await join(browser, lobby, SEEKER, { name: 'Hank', host: true, seeker: true });
  const phone = await makePlayer(browser, EAST);
  await phone.addInitScript(setup);
  const its = await phone.newPage();
  const open = async () => {
    await its.goto(`${BASE}/lobby/${lobby}`);
    await its.waitForSelector('[data-testid="gate-modal"], [data-testid="hider-screen"], [data-testid="settings-row"]', { timeout: 15000 });
  };
  await open();
  return { lobby, seeker, phone, its, open, close: () => Promise.all([seeker.ctx.close(), phone.close()]) };
}
const turned = (p) => p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.track-map-wrap')).getPropertyValue('--map-rotation')) || 0);
const toMap = async (p) => { await p.locator('[data-testid="hider-map-btn"]').click(); await p.waitForSelector('[data-testid="track-map"]'); };

// An iPhone opened again: it allowed the compass last time, and gives nothing until a tap has asked once more
{
  const { seeker, its, close } = await hiderMap('iPhone', () => {
    let allowed = false;
    window.__asked = 0;
    // (a real tap: the test's own look inside the page would count as the browser's "user activation")
    let tappedAt = -Infinity;
    window.addEventListener('click', (e) => { if (e.isTrusted) tappedAt = performance.now(); }, true);
    Object.defineProperty(DeviceOrientationEvent, 'requestPermission', { configurable: true, value: async () => {
      if (performance.now() - tappedAt > 1000) throw new DOMException('needs a tap', 'NotAllowedError');
      window.__asked++;
      allowed = true;
      return 'granted';
    } });
    localStorage.setItem('manhunt_compass_permission', 'granted');
    setInterval(() => {
      if (!allowed) return;
      const e = new Event('deviceorientation');
      Object.defineProperty(e, 'webkitCompassHeading', { value: 135 });
      Object.defineProperty(e, 'webkitCompassAccuracy', { value: 15 });
      window.dispatchEvent(e);
    }, 16);
  });
  await passGate(its);
  await startGame(seeker.page, its);
  await toMap(its);
  await its.reload();
  await its.waitForSelector('[data-testid="track-map"]', { timeout: 15000 });
  // The browser's "Before you play" comes up on the way back in; what matters is the map behind it
  const button = its.locator('[data-testid="track-map-align"]');
  await its.waitForTimeout(1500);
  check(await button.count() === 1 && await button.getAttribute('aria-pressed') === 'false' && near(await turned(its), 0), 'iPhone, opened again: no heading yet, but the Align button is there', String(await turned(its)));
  await passGate(its);
  await its.waitForTimeout(1500);
  check(near(await turned(its), -135) && await button.getAttribute('aria-pressed') === 'true', 'the first tap, on anything, brings the compass back and the map turns', `${await turned(its)}, asked ${await its.evaluate(() => window.__asked)}`);
  check(await its.evaluate(() => window.__asked) === 1, 'having asked once', String(await its.evaluate(() => window.__asked)));
  await its.screenshot({ path: `${SHOT}/maprotate-hider.png` });
  await button.click();
  await its.waitForTimeout(1200);
  check(near(await turned(its), 0), 'a hider can turn it off as well');
  await close();
}

// An Android phone whose compass is slow to start, then raised past upright
{
  const { seeker, its, close } = await hiderMap('Android', () => {
    window.__held = null; // [alpha, beta, gamma]
    setInterval(() => {
      if (!window.__held) return;
      const [alpha, beta, gamma] = window.__held;
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha, beta, gamma, absolute: true }));
    }, 16);
  });
  await passGate(its);
  await startGame(seeker.page, its);
  await toMap(its);
  await its.waitForTimeout(4500);
  check(await its.locator('[data-testid="track-map-align"]').count() === 0, 'Android, no reading in the first few seconds: north up, no button');
  const hold = async (...angles) => { await its.evaluate((a) => { window.__held = a; }, angles); await its.waitForTimeout(1600); return turned(its); };
  // (alpha runs anticlockwise: 270 faces east)
  const flat = await hold(270, 30, 0);
  check(near(flat, -90) && await its.locator('[data-testid="track-map-align"]').count() === 1, 'a late compass is still used: facing east, east is up', String(flat));
  const upright = await hold(270, 88, 0);
  check(near(upright, -90), 'held upright, still aligned', String(upright));
  const turnedUpright = await hold(180, 88, 0);
  check(near(turnedUpright, -180), 'turning to face south while upright, the map follows', String(turnedUpright));
  const past = await hold(180, 110, 0);
  check(near(past, -180), 'raised past upright, it doesn\'t flip round', String(past));
  await close();
}
await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
