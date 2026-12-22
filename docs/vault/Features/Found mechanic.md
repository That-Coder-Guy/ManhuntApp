---
tags: [manhunt, feature]
---
# Found mechanic

- **Tagging takes both phones (2026-12-16).** The owner: "for a hider to be tagged they must scan a qr code on the seekers phone as confirmation."
  - The seeker taps **Tag a hider** (the button under their screen during a game), which shows their QR code.
  - The hider, within the **found range**, taps **Scan seeker’s code**. The camera opens; scanning the code tags them, and they join the seekers. The old "Were you found?" question is gone: the scan is the confirmation.
  - **The code** is 20 random characters, new for every seeker in every game (and for a hider who becomes a seeker). Only that seeker's phone is ever sent it. The server checks it (`wrong_code`, `code_required`).
  - **The range still applies**, now to the seeker whose code it is, so a picture of a code is no use from far away.
  - The seeker's code goes away by itself once somebody has scanned it, and only then: another seeker's tag leaves it up.
  - **No camera** (blocked, or a browser without one): the scanner says to ask the host, who can move a player to the seekers from the list of players. That doesn't go down as a find in the results.
  - A phone still on an older version of the app is told to reload.
  - The button took height from the seeker's compass and map, so both now size to the space left and the name and distance stay in sight, down to a 320×568 phone. On phones under 700 px tall the line under the button is left out.
- **Range**: 50 m by default. The host picks 10–300 m in the menu; the server accepts 10–500.
- **Server checks the distance itself**, using only fixes of that seeker's from the last 2 minutes, and never during the head start.
- **Everyone is told**: a message in the app, and a push to anyone not looking ([[Notifications]]).
- **Game over**: when the last hider is found, everyone sees *game over* (seekers win) until the host takes everyone back to the lobby. Only the host has that button. Back in the lobby nobody is on a side, and the next game picks its seekers afresh ([[Random seekers]]).
- **Leaving doesn't take you off the results (2026-12-06).** The owner: "leaving after the game ends does not remove your time or name from the score screen for everyone else."
  - Before, the game-over screen looked a found hider's name up in the list of players, so once they left their line read "A player who left" for everyone still there. (Their time stayed.)
  - Now each find is kept as `{ player_id, name, at }` (`game.found`). The name is the one they had when found, and `removePlayer` writes the name they leave with onto it. A phone shows the player's name now while they're in the lobby, and the kept one once they're gone; the order and times never change.
  - It is the one way out of a lobby, so it covers leaving, being removed by the host and a phone that never comes back, during the game as well as after it.
  - The results go when the host takes everyone back to the lobby, as before.
- **A replay of the game** is a tap behind the results (2026-12-17): [[Match replay]].
- **The button only gives away what the host allows**:
  - In *distance* mode it unlocks when the reported distance is in range ("A seeker is 33 m away").
  - Otherwise it's always tappable and the server decides ([[Hider seeker info]]).
- **Uses steadied positions**: the found check uses the hider's steadied position ([[Steady hider positions]]).

Code: `server/game.js` (`nearestSeeker`, settings), the `found` handler in `server/server.js`, `FoundFooter` and `TagFooter` in `src/components/GamePanels.jsx`, `src/components/Tagging.jsx` (the two sheets), `src/utils/tagCode.js` (what the QR code says). Tests: `tests/server.test.js`, `tests/tag-code.test.js`, and `tests/e2e/suites/found.mjs`, where a browser's camera stream really shows the other page's code.
