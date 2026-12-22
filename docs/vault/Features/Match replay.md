---
tags: [manhunt, feature]
---
# Match replay

After a game, a page behind the results plays the whole game back on a map. Added 2026-12-17. The owner: "at the end of a session after you see the leader board another page should come after it that shows an interactive match replay with a progress/seek slider. hiders should be one color while seekers should be another".

## What players see
- **The results come first**, as before ([[Found mechanic]]). Under them is a row, **Match replay · Watch where everyone went**. Tapping it opens the replay in place of the results; **‹ Results** goes back. The host's **Back to the lobby** button stays under both.
- **The map** is north up, fitted once to everywhere anyone went and to the play area (drawn as on the [[Tracking map]]). It can be dragged and zoomed.
- **Every player is a pin** with their initials and their name under it; your own says "You".
  - **Hiders are green, seekers are orange**, the colours the two sides have everywhere else. A key at the top says so.
  - **A hider who is caught turns orange at that moment**, and a dashed ring marks where it happened.
  - A hider whose jammer was running is drawn as a dashed outline for as long as it ran ([[Jamming]]).
  - **The way each player came** is a line behind them in their side's colour. A caught hider has a green line up to the find and an orange one from it.
- **Under the map**:
  - a line saying what last happened ("Head start · the hiders are hiding", "The seekers set off", "Maya was found", "Priya jammed", then how the game ended), and how many are hiding and seeking at that moment;
  - **the slider**, with a small mark where the head start ended (grey) and at each find (orange). Dragging it, tapping it, or the arrow keys move through the game;
  - **play / pause**, the clock, and a **speed** button.
- **The clock** is the one the results use: from when the seekers set off, so a find reads the same on both. During the head start it counts down with a minus.
- **Speed**: it opens at the speed that shows the whole game in about 45 seconds (1× for a game that short, up to 160×). The button steps through 1, 2, 5, 10, 20, 40, 80 and 160×.
- **It plays by itself when opened**, unless the player asked for less motion (the app's own setting, or the phone's). Play at the end starts it over.
- Someone who joined the lobby after the game can watch it too. A player whose position was never known has no pin; if nobody's was, it says there is nothing to replay.

## What it gives away, and when
- The replay shows **everyone's real positions**: hiders' exact ones, not the area the seekers were given ([[Hider position blur]]), and where they were while jammed.
- So the server gives it out **only once the game is over** (`get-replay` answers `wrong_phase` in the lobby and during a game, for the host as well). It is not part of the lobby state: a phone asks for it when the replay is opened.
- Everyone in the lobby can have it then, whichever side they were on.
- **It is gone when the host takes everyone back to the lobby**, along with the results. The next game starts a new one. Nothing is written to disk: it lives with the lobby, in memory ([[Coming back]]).

## How it is kept
- `lobby.replay` is a map from `player_id` to a track: `{ name, sides, jams, points }`, every time in milliseconds from the start of the game.
  - `points`: `[[at, latitude, longitude]]`, to six decimal places (0.1 m).
  - `sides`: `[[at, is_seeker]]`, a new entry each time they change sides (found, or moved by the host).
  - `jams`: `[[from, until]]`.
- It starts with everyone's last known position when the game starts. Every `update-location` (and the position sent with a tag) adds a fix while the game runs. Someone who joins midway starts when their first position comes.
- **Standing still adds nothing**: a fix within 3 m of the last kept point isn't kept, only remembered as the latest one, and goes in when they move on (so the replay has them stay put until then, not drift off).
- **A track tops out at 1,500 points**; one that gets there loses every other point, so a very long game is kept whole, a little more coarsely.
- Names are the ones players have when the game ends, or left with.
- On the phone, a pin is on the straight line between the fixes either side of the moment (`positionAt`).

Code: `server/game.js` (`REPLAY`, `newTrack`, `recordFix`, `recordSide`, `trackForReplay`), `server/server.js` (`moveTo`, `replayTrack`, `replayFor`, the `get-replay` event), `src/utils/replay.js` (reading it: `positionAt`, `seekingAt`, `trailsUntil`, `replayEvents`, `replayClock`, `replaySpeed`), `src/components/Replay.jsx`, `ReplayRow` in `GamePanels.jsx`, `getReplay` in `useLobbySocket.js`. Tests: `tests/replay.test.js`, two in `tests/server.test.js`, and `tests/e2e/suites/replay.mjs`, which plays a short game with two finds and then moves through its replay.

## Not done
- Not tried on a real phone ([[Open questions]]).
- The replay can't be saved or shared, and there is none of an earlier game.
