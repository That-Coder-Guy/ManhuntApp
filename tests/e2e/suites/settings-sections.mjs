// The game settings sheet: three parts (Global, Seekers, Hiders), a bar to go
// between them, and a sentence under every setting
import { NEW, SHOT, createLobby, join } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const sheet = (id) => `ion-modal.show-modal [data-testid="${id}"]`;
const shot = (page, name) => page.screenshot({ path: `${SHOT}/settings-${name}.png` });
const HERE = { latitude: 39.19, longitude: -96.58 };

const id = await createLobby('Settings parts');
const host = await join(browser, id, HERE, { name: 'Hank', host: true });
const guest = await join(browser, id, { latitude: 39.1905, longitude: -96.58 }, { name: 'Maya' });

await host.page.locator('[data-testid="settings-row"]').click();
await host.page.waitForSelector(sheet('seeker-count'));
await host.page.waitForTimeout(600);

// What the sheet has, part by part: each part's name, and its settings by name
const parts = (page) => page.evaluate(() => [...document.querySelectorAll('ion-modal.show-modal section.settings-group')].map((part) => ({
  title: part.querySelector('.settings-group-title').innerText,
  about: part.querySelector('.settings-group-about').innerText,
  settings: [...part.querySelectorAll('.setting')].map((one) => one.querySelector('ion-select, ion-toggle').dataset.testid),
  // A setting with no sentence under it, if there is one
  silent: [...part.querySelectorAll('.setting')].filter((one) => !(one.querySelector('.setting-help')?.innerText || '').trim()).length
})));
// Where the sheet is scrolled to, and which part the bar marks
const place = (page) => page.evaluate(async () => {
  const el = await document.querySelector('ion-modal.show-modal ion-content').getScrollElement();
  const bar = document.querySelector('ion-modal.show-modal [data-testid="settings-jump"]');
  const top = (name) => Math.round(document.querySelector(`ion-modal.show-modal [data-testid="settings-${name}"]`).getBoundingClientRect().top - el.getBoundingClientRect().top);
  return { top: Math.round(el.scrollTop), end: el.scrollHeight - el.clientHeight, current: bar.dataset.current, global: top('global'), seekers: top('seekers'), hiders: top('hiders') };
});
const currentIs = (page, name) => waitFor(page, (n) => document.querySelector('ion-modal.show-modal [data-testid="settings-jump"]')?.dataset.current === n, name, 4000);
const goTo = async (page, name) => { await page.locator(sheet(`settings-jump-${name}`)).click(); await page.waitForTimeout(700); };

// --- Three parts, in order, each setting in the right one ---
let all = await parts(host.page);
check(JSON.stringify(all.map((p) => p.title)) === JSON.stringify(['Global', 'Seekers', 'Hiders']), 'the sheet is in three parts: Global, Seekers, Hiders', JSON.stringify(all.map((p) => p.title)));
check(all.every((p) => p.about.length > 10), 'each says who it is about', JSON.stringify(all.map((p) => p.about)));
check(JSON.stringify(all[0].settings) === JSON.stringify(['time-limit', 'head-start', 'found-range', 'fence-toggle']), 'Global: time limit, head start, found range, play area', JSON.stringify(all[0].settings));
check(JSON.stringify(all[1].settings) === JSON.stringify(['seeker-count', 'hider-blur']), 'Seekers: how many, and how exactly they see the hiders', JSON.stringify(all[1].settings));
check(JSON.stringify(all[2].settings) === JSON.stringify(['seeker-info-mode', 'jam-toggle', 'jam-duration', 'jam-charge']), 'Hiders: what they know of the seekers, and jamming', JSON.stringify(all[2].settings));
check(all.every((p) => p.silent === 0), 'every setting has a sentence under it', JSON.stringify(all.map((p) => p.silent)));
const bar = await host.page.locator(sheet('settings-jump')).locator('ion-segment-button').allInnerTexts();
check(JSON.stringify(bar.map((b) => b.trim())) === JSON.stringify(['Global', 'Seekers', 'Hiders']), 'the bar under the title names the same three', JSON.stringify(bar));
await shot(host.page, 'parts-top');
check(await host.page.locator(sheet('settings-sheet').replace('ion-modal.show-modal ', '')).getByRole('button', { name: /^Time limit/ }).count() === 1, 'a control says its setting\'s name to a screen reader');

