# Themes

*Settings → Screen and theme*. Orientation: auto (default), portrait or landscape; clips follow the screen orientation. The app starts the way the phone is held. On Android, auto follows the sensor even when the system rotation is locked; on iPhone it covers portrait and both landscapes, and the rotation lock in Control Center wins (`autoLock` in `src/lib/orientations.ts`). 🧪 iPhone rotation not confirmed on a phone.

| Theme | Description |
|---|---|
| **Frost** (default) 🧪 | Frosted glass panels, cyan accent |
| **Neon** 🧪 | Dark panels with cut corners and glowing cyan edges |
| **Crystal** 🧪 | Two dials on white frosted glass, navy text and needles, joined by a glass bridge |
| **Military** 🧪 | Olive metal plate, screws, toothed bezels |
| **Carbon** 🧪 | Carbon dashboard with a stitched hood, chrome bezels, amber and cyan (replaces Cockpit; saved settings move over) |
| **Retro** 🧪 | Wood dashboard, chrome trim, warm lettering |

**Portrait and landscape are the same theme.** Same material, colours, dials, button order, status pills and values in both; only the place on the screen changes (the bar at the top in portrait is the rail on the right in landscape). A drawing or a colour must not depend on orientation. After any theme change, compare the two side by side: the `themes` suite of *Emulator Android* takes both pictures and checks that both have the same buttons.

Drive, Glass, Cluster and HUD were removed at the owner's request, with the settings made only for them: OBD widget position, compact status, small Alerts button, the separate live g-force circle. A phone that had one of them starts on Frost.

Status notes (why signs are not running, *n watching Live*) are drawn by the HUD among its own pills, in every theme (`notes` in `HudProps`), so they never cover a button. The paused sign reading in Parking shows no note. Start-up warnings (space, battery) sit in the middle of the screen and close on tap.

## Frost, Neon 🧪

One layout (`src/components/hud/deck/`), two skins (`skins.ts`). Sizes come from `deckSize()`: one unit scaled by the short side of the screen, so phones, foldables and tablets share the same code. Panels never clip or ellipsize: content that does not fit is scaled down by `FitBox`.

- **Bottom panels**: g-force, GPS, compass / altitude / tilt, trip, ADAS / system. One row in landscape and on tablets, two rows on phones in portrait.
- **OBD**: while the car sends data, the last three panels become OBD values; tablets show all panels and a row of OBD values together (see [tablet.md](tablet.md)). *Settings → OBD-II → On the camera screen*: OBD data or the usual panels, and 4 / 6 / 8 values. The INFO / OBD button swaps them in place.
- **Satellites**: used / in view, Android only (`GnssStatus`). iOS does not expose the count, so iPhone shows signal quality from the GPS accuracy.
- **Top bar**: *Collapsed* (default) or *Permanent*, right under the theme choice in Settings and in Quick access. Problems (no GPS, alerts muted, OBD codes) stay visible in both. The map button shows or hides the [small map](offroad-map.md#small-map-over-the-camera). The OBD icon is there only while the car answers and shows by itself when it connects. The button bar has no save button and no OBD screen button: both are big green tiles at the start of *Quick access* (the clip is also saved by a triple tap on the picture). It has no OBD widgets button either: showing or hiding the values is in *Quick access*, *Settings → OBD-II* and with the pins on the OBD screen.
- **Zoom** is a pill with the current value; tapped, it opens the steps and closes after 4 s. Capped at 3x everywhere (`MAX_ZOOM`), or lower if the camera stops earlier.
- Existing installs switch to Frost once (`deckMigrated`).

## Crystal, Military, Carbon, Retro 🧪

One layout (`src/components/hud/dials/`), four looks. `art.ts` has no React: `plan()` computes every position from the screen size and safe areas, `dialFace()` / `dialLive()` / `dashArt()` / `railArt()` return plain SVG shapes that `SvgArt.tsx` draws.

- **Left dial**: speed, with the limit marked on the scale. Speed hidden in the menu: compass.
- **Right dial**: engine rpm and coolant while OBD sends data, otherwise g-force. G-force hidden: altitude.
- **Between the dials**: Telegram, alerts (tap = mute), GPS, microphone (tap = on / off), OBD while the car answers (tap = OBD screen), and the compass.
- **Text lines** (`info.ts`): everything the Frost panels show. Below the dials in portrait, on both sides in landscape. OBD values add lines instead of replacing them. All lines shrink together if one does not fit.
- The same switches as in Frost and Neon hide or show each part (Quick access, Settings).
- **Buttons**: top console in portrait, right console in landscape. The same buttons in the same order in every theme, Record and Park included.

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
