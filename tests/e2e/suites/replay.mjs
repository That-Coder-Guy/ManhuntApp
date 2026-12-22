// The match replay: after a game the results have a page behind them that
// plays the game back on a map. Hiders are green and seekers orange, a hider
// who is caught changes colour at that moment, and a slider moves through it
import { SHOT, createLobby, join, startGame, tag } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const shot = (page, name) => page.screenshot({ path: `${SHOT}/replay-${name}.png` });
const ask = (page, event) => page.evaluate((name) => window.__manhuntSocket.timeout(4000).emitWithAck(name, {}), event);

const HIDER = 'rgb(76, 195, 138)';
const SEEKER = 'rgb(255, 123, 44)';
const HANK = { latitude: 39.19, longitude: -96.58 };
const MAYA = { latitude: 39.1912, longitude: -96.5812 };
const PRIYA = { latitude: 39.1915, longitude: -96.5788 };
// ~20 m north of Hank: within the found range
const CAUGHT = { latitude: 39.19018, longitude: -96.58 };

const id = await createLobby('Riverside Park');
const hank = await join(browser, id, HANK, { name: 'Hank', host: true, seeker: true });
const maya = await join(browser, id, MAYA, { name: 'Maya' });
const priya = await join(browser, id, PRIYA, { name: 'Priya' });
await hank.page.waitForTimeout(800);
const saved = await hank.page.evaluate(() => window.__manhuntSocket.timeout(4000).emitWithAck('update-settings', { settings: {
  head_start_s: 4,
  geofence: { points: [
    { latitude: 39.1922, longitude: -96.5822 }, { latitude: 39.1922, longitude: -96.5778 },
    { latitude: 39.1892, longitude: -96.5778 }, { latitude: 39.1892, longitude: -96.5822 }] }
} }));
check(saved?.status === 'success', 'a game with a short head start and a play area', JSON.stringify(saved));

// --- No replay before a game or during one ---
check(await hank.page.locator('[data-testid="replay-row"]').count() === 0, 'in the lobby there is no replay to open');
check((await ask(hank.page, 'get-replay'))?.status === 'wrong_phase', 'and the server has none to give');
await startGame(hank.page, maya.page, priya.page);
check((await ask(hank.page, 'get-replay'))?.status === 'wrong_phase' && (await ask(maya.page, 'get-replay'))?.status === 'wrong_phase',
  'during the game nobody is given it: it would show every hider');
check(await maya.page.locator('[data-testid="replay-row"]').count() === 0, 'and nothing on the screen offers it');

