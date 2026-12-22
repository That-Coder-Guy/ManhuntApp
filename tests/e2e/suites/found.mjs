// Found flow end to end: host sets the range, hiders scan the code on the
// phone of the seeker who caught them (a real camera stream of it),
// the last find ends the game for everyone, and only the host can go back
import { BASE, SHOT, createLobby, join, startGame, tag, scan, showTagCode, NEW } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const shot = (page, name) => page.screenshot({ path: `${SHOT}/found-${name}.png` });

const SEEKER = { latitude: 39.19, longitude: -96.58 };
const NEAR = { latitude: 39.1903, longitude: -96.58 };   // ~33 m
const FAR = { latitude: 39.192, longitude: -96.58 };     // ~222 m

const id = await createLobby('Riverside Park');
const host = await join(browser, id, SEEKER, { name: 'Hank', host: true, seeker: true });
const near = await join(browser, id, NEAR, { name: 'Maya' });
const far = await join(browser, id, FAR, { name: 'Priya' });
await host.page.waitForTimeout(800);

// --- The host sets the found range in the lobby ---
await host.page.locator('[data-testid="settings-row"]').click();
await host.page.waitForSelector('ion-modal.show-modal [data-testid="found-range"]');
await host.page.locator('ion-modal.show-modal [data-testid="found-range"]').click();
await host.page.locator('ion-action-sheet:not(.overlay-hidden) button:has-text("75")').click();
await host.page.waitForTimeout(400);
await shot(host.page, 'settings');
await host.page.locator('[data-testid="settings-save"]').click();
const summaryOk = await waitFor(host.page, () => /tag range 75\u202Fm/.test(document.querySelector('[data-testid="settings-summary"]')?.innerText || ''));
check(summaryOk, 'host sets "Tag range 75 m"; the summary shows it', await text(host.page, '[data-testid="settings-summary"]'));
check(await waitFor(near.page, () => /75/.test(document.querySelector('[data-testid="settings-summary"]')?.innerText || '')), 'guests see the new range');

// --- In game: only hiders get the button, unlocked in range ---
await startGame(host.page, near.page, far.page);
await host.page.waitForTimeout(1500);
check(await host.page.locator('[data-testid="found-btn"]').count() === 0, 'seekers have no Found button');
check(await host.page.locator('[data-testid="tag-btn"]').count() === 1 && await near.page.locator('[data-testid="tag-btn"]').count() === 0, 'they have "Tag a hider", which hiders do not');
const nearReady = await waitFor(near.page, () => !document.querySelector('[data-testid="found-btn"]')?.hasAttribute('disabled')
  && !document.querySelector('[data-testid="found-btn"]')?.classList.contains('button-disabled'));
check(nearReady, 'hider 33 m away: Found is enabled');
check(await text(near.page, '[data-testid="found-hint"]') === 'Scan when you’re caught', 'in range, the hint explains when to scan');
const farDisabled = await far.page.locator('[data-testid="found-btn"]').evaluate((b) => b.classList.contains('button-disabled') || b.hasAttribute('disabled'));
check(farDisabled, 'hider 222 m away: Found is disabled');
check(/Unlocks within 75\sm/.test(await text(far.page, '[data-testid="found-hint"]')), 'out of range, the hint shows the threshold');
await far.page.locator('[data-testid="hider-map-btn"]').click();
check(NEW
  ? await waitFor(far.page, () => /Nearest seeker 22\d\sm/.test(document.querySelector('[data-testid="hider-map-note"]')?.innerText) && /within 75\sm/.test(document.querySelector('[data-testid="found-hint"]').innerText))
  : await waitFor(far.page, () => /Seeker 22\d\sm away · range 75\sm/.test(document.querySelector('[data-testid="found-hint"]').innerText)), 'the map keeps the distance and threshold');
await far.page.locator('[data-testid="hider-info-btn"]').click();
await shot(near.page, 'hider-in-range');
await shot(far.page, 'hider-out-of-range');

