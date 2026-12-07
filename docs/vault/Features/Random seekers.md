---
tags: [manhunt, feature]
---
# Random seekers

Nobody picks a side. The host sets how many players seek, and when the game starts the server picks that many at random; everyone else hides. Added 2026-12-05: the owner asked to "remove role picking and add random seeker selection based on the number of desired seekers set by the host". Before this every player chose *Seeker* or *Hider* in the lobby (a switch under their name) and the host could change anyone's from the player menu.

## The rules
- **Setting**: *Number of seekers*, first under **Seekers** in the game settings ([[Game settings]]; until 2026-12-06 it was *Seekers*, first in the sheet). 1 by default, 1–10 (`seeker_count`, `LIMITS.seekerCountMax`). The summary row in the lobby starts with it: "1 seeker · Anywhere · No limit".
- **The pick** happens on `start-game`, on the server (`chooseSeekers` in `server/server.js`, `pickSeekers` in `server/game.js`). Every player is as likely as the next, and every group of seekers as likely as any other: the first steps of a Fisher-Yates shuffle, on `Math.random`.
- **Enough players**: a game needs its seekers and one player for them to find, so one more player than the setting (`playersNeeded`). With fewer, *Start game* is disabled and says why ("Needs at least 3 players for 2 seekers"); the server refuses too (`need_more_players`). It is refused, not quietly played with fewer seekers: the host set a number, and should be the one to change it.
- **Someone away from the app isn't picked** while enough players are connected to fill the seekers and leave one over. A lone seeker who isn't there would be no game at all. (My addition, not asked for.)
- **Before a game nobody has a side.** In the lobby `is_seeker` is false for everyone and means nothing: the player list shows no *Seeker* / *Hider* there, and `set-role` is refused (`wrong_phase`). A side sent with `update-player` is ignored; one sent alone is a `validation_error`.
- **Told at the start**: each phone shows "You were picked to seek. Find the hiders." or "You're hiding. Don't get found." as the game begins, and the screen it lands on is that side's. Not shown on coming back to a game already running.
- **Back to the lobby** clears the sides, and the next game picks afresh. It is a new draw each time: the same player can seek twice running. (Before, "Back to the lobby" restored the roles the round started with.)
- **During a game the host can still move a player** to the other side (the ••• menu: *Make a seeker* / *Make a hider*), as before. That is for putting something right, such as a hider who was caught and didn't say so; it isn't offered in the lobby.
- **Joining a game that is running**: still as a hider, as before.

## What else changed with it
- **Side chats open with the game** ([[Chat]]). There are no sides in the lobby, so the chat has no *Seekers* / *Hiders* tab there and the server refuses a side message (`wrong_side`). On going back to the lobby every player's side chat is cut off (`side_from`), those who were never caught included, so one game's talk doesn't reach the next game's other side.
- **The lobby screen** lost the role switch (`RoleSwitcher.jsx` is gone). Under *Start game* the host reads "1 seeker will be picked at random"; everyone else reads it under "Waiting for … to start the game".
- **The simulator** ([[Simulator]]) no longer gives each phone a side. Its *Seekers* number goes into the game's settings and the game picks. Every phone starts on a ring round the middle, since nobody knows yet who seeks.

## Tests
- `tests/seekers.test.js`: the setting's limits, the pick (how many, nobody twice, someone always left to hide, and that it is even over 8,000 draws), and the phone's wording.
- `tests/server.test.js`: starting with too few players, the game's own pick (one of three, two of three, every player picked in some game), nobody on a side before or after, the away player, and no side chats in the lobby.
- **Tests have to know who seeks**, so `createGameServer` takes `pickSeekers(players, count, lobbyId)`: return the players to seek, or nothing to leave it to chance. Only tests pass it. The unit tests name players with `seek(...)`; the browser tests' runner (`tests/e2e/run.mjs`) has a small control server that `join(..., { seeker: true })` and `wantSeeker` post to; the walkthrough script picks by name. A lobby with nobody named gets the real pick.

Code: `server/game.js` (`pickSeekers`, `playersNeeded`, `seeker_count`), `server/server.js` (`chooseSeekers`, `startGame`, `start-game`, `reset-game`, `set-role`), `src/utils/game.js` (`seekerCount`, `playersNeeded`, `formatSeekers`), `SettingsSheet.jsx`, `PhaseFooter` and `SettingsRow` in `GamePanels.jsx`, `LobbyPlayers.jsx`, `LobbyFound.jsx`.
