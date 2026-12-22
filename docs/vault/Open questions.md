---
tags: [manhunt, todo]
---
# Open questions

## Check on real phones
- [ ] **Notifications arrive**: someone found while your phone is locked (iPhone Home Screen app, iOS 16.4+, and Android). Also the "Still playing in …?" reminder about 3 minutes after closing the app. See [[Notifications]].
- [ ] **Shake to undo** no longer pops up on an iPhone after typing then leaving a field ([[Shake to undo fix]]).
- [ ] **Map rotation** stays lined up with the street as you turn, on an iPhone just opened and with the phone held upright (fixed 2026-12-16, untested on phones), feels right with a real compass, and dragging and pinching on the turned map ([[Tracking map]]).
- [ ] **Steady positions**: a hider inside a building shows within a sensible distance ([[Steady hider positions]]). If not, consider the selfie rule.
- [ ] **iPhone permissions**: does the compass permission persist in the Home Screen app, and does the camera still ask each session? ([[Permissions]])

- [ ] **The new design** outdoors, one-handed: the dial's arrow and face with a real compass, the list's order as people move, how smooth the changes between views are on an older phone, and the keyboard over the fields on the first page ([[New design]]).
- [ ] **Match replay** after a real game: the slider under a thumb, how smoothly a long game plays back, and whether the tracks look like where people went ([[Match replay]]).
- [ ] **Scanning a seeker's code** outdoors: in the dark, in bright sun, and at a low screen brightness ([[Found mechanic]]).

## Small fixes on offer
- [x] The "© OpenStreetMap" credit sat on a light box (Leaflet's stylesheet overrode the app's dark one). Fixed 2026-12-22.
- [x] In "nearby" and "none" hider modes, a hider could tap *I've been found* repeatedly to probe whether a seeker is within the found range. No longer: the server answers about distance only to someone with a seeker's code ([[Found mechanic]]).

## Decisions for the owner
- [ ] Add a license to the repo ([[Decisions]]).
- [ ] Native apps for background location, if ever wanted ([[Decisions]]).
- [ ] Selfie rule for hiders who stay put ([[Steady hider positions]]).