// --- Without the seeker's code nobody is tagged ---
const toasted = (page, words) => waitFor(page, (w) => [...document.querySelectorAll('ion-toast')].some((t) => new RegExp(w).test(t.message)), words);
const cameraOff = (page) => waitFor(page, () => window.__cameraStream?.getTracks().every((t) => t.readyState === 'ended'));
const role = (page) => text(page, '[data-testid="game-role"]');
const closed = (page, what) => page.waitForSelector(`ion-modal.show-modal [data-testid="${what}"]`, { state: 'detached', timeout: 5000 }).then(() => true, () => false);
await near.page.locator('[data-testid="found-btn"]').click();
await near.page.waitForSelector('ion-modal.show-modal .qr-viewfinder-reticle');
await near.page.waitForTimeout(500);
check(/at the seeker’s code/.test(await text(near.page, 'ion-modal.show-modal .qr-scan-hint')), '"Scan seeker’s code" opens the camera for the seeker\'s code');
await shot(near.page, 'scanner');
await near.page.locator('ion-modal.show-modal [data-testid="qr-scan-close"]').click();
check(await closed(near.page, 'qr-viewfinder') && await role(near.page) === 'Hider' && await cameraOff(near.page), 'closing it tags nobody, and turns the camera off');
// Some other code: the lobby's invite
await far.page.locator('[data-testid="menu-btn"]').click();
await far.page.waitForSelector('ion-popover.lobby-menu [data-testid="invite-btn"]');
await far.page.waitForTimeout(400);
await far.page.locator('[data-testid="invite-btn"]').click();
const invite = far.page.locator('ion-modal.show-modal [data-testid="share-qr-img"]');
await invite.waitFor();
await scan(near.page, await invite.getAttribute('src'));
check(await toasted(near.page, 'That isn’t a seeker’s code') && await role(near.page) === 'Hider', 'scanning an invite says it is the wrong code');
await far.page.locator('ion-modal.show-modal [data-testid="share-close"]').click();
await closed(far.page, 'share-qr-img');
// No camera: what to do instead
await near.page.waitForTimeout(600);
await near.page.evaluate(() => { window.__camera = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
await near.page.locator('[data-testid="found-btn"]').click();
await near.page.waitForSelector('ion-modal.show-modal [data-testid="qr-scan-error"]');
check(/ask the host to move you to the seekers/.test(await text(near.page, 'ion-modal.show-modal [data-testid="qr-scan-instead"]')), 'with the camera blocked, it says the host can move her across');
await near.page.waitForTimeout(500);
await shot(near.page, 'no-camera');
await near.page.locator('ion-modal.show-modal [data-testid="qr-scan-close"]').click();
await closed(near.page, 'qr-viewfinder');
await near.page.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__camera; });

// --- Maya is found: she scans Hank's code, joins the seekers, everyone is told ---
const code = await showTagCode(host.page);
await host.page.waitForTimeout(500);
await shot(host.page, 'code');
const hostToast = host.page.waitForFunction(() => [...document.querySelectorAll('ion-toast.found-toast')].some((t) => /Maya was found · 1 hider left/.test(t.message)), null, { timeout: 8000 }).then(() => true, () => false);
await scan(near.page, code);
check(await waitFor(near.page, () => document.querySelector('[data-testid="game-role"]')?.innerText === 'Seeker'), 'Maya becomes a seeker');
check(await near.page.locator('[data-testid="found-btn"]').count() === 0, 'and loses the Found button');
check(await hostToast, 'the host is told "Maya was found · 1 hider left"');
check(await closed(host.page, 'tag-code-img') && await closed(near.page, 'qr-viewfinder') && await cameraOff(near.page), 'both phones put the code and the camera away');
check(await near.page.locator('[data-testid="tag-btn"]').count() === 1, 'and Maya can now tag others herself');
check(await waitFor(host.page, () => ![...document.querySelectorAll('[data-testid="target-card"]')].some((r) => /Maya/.test(r.innerText))), "Maya leaves the seekers' hider list");
check(await host.page.locator('[data-phase="playing"]').count() === 1, 'one hider still out: the game goes on');

// --- Priya walks up to a seeker and is found: the game ends for everyone ---
await far.ctx.setGeolocation(NEAR);
check(await waitFor(far.page, () => { const b = document.querySelector('[data-testid="found-btn"]'); return b && !b.classList.contains('button-disabled'); }, null, 12000),
  'Priya walks within range: Found unlocks');
// (by Maya's code: a seeker since she was caught. Hank has his open too)
await showTagCode(host.page);
await tag(far.page, near.page);
for (const [who, p] of [['host', host.page], ['Maya', near.page], ['Priya', far.page]]) {
  check(await waitFor(p, () => document.querySelector('[data-phase="ended"]')), `${who} sees the game-over screen`);
}
// (on one line, or on two)
const result = async (page) => (await text(page, '[data-testid="game-over-result"]')).replace(/\s+/g, ' ');
check(await result(host.page) === 'Everyone was found. Seekers win.', 'it says everyone was found', await text(host.page, '[data-testid="game-over-result"]'));
const found = await near.page.locator('[data-testid="found-list"] li').allInnerTexts();
check(found.length === 2 && /Maya/.test(found[0]) && /Priya/.test(found[1]), 'and lists who was found, in order', JSON.stringify(found));
check(await host.page.locator('[data-testid="reset-game"]').count() === 1, 'only the host has "Back to lobby"');
check(await near.page.locator('[data-testid="reset-game"]').count() === 0 && await far.page.locator('[data-testid="reset-game"]').count() === 0, 'guests do not');
check(/Waiting for Hank to reopen the lobby/.test(await text(near.page, '[data-testid="waiting-for-host"]')), 'guests are told who they wait for', await text(near.page, '[data-testid="waiting-for-host"]'));
await near.page.waitForTimeout(4000); // the screen stays put, the toast fades
check(await near.page.locator('[data-phase="ended"]').count() === 1, 'the results stay up until the host acts');
await shot(host.page, 'game-over-host');
await shot(near.page, 'game-over-guest');

