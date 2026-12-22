---
tags: [manhunt, feature]
---
# New design

A second look for the whole app, turned on in **Settings › Appearance › New design**. Off by default; each phone chooses for itself, and players with either design play the same game. Added 2026-12-22. The owner: "I want the UI to be as simple as possible while also having smooth and intuitive animations. The new design should use professional design concepts [and] be space efficient while also being easily usable on a mobile device".

## The idea
Every screen has the same three parts:
- **A strip along the top that only tells**: the clock, your side, how far the edge of the play area is. The line under it runs out with the time.
- **One thing in the middle**: the players, the list of hiders, the dial, the map, the result.
- **What there is to press, at the bottom**, under the thumb: Menu, the main button (with its hint inside it), Chat. These never move. A row above them holds what goes with the view: back, Compass / Map, the jammer, the settings.

There are no cards; space, size and thin lines separate things. One button at a time is filled: **orange for a seeker, green for a hider, off-white when nobody has a side**. Blue is the play area, red a warning. One typeface (IBM Plex Sans).

## What is different to play with
- **The seeker's list** gives each distance as much room as there is, nearest first. Someone goes over another only once they are 5 m nearer, and nothing moves while a finger is on the list.
- **The dial** has the distance in the middle and the hider's face on the rim, where they are. When a hider is only placed to within some distance, the lit part of the rim is where they could be. The distance turns orange when you face them. Without a compass, north is up and the way is said in words ("Head SW").
- **The hider's ring** closes from the top as the nearest seeker comes closer, and fills in when they are close.
- **Outside the play area**, a red band says how far back and which way, with an arrow that turns with the phone. Back in, it says so for 5 s before it goes, so walking along the edge doesn't make the screen jump back and forth. Only what the band pushes aside glides; the row at the bottom stays put.
- **On the hider's map**, the line under it says how near the nearest seeker is (if the host lets hiders know), or that one is within the alert distance.
- **Players** is in the menu during a game, not a button of its own.
- **Sheets** come up from the bottom and leave the clock in sight.
- **Game settings** (changed 2026-12-22, the day it went out). The owner found the parts' names too like the settings' own, and didn't want a setting's sentence running on under its control. Each part now starts with a darker band from edge to edge, its name in its side's colour (Global off-white). A setting is two columns: name and sentence on the left, only the value or the switch on the right.

## Motion
- Tapping a hider moves their distance, name and face from the list to the dial, and on to the map: the same things in new places. The old view fades out over the new one.
- 150 or 300 ms, one curve, only `transform` and `opacity` (the hider's ring aside). Nothing loops. **Reduce motion** turns it off.
- Only those three things, and a picture of the old view, are part of the browser's view transition. When the page itself was, no tap landed anywhere for 0.3 s after each change.
- The compass is followed while the list is up (`WarmCompass`), so the dial opens already pointing the right way.
- The line under the clock only glides during the head start. Over a whole game each step is a tenth of a pixel, and gliding kept the phone drawing 60 times a second for nothing.

## Sizes
- Words give way to icons, and hints step aside, by how much room there is *in letters* (container queries in `rem`), so a small phone and a large text size are the same case.
- Lying down, the picture is on the left and its buttons on the right.

Code: `src/utils/design.js` (the switch: `manhunt.design` in local storage, the class `design-new` on the page), `src/new/` (the screens, and `new.css`, which starts with the rules it follows). What both designs do is in shared hooks: `useHome`, `useTracking`, `useHiderInfo`. The sheets (chat, settings, players, invite) are the same components, restyled. Tests: `tests/new-design.test.js`, `tests/e2e/suites/new-design.mjs`, and every other browser suite with `npm run test:e2e -- --design=new` ([[Testing]]).

## Not done
- Not tried on a real phone ([[Open questions]]).
- The classic design is kept whole. If one of the two is dropped later, the other's files go with it.
