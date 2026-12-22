---
tags: [manhunt, feature, settings]
---
# Game settings

The sheet the host sets a game's rules in, opened from the **Game settings** row in the lobby. Everyone else opens the same sheet to read the rules, and can't change them. (Not the app's own Settings page, with the permissions and text size: that is `src/pages/Settings.jsx`.)

## Three parts (2026-12-06)
The owner: "Make the game settings page extremely easy to navigate and understand. Partition the settings into sections: Global, seeker, and hider."

Before, the sheet was seven small sections one after another (Seekers, Play area, Timing, Finding, Hiders see, Seekers see, Jamming), each with a grey paragraph under its card. Now it is three, each with a large name and a line saying who it is about:

| Part | "…" under its name | Settings, in order |
|---|---|---|
| **Global** | Rules for everyone | Time limit, Head start, Tag range, Limit the play area (and its map) |
| **Seekers** | Selection and tracking | Number of seekers, Hider position |
| **Hiders** | Seeker alerts and jamming | Seeker info, Alert within (only for *Nearby alert*), Hiders can jam, Jam lasts, Charge time (the last two only while jamming is on) |

- **Which part a setting is in** goes by who it is a rule for. The time limit, head start, found range and play area bind both sides, so they are Global. How many seek and how well seekers see a hider are the seekers'. What hiders are told about the seekers, and jamming, are the hiders'.
- **The play area is last in Global**, so the map it opens comes straight under its switch and nothing in the card is pushed down by it.
- Nothing about what a setting does, its values or its defaults changed, and nothing on the server. The lobby's summary row is as it was.

## Getting about
- **A bar under the title** names the three parts and stays put while the sheet scrolls. A tap goes to that part; the part being read is marked.
- **Which part is "being read"**: the line it is judged at moves from the top of the sheet to its bottom as the sheet is scrolled from one end to the other. So Global is marked at the top, Hiders at the bottom, and Seekers on the way, however short the page is. (Judged at a fixed line near the top, the last part could never be marked on a page too short to bring it up there.)
- A tap on the bar marks that part at once, and the scroll that follows doesn't change the mark; the player scrolling by hand (touch, wheel, keys) hands it back to the scroll.
- The scroll is instant with **Reduce motion** on.
- Why one page and not three tabs: there are about eleven settings. On one page a guest reads every rule in one scroll and the host can't miss a part; the bar gives the one-tap reach tabs would.

## Every setting says what it means
- Each setting is a row (its name, its value) with **a sentence under it**, inside the same card, in place of the paragraph that used to sit under the whole card.
- The sentence follows the choice where the choice changes the meaning: no time limit ("The game goes on until every hider is found, and then the seekers win.") against one ("The hiders win if anyone is still hiding when it runs out…"), no head start against one, jamming on against off, the play area on against off, and the three things hiders can know.
- A tap on the sentence works the control above it, like a tap on the row.
- Names were made to read with their part: "Number of seekers" (was "Seekers"), "See a still hider" (was "A still hider"), "Know about seekers" (was "Seeker info"). The values on offer are worded as before. On 2026-12-16 "See a still hider" became "Hider position" (*Exact*, or a radius), when the radius stopped depending on speed ([[Hider position blur]]).

## Read-only
For everyone but the host, and for the host once a game is on, a line at the top says why ("Only the host can change these" / "Settings are fixed once the game starts"). Names and values stay at **full strength** (Ionic dims a disabled control to 30%, which made the rules hard to read for the very people who can only read them); the arrows that say "this opens" are hidden, and only a switch's track is dimmed.

## Small phones, large text
A row too narrow for its name and value **wraps the name** onto a second line and keeps the value whole. Ionic does the opposite (the value is cut to "W…" first), so the name is given as the select's label element (`.setting-name`), which can wrap, and the value's parts are told not to shrink. Checked at 320 px wide with the largest text size.

## Code and tests
- `src/components/SettingsSheet.jsx`: `SECTIONS`, `Section`, `Setting` (its name, control and sentence are laid out by each design: under each other in the classic one, in two columns in the [[New design]]), and `followScroll` / `goTo` for the bar. `src/index.css`: "Game settings: three parts".
- `tests/e2e/suites/settings-sections.mjs`: the three parts and what is in each, a sentence under every setting, the bar (tap, scroll by hand, staying put), sentences that follow the choice, a tap on a sentence, the map's place, and the guest's read-only sheet. The settings each have their own suite as before ([[Testing]]).
- Each sentence has a test ID ending `-note` (`time-limit-note`, `seeker-alert-note`, …); the parts are `settings-global`, `settings-seekers`, `settings-hiders`, and the bar's buttons `settings-jump-<part>`.

See [[Random seekers]], [[Found mechanic]], [[Hider seeker info]], [[Hider position blur]] and [[Jamming]] for what each setting does.