// --- Someone who leaves now keeps their place in the results ---
const listOn = (page) => page.locator('[data-testid="found-list"] li').evaluateAll((items) => items.map((li) => [li.querySelector('.found-list-name').innerText, li.querySelector('.found-list-time').innerText]));
const whole = await listOn(host.page);
await far.page.locator('[data-testid="menu-btn"]').click();
await far.page.waitForSelector('ion-popover.lobby-menu [data-testid="leave-btn"]');
await far.page.waitForTimeout(400);
await far.page.locator('[data-testid="leave-btn"]').click();
await far.page.waitForSelector('ion-alert.leave-alert button');
await far.page.waitForTimeout(300);
await far.page.locator('ion-alert.leave-alert button', { hasText: /^Leave$/ }).click();
check(await waitFor(far.page, (home) => window.location.href === home, `${BASE}/`), 'Priya leaves from the results screen', far.page.url());
await host.page.waitForTimeout(1500); // the state after she has gone
check(whole.length === 2 && whole[1][0] === 'Priya' && JSON.stringify(await listOn(host.page)) === JSON.stringify(whole), 'the host still sees her name and time, as they were', `${JSON.stringify(whole)} → ${JSON.stringify(await listOn(host.page))}`);
check(JSON.stringify(await listOn(near.page)) === JSON.stringify(whole), 'and so does the other player', JSON.stringify(await listOn(near.page)));
check(await host.page.locator('[data-phase="ended"]').count() === 1 && await result(host.page) === 'Everyone was found. Seekers win.', 'with the result unchanged');
await shot(host.page, 'game-over-after-leave');

// --- The seeker's screen has room for the button: the distance stays in sight above it ---
{
  const small = await createLobby('Small phone');
  const viewport = { width: 320, height: 568 };
  const a = await join(browser, small, SEEKER, { name: 'Hank', host: true, seeker: true, viewport });
  const b = await join(browser, small, NEAR, { name: 'Maya', viewport });
  await startGame(a.page, b.page);
  await a.page.locator('[data-testid="target-card"]').first().click();
  for (const [view, button] of [['compass', 'track-compass'], ['map', 'track-map-btn']]) {
    await a.page.locator(`[data-testid="${button}"]`).click();
    await a.page.waitForTimeout(800);
    const [readout, footer] = await a.page.evaluate(() => ['target-readout', 'tag-footer'].map((id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect()).map((r) => [r.top, r.bottom]));
    check(readout[1] <= footer[0], `on a small phone the ${view} leaves the name and distance above the button`, JSON.stringify([readout, footer]));
  }
  await a.ctx.close();
  await b.ctx.close();
}

// --- The host brings everyone back; the sides are cleared ---
await host.page.locator('[data-testid="reset-game"]').click();
for (const [who, p] of [['host', host.page], ['Maya', near.page]]) {
  check(await waitFor(p, () => document.querySelector('[data-phase="lobby"]')), `${who} is back in the pregame lobby`);
}
// Nobody is on a side between games: the next one picks its seekers afresh
const listed = await text(near.page, '[data-testid="lobby-players"]');
check(/Maya|you/i.test(listed) && /Hank/.test(listed) && !/Priya/.test(listed), 'without Priya, who really had left', listed.replace(/\s+/g, ' '));
check(!/Seeker|Hider/.test(listed), 'back in the lobby nobody is on a side', listed.replace(/\s+/g, ' '));
check(await host.page.locator('[data-testid="role-seeker"], [data-testid="role-hider"]').count() === 0, 'and there is no side to pick');
check(/1 seeker will be picked at random/.test(await text(host.page, '[data-testid="start-hint"]')), 'the host is told a seeker will be picked', await text(host.page, '[data-testid="start-hint"]'));
check(/1 seeker will be picked at random/.test(await text(near.page, '[data-testid="start-hint"]')), 'and so is everyone else', await text(near.page, '[data-testid="start-hint"]'));

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
