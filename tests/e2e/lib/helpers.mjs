// Shared helpers for the browser tests (tests/e2e/run.mjs starts the server
// and sets E2E_BASE / E2E_OUT for every suite)
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASE = process.env.E2E_BASE || 'http://localhost:3101';
// Screenshots and other output (gitignored)
export const SHOT = process.env.E2E_OUT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'output');
mkdirSync(SHOT, { recursive: true });

// Which design the run is of (run.mjs --design=new), where a check is about
// how a screen is laid out
export const NEW = process.env.E2E_DESIGN === 'new';

// Everyone in the lobby, during a game: a button in the classic design's
// toolbar, an item in the new one's menu
export async function openPlayers(page) {
  if (NEW) {
    await page.locator('[data-testid="menu-btn"]').click();
    await page.waitForSelector('ion-popover.lobby-menu [data-testid="players-btn"]');
    await page.waitForTimeout(400);
  }
  await page.locator('[data-testid="players-btn"]').click();
}

// Stand-in map tiles: OpenStreetMap is unreachable from this sandbox, so
// serve a light street-like tile (the app night-tints it like real tiles)
let tileBuffer = null;
async function stubTile(browser) {
  if (tileBuffer) return tileBuffer;
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
  await page.setContent(`<div style="width:256px;height:256px;background:#f2efe9;position:relative;overflow:hidden">
    <div style="position:absolute;left:0;right:0;top:118px;height:14px;background:#fff;border-top:1px solid #d6d2ca;border-bottom:1px solid #d6d2ca"></div>
    <div style="position:absolute;top:0;bottom:0;left:60px;width:10px;background:#fff;border-left:1px solid #d6d2ca;border-right:1px solid #d6d2ca"></div>
    <div style="position:absolute;left:150px;top:20px;width:80px;height:70px;background:#cfe6c4"></div>
    <div style="position:absolute;left:96px;top:160px;width:60px;height:46px;background:#e0dcd3"></div></div>`);
  tileBuffer = await page.screenshot({ type: 'png' });
  await page.close();
  return tileBuffer;
}

export async function makePlayer(browser, coords, opts = {}) {
  const tile = await stubTile(browser);
  const context = await browser.newContext({
    geolocation: coords,
    permissions: ['geolocation'],
    viewport: opts.viewport || { width: 390, height: 844 },
    ...opts
  });
  await context.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: tile }));
  // The design the run is of (run.mjs --design=new), until a page changes it
  await context.addInitScript((design) => {
    try { if (design && !localStorage.getItem('manhunt.design')) localStorage.setItem('manhunt.design', design); } catch { /* a page with no storage */ }
  }, process.env.E2E_DESIGN || '');
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: async () => ({ addEventListener() {}, release: async () => {} }) }
    });
    // Desktop Chromium exposes the iOS-style permission gate; drop it so the
    // compass listens immediately like Android does
    if (window.DeviceOrientationEvent) {
      Object.defineProperty(DeviceOrientationEvent, 'requestPermission', { value: undefined, configurable: true });
    }
    // A camera for scanning codes: pointed at whatever picture the test puts
    // in __cameraSees (the code on another page's screen, say), and at
    // nothing until then. It is a real stream, so the app really reads it
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
        const context = canvas.getContext('2d');
        const picture = new Image();
        const timer = setInterval(() => {
          if (window.__cameraSees && picture.src !== window.__cameraSees) picture.src = window.__cameraSees;
          context.fillStyle = '#666';
          context.fillRect(0, 0, 640, 480);
          if (window.__cameraSees && picture.complete && picture.naturalWidth) context.drawImage(picture, 170, 90, 300, 300);
          if (stream.getTracks().every((track) => track.readyState === 'ended')) clearInterval(timer);
        }, 50);
        const stream = canvas.captureStream(20);
        window.__cameraStream = stream;
        return stream;
      };
    }
    window.__clip = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t) => { window.__clip = t; } }
    });
  });
  return context;
}

// "Before you play" (browser only): allow location, then Continue
export async function passGate(page) {
  await page.waitForSelector('[data-testid="toggle-location"], [data-testid="lobby-page"]', { timeout: 10000 });
  const gate = await page.waitForSelector('[data-testid="gate-continue"]', { timeout: 4000 }).catch(() => null);
  if (gate) {
    const loc = page.locator('[data-testid="toggle-location"]');
    if (await loc.getAttribute('aria-disabled') !== 'true') await loc.click();
    await page.waitForSelector('[data-testid="gate-continue"]:not(.button-disabled)', { timeout: 10000 });
    await page.locator('[data-testid="gate-continue"]').click();
    await page.waitForSelector('[data-testid="gate-continue"]', { state: 'hidden', timeout: 6000 }).catch(() => {});
  }
  await page.waitForTimeout(350);
}

// Returns the lobby ID; the host key is remembered for joinAsHost
const hostKeys = new Map();
export async function createLobby(name) {
  const res = await fetch(`${BASE}/manhunt-api/create-lobby`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lobby_name: name })
  });
  const body = await res.json();
  hostKeys.set(body.lobby_id, body.host_key);
  return body.lobby_id;
}
export const hostKeyFor = (id) => hostKeys.get(id);

export async function rename(page, name) {
  await page.locator('[data-testid="name-input"] input').fill(name);
  await page.locator('[data-testid="name-save"]').click();
  await page.waitForSelector('[data-testid="name-save"]', { state: 'detached', timeout: 5000 }).catch(() => {});
}

