# Settings and main screen

## Main screen

The button bar has the menu (☰), *Quick access*, Record with the **P** button (*Parking* / *Resume driving*) next to it, photo and camera on / off. The top bar has the mode, camera and resolution, the small map, exposure and *Alerts*; in the Frost and Neon themes, tap it when it is collapsed.

## Quick access 🧪

What changes during a drive, without opening the menu. Everything is saved and is also in Settings.

- **Save clip** and **OBD screen** (with OBD on) are big green tiles at the start, because they are actions, not switches. *Save clip* closes the panel and is missing while the camera is off.
- Links: *Offroad mode*, *Navigation*, *Show the way back*, *3D map* (the last three not in Parking), *Dashboard*, *All settings*.
- Switches: microphone, alerts, signs, OBD widgets, speed, g-force, coordinates, compass, zoom buttons, screen on.
- Choices: what is on screen while the camera is off, HUD preset, theme, top bar, bottom area with OBD, text-only HUD, orientation.

## Settings menu ✅ / 🧪

- Hamburger menu with zones and pages (`MenuZone` / `MenuPage` in `SettingsScreen.tsx`). Portrait: list → page. Landscape: two columns.
- **Recordings** (the Clips tabs: Trips, Impact, Saved, Loop, Potholes, Driver score) is the first zone. Back from Clips returns to the menu.
- **Search** at the top: rows built with the `ui.tsx` components (`Row`, `ToggleRow`, `ChoiceRow`, `FieldRow`, `TextButton`) hide themselves when they do not match; empty sections disappear.
- **Modes** are Day, Night and Parking. Modes made by hand (*+ New mode*, *Duplicate*) are gone; saved ones are dropped at the first start and an active one becomes Day, or Parking if it was a parking mode.
- **Advanced** 🧪 is a folded section at the end of a page: high-resolution codecs (Android) and HDR video in *Video and image*, the diagnostic mode in *Traffic signs*. Search finds what is inside (`folded` on `Section` in `ui.tsx`).
- The whole layout is configurable and saved: OBD widgets (style / theme), overlay choices, front camera window position (resettable).
- `settings.json` is also written to `settings.bak.json`; if the main file is broken, the copy is loaded.

## Language

English by default. On first start a language screen (English preselected); later *Settings → Display → Language*. Romanian and English. Details for developers: [build.md](build.md#translations).

## System status

*Settings → System → System status*: checklist with a *Fix* button for each item: camera, microphone (only if a mode records sound), location (+ precise on iPhone), GPS on, battery optimization and Samsung "Restricted", power saving, display over other apps, notifications (Android 13+), space, SD card. Shown once after the first-start permissions (and once after an update). Red items also appear in the startup check.

## Widget and shortcuts

- Android home screen widget: Start/Stop and Save (brings the app to the front).
- Long press on the app icon (Android + iPhone): start/stop, save, parking mode.

## When the camera is off 🧪

*Settings → Screen and theme → When the camera is off* (`settings.cameraOff`, `src/components/CameraOff.tsx`): **Map** (default), **Sensor dashboard** or **OBD dashboard** (while the car is connected, otherwise the map); the same choice is in *Quick access* while the camera is off, then a switch for each dashboard value. The order is set by dragging the tiles on the dashboard itself; *Original order* resets it. The OBD section appears only while OBD is on; with the car connected it lists only what the car reports. See [recording.md](recording.md#camera-off-).

## Debug log 🧪

*Settings → System → Send log* opens the phone's mail app with a draft to the support address and `debug-log.txt` attached (share sheet if there is no mail app). Nothing leaves the phone without that.

- `src/lib/debugLog.ts` writes one file per day in `Documents/debug`, 7 days, at most about 2 MB a day: console, uncaught errors, on-screen messages, journal events, screens, camera and recording state, settings changes (values only for switches and numbers), and once a minute the free space and temperature.
- `redact()` runs on every line: tokens, passwords, chat ids, e-mail addresses, full links and exact coordinates (2 decimals stay). New code must not log a secret and count on it.
- `src/lib/debugLogSend.ts` adds the app's own lines from the system log (`logcat` / `OSLogStore`) and, on Android 11+, why the app was closed the last times. After an abrupt close those lines are saved at the next start.
- The build number comes from `EXPO_PUBLIC_BUILD` in `build.yml` and is shown in *About*.

## Developer mode

Not reachable in the public app. Only the test APK (`IronGateDrive-test.apk`, CI job `android-test`, built with `EXPO_PUBLIC_DEV_TOOLS=1`, kept 14 days as an artifact, never in a release) has the developer panel: metrics, probes, dropped frames per segment, exposure values.
