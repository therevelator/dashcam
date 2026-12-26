# Themes

*Settings → Display*. Orientation: auto (default), portrait or landscape; clips follow the screen orientation. The app starts the way the phone is held. On Android, auto follows the sensor even when the system rotation is locked; on iPhone it covers portrait and both landscapes, and the rotation lock in Control Center wins (`autoLock` in `src/lib/orientations.ts`). 🧪 iPhone rotation not confirmed on a phone.

| Theme | Description |
|---|---|
| **Frost** (default) 🧪 | Frosted glass panels, cyan accent |
| **Neon** 🧪 | Dark panels with cut corners and glowing cyan edges |
| **Crystal** 🧪 | Two dials on white frosted glass, navy text and needles, joined by a glass bridge |
| **Military** 🧪 | Olive metal plate, screws, toothed bezels |
| **Carbon** 🧪 | Carbon dashboard with a stitched hood, chrome bezels, amber and cyan (replaces Cockpit; saved settings move over) |
| **Retro** 🧪 | Wood dashboard, chrome trim, warm lettering |
| **Drive** | Dark palette (`colors` in `src/components/ui.tsx`), big numbers, cards, *Driving / Telemetry* tabs with bottom navigation, g-g circle |
| **Glass** | Translucent panels over the camera image |
| **Cluster** | Instrument-cluster look |
| **HUD** | Minimal head-up display |

**Portrait and landscape are the same theme.** Same material, colours, dials, button order, status pills and values in both; only the place on the screen changes (the bar at the top in portrait is the rail on the right in landscape). A drawing or a colour must not depend on orientation. After any theme change, compare the two side by side: the `themes` suite of *Emulator Android* takes both pictures and checks that both have the same buttons.

In Drive and Glass the status line sits on a dark pill so it stays readable against a bright sky.

Status notes (why signs are not running, *n watching Live*) are drawn by the HUD among its own pills, in every theme (`notes` in `HudProps`), so they never cover a button. The paused sign reading in Parking shows no note. Start-up warnings (space, battery) sit in the middle of the screen and close on tap.

## Frost, Neon 🧪

One layout (`src/components/hud/deck/`), two skins (`skins.ts`). Sizes come from `deckSize()`: one unit scaled by the short side of the screen, so phones, foldables and tablets share the same code. Panels never clip or ellipsize: content that does not fit is scaled down by `FitBox`.