// --- A short game. Maya walks down to Hank in three legs and is caught; then Priya ---
// (A phone steadies its fixes, so one fix a leg would leave it trailing
// behind: each place is reported a few times, the last one until it is there)
const walk = async (who, steps) => {
  for (const [index, step] of steps.entries()) {
    const fixes = index === steps.length - 1 ? 7 : 2;
    for (let fix = 0; fix < fixes; fix++) {
      await who.ctx.setGeolocation({ latitude: step.latitude + fix * 1e-7, longitude: step.longitude });
      await who.page.waitForTimeout(450);
    }
  }
};
const inRange = (who) => waitFor(who.page, () => {
  const button = document.querySelector('[data-testid="found-btn"]');
  return button && !button.hasAttribute('disabled') && !button.classList.contains('button-disabled');
}, null, 15000);
await walk(maya, [{ latitude: 39.1909, longitude: -96.5812 }, { latitude: 39.1906, longitude: -96.5806 }, { latitude: 39.1903, longitude: -96.5802 }, CAUGHT]);
check(await inRange(maya), 'Maya walks up to the seeker', await text(maya.page, '[data-testid="found-hint"]'));
await tag(maya.page, hank.page);
check(await waitFor(maya.page, () => document.querySelector('[data-testid="game-role"]')?.innerText === 'Seeker'), 'Maya is caught and joins the seekers');
await hank.page.keyboard.press('Escape');
await hank.page.locator('ion-modal.show-modal [data-testid="tag-code-img"]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
await walk(priya, [{ latitude: 39.1911, longitude: -96.5792 }, { latitude: 39.1906, longitude: -96.5797 }, { latitude: 39.19025, longitude: -96.57995 }, CAUGHT]);
check(await inRange(priya), 'then Priya does', await text(priya.page, '[data-testid="found-hint"]'));
await tag(priya.page, hank.page);
for (const who of [hank, maya, priya]) await who.page.waitForSelector('[data-phase="ended"]', { timeout: 10000 });

// --- The results come first, with the replay a tap behind them ---
await hank.page.waitForTimeout(600);
for (const [name, who] of [['the host', hank], ['a hider', priya]]) {
  check(await who.page.locator('[data-testid="game-over"]').count() === 1 && await who.page.locator('[data-testid="replay"]').count() === 0, `${name} sees the results first`);
  check(/Match replay/.test(await text(who.page, '[data-testid="replay-row"]')), `and under them, "Match replay" for ${name}`, await text(who.page, '[data-testid="replay-row"]'));
}
await shot(hank.page, 'results');

const answer = await ask(priya.page, 'get-replay');
const replay = answer?.replay;
check(answer?.status === 'success' && replay?.players.length === 3, 'now the server gives it, to a hider as much as the host', JSON.stringify(answer)?.slice(0, 200));
const byName = Object.fromEntries(replay.players.map((one) => [one.name, one]));
check(['Hank', 'Maya', 'Priya'].every((name) => byName[name]), 'with a track for each of the three', Object.keys(byName).join(', '));
check(byName.Maya.points.length >= 4 && byName.Priya.points.length >= 4, 'that follow the two who walked', `${byName.Maya.points.length} and ${byName.Priya.points.length} points`);
const mayaFound = byName.Maya.sides[1]?.[0];
const priyaFound = byName.Priya.sides[1]?.[0];
check(mayaFound > 4000 && priyaFound > mayaFound, 'and say when each was caught', JSON.stringify([byName.Maya.sides, byName.Priya.sides]));

// --- Opening it ---
const page = hank.page;
await page.locator('[data-testid="replay-row"]').click();
await page.waitForSelector('[data-testid="replay"]');
check(await waitFor(page, () => document.querySelectorAll('[data-testid="replay-pin"]').length === 3), 'the replay opens on a map with a pin for each player');
check(await page.locator('[data-testid="game-over"]').count() === 0, 'in place of the results');
check(await waitFor(page, () => document.querySelector('[data-testid="replay-play"]')?.getAttribute('aria-pressed') === 'true'), 'and starts playing by itself');
const slider = page.locator('[data-testid="replay-slider"]');
const value = () => slider.evaluate((input) => Number(input.value));
const first = await value();
await page.waitForTimeout(1200);
const second = await value();
check(second > first + 500, 'the slider moves along as it plays', `${first} → ${second}`);
check(await text(page, '[data-testid="replay-speed"]') === '1×', 'a game this short plays at its own speed', await text(page, '[data-testid="replay-speed"]'));
await page.locator('[data-testid="replay-play"]').click();
const paused = await value();
await page.waitForTimeout(500);
check(await value() === paused && await page.locator('[data-testid="replay-play"]').getAttribute('aria-pressed') === 'false', 'pause holds it where it is');

// Move the slider as a finger would not: straight to a moment
const seek = async (where, at) => {
  await where.locator('[data-testid="replay-slider"]').evaluate((input, to) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(to));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, at);
  await where.waitForTimeout(350);
};
const pins = (where) => where.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="replay-pin"]')].map((pin) => {
  const disc = pin.querySelector('.replay-pin-disc');
  const box = disc.getBoundingClientRect();
  return [pin.querySelector('.track-pin-label').textContent, {
    side: pin.dataset.side, colour: getComputedStyle(disc).backgroundColor, initials: disc.textContent,
    x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)
  }];
})));
const caption = (where) => text(where, '[data-testid="replay-event"]');
const count = (where) => text(where, '[data-testid="replay-count"]');
const trails = (where, side) => where.locator(`.replay-trail--${side}`).evaluateAll((lines) => lines.filter((line) => line.getTotalLength() > 2).length);

// --- The start: two hiders in green, the seeker in orange ---
await seek(page, 0);
const start = await pins(page);
check(start.You?.colour === SEEKER && start.You.side === 'seeker', 'at the start the seeker is orange', JSON.stringify(start.You));
check(start.Maya?.colour === HIDER && start.Priya?.colour === HIDER && start.Maya.side === 'hider', 'and both hiders are green', JSON.stringify(start));
check(start.Maya?.initials === 'M' || /^M/.test(start.Maya?.initials ?? ''), 'each pin has the player\'s initials and their name under it', JSON.stringify(start.Maya));
check(/Head start/.test(await caption(page)) && await count(page) === '2 hiding · 1 seeking', 'it says the head start is on, and how many are on each side', `${await caption(page)} / ${await count(page)}`);
check(await text(page, '[data-testid="replay-clock"]') === '−0:04', 'the clock counts down to the seekers setting off', await text(page, '[data-testid="replay-clock"]'));
check(await trails(page, 'hider') === 0 && await page.locator('.replay-found-spot').count() === 0, 'nobody has gone anywhere yet');
const legend = await page.locator('[data-testid="replay-legend"] .replay-key').evaluateAll((keys) => keys.map((key) => [key.textContent, getComputedStyle(key, '::before').backgroundColor]));
check(JSON.stringify(legend) === JSON.stringify([['Hiders', HIDER], ['Seekers', SEEKER]]), 'a key says which colour is which', JSON.stringify(legend));
await shot(page, 'start');

