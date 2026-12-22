---
tags: [manhunt, feature, connection]
---
# Coming back

What happens to a player whose phone loses the connection, or who leaves, and how they get back in. Changed 2026-12-16. The owner: "Make it so that all players that have disconnected from a session are remembered by the server until the current round timer expires (with the exception that if all players disconnect the session is lost after 5 minutes). Players that are disconnected should be able to reconnect … and maintain the same exact player data. … there should be a rejoin option for all sessions that the user has left that are still going."

Before, anyone away for 5 minutes was deleted, and came back as a new, unnamed hider: even a seeker, or a hider who had been found.

## The rules
| When | What happens to someone who is away |
|---|---|
| **A round is on** | They stay in it, shown as Offline, however long. Back with the same token, they are the same player: name, picture, side, find, jammer, chat |
| **The round ends** (timer, everyone found, or the host) | Away 5 minutes or more: forgotten. Less: kept |
| **Between rounds** (waiting to start, or on the results) | After 5 minutes they go off the list, so the next game doesn't count on them, but are still remembered, until the next round ends |
| **Everyone is away** | The lobby is lost 5 minutes after the last of them went, round or not |

- **Leaving** (the menu's *Leave lobby*) takes them off the list at once, but they are remembered in the same way, so leaving by mistake can be undone. A leaving last hider still ends the game, as before.
- **A round that started while they were off the list**: they come into it hiding, like any late joiner, with their own name and picture.
- **The host**: if the host is away 5 minutes during a round, the role passes to someone who is there, so the game can be ended. It goes back to them when they return, unless it has been handed over on purpose since.
- **Removed by the host**: not remembered, and not offered the lobby on the home page.
- **No time limit**: they are kept until the game ends some other way. A hider who went home without leaving keeps the game from ending with "everyone was found"; the host can remove them, or end the game.
- All of this is in the server's memory: a restart (every deploy) still loses every lobby.

## On the phone
- With signal back, the phone reconnects by itself and nothing needs tapping.
- **Rejoin a game**, the last card on the home page, lists every lobby this phone has been in that is still going, newest first, with how it stands ("Game in progress"). It doesn't say whether they come back as they were or as a new player (the owner's call). It is at least the size of the two cards above it and grows with the list into whatever room the screen has left, but no further: after that the lobbies scroll inside it, with a thin bar at the side and a fade at the edge while some are out of sight (`src/components/ScrollList.jsx`). It is only there when there is one. It is checked again every 15 seconds and whenever the app comes back on screen.
- **Session expired** now only shows when the player really was forgotten (or was removed while offline). Both its **Rejoin lobby** and the home page then join as a new player.
- The phone keeps its token on leaving; it used to throw it away. A lobby the server no longer has is dropped from the phone.

## Code and tests
- `server/server.js`: `lobby.away` (remembered players, by token), `lobby.round`, `lobby.host_owed`; `setAside`, `bringBack`, `forget`, `takeOffList`, `cleanupExpired`, and the end of `endGame`. `POST /manhunt-api/sessions` answers which of a phone's lobbies are going.
- `src/hooks/useRejoinable.js`, `src/utils/session.js` (`listSessions`), `src/pages/Home.jsx`.
- `tests/server.test.js` ("Coming back"), `tests/session.test.js`, `tests/e2e/suites/rejoin.mjs`. The browser tests' control server takes `{ lobby_id, away_min }` to pretend time has passed.

See [[Notifications]] for the reminder a player who is away gets.
