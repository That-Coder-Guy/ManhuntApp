---
tags: [manhunt, feature]
---
# Tracking map

**Choosing a view.** Seekers tap a hider to track them, with the **Compass** (default) or the **Map**. Each phone remembers its choice (`manhunt.trackMode`).

**Compass.**
- The needle points at the hider, and the dial turns so N stays north.
- It's eased by a damped spring (`useSmoothAngle`, shared with the map).

**Map.**
- Shows you, a dashed line to the tracked hider, the other hiders (tap to switch) and the play area.
- **The play area's edge is bright blue** (`PLAY_AREA_COLOUR` in `leafletBase.js`, `#4db8ff`, 3 px) on a dark band, on the seekers' and the hiders' maps alike. Until 2026-12-16 it was a thin grey line, which the owner found blended into the streets. Blue because nothing else on the map is: seekers and the tracking line are orange, hiders green.
- It frames both of you once, then stays put while you pan; **Fit** reframes.

**Turning with the phone (Version 80; on by default again since 2026-12-16).** Unless the Align button is off, the map rotates so the way you face is up, like the dial. Leaflet can't rotate, so:
- the map is drawn on a square as wide as the view's diagonal, rotated with CSS (`--map-rotation`) and clipped to the view;
- pins, names and Leaflet's zoom and credit controls are counter-rotated to stay upright;
- `dragFollowsRotation` (`src/utils/leafletBase.js`) turns each drag back by the map's angle, so it follows the finger;
- pinch, wheel and double-tap zoom keep the centre;
- framing keeps both markers inside the circle that's visible at any angle;
- Without a compass (on computers) the map stays north up and the Align button is hidden.

**Staying lined up with the real world (2026-12-16).** The owner, after a game: "in map view the map does not stay aligned with the real world when I rotated", asking for a toggle "if there is not one already". Found by reading the code, not seen happen on a phone, so which of these it was isn't known:
- **iPhones, after the app is opened again.** iOS gives no compass readings until a tap has asked for them, each time the app opens. The dial says *Enable compass*; the map said nothing, stayed north up, and hid its align button, as if there were no compass. Now the button is there, and pressing it asks. And for someone who has allowed the compass before, the next tap on anything asks (`useCompassHeading`).
- **The align button was off until pressed.** Now the map turns from the start. The button is square, like the crosshair above it (the owner asked for that), with a needle to north, lit while the map turns. Phones where it was turned off keep that. (The same key, `manhunt.mapTurns`: only a saved `0` is off.)
- **Android, phone held upright.** The heading was where the top of the phone points, which from about 80° is the sky: the map froze, and just past upright it flipped right round. Now the back of the phone takes over as it is raised (`headingFromEuler`), tested for every direction, tilt and screen rotation. It also goes for the compass dial. On an iPhone the phone itself works this out.
- **A compass slow to start.** With no reading in the first 3 seconds the app gave up on it for good. Now a late one counts.
- A reading the iPhone itself marks invalid (negative `webkitCompassAccuracy`) is skipped.

Not handled: compasses point to magnetic north, which in much of the US is a few degrees off the map's (up to about 15° on the coasts), and metal or a magnetic case can throw any phone's out.

**The align button's first version (2026-11-22; on by default since 2026-12-16, above).** The owner: "The align map button should align the map with the heading [of] the phone not align the map to north."
- Before, the map turned with the phone from the start, and the button under the crosshair (a needle) *kept north up*: pressing it aligned the map to north.
- Now **north is up until the button is pressed**. Pressed, the map turns to the phone's heading and follows it; the button is lit and shows a needle pointing to where north has gone. Pressed again, north is back up. Off, it shows a compass. Remembered per phone (`manhunt.mapTurns`; the old `manhunt.mapNorthUp` is no longer read).
- This reverses Version 80's default (turning from the start). It was the only way to make "the align button aligns to the heading" true: with the map already turned, the button had nothing to do but put north up.
- Centre on me (below) turns it on as well.

**Centre on me (2026-11-22).** The owner asked for "a center on me and align button" on all maps. A crosshair button between Fit and the align button, on the seeker's map and the hider's ([[Hider map]]):
- it puts you in the middle, at street zoom or closer if the map already was, and lines the map up with the way you face: it turns the align button on (and that is remembered);
- the map then **stays on you** as you walk, and the button stays lit. Zooming keeps it; dragging the map, **Fit**, or tracking another hider lets go. While it's on, Fit is highlighted as the way back to seeing everyone;
- "align" was read as *facing the way you face*, which the owner confirmed later the same day (the align button, above). Without a compass there's nothing to line up with and it only centres;
- the three buttons are one column (`.track-map-tools`) that takes no taps itself, only its buttons: the first version blocked dragging the map beside the narrow buttons, which the track-map suite caught;
- pressed **while the map is reframing** it used to do nothing for about a second. Leaflet drops a view asked for while a zoom is animating, and a slide started beside a zoom leaves the map a few pixels off. Now a centring asked for mid-zoom is kept until the zoom lands (`waitingCentreRef`), and any move that ends off you while the map is following is put right (`moveend` in `TrackMap.jsx`). The hider-map suite caught it, once the faster blur made the other hider's pin move at just that moment.
- **That last check then chased its own tail (fixed 2026-12-05).** A slide cut short by the next one also ends with `moveend`, so putting the map right started a slide that cut the last one short, which ended with `moveend`, and so on: while you walked with centre on me lit, the map crawled and stopped about 13 px short of you, for good. It was in the build deployed on 2026-11-22. The check now waits a moment and does nothing while a slide or zoom is still running; that one's own end comes back to it. The track-map suite's "and the map follows you" caught it. It had passed straight after the first fix, which is why it was missed: whether the loop starts depends on a position update landing inside a 250 ms slide.

**It keeps following (2026-12-22, both designs).** Left alone, the map is meant to keep you and the hider in view as you walk. It stopped after a few steps: a slide of its own, cut short by the next one, was taken for the player's hand, and from then on it left the view alone. Now only what a finger, wheel or key does counts as taking over (drag, pinch, double tap, the zoom buttons), not the map's own move events. The track-map suite walks 40 steps to check it.

**The ± circles stay (2026-12-22, both designs).** With a play area set, the circles hiders are somewhere inside went at the next update: they were drawn on the play area's layer, which is emptied each time it is drawn. They have their own layer now.

The play-area map in the game settings isn't changed: it already has **Centre on me** under it, and it never turns (corners are placed and dragged on it), so there is nothing to line up.

Why not the `leaflet-rotate` plugin: see [[Decisions]].

Code: `src/components/TrackMap.jsx`, `SeekerView.jsx`, `CompassArrow.jsx`, `src/hooks/useCompassHeading.js`.