// --- The end of the head start ---
await seek(page, 4000);
check(/seekers set off/.test(await caption(page)) && await text(page, '[data-testid="replay-clock"]') === '0:00', 'when the head start ends it says the seekers set off, and the clock starts', `${await caption(page)} / ${await text(page, '[data-testid="replay-clock"]')}`);

// --- Between the two finds: Maya has turned orange, Priya is still green ---
const between = Math.round((mayaFound + priyaFound) / 2 / 100) * 100;
await seek(page, between);
const mid = await pins(page);
check(mid.Maya?.colour === SEEKER && mid.Maya.side === 'seeker', 'once caught, Maya is orange', JSON.stringify(mid.Maya));
check(mid.Priya?.colour === HIDER, 'while Priya, still hiding, is green', JSON.stringify(mid.Priya));
check(await caption(page) === 'Maya was found' && await count(page) === '1 hiding · 2 seeking', 'it says who was found, and the count follows', `${await caption(page)} / ${await count(page)}`);
check(Math.hypot(mid.Maya.x - start.Maya.x, mid.Maya.y - start.Maya.y) > 40, 'Maya\'s pin has moved to where she went', JSON.stringify([start.Maya, mid.Maya]));
check(Math.hypot(mid.Maya.x - mid.You.x, mid.Maya.y - mid.You.y) < 30, 'which is beside the seeker who caught her', JSON.stringify([mid.Maya, mid.You]));
check(await trails(page, 'hider') >= 1, 'the way she came is drawn behind her, in the hiders\' colour');
check(await page.locator('.replay-found-spot').count() === 1, 'and the place she was caught is marked');
const trailColours = await page.locator('.replay-trail--hider').first().evaluate((line) => getComputedStyle(line).stroke);
check(trailColours === HIDER, 'the line is green', trailColours);
await shot(page, 'mid');

// Going back takes it all back
await seek(page, Math.max(0, mayaFound - 600));
const back = await pins(page);
check(back.Maya?.colour === HIDER && await page.locator('.replay-found-spot').count() === 0 && await count(page) === '2 hiding · 1 seeking', 'sliding back before the find makes her a hider again', JSON.stringify(back.Maya));

// --- The end ---
const length = await slider.evaluate((input) => Number(input.max));
await seek(page, length);
const end = await pins(page);
check(Object.values(end).every((pin) => pin.colour === SEEKER), 'at the end everyone is a seeker', JSON.stringify(end));
check(/Everyone was found/.test(await caption(page)) && await count(page) === '0 hiding · 3 seeking', 'and it says how the game ended', `${await caption(page)} / ${await count(page)}`);
check(await page.locator('.replay-found-spot').count() === 2, 'both finds are marked on the map');
const marks = await page.locator('[data-testid="replay-mark"]').evaluateAll((all) => all.map((mark) => mark.className.replace('replay-mark ', '')));
check(marks.filter((mark) => mark === 'replay-mark--found').length === 2 && marks.filter((mark) => mark === 'replay-mark--release').length === 1,
  'and on the slider, with the end of the head start', marks.join(' '));
const total = await text(page, '.replay-clock');
check(/^(\d+:\d\d) \/ \1$/.test(total.replace(/\s+/g, ' ')), 'the clock has reached the length of the game', total);
const played = total.split('/')[0].trim();
await slider.focus();
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(200);
check(Math.abs(await value() - length * 0.98) < 2, 'an arrow key on the slider goes back a little', `${await value()} of ${length}`);
await shot(page, 'end');

// --- A real tap on the slider, and the buttons ---
const box = await slider.boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(300);
check(Math.abs(await value() - length / 2) < length * 0.08, 'tapping the middle of the slider goes to the middle of the game', `${await value()} of ${length}`);
await page.locator('[data-testid="replay-speed"]').click();
check(await text(page, '[data-testid="replay-speed"]') === '2×', 'the speed button goes to the next speed', await text(page, '[data-testid="replay-speed"]'));
await seek(page, length);
await page.locator('[data-testid="replay-play"]').click();
await page.waitForTimeout(700);
const again = await value();
check(again > 0 && again < length / 2, 'play at the end starts it over', `${again} of ${length}`);
check(await waitFor(page, () => document.querySelector('[data-testid="replay-play"]')?.getAttribute('aria-pressed') === 'false', null, 15000) && await value() === length,
  'and it stops by itself at the end', `${await value()} of ${length}`);

