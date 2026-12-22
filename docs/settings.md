# Settings and main screen

## Main screen

Only the essentials: menu (☰), quick panel, OBD toggle, photo, record, save. Plus the **Parking / Resume driving** and **Alerts** buttons (left side) and the mode, camera and resolution chips. Clips, microphone and the dashboard panel moved to the menu / quick panel.

## Settings menu ✅ / 🧪

- Hamburger menu with zones and pages (`MenuZone` / `MenuPage` in `SettingsScreen.tsx`). Portrait: list → page. Landscape: two columns.
- **Recordings** (the Clips tabs: Trips, Impact, Saved, Loop, Potholes, Driver score) is the first zone. Back from Clips returns to the menu.
- **Search** at the top: rows built with the `ui.tsx` components (`Row`, `ToggleRow`, `ChoiceRow`, `FieldRow`, `TextButton`) hide themselves when they do not match; empty sections disappear.
- The whole layout is configurable and saved: OBD widgets (position / style / theme), overlay choices, front camera window position (resettable).
- `settings.json` is also written to `settings.bak.json`; if the main file is broken, the copy is loaded.

## Language

English by default. On first start a language screen (English preselected); later *Settings → Display → Language*. Romanian and English. Details for developers: [build.md](build.md#translations).

## System status

*Settings → Advanced → System status*: checklist with a *Fix* button for each item: camera, microphone (only if a mode records sound), location (+ precise on iPhone), GPS on, battery optimization and Samsung "Restricted", power saving, display over other apps, notifications (Android 13+), space, SD card. Shown once after the first-start permissions (and once after an update). Red items also appear in the startup check.

## Widget and shortcuts

- Android home screen widget: Start/Stop and Save (brings the app to the front).
- Long press on the app icon (Android + iPhone): start/stop, save, parking mode.

## Developer mode

Not reachable in the public app. Only the test APK (`IronGateDrive-test.apk`, CI job `android-test`, built with `EXPO_PUBLIC_DEV_TOOLS=1`, kept 14 days as an artifact, never in a release) has the developer panel: metrics, probes, dropped frames per segment, exposure values.