// --- The new design: two columns, and parts that don't look like settings ---
if (NEW) {
  // How far each sentence and name goes past the start of its control (0 or less: neither is under it)
  const past = () => host.page.evaluate(() => Math.max(...[...document.querySelectorAll('ion-modal.show-modal .setting')].flatMap((one) => {
    const control = one.querySelector('ion-select, ion-toggle').getBoundingClientRect().left;
    return [...one.querySelectorAll('.setting-name, .setting-help')].map((words) => Math.round(words.getBoundingClientRect().right - control));
  })));
  const size = host.page.viewportSize();
  for (const [width, rem] of [[390, ''], [320, ''], [320, '125%'], [844, '']]) {
    await host.page.setViewportSize({ width, height: size.height });
    await host.page.evaluate((r) => { document.documentElement.style.fontSize = r; }, rem);
    await host.page.waitForTimeout(300);
    check(await past() <= 0, `no setting's words go under its control (${width} px${rem && `, text at ${rem}`})`, `${await past()} px`);
  }
  await host.page.setViewportSize(size);
  await host.page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await host.page.waitForTimeout(300);
  const heads = await host.page.evaluate(() => {
    const sheetWidth = document.querySelector('ion-modal.show-modal ion-content').getBoundingClientRect().width;
    return [...document.querySelectorAll('ion-modal.show-modal .settings-group-head')].map((head) => ({
      wide: Math.abs(head.getBoundingClientRect().width - sheetWidth) < 1, colour: getComputedStyle(head.firstElementChild).color
    }));
  });
  check(heads.length === 3 && heads.every((h) => h.wide) && new Set(heads.map((h) => h.colour)).size === 3, 'each part starts with a band from edge to edge, in its own colour', JSON.stringify(heads));
}

// --- The bar goes to a part, and marks it ---
let at = await place(host.page);
check(at.current === 'global' && at.top === 0, 'the sheet opens at the top, on Global', JSON.stringify(at));
check(at.end > 0, '(it is longer than the screen, so there is somewhere to go)', JSON.stringify(at));
await goTo(host.page, 'seekers');
at = await place(host.page);
// At its top, or as far up as the sheet scrolls
check(at.current === 'seekers' && (Math.abs(at.seekers) <= 24 || at.top >= at.end - 1), 'tapping Seekers brings Seekers up and marks it', JSON.stringify(at));
await shot(host.page, 'parts-seekers');
await goTo(host.page, 'hiders');
at = await place(host.page);
check(at.current === 'hiders' && (Math.abs(at.hiders) <= 24 || at.top >= at.end - 1), 'tapping Hiders goes to Hiders', JSON.stringify(at));
check(await host.page.locator(sheet('jam-charge')).isVisible(), 'with its last setting on the screen');
await shot(host.page, 'parts-hiders');
await goTo(host.page, 'global');
at = await place(host.page);
check(at.current === 'global' && at.top === 0, 'tapping Global goes back to the top', JSON.stringify(at));
// The bar stays put while the sheet scrolls under it
const barTop = () => host.page.locator(sheet('settings-jump')).evaluate((el) => Math.round(el.getBoundingClientRect().top));
const before = await barTop();

// --- Scrolling by hand: the bar follows, through every part ---
await host.page.mouse.move(195, 500);
const seen = new Set([at.current]);
for (let i = 0; i < 40 && (await place(host.page)).top < at.end - 1; i++) {
  await host.page.mouse.wheel(0, 40);
  await host.page.waitForTimeout(120);
  seen.add((await place(host.page)).current);
}
check(JSON.stringify([...seen]) === JSON.stringify(['global', 'seekers', 'hiders']), 'scrolled from top to bottom, the bar marks each part in turn', JSON.stringify([...seen]));
check(await currentIs(host.page, 'hiders'), 'and Hiders at the bottom');
check(await barTop() === before, 'the bar itself stays where it is', `${before} → ${await barTop()}`);
await host.page.mouse.wheel(0, -3000);
check(await currentIs(host.page, 'global'), 'scrolled back up, it marks Global again');

// --- The sentence under a setting says what the choice in it means ---
const pick = async (testId, label) => {
  await host.page.waitForFunction(() => !document.querySelector('ion-action-sheet:not(.overlay-hidden)'), null, { timeout: 5000 }).catch(() => {});
  await host.page.locator(sheet(testId)).click();
  await host.page.locator('ion-action-sheet:not(.overlay-hidden) button').filter({ hasText: new RegExp(`^${label}$`) }).click();
  await host.page.waitForTimeout(400);
};
check(/until every hider is found/.test(await text(host.page, sheet('time-limit-note'))), 'no time limit: the game goes on until everyone is found', await text(host.page, sheet('time-limit-note')));
await pick('time-limit', '30 min');
check(/Hiders win.*runs out/s.test(await text(host.page, sheet('time-limit-note'))), 'with one: the hiders win when it runs out', await text(host.page, sheet('time-limit-note')));
check(/Seekers start immediately/.test(await text(host.page, sheet('head-start-note'))), 'no head start: the seekers set off at once', await text(host.page, sheet('head-start-note')));
await pick('head-start', '1 min');
check(/wait this long/.test(await text(host.page, sheet('head-start-note'))), 'with one: the seekers wait', await text(host.page, sheet('head-start-note')));