// --- The layout: everything on the screen, the host's way back still there ---
const fits = (where) => where.evaluate(() => {
  const box = (testid) => document.querySelector(`[data-testid="${testid}"]`)?.getBoundingClientRect();
  const [map, range, speed, footer] = ['replay-map', 'replay-slider', 'replay-speed', 'reset-game'].map(box);
  const bottom = footer ? footer.top : innerHeight;
  return {
    ok: map.height >= 150 && range.top >= map.bottom && speed.bottom <= bottom + 1 && speed.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth,
    map: Math.round(map.height), speed: Math.round(speed.bottom), bottom: Math.round(bottom)
  };
});
const laidOut = await fits(page);
check(laidOut.ok, 'the map, the slider and the buttons all fit above the host\'s button', JSON.stringify(laidOut));
check(await page.locator('[data-testid="reset-game"]').count() === 1, 'the host still has "Back to lobby"');

// --- Back to the results ---
await page.locator('[data-testid="replay-back"]').click();
check(await waitFor(page, () => document.querySelector('[data-testid="game-over"]') && !document.querySelector('[data-testid="replay"]')), '"Results" goes back to the results');
const results = await text(page, '[data-testid="game-over"]');
check(results.includes(`Played ${played}`), 'which give the game the same length as the replay did', `${played} / ${results.replace(/\s+/g, ' ')}`);

// --- A hider's phone: the same replay, their own pin called "You" ---
await priya.page.locator('[data-testid="replay-row"]').click();
await waitFor(priya.page, () => document.querySelectorAll('[data-testid="replay-pin"]').length === 3);
await priya.page.locator('[data-testid="replay-play"]').click();
await seek(priya.page, 0);
const hers = await pins(priya.page);
check(hers.You?.colour === HIDER && hers.Hank?.colour === SEEKER && hers.Maya?.colour === HIDER, 'a hider gets the same replay, with their own pin as "You"', JSON.stringify(hers));
check(Math.hypot(hers.You.x - hers.Maya.x, hers.You.y - hers.Maya.y) > 60, 'and now sees where the other hider really was', JSON.stringify([hers.You, hers.Maya]));

// --- A small phone ---
{
  const small = await join(browser, id, PRIYA, { viewport: { width: 320, height: 568 } });
  await small.page.waitForSelector('[data-phase="ended"]', { timeout: 10000 });
  await small.page.locator('[data-testid="replay-row"]').click();
  check(await waitFor(small.page, () => document.querySelectorAll('[data-testid="replay-pin"]').length === 3), 'someone who came in after the game can watch it too');
  await small.page.locator('[data-testid="replay-play"]').click();
  await seek(small.page, between);
  await small.page.waitForTimeout(400);
  const tight = await fits(small.page);
  check(tight.ok, 'on a small phone it all still fits', JSON.stringify(tight));
  await shot(small.page, 'small');
  await small.ctx.close();
}

// --- Someone who asked for less motion: it waits for them to press play ---
{
  const calm = await join(browser, id, MAYA, { extra: { reducedMotion: 'reduce' } });
  await calm.page.waitForSelector('[data-phase="ended"]', { timeout: 10000 });
  await calm.page.locator('[data-testid="replay-row"]').click();
  await waitFor(calm.page, () => document.querySelectorAll('[data-testid="replay-pin"]').length === 3);
  await calm.page.waitForTimeout(800);
  const still = await calm.page.locator('[data-testid="replay-slider"]').evaluate((input) => Number(input.value));
  check(still === 0 && await calm.page.locator('[data-testid="replay-play"]').getAttribute('aria-pressed') === 'false', 'with reduced motion it doesn\'t start by itself', String(still));
  await calm.ctx.close();
}

// --- Back in the lobby the replay is gone, for whoever had it open too ---
await hank.page.locator('[data-testid="reset-game"]').click();
check(await waitFor(priya.page, () => document.querySelector('[data-phase="lobby"]') && !document.querySelector('[data-testid="replay"]')), 'when the host goes back to the lobby, an open replay closes');
check((await ask(priya.page, 'get-replay'))?.status === 'wrong_phase', 'and the server has forgotten it');

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
