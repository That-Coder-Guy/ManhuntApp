---
tags: [manhunt, feature]
---
# Notifications

Web Push, sent by the server through Apple's, Google's, Mozilla's or Microsoft's push services. A phone's service worker (`public/sw-push.js`) shows them; tapping one opens that lobby.

## What's sent
- **Someone was found**: "Maya was found · 1 hider left · Riverside Park", or "Everyone was found".
  - It goes to everyone with notifications on, except the found player and anyone looking at the app (phones report `set-visibility`).
- **Away from the app** (closed, or a locked phone that dropped the connection) for about 3 minutes: "Still playing in Riverside Park?", once per absence. During a round it says the game is still going and their place is kept; between rounds, that they have 2 minutes before they're taken out of the lobby; and if everyone is away, that the lobby will close. See [[Coming back]].
  - It's sent once per absence, and it expires with the deadline.

## How it fits together
- **Keys**: VAPID keys from `server/.vapid-keys.json` or `VAPID_*` ([[Deployment]]).
- **Who it can be sent to**: subscriptions are only accepted for known push hosts (an SSRF guard), and ones the push service reports gone are forgotten (`server/push.js`).
- **Joining a lobby**: the phone sends its subscription (or none) with `push-subscribe`.
- **Turning them on and off**: switched on from the permission lists ([[Permissions]]). Turning them **off** drops the phone's subscription and tells the server; turning back on doesn't ask again.
- **iPhone**: needs iOS 16.4+ and the **Home Screen app**. In Safari the switch says "Only in the Home Screen app" ([[Install offer]]).

## Untested so far
Real delivery to phones; the sandbox couldn't reach the push services. A temporary test button existed in Versions 74–78. See [[Open questions]].
