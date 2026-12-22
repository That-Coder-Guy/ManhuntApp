---
tags: [manhunt, feature]
---
# Hider position blur

Seekers see every hider as *somewhere within 25 m* of a point. The radius is the same for every hider, standing still or running, and the host sets it.

Since 2026-12-16. The owner: "Remove the dynamic hider ambiguity radius and replace it with an ambiguity radius of constant size for all hiders that can be set in host game settings." Before that (from 2026-11-21) the radius shrank as a hider sped up, to nothing faster than an 11-minute mile; see the end of this note.

## The host's setting
**Seekers → Hider position** (see [[Game settings]]): *Exact*, or a radius of 25 (default), 50, 100, 150, 200 or 300 m. The server takes 0 or 20 to 500 (`hider_blur_m`). The lobby's summary row mentions it ("Hiders ±100 m", "Exact hider positions") only when it isn't the default.

## What each side sees
- **Seekers:** the row reads `≈ 120 m` and `±25 m · 5s ago`; the compass readout the same; the map draws the area as a circle round the pin. The arrow, the distance and the dashed line go to the middle of the area.
- **Hiders:** a line at the foot of their *Seekers* card: *Seekers see you within 25 m*. There is no line when the host chose *Exact*.
- Finding, the found range and what hiders see of seekers all still use real positions. So does the out-of-bounds flag: seekers are told who is outside the play area however vague the position.
- [[Jamming]]: a jam takes the hider away altogether, vague point and all. When it ends they are shown again in the circle they were in, if they haven't left it.
- Other hiders get the same vague point as the seekers ([[Hider map]]), so a hider who is caught knows no more than the seekers did.
- **After the game** the [[Match replay]] shows everyone where each hider really was. The server gives it out only once the game has ended, never during one.

## Why it is a circle that stays put, not a fuzzy point
Enforced on the server (`seenPosition` in `server/server.js`, the *How exactly seekers see a hider* part of `server/game.js`): unless the host chose *Exact*, a seeker's phone never receives a hider's real position. The obvious way to do that, a random point near the hider that follows them, gives the position away: a point re-drawn each update can be **averaged** back to the real one.

So what seekers get is the centre of a circle that doesn't move while the hider is in it (`blurredPosition`):
- A new circle is put down **at random around the hider**, evenly by area, so the hider may be anywhere in it. (The owner, 2026-11-22: the hider should be able to be "anywhere within that radius not just within the inner square".)
- While the hider stays in the circle, its centre is all the seekers ever see, however the hider's position wobbles. Only leaving it gets another.
- Back inside a circle from earlier in the game, they get **that one again**, so hiding in the same place twice tells no more than once.
- The randomness is the system's cryptographic kind (`crypto.randomInt`). `Math.random` can be predicted by someone who has seen enough of it.
- A new circle is put down with the hider at least 13% of the radius inside its edge (`BLUR_MARGIN`), so a little wobble where it was put down doesn't carry them straight out again.

## Standing still must not give a hider away (2026-12-16)
The owner asked for rigorous testing that a stationary hider's exact location isn't revealed "in any way". It was, slowly: GPS drifts by metres on a phone that doesn't move, so a hider near their circle's edge kept leaving it, and got a new circle each time. The hider is in all of them, so averaging them closed in. Simulated over 20 minutes at 25 m, a seeker's best guess went from about 16 m off to 9 m (a street's GPS), and to 8 m indoors.

So a hider who has **settled** (30 s within 10 m) is judged by the average of their fixes there, until a fix is 20 m from it (`settledPosition`, `SETTLE`). Median error of the seeker's best guess after standing still, where one circle alone gives 15.4 m:

| GPS | 20 min, before | 20 min, now | 60 min, now |
|---|---|---|---|
| open sky | 14 m | 15 m | 16 m |
| street | 9 m | 14 m | 14 m |
| indoors | 8 m | 13 m | 11 m |

At a 100 m radius the guess is about 60 m off (52 m indoors).

- **The price:** a settled hider who shifts by less than 20 m is caught up with over a few minutes, not at once. In a simulation of hiders walking, stopping and shuffling about, the true spot was outside the circle 12% of the time (5% before), by 3 m typically and 11 m at the 95th percentile.
- **The out-of-bounds flag** goes by the settled position too, and changes only once that is 5 m over the edge (`seenOutOfBounds`): a hider wavering on the line was given away as standing on it. Their own phone still goes by their real position.
- The GPS in these figures is a model (drift plus jitter), not recordings from phones.

## What it does not hide
- **Which side of the play area's edge a hider is on.** Seekers are told who is out of bounds, so where the edge cuts through a circle they know which part to search: at worst, through its middle, the best guess goes from 15 m off to 11 m.
- **Indoors, over a long time**, very poor GPS still wanders enough for a few circles (the table).
- When a circle is first put down, the hider is in the inner 87% of its radius (`BLUR_MARGIN`).
- A host who moves a hider to the seekers' side sees them exactly, as they see any seeker.
- Walking out of a circle shows the seekers that the hider was at its edge, at that moment, and is somewhere in the new one. So a hider on the move appears to jump from one circle to the next, and a seeker can tell which way they are heading.
- At 25 m, a seeker within the found range (50 m) is close enough that the circle matters little.

## Before 2026-12-16: the radius went by speed
The owner found exact positions "too powerful when they are stationary" (2026-11-21), so the radius was "inversely related to speed": the full radius standing still, half at a stroll, a quarter at a walk, and the exact position faster than an 11-minute mile. The server worked the speed out from the positions sent. All of that is gone (`BLUR`, `hiderSpeed`, `nextBlurShare`, `recordFix`, the 5-second re-check); it is in git before this change.

## Not done, not checked
- Untested on real phones.
- Checked by `tests/blur.test.js` (the attack above, how evenly circles fall, and that they don't come from `Math.random`), three tests in `tests/server.test.js` (one reads everything a seeker's and another hider's phone is sent while a hider stands still) and `tests/e2e/suites/hider-blur.mjs`. The older suites that are about something else set the lobby to *Exact*.

Code: `server/game.js` (`blurredPosition`, `settledPosition`, `seenOutOfBounds`), `server/server.js` (`seenPosition`, `moveTo`), `PlayerRow`, `TargetReadout`, `TrackMap`, `HiderView`, the *Hider position* setting, under Seekers, of `SettingsSheet.jsx`.
