# Themes

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

*Settings → Screen and theme*. Orientation: auto (default), portrait or landscape; clips follow the screen orientation. The app starts the way the phone is held. On Android, auto follows the sensor even when the system rotation is locked; on iPhone it covers portrait and both landscapes, and the rotation lock in Control Center wins (`autoLock` in `src/lib/orientations.ts`). 🧪 iPhone rotation not confirmed on a phone.

| Theme | Description |
|---|---|
| **Slate** (default) 🧪 | One dark see-through panel, the two dials side by side and the compass after them in landscape, the compass between the dials in portrait |
| **Glass** 🧪 | Separate light glass cards, one capsule for the status pills, a floating button bar; battery and GPS above it |
| **Carbon** 🧪 | Carbon fibre dashboard, panels with cut corners and cyan edges, round compass, g-force radar |
| **Neon** 🧪 | Dark blue see-through display with cyan lines, amber marks and a status strip (GPS, REC, time) |
| **Retro** 🧪 | Wood, British green and gold, cream dials with a long needle, the time above the buttons |
| **Military** 🧪 | Olive metal, screws, buttons in boxes, hazard stripes around Record, MGRS position; GPS and time boxes where there is room |
| **Time Machine** 🧪 | Scratched metal with screws, LED displays with segment digits, label tapes, a hazard plate around Record, an 88 mph mark on the speed scale |
| **Classic** 🧪 | Black dashboard of a 1980s car: air vent, a cluster with three dials (rev counter, speedometer, four small gauges), warning lights, a rounded vinyl cowl, chrome trim, rocker switches, a text window |
| **Avionics** 🧪 | Cockpit of an old aircraft: olive metal with screws, metal keys, a hazard plate around Record, three analogue dials (g-force, ground speed, artificial horizon), three toggle switches, an amber display and a green head-up overlay on the picture |

All nine were drawn from the owner's pictures on 2026-12-28. Another one, Starship, was removed the same day at the owner's request; whoever had it gets Slate. Time Machine is a neutral name on purpose: the film it reminds of is a trademark, so its name must not appear in the app, the store or on the site.

**Portrait and landscape are the same theme.** Same material, colours, dials, button order and status pills in both; only the place on the screen changes (the bar at the top in portrait is the rail on the right in landscape), and portrait shows less text. A drawing or a colour must not depend on orientation. In portrait, on phones and tablets, the camera picture comes first (`brief` in `dials/index.tsx`): buttons as large as in landscape (`BAR`); short pills (elapsed time, resolution with the mode when it fits, map, `A −0.6`), dials 20% smaller, boxes of three rows (four with OBD), no titles, no lens name, no clock and battery cells. Tapping the camera pill still opens everything; landscape keeps the full text. The strip beside the camera cutout is not left empty: the pills stand there, around the cutout, and the buttons follow right below (`dials/wings.ts`). Two on each side of an iPhone island or a centred camera, all four on one side of a corner camera, one on each side of a wide iPhone notch with the other two below the bar. The cutout comes from Android (`cutouts` in the native module) or, on iPhone, from the height of the safe edge (`iphoneHole`). Without a cutout the pills are a row below the buttons. What a tap opens (camera options, exposure scale) and warnings (no GPS, engine fault) always appear below the bar. In both orientations the speed limit and the last sign stand under the zoom pill, one below the other, so any number of signs leaves the pills where they are. After any theme change, compare the two side by side: the `themes` suite of *Emulator Android* takes both pictures and checks that both have the same buttons.

The older looks (Drive, Cluster, HUD, Cockpit, Frost, Crystal and the first Glass, Neon, Carbon, Retro and Military) are gone at the owner's request. Saved settings move once in `unifyOld`: Frost and Crystal become Glass, Cockpit becomes Carbon, anything else unknown becomes Slate; Neon, Carbon, Retro and Military keep their name with the new look.

Status notes (why it says *STOPPED* although nobody stopped it 🧪: *Low battery*, *No space*, *Camera not responding*; why signs are not running, *n watching Live*) are drawn by the HUD among its own pills, in every theme (`notes` in `HudProps`), so they never cover a button. The paused sign reading in Parking shows no note. Start-up warnings (space, battery) sit in the middle of the screen and close on tap.

## One layout, eight looks 🧪

