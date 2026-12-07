---
tags: [manhunt, feature]
---
# Found mechanic

- A hider within the **found range** of a seeker taps **I've been found**, confirms, and joins the seekers.
- **Range**: 50 m by default. The host picks 10–300 m in the menu; the server accepts 10–500.
- **Server checks the distance itself**, using only seeker fixes from the last 2 minutes, and never during the head start.
- **Everyone is told**: a message in the app, and a push to anyone not looking ([[Notifications]]).
- **Game over**: when the last hider is found, everyone sees *game over* (seekers win) until the host takes everyone back to the lobby. Only the host has that button. Back in the lobby nobody is on a side, and the next game picks its seekers afresh ([[Random seekers]]).
- **Leaving doesn't take you off the results (2026-12-06).** The owner: "leaving after the game ends does not remove your time or name from the score screen for everyone else."
  - Before, the game-over screen looked a found hider's name up in the list of players, so once they left their line read "A player who left" for everyone still there. (Their time stayed.)
  - Now each find is kept as `{ player_id, name, at }` (`game.found`). The name is the one they had when found, and `removePlayer` writes the name they leave with onto it. A phone shows the player's name now while they're in the lobby, and the kept one once they're gone; the order and times never change.
  - It is the one way out of a lobby, so it covers leaving, being removed by the host and a phone that never comes back, during the game as well as after it.
  - The results go when the host takes everyone back to the lobby, as before.
- **The button only gives away what the host allows**:
  - In *distance* mode it unlocks when the reported distance is in range ("A seeker is 33 m away").
  - Otherwise it's always tappable and the server decides ([[Hider seeker info]]).
- **Uses steadied positions**: the found check uses the hider's steadied position ([[Steady hider positions]]).

Code: `server/game.js` (`nearestSeeker`, settings), the `found` handler in `server/server.js`, and `FoundFooter` in `src/components/GamePanels.jsx`.