- **Bottom panels**: g-force, GPS, compass / altitude / tilt, trip, ADAS / system. One row in landscape and on tablets, two rows on phones in portrait.
- **OBD**: while the car sends data, the last three panels become OBD values; tablets show all panels and a row of OBD values together (see [tablet.md](tablet.md)). *Settings → On the camera screen → OBD widgets*: OBD data or the usual panels, and 4 / 6 / 8 values. The INFO / OBD button swaps them in place.
- **Satellites**: used / in view, Android only (`GnssStatus`). iOS does not expose the count, so iPhone shows signal quality from the GPS accuracy.
- **Top bar**: *Collapsed* (default) or *Permanent*, right under the theme choice in Settings and in Quick access. Problems (no GPS, alerts muted, OBD codes) stay visible in both. The map button shows or hides the [small map](offroad-map.md#small-map-over-the-camera). The OBD icon is there only while the car answers and shows by itself when it connects. The button bar has no save button and no OBD screen button: both are big green tiles at the start of *Quick access* (the clip is also saved by a triple tap on the picture). It has no OBD widgets button either: showing or hiding the values is in *Quick access*, *Settings → On the camera screen* and on the OBD screen.
- **Zoom** is capped at 3x everywhere (`MAX_ZOOM`), or lower if the camera stops earlier.
- Existing installs switch to Frost once (`deckMigrated`); the older themes stay in the list.

## Crystal, Military, Carbon, Retro 🧪

One layout (`src/components/hud/dials/`), four looks. `art.ts` has no React: `plan()` computes every position from the screen size and safe areas, `dialFace()` / `dialLive()` / `dashArt()` / `railArt()` return plain SVG shapes that `SvgArt.tsx` draws.

- **Left dial**: speed, with the limit marked on the scale. Speed hidden in the menu: compass.
- **Right dial**: engine rpm and coolant while OBD sends data, otherwise g-force. G-force hidden: altitude.
- **Between the dials**: Telegram, alerts (tap = mute), GPS, microphone (tap = on / off), OBD while the car answers (tap = OBD screen), and the compass.
- **Text lines** (`info.ts`): everything the Frost panels show. Below the dials in portrait, on both sides in landscape. OBD values add lines instead of replacing them. All lines shrink together if one does not fit.
- The same switches as in the other themes hide or show each part (Quick access, Settings).
- **Buttons**: top console in portrait, right console in landscape. The same buttons in the same order in every theme, Record and Park included.

## Responsive layout 🧪 on iPhone

`src/components/hud/layout.tsx`: each theme reports its fixed blocks (`useSlot('top' | 'bottom')`), and `HudLayer` computes the free band per column. The Park button sits next to Record in horizontal bars and under it in vertical ones, drawn with the theme's own button style (`hud/ParkButton.tsx`). The left stack (Alerts, compass, limit, OBD left/top, g-force) and the right stack (OBD right, exposure, zoom) live in that band. `FitBox` scales a block down only when it does not fit. Nothing is cut off or overlaps, in any orientation. OBD widget position (top / left / right) works in every theme.

Rules for new UI:

- Every `Modal` uses `ALL_ORIENTATIONS` (`src/lib/orientations.ts`); a portrait-only modal crashes iOS when the app is locked in landscape.
- iPhone orientation comes from the native `DashcamStorage.interfaceOrientation` (scene geometry), not from the device sensor.

## Safe zones, alert slot, presets 🧪

- **Zones** (`src/components/hud/zones.ts`, `computeZones`): top strip, bottom strip, left rail (max 42 % in portrait, 24 % in landscape / square), right action rail, center. Everything starts from the safe-area insets + 8 dp. The center gets nothing persistent: only the alert slot and the traffic-sign flash (which stays above everything, on purpose).
- **Hide by priority**: a side column is not scaled below 0.8 (`MIN_SCALE`); below that the least important item disappears. Left: compass → g-force widget → OBD widgets above 2 → Alerts. Right: OBD widgets above 2 → exposure. Speed, REC and the record button never hide.
- **Alert slot** (`src/lib/hudAlerts.ts` + `hud/AlertSlot.tsx`): one alert at a time, top center, max 2 lines, tap = long text. Priorities: thermal critical 100 (sticky until cool) · engine "Stop now" 90 (sticky until it clears or you tap Hide) · impact 80 (10 s) · thermal warning 60 (8 s) · engine "You can continue" 50 (8 s) · parking / alerts / Telegram 40 (4 s) · GPS lost 20 (4 s) · info toasts 10 (2.5 s, dropped after waiting 5 s). A higher priority takes the slot at once; the interrupted alert comes back with its remaining time. On the other screens `notify()` stays a normal toast.
- **Presets** (*Settings → On the camera screen → HUD*, also in Quick access): **Drive** (speed, limit, max 2 OBD widgets, compact status = colored dots with text only when something is wrong, zoom as a pill that opens on tap and closes after 4 s, Alerts as an icon only) · **Telemetry** (g-force, coordinates, live telemetry, all widgets, full status) · **Custom**. A preset only sets the individual toggles; changing any of them by hand switches to Custom. New installs start on Telemetry, existing installs on Custom.
- **No data**: missing values show `—` (never 0). GPS: grey dot for the first 30 s, then "No fix"; losing a fix after more than 30 s with one shows a short alert.
- **Impact label**: at rest the HUD shows the auto-save threshold ("Auto-save ≥1.5 g"), not a severity. Severity (Low / Medium / High from the horizontal peak: < 2.5 g / 2.5–4 g / ≥ 4 g or ≥ 5 g total) appears only for 10 s after a real impact. Sensitivity in Settings: Low (≥2.2 g) · Normal (≥1.5 g) · High (≥1.0 g).
- Tests: `node --experimental-strip-types tools/hud/check_hud.mts` (zones on the device matrix, alert queue), also in CI.
