// Reacting to a chat message with an emoji, and replying to one
import { SHOT, createLobby, join, startGame, passGate, fakePhoto } from '../lib/helpers.mjs';
import { chromium } from '../lib/playwright.mjs';

const browser = await chromium.launch();
let failures = 0;
const check = (ok, what, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${what}${ok ? '' : ` — ${detail}`}`); if (!ok) failures++; };
const text = (page, sel) => page.locator(sel).first().innerText().catch(() => '');
const waitFor = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const modal = (sel) => `ion-modal.show-modal ${sel}`;
const openChat = async (page) => {
  await page.locator('[data-testid="chat-btn"]').click();
  await page.waitForSelector(modal('[data-testid="chat-input"]'));
  await page.waitForTimeout(450);
};
const closeChat = async (page) => {
  await page.locator(modal('[data-testid="chat-close"]')).click();
  await page.waitForSelector('ion-modal.show-modal', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
};
const tab = async (page, which) => {
  await page.locator(modal(`[data-testid="chat-tab-${which}"]`)).click();
  await page.waitForTimeout(350);
};
const say = async (page, message) => {
  await page.locator(modal('[data-testid="chat-input"] input')).fill(message);
  await page.locator(modal('[data-testid="chat-send"]')).click();
};
// Each message as it shows: its words, its chips ("👍2*": the emoji, how
// many, and a star on this player's own), what it quotes, how wide it is
const shown = (page) => page.locator(modal('[data-testid="chat-message"]')).evaluateAll((items) => items.map((li) => ({
  id: Number(li.dataset.messageId),
  text: li.querySelector('.chat-text')?.innerText ?? '',
  mine: li.classList.contains('chat-message--mine'),
  chips: [...li.querySelectorAll('[data-testid="chat-reaction"]')].map((b) => b.dataset.emoji + b.querySelector('.chat-reaction-count').innerText + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '),
  quote: li.querySelector('[data-testid="chat-quote"]') ? [li.querySelector('.chat-quote-name')?.innerText ?? null, (li.querySelector('.chat-quote-text') ?? li.querySelector('[data-testid="chat-quote"]')).innerText] : null,
  // Whether the quoted line shows whole, or is cut short with "…"
  quoteWhole: li.querySelector('.chat-quote-text') ? li.querySelector('.chat-quote-text').scrollWidth <= li.querySelector('.chat-quote-text').clientWidth : null,
  width: li.getBoundingClientRect().width
})));
const one = async (page, words) => (await shown(page)).find((m) => m.text === words);
// Wait until the message with these words shows these chips
const chips = async (page, words, want, timeout = 8000) => {
  const end = Date.now() + timeout;
  for (;;) {
    if ((await one(page, words))?.chips === want) return true;
    if (Date.now() > end) return false;
    await page.waitForTimeout(100);
  }
};
const says = (page, words) => waitFor(page, (w) => [...document.querySelectorAll('ion-modal.show-modal [data-testid="chat-message"] .chat-text')].some((p) => p.innerText === w), words);
const bubble = (page, words) => page.locator(modal('[data-testid="chat-message"]')).filter({ has: page.locator('.chat-text', { hasText: new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
const row = (page) => page.locator(modal('[data-testid="chat-actions"]'));
const rowOpen = (page, yes = true) => waitFor(page, (want) => !!document.querySelector('ion-modal.show-modal [data-testid="chat-actions"]') === want, yes);
const openRow = async (page, words) => {
  await bubble(page, words).locator('[data-testid="chat-more"]').click();
  await rowOpen(page);
};
const give = async (page, words, emoji) => {
  await openRow(page, words);
  await row(page).locator(`[data-testid="chat-react"][data-emoji="${emoji}"]`).click();
};
const chip = (page, words, emoji) => bubble(page, words).locator(`[data-testid="chat-reaction"][data-emoji="${emoji}"]`);
const replying = (page) => page.locator(modal('[data-testid="chat-replying"]'));
// Every reaction a phone is ever told of, by the number of its message
const tap = (page) => page.evaluate(() => {
  window.__reacted = [];
  window.__manhuntSocket.on('chat-reaction', (change) => window.__reacted.push(change.id));
});

const HANK = { latitude: 39.19, longitude: -96.58 };       // seeker, host
const MAYA = { latitude: 39.1903, longitude: -96.58 };     // hider, ~33 m from Hank
const PRIYA = { latitude: 39.1921, longitude: -96.5808 };  // hider

const id = await createLobby('Reactions');
const hank = await join(browser, id, HANK, { name: 'Hank', host: true, seeker: true });
const maya = await join(browser, id, MAYA, { name: 'Maya' });
const priya = await join(browser, id, PRIYA, { name: 'Priya' });
for (const p of [hank, maya, priya]) await tap(p.page);

// --- The row under a message: six emoji and Reply ---
await openChat(hank.page);
await say(hank.page, 'Ready when you are');
await openChat(maya.page);
check(await says(maya.page, 'Ready when you are'), 'a message arrives');
check(await row(maya.page).count() === 0 && await maya.page.locator(modal('[data-testid="chat-reaction"]')).count() === 0, 'with no reactions, and nothing open');
const more = bubble(maya.page, 'Ready when you are').locator('[data-testid="chat-more"]');
check(await more.getAttribute('aria-label') === 'React or reply to Hank’s message' && await more.getAttribute('aria-expanded') === 'false', 'beside it, a button to react or reply', await more.getAttribute('aria-label'));
await more.click();
check(await rowOpen(maya.page), 'which opens a row under the message');
const offered = await row(maya.page).locator('[data-testid="chat-react"]').evaluateAll((all) => all.map((b) => b.dataset.emoji));
check(offered.join(' ') === '👍 ❤️ 😂 😮 😢 👀', 'of six emoji', offered.join(' '));
check((await text(maya.page, modal('[data-testid="chat-reply"]'))).trim() === 'Reply' && await more.getAttribute('aria-expanded') === 'true', 'and Reply');
const fit = await maya.page.evaluate(() => {
  const box = document.querySelector('ion-modal.show-modal [data-testid="chat-actions"]').getBoundingClientRect();
  const list = document.querySelector('ion-modal.show-modal [data-testid="chat-list"]').getBoundingClientRect();
  const sizes = [...document.querySelectorAll('ion-modal.show-modal [data-testid="chat-react"]')].map((b) => Math.round(b.getBoundingClientRect().width));
  return { inside: box.left >= list.left - 1 && box.right <= list.right + 1, smallest: Math.min(...sizes), view: [box.top >= 0, box.bottom <= window.innerHeight] };
});
check(fit.inside && fit.smallest >= 32 && fit.view.every(Boolean), 'the row fits the screen, each emoji big enough to tap', JSON.stringify(fit));
await maya.page.waitForTimeout(300);
await maya.page.screenshot({ path: `${SHOT}/chat-react-row.png` });

// A tap away closes it; a tap on the message opens it again
const content = maya.page.locator(modal('ion-content.chat-content'));
const area = await content.boundingBox();
await content.click({ position: { x: area.width / 2, y: area.height - 24 } });
check(await rowOpen(maya.page, false), 'a tap elsewhere in the conversation closes it');
await bubble(maya.page, 'Ready when you are').locator('.chat-text').click();
check(await rowOpen(maya.page), 'a tap on the message itself opens it too');
await bubble(maya.page, 'Ready when you are').locator('.chat-text').click();
check(await rowOpen(maya.page, false), 'and another closes it');

// --- Reacting ---
await give(maya.page, 'Ready when you are', '👍');
check(await rowOpen(maya.page, false), 'picking an emoji closes the row');
check(await chips(maya.page, 'Ready when you are', '👍1*'), 'and puts it on the message, marked as your own', (await one(maya.page, 'Ready when you are'))?.chips);
check(await chips(hank.page, 'Ready when you are', '👍1'), 'the other players see it straight away', (await one(hank.page, 'Ready when you are'))?.chips);
check(await chip(hank.page, 'Ready when you are', '👍').getAttribute('aria-label') === '👍 from Maya. Give it too', 'and can tell who gave it', await chip(hank.page, 'Ready when you are', '👍').getAttribute('aria-label'));
check(await hank.page.locator('[data-testid="chat-unread"]').count() === 0 && await priya.page.locator('[data-testid="chat-unread"]').evaluate((b) => b.innerText) === '1', 'a reaction is not counted as a new message');

// Tapping the chip gives the same one (to your own message, here)
await chip(hank.page, 'Ready when you are', '👍').click();
check(await chips(hank.page, 'Ready when you are', '👍2*') && await chips(maya.page, 'Ready when you are', '👍2*'), 'tapping a chip adds yours to it', (await one(hank.page, 'Ready when you are'))?.chips);
await openRow(maya.page, 'Ready when you are');
check((await text(maya.page, modal('[data-testid="chat-reactors"]'))).trim() === '👍 You and Hank', 'the open row says who gave what', await text(maya.page, modal('[data-testid="chat-reactors"]')));
check(await row(maya.page).locator('[data-testid="chat-react"][data-emoji="👍"]').getAttribute('aria-pressed') === 'true', 'and marks the one you gave');
await maya.page.waitForTimeout(300);
await maya.page.screenshot({ path: `${SHOT}/chat-reactions.png` });

// One each: another replaces it
await row(maya.page).locator('[data-testid="chat-react"][data-emoji="😂"]').click();
check(await chips(maya.page, 'Ready when you are', '👍1 😂1*') && await chips(hank.page, 'Ready when you are', '👍1* 😂1'), 'a different emoji replaces your first: one each', (await one(maya.page, 'Ready when you are'))?.chips);
await chip(maya.page, 'Ready when you are', '😂').click();
check(await chips(maya.page, 'Ready when you are', '👍1') && await chips(hank.page, 'Ready when you are', '👍1*'), 'tapping your own chip takes it back', (await one(maya.page, 'Ready when you are'))?.chips);
await give(hank.page, 'Ready when you are', '👍');
check(await chips(hank.page, 'Ready when you are', '') && await chips(maya.page, 'Ready when you are', ''), 'and so does picking it again in the row: none left', (await one(hank.page, 'Ready when you are'))?.chips);

// Reactions never widen a message: they wrap inside it
await openChat(priya.page);
await say(priya.page, 'ok');
check(await says(maya.page, 'ok') && await says(hank.page, 'ok'), 'a short message');
const before = (await one(hank.page, 'ok')).width;
await give(hank.page, 'ok', '👍');
await give(maya.page, 'ok', '😮');
await give(priya.page, 'ok', '👀');
check(await chips(hank.page, 'ok', '👍1* 😮1 👀1') && await chips(priya.page, 'ok', '👍1 😮1 👀1*'), 'given three different emoji by three players, in the set order', (await one(hank.page, 'ok'))?.chips);
const after = (await one(hank.page, 'ok')).width;
check(Math.abs(after - before) < 1, 'is no wider for it', `${before} → ${after}`);
// (the narrowest message there is: your own, with one short word)
const rows = await bubble(priya.page, 'ok').locator('[data-testid="chat-reaction"]').evaluateAll((all) => new Set(all.map((b) => Math.round(b.getBoundingClientRect().top))).size);
check(rows === 2, 'the chips wrap inside it, two to a row at the least', String(rows));

// The button beside a message always has room, whichever side it is on
await say(hank.page, 'I will count to sixty and then come looking for both of you so pick somewhere good');
await says(maya.page, 'I will count to sixty and then come looking for both of you so pick somewhere good');
const beside = (page) => page.evaluate(() => [...document.querySelectorAll('ion-modal.show-modal [data-testid="chat-message"]')].map((li) => {
  const [b, m] = [li.getBoundingClientRect(), li.querySelector('[data-testid="chat-more"]').getBoundingClientRect()];
  return { clear: m.left >= b.right || m.right <= b.left, onScreen: m.left >= 0 && m.right <= window.innerWidth, size: Math.round(m.width) };
}));
const [theirs, own] = [await beside(maya.page), await beside(hank.page)];
check([...theirs, ...own].every((m) => m.clear && m.onScreen && m.size >= 32), 'the button sits beside every message, on the screen, even the widest', JSON.stringify([...theirs, ...own]));

// --- Replying ---
await openRow(priya.page, 'Ready when you are');
await priya.page.locator(modal('[data-testid="chat-reply"]')).click();
check(await waitFor(priya.page, () => !!document.querySelector('ion-modal.show-modal [data-testid="chat-replying"]')) && await rowOpen(priya.page, false), 'Reply puts the message above the box');
check((await text(priya.page, modal('.chat-replying-to'))) === 'Replying to Hank' && (await text(priya.page, modal('.chat-replying-text'))) === 'Ready when you are', 'saying who and what is being answered', await text(priya.page, modal('[data-testid="chat-replying"]')));
check(await waitFor(priya.page, () => !!document.activeElement?.closest('[data-testid="chat-input"]')), 'with the box ready to write in');
check(await priya.page.locator(modal('[data-testid="chat-input"] input')).getAttribute('placeholder') === 'Write your reply', 'and asking for the reply');
await priya.page.waitForTimeout(300);
await priya.page.screenshot({ path: `${SHOT}/chat-replying.png` });
await priya.page.locator(modal('[data-testid="chat-replying-cancel"]')).click();
check(await waitFor(priya.page, () => !document.querySelector('ion-modal.show-modal [data-testid="chat-replying"]')), 'it can be dropped again');
await say(priya.page, 'not a reply');
await says(priya.page, 'not a reply');
check((await one(priya.page, 'not a reply')).quote === null, 'and what is sent then answers nothing');

await openRow(priya.page, 'Ready when you are');
await priya.page.locator(modal('[data-testid="chat-reply"]')).click();
await replying(priya.page).waitFor();
await say(priya.page, 'Two minutes');
check(await says(priya.page, 'Two minutes') && await waitFor(priya.page, () => !document.querySelector('ion-modal.show-modal [data-testid="chat-replying"]')), 'a reply is sent, and the box is clear again');
check(JSON.stringify((await one(priya.page, 'Two minutes')).quote) === '["Hank","Ready when you are"]', 'it quotes the message it answers', JSON.stringify((await one(priya.page, 'Two minutes')).quote));
await says(hank.page, 'Two minutes');
check(JSON.stringify((await one(hank.page, 'Two minutes')).quote) === '["You","Ready when you are"]', 'whose sender sees their own message quoted', JSON.stringify((await one(hank.page, 'Two minutes')).quote));
check((await one(hank.page, 'Two minutes')).quoteWhole === true, 'a short quote shows whole: the message is as wide as it needs');

// Tapping the quote leads back to the message
await bubble(hank.page, 'Two minutes').locator('[data-testid="chat-quote"]').click();
check(await waitFor(hank.page, () => document.querySelector('ion-modal.show-modal .chat-message--flash .chat-text')?.innerText === 'Ready when you are'), 'tapping a quote lights up the message it quotes');
check(await rowOpen(hank.page, false), 'without opening the row');
await hank.page.waitForTimeout(250);
await hank.page.screenshot({ path: `${SHOT}/chat-reply.png` });
check(await waitFor(hank.page, () => !document.querySelector('ion-modal.show-modal .chat-message--flash')), 'for a moment');

// A reply to a picture, and a reply with a reaction on it
await hank.page.waitForTimeout(3000); // (Hank has written three in a row)
await hank.page.locator(modal('[data-testid="chat-file"]')).setInputFiles(await fakePhoto(browser));
await hank.page.waitForSelector(modal('[data-testid="chat-attachment"]'));
await hank.page.locator(modal('[data-testid="chat-send"]')).click();
check(await waitFor(maya.page, () => !!document.querySelector('ion-modal.show-modal [data-testid="chat-image"]')), 'a picture arrives');
await maya.page.locator(modal('[data-testid="chat-message"]')).filter({ has: maya.page.locator('[data-testid="chat-image"]') }).locator('[data-testid="chat-more"]').click();
await rowOpen(maya.page);
await maya.page.locator(modal('[data-testid="chat-reply"]')).click();
await replying(maya.page).waitFor();
check((await text(maya.page, modal('.chat-replying-text'))) === 'Picture', 'a picture can be answered too');
await say(maya.page, 'Nice spot');
await says(hank.page, 'Nice spot');
check(JSON.stringify((await one(hank.page, 'Nice spot')).quote) === '["You","Picture"]', 'and is quoted as a picture', JSON.stringify((await one(hank.page, 'Nice spot')).quote));
check(await hank.page.locator('ion-modal.chat-viewer.show-modal').count() === 0 && await maya.page.locator('ion-modal.chat-viewer.show-modal').count() === 0, 'none of which opened the picture');
await give(hank.page, 'Nice spot', '❤️');
check(await chips(maya.page, 'Nice spot', '❤️1'), 'a reply can be reacted to like any message');

// --- In a game: a side's reactions and replies stay with that side ---
for (const p of [hank, maya, priya]) await closeChat(p.page);
await startGame(hank.page, maya.page, priya.page);
await openChat(maya.page);
await tab(maya.page, 'side');
await say(maya.page, 'I am behind the library');
await openChat(priya.page);
await tab(priya.page, 'side');
check(await says(priya.page, 'I am behind the library'), 'a hider writes to the hiders');
await give(priya.page, 'I am behind the library', '👀');
check(await chips(maya.page, 'I am behind the library', '👀1'), 'and another hider reacts to it');
const plan = (await one(maya.page, 'I am behind the library')).id;
await hank.page.waitForTimeout(500);
check(!(await hank.page.evaluate(() => window.__reacted)).includes(plan), 'the seeker\'s phone is never told of that reaction', JSON.stringify(await hank.page.evaluate(() => window.__reacted)));
check((await maya.page.evaluate(() => window.__reacted)).includes(plan), 'while the hiders\' phones are');

// A reply being written stays in its own chat
await openRow(maya.page, 'I am behind the library');
await maya.page.locator(modal('[data-testid="chat-reply"]')).click();
await replying(maya.page).waitFor();
await tab(maya.page, 'all');
check(await replying(maya.page).count() === 0, 'switching to Everyone drops a reply to a hiders\' message');
await tab(maya.page, 'side');
check(await replying(maya.page).count() === 0, 'and it doesn\'t come back');

// The seekers' chat, and a hider who is caught: a reply to what was said
// before she joined them shows her no more than that there was something
await openChat(hank.page);
await tab(hank.page, 'side');
await say(hank.page, 'She is near the library');
await says(hank.page, 'She is near the library');
await closeChat(maya.page);
await maya.page.locator('[data-testid="found-btn"]').click();
await maya.page.waitForSelector('ion-alert.found-alert');
await maya.page.waitForTimeout(400);
await maya.page.locator('ion-alert.found-alert button:has-text("I’ve been found")').click();
check(await waitFor(maya.page, () => document.querySelector('[data-testid="game-role"]')?.innerText === 'Seeker'), 'Maya is found, and joins the seekers');
await maya.page.waitForTimeout(600);
await openRow(hank.page, 'She is near the library');
await hank.page.locator(modal('[data-testid="chat-reply"]')).click();
await replying(hank.page).waitFor();
await say(hank.page, 'Got her');
await openChat(maya.page);
await tab(maya.page, 'side');
check(await says(maya.page, 'Got her'), 'she gets what the seekers say from now on');
const blind = await one(maya.page, 'Got her');
check(JSON.stringify(blind.quote) === '[null,"In reply to an earlier message"]', 'a reply to something from before her time quotes none of it', JSON.stringify(blind.quote));
check(await bubble(maya.page, 'Got her').locator('button[data-testid="chat-quote"]').count() === 0 && !(await shown(maya.page)).some((m) => /near the library/.test(m.text)), 'and leads nowhere');
check(JSON.stringify((await one(hank.page, 'Got her')).quote) === '["You","She is near the library"]', 'while the seeker who was there sees the quote');
await maya.page.screenshot({ path: `${SHOT}/chat-reply-earlier.png` });

// --- After a reload: reactions and quotes come back with the conversation ---
await priya.page.reload();
await passGate(priya.page);
await openChat(priya.page);
check(await chips(priya.page, 'ok', '👍1 😮1 👀1*') && await chips(priya.page, 'Nice spot', '❤️1'), 'after a reload the reactions are still there, your own still marked', (await one(priya.page, 'ok'))?.chips);
check(JSON.stringify((await one(priya.page, 'Two minutes')).quote) === '["Hank","Ready when you are"]', 'and so are the quotes');
await tab(priya.page, 'side');
check(await chips(priya.page, 'I am behind the library', '👀1*'), 'in the side\'s chat as well');

await Promise.all([hank, maya, priya].map((p) => p.ctx.close()));
await browser.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