// Say whether this page's player should seek in their lobby's next game. A
// game picks its seekers at random; the test server (run.mjs) picks the
// players named this way instead, when a lobby has any
export async function wantSeeker(page, lobbyId, seeker = true) {
  await page.waitForFunction(() => window.__manhuntSocket?.connected, null, { timeout: 8000 });
  const socketId = await page.evaluate(() => window.__manhuntSocket.id);
  const res = await fetch(process.env.E2E_CONTROL, { method: 'POST', body: JSON.stringify({ lobby_id: lobbyId, socket_id: socketId, seeker }) });
  if (!res.ok) throw new Error(`Couldn't name a seeker: ${res.status} ${await res.text()}`);
}

// Join a player into a lobby, optionally rename and name them as one to seek
export async function join(browser, id, coords, { name, seeker = false, viewport, host = false, extra = {} } = {}) {
  const ctx = await makePlayer(browser, coords, { ...(viewport ? { viewport } : {}), ...extra });
  const page = await ctx.newPage();
  if (host) {
    // What Home does after creating a lobby: keep the host key with the session
    await page.goto(BASE);
    await page.evaluate(([lobby, key]) => localStorage.setItem(`manhunt_lobby_${lobby}`,
      JSON.stringify({ hostKey: key, timestamp: Date.now() })), [id, hostKeys.get(id)]);
  }
  await page.goto(`${BASE}/lobby/${id}`);
  await passGate(page);
  if (name) await rename(page, name);
  if (seeker) await wantSeeker(page, id);
  return { ctx, page };
}

// Seekers get every hider's exact position in this lobby (by default a still
// hider is only shown as an area). For suites that are about something else
// and read positions or distances off the seeker's screen
export async function exactPositions(hostPage) {
  const saved = await hostPage.evaluate(() => window.__manhuntSocket.timeout(4000).emitWithAck('update-settings', { settings: { hider_blur_m: 0 } }));
  if (saved?.status !== 'success') throw new Error(`Couldn't set exact positions: ${JSON.stringify(saved)}`);
}

// Host starts the game and everyone given waits for the playing phase
export async function startGame(hostPage, ...others) {
  await hostPage.locator('[data-testid="start-game"]').click();
  for (const p of [hostPage, ...others]) await p.waitForSelector('[data-phase="playing"]', { timeout: 8000 });
}

// What the seeker's phone shows for the hider they caught: opens it, and
// returns the picture of the code
export async function showTagCode(seekerPage) {
  await seekerPage.locator('[data-testid="tag-btn"]').click();
  const code = seekerPage.locator('ion-modal.show-modal [data-testid="tag-code-img"]');
  await code.waitFor({ state: 'visible', timeout: 8000 });
  return code.getAttribute('src');
}

// "I've been found" on the hider's phone, and the camera on this picture
export async function scan(hiderPage, picture) {
  await hiderPage.evaluate(() => { window.__cameraSees = null; });
  await hiderPage.locator('[data-testid="found-btn"]').click();
  await hiderPage.waitForSelector('ion-modal.show-modal [data-testid="qr-viewfinder"] .qr-viewfinder-reticle', { timeout: 8000 });
  await hiderPage.evaluate((src) => { window.__cameraSees = src; }, picture);
}

// The whole tag: the seeker shows their code, the hider scans it
export async function tag(hiderPage, seekerPage) {
  await scan(hiderPage, await showTagCode(seekerPage));
}

// A big, busy picture, like a photo off a phone: 1600×1200 and far too large
// to send as it is (thousands of overlapping shapes don't compress well)
export async function detailedPhoto(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  await page.setContent('<canvas width="1600" height="1200" style="display:block"></canvas><style>body{margin:0}</style>');
  await page.evaluate(() => {
    const context = document.querySelector('canvas').getContext('2d');
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const sky = context.createLinearGradient(0, 0, 0, 1200);
    sky.addColorStop(0, '#7fb2e5');
    sky.addColorStop(1, '#3a5a34');
    context.fillStyle = sky;
    context.fillRect(0, 0, 1600, 1200);
    for (let i = 0; i < 6000; i++) {
      context.fillStyle = `hsl(${random() * 360} ${40 + random() * 40}% ${20 + random() * 60}%)`;
      context.beginPath();
      context.arc(random() * 1600, random() * 1200, 2 + random() * 22, 0, Math.PI * 2);
      context.fill();
    }
  });
  const buffer = await page.screenshot({ type: 'png' });
  await page.close();
  return { name: 'photo.png', mimeType: 'image/png', buffer };
}

// A fake photo: render something photo-like and screenshot it as a PNG
export async function fakePhoto(browser, hue = 20) {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.setContent(`<div style="width:400px;height:300px;background:
    radial-gradient(circle at 50% 38%, hsl(${hue} 45% 72%) 0 18%, transparent 19%),
    radial-gradient(ellipse at 50% 95%, hsl(${hue + 180} 30% 38%) 0 42%, transparent 43%),
    linear-gradient(160deg, hsl(${hue + 40} 25% 55%), hsl(${hue + 200} 30% 22%))"></div>`);
  const buffer = await page.screenshot({ type: 'png' });
  await page.close();
  return { name: 'photo.png', mimeType: 'image/png', buffer };
}