// A tap on the sentence works the control above it
await goTo(host.page, 'hiders');
const jamOn = () => host.page.locator(sheet('jam-toggle')).evaluate((t) => t.checked);
check(await jamOn(), 'jamming starts on');
await host.page.locator(sheet('jam-note')).click();
await host.page.waitForTimeout(400);
check(!(await jamOn()), 'tapping the sentence under the switch turns it off');
all = await parts(host.page);
check(JSON.stringify(all[2].settings) === JSON.stringify(['seeker-info-mode', 'jam-toggle']), 'and its two times go from Hiders', JSON.stringify(all[2].settings));
await host.page.locator(sheet('jam-note')).click();
await host.page.waitForTimeout(400);
check(await jamOn(), 'tapped again, it is back on');
await host.page.locator(sheet('seeker-info-note')).click();
check(await waitFor(host.page, () => document.querySelector('ion-action-sheet:not(.overlay-hidden) button')), 'tapping the sentence under a choice opens its list');
await host.page.locator('ion-action-sheet:not(.overlay-hidden) button').filter({ hasText: /^Nearby alert$/ }).click();
await host.page.waitForTimeout(500);
all = await parts(host.page);
check(JSON.stringify(all[2].settings) === JSON.stringify(['seeker-info-mode', 'seeker-alert', 'jam-toggle', 'jam-duration', 'jam-charge']), 'an alert\'s distance is asked for under Hiders, right after it', JSON.stringify(all[2].settings));

// --- The play area's map opens straight under its switch, inside Global ---
await goTo(host.page, 'global');
await host.page.locator(sheet('fence-toggle')).click();
await host.page.waitForSelector(sheet('play-area-editor'));
await host.page.waitForTimeout(600);
const mapPlace = await host.page.evaluate(() => {
  const global = document.querySelector('ion-modal.show-modal [data-testid="settings-global"]');
  const editor = document.querySelector('ion-modal.show-modal [data-testid="play-area-editor"]');
  const toggle = document.querySelector('ion-modal.show-modal [data-testid="fence-toggle"]').closest('.setting');
  const next = document.querySelector('ion-modal.show-modal [data-testid="settings-seekers"]');
  return { inside: global.contains(editor), gap: Math.round(editor.getBoundingClientRect().top - toggle.getBoundingClientRect().bottom), beforeSeekers: editor.getBoundingClientRect().bottom <= next.getBoundingClientRect().top };
});
check(mapPlace.inside && mapPlace.beforeSeekers && mapPlace.gap >= 0 && mapPlace.gap <= 32, 'the map is in Global, right under the switch that opens it', JSON.stringify(mapPlace));
await host.page.locator(sheet('fence-note')).scrollIntoViewIfNeeded();
await shot(host.page, 'parts-play-area');
await goTo(host.page, 'hiders');
at = await place(host.page);
check(at.current === 'hiders' && (Math.abs(at.hiders) <= 24 || at.top >= at.end - 1), 'with the map open the sheet is long, and the bar still goes to Hiders', JSON.stringify(at));
await host.page.locator(sheet('fence-toggle')).scrollIntoViewIfNeeded();
await host.page.locator(sheet('fence-toggle')).click();
await host.page.waitForTimeout(400);

// --- Saved, and the same parts for a guest: to read, not to change ---
await host.page.locator('[data-testid="settings-save"]').click();
check(await waitFor(guest.page, () => /30 min/.test(document.querySelector('[data-testid="settings-summary"]')?.innerText || '')), 'saved: the guest\'s lobby has the new time limit', await text(guest.page, '[data-testid="settings-summary"]'));
await guest.page.locator('[data-testid="settings-row"]').click();
await guest.page.waitForSelector(sheet('seeker-count'));
await guest.page.waitForTimeout(600);
const theirs = await parts(guest.page);
check(JSON.stringify(theirs.map((p) => [p.title, p.settings])) === JSON.stringify(all.map((p) => [p.title, p.settings])), 'a guest sees the same three parts and settings', JSON.stringify(theirs.map((p) => p.settings)));
check(/Only the host can edit settings/.test(await text(guest.page, sheet('settings-locked'))), 'and is told only the host can change them', await text(guest.page, sheet('settings-locked')));
const locked = await guest.page.evaluate(() => [...document.querySelectorAll('ion-modal.show-modal .setting')].map((one) => {
  const control = one.querySelector('ion-select, ion-toggle');
  return { id: control.dataset.testid, disabled: control.disabled, opacity: getComputedStyle(control).opacity };
}));
check(locked.every((c) => c.disabled), 'nothing in it can be changed', JSON.stringify(locked.filter((c) => !c.disabled)));
check(locked.every((c) => c.opacity === '1'), 'but every name and value is at full strength, to be read', JSON.stringify(locked.filter((c) => c.opacity !== '1')));
await guest.page.locator(sheet('jam-note')).click();
await guest.page.waitForTimeout(300);
check(await guest.page.locator(sheet('jam-toggle')).evaluate((t) => t.checked), 'a tap on a sentence does nothing for a guest');
await guest.page.locator(sheet('settings-jump-hiders')).click();
check(await currentIs(guest.page, 'hiders'), 'the bar works for a guest as well');
await shot(guest.page, 'parts-guest');

await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