Avionics has its own layout, described [below](#avionics-).

`src/components/hud/dials/` has the layout and the drawings, `src/components/hud/deck/` the parts around them (status pills, button bar, colours in `skins.ts`). `art.ts` has no React: `plan()` computes every position from the screen size and safe areas, `dialFace()` / `dialLive()` / `roseArt()` / `dashArt()` / `bandArt()` / `railArt()` return plain SVG shapes that `SvgArt.tsx` draws; `film.ts` holds the panels of Time Machine and Classic, `segments.ts` the LED letters (14 segments, no diacritics; a text it cannot write falls back to the normal font), `deck/FilmRail.tsx` the buttons of the first two. No images, except in Avionics. Sizes come from `deckSize()`: one unit scaled by the short side of the screen, so phones, foldables and tablets share the same code. Glass is a see-through gradient, not a real blur of the camera picture.

- **Left dial**: speed, with the limit marked on the scale. Speed hidden in the menu: compass. Retro shows the speed with the needle and as a small number under it.
- **Right dial**: engine rpm and coolant while OBD sends data, otherwise g-force. G-force hidden: altitude. The dot shows the direction of the force on the axes of the car, once they are learned (Slate, Retro and Classic have a needle instead). In Carbon the dot is to scale and the red circle is the auto-save threshold; in Classic the red zone starts at it. Bars under the number in Time Machine rise with the force.
- **Compass** between the dials (after them in Slate landscape), with Telegram, alerts (tap = mute), GPS, microphone (tap = on / off) and OBD while the car answers (tap = OBD screen).
- **Arrows** between the dials in Time Machine and Classic light up in a turn, from the sideways g-force; they are not the car's turn signals. 
- **Classic cluster** is drawn after a real 1980s instrument cluster: a trapezoid case with a smoky plastic rim, dials between circle and square with the ticks on their outline, plain orange needles, coloured warning tabs on the lower edge, four different small gauges. It sits on the left under a rounded vinyl cowl, at most about half the width; the compass is in the third dial. On the rest of the dashboard (under the cluster in portrait), a chrome panel holds three working rocker switches (small map, alerts, microphone) and a window with the texts of the other themes: two columns, or one when narrow, in order of importance, as many lines as fit at a readable size (`DashText`). The glove box, drawn only, shows on wide screens. Left dial = rpm ×100 while OBD sends it, otherwise g-force; middle = speed, with the trip distance and the speed in the counter windows; right = battery, coolant, fuel and oil temperature from OBD. A value the car does not give is replaced by its phone pair, with another icon: phone battery, phone temperature (Android only), free space (full scale 64 GB), GPS signal (satellites, or accuracy on iPhone). Tapping it opens the OBD screen. Every light is a real state: GPS, microphone (tap), alerts (tap), Parking; Telegram, impact detection, OBD (tap; red = fault codes); between the dials recording and engine faults.
- **Text lines** (`info.ts`; Classic has them in a window on the dashboard): two columns, beside the dials in landscape and under them in portrait. Left: position, satellites, tilt, auto-save, impact. Right: distance and time, average and peak speed, storage, speed history. OBD values add lines. In portrait only the first ones stay: position, altitude and satellites, tilt (or g-force while the right dial shows rpm); distance and time, average and peak speed, storage. Nothing is clipped: lines that do not fit are scaled down together by `FitBox`.
- **Satellites**: used / in view, Android only (`GnssStatus`). iOS does not expose the count, so iPhone shows signal quality from the GPS accuracy. The bars in Carbon are GPS accuracy too, not mobile signal.
- **MGRS** (Military): `src/lib/mgrs.ts`, 1 m, from the GPS position.
- **OBD**: *Settings → OBD-II → On the camera screen*: OBD data or the usual panels, and 4 / 6 / 8 values.
- **Status pills**: *Collapsed* (default) or *Permanent*, right under the theme choice in Settings and in Quick access. Problems (no GPS, OBD codes) stay visible in both. The map button shows or hides the [small map](map.md#small-map-over-the-camera).
- **Buttons**: at the top in portrait, on the right in landscape. The same buttons in the same order in every theme, Record and Park included. No save button and no OBD screen button: both are big green tiles at the start of *Quick access* (the clip is also saved by a triple tap on the picture).
- **Zoom** is a pill with the current value; tapped, it opens the steps and closes after 4 s. Capped at 3x everywhere (`MAX_ZOOM`), or lower if the camera stops earlier.

## Avionics 🧪

`src/components/hud/avionics/`: `plan.ts` places everything (metal, keys, dials, glass, overlay), `core.ts` has the maths of the overlay, `art.ts` the drawings, `HeadUp.tsx` the overlay, `index.tsx` the panel. The first three have no React; `tools/hud/check_avionics.mts` checks them in Node on 16 screens (nothing overlaps, keys are at least 44 dp, signs of pitch and roll).

**The metal is cut from the owner's two pictures** (`assets/avionics/`, 1.9 MB): the sheet, screws, keys, Record with its hazard plate, switches, pill frames, the case of the dials, the needle hub and the small jet. `tools/hud/avionics_sprites.py` made them: it removes the texts, icons and needles painted in the pictures, so everything that carries information is drawn live on top (`parts.tsx` places the pieces, `deck/Plate.tsx` stretches the pill frames). `CASE` in `plan.ts` holds the proportions of the case; change it only together with the pictures. Differences from the pictures, on purpose: ground speed instead of airspeed, the g scale ends near 1.6 (or 3.2) because a car never reaches 8, and the glass is a little larger, to show more of the road.

**The panel** uses the same values and functions as the other themes. Left dial: g-force and its maximum, red from the auto-save threshold (tap = sensitivity); rpm and coolant while OBD answers; altitude when g-force is hidden. Middle: GPS speed, with the limit marked. Right: artificial horizon, from the car's tilt once its level is saved and its axis learned, otherwise the phone's, with the heading and the four small gauges of Classic. Tabs, lamps and switches are the ones of Classic. The line under the amber display says what is really wrong: no GPS or camera off.

**The overlay** (*Settings → Screen and theme → Green HUD overlay*, also in Quick access: Off, Subtle, Normal, Bright; `avionicsHud`) is conformal, like in an aircraft: its centre is the optical axis of the camera and one degree on the ladder is one degree in the picture.

| Symbol | Meaning | Source |
|---|---|---|
| Horizon line and ladder | Pitch in 5° steps; solid above the horizon, dashed below, tips pointing to it | Accelerometer + gyroscope (`attitude.ts`), 20 times a second |
| Scale above the ring, triangle | Bank angle; the triangle points to the sky | Same |
| `—\/\/—` | Where the nose of the car points | Saved level + learned forward axis; missing without them |
| Circle with wings and fin | Flight path vector: where the car is really going | Forward axis, and the slope from the barometer (or the car's pitch); only above 9 km/h |
| Left tape, *GS* | Ground speed; red from the limit up | GPS |
| Right tape, *ALT* | Altitude in metres | GPS + barometer |
| Top tape, *TRK* / *HDG* | Track while driving, heading when stopped | GPS course / magnetometer |
| *G* | Load factor: 1.0 at rest, as in an aircraft (the dial shows the deviation, like the other themes) | Accelerometer |

Missing data is shown as dashes or a flag (*NO GPS*, *NO HORIZON*), never as 0. The overlay is hidden with the camera off, and the horizon with the cabin camera. No background is drawn, only lines with a thin dark outline. Limits: the field of view is taken as 66° at 1x, so the ladder can be a little off in scale on some phones, more with stabilisation; the horizon itself does not depend on it at the centre. The compass is not used for the flight path: next to the metal of a car it is wrong by tens of degrees. Left out of the owner's picture because the app has nothing to show there: the square target box; the negative speeds.

## Responsive layout 🧪 on iPhone

Themes are laid out with flex from the safe areas; `FitBox` (`src/components/hud/layout.tsx`) scales a block down only when it does not fit. Nothing is cut off or overlaps, in any orientation. The Park button sits next to Record in horizontal bars and under it in vertical ones, drawn with the theme's own button style (`hud/ParkButton.tsx`).

Text-only mode (`TextHud` in `hud/index.tsx`) is the same whatever the theme: plain text on the left, the limit as a circle on the right, Alerts, the zoom pill and a button bar.

Rules for new UI:

- Every `Modal` uses `ALL_ORIENTATIONS` (`src/lib/orientations.ts`); a portrait-only modal crashes iOS when the app is locked in landscape.
- iPhone orientation comes from the native `DashcamStorage.interfaceOrientation` (scene geometry), not from the device sensor.

## Alert slot, presets 🧪

- **Alert slot** (`src/lib/hudAlerts.ts` + `hud/AlertSlot.tsx`): one alert at a time, top center (in text-only mode to the right of the text, `textAlertBox` in `zones.ts`), max 2 lines, tap = long text. Priorities: thermal critical 100 (sticky until cool) · engine "Stop now" 90 (sticky until it clears or you tap Hide) · impact 80 (10 s) · thermal warning 60 (8 s) · engine "You can continue" 50 (8 s) · parking / alerts / Telegram 40 (4 s) · GPS lost 20 (4 s) · info toasts 10 (2.5 s, dropped after waiting 5 s). A higher priority takes the slot at once; the interrupted alert comes back with its remaining time. On the other screens `notify()` stays a normal toast.
- **Presets** (*HUD preset* in Quick access; in *Settings → Screen and theme* they are *Little* and *Everything*): **Drive** (speed, limit) · **Telemetry** (g-force, coordinates, all widgets) · **Custom**. A preset only sets the individual toggles; changing any of them by hand switches to Custom. New installs start on Telemetry, existing installs on Custom.
- **No data**: missing values show `—` (never 0). GPS: grey dot for the first 30 s, then "No fix"; losing a fix after more than 30 s with one shows a short alert.
- **Impact label**: at rest the HUD shows the auto-save threshold ("Auto-save ≥1.5 g"), not a severity. Severity (Low / Medium / High from the horizontal peak: < 2.5 g / 2.5–4 g / ≥ 4 g or ≥ 5 g total) appears only for 10 s after a real impact. Sensitivity in Settings: Low (≥2.2 g) · Normal (≥1.5 g) · High (≥1.0 g).
- Tests: `node --experimental-strip-types tools/hud/check_hud.mts` (alert place in text-only mode on the device matrix, alert queue), also in CI.
