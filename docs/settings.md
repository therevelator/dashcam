# Settings and main screen

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## Main screen

The button bar has the menu (☰), *Quick access*, Record with the **P** button (*Parking* / *Resume driving*) next to it, photo and camera on / off. The top bar has the mode, camera and resolution, the small map, exposure and *Alerts*; tap it when it is collapsed.

## Quick access 🧪

What changes during a drive, without opening the menu. Everything is saved and is also in Settings.

- **Save clip** and **OBD screen** (with OBD on) are big green tiles at the start, because they are actions, not switches. *Save clip* closes the panel and is missing while the camera is off.
- Links: *Navigation*, *3D map* (neither in Parking), *Dashboard*, *All settings*.
- Switches: microphone, alerts, signs, OBD widgets, speed, g-force, coordinates, compass, zoom buttons, screen on.
- Choices: what is on screen while the camera is off, HUD preset, theme, top bar, bottom area with OBD, text-only HUD, orientation.

## Settings menu ✅ / 🧪

- Hamburger menu with zones and pages (`MenuZone` / `MenuPage` in `SettingsScreen.tsx`). Portrait: list → page. Landscape: two columns.
- One setting is in one place. *Quick access* has its own switches for what changes during a drive.

| Zone | Page | What is in it |
|---|---|---|
| Recordings | *Trips*, *Clips* | links to the [Recordings screen](recording.md#saving-clips-); back returns to the menu |
| Recording | *Recording* 🧪 | Auto-record, Auto-resume, quality (Low / Medium / High), resolution, clip length, storage limit, minimum battery; codec, 30 / 60 fps and manual bitrate, more bitrate at night folded under *Advanced*. Nothing else is needed for filming |
| | *Impact and saving* | impact sensitivity (driving, Parking), accident detection, double / triple tap, seconds after the event |
| | *Storage* 🧪 | internal memory or SD card, space for parking clips, minimum free space, gallery copy, how long data is kept |
| | *Export and privacy* | overlay for clips and photos, plate blur, sound, clip fingerprints |
| | *Recording: advanced* 🧪 | modes, automatic night mode, stabilization, photos, exposure, horizon level, *Advanced* |
| At the wheel | *Speed, limits and signs* | alerts off, speed beep, one tolerance for map and signs, map limit, sign recognition |
| | *Log and score* | trip log, trip summary, braking, acceleration, potholes, barometer, fatigue, car axis under *Advanced* |
| | *Navigation* 🧪 | link to the place and trail search, on the camera screen; not shown in Parking |
| | *Dashboard* | link to the dashboard |
| Parking | *Parking* | switching by itself after standing still, detection, alerts, quiet hours |
| Connections | *OBD-II*, *OBD screen* | adapter, errors, values on the camera screen; link to the OBD screen |
| | *Telegram* | connecting the bot, which messages go out |
| | *Live and Monitoring* | when Live runs, who can watch, what they see, someone else driving |
| App | *Screen and theme* | theme, how much shows, top bar, orientation, brightness, camera off |
| | *System* | language, phone role and setup 🧪, units, *Downloads*, heat, cameras, sensors, about |
| | *System status*, *Send log* | links |

- **How much shows on the camera screen**: *Little* (Drive HUD preset), *Everything* (Telemetry preset, compass on), *Text only*, or *My choice*, which opens one switch per value.
- **Downloads** (*System*): the Romania map, its 3D terrain, navigation, areas of other countries, the speed limit map and the sign model, each with its size and what it is for. The other pages link here.
- Settings from older versions are carried over once at start (`unifyOld` in `src/lib/settings.ts`).
- **Search** at the top: rows built with the `ui.tsx` components (`Row`, `ToggleRow`, `ChoiceRow`, `FieldRow`, `TextButton`) hide themselves when they do not match; empty sections disappear. Entries that open another screen (*Clips*, *Trips*, *Navigation*, *OBD screen*, *Dashboard*, *System status*, *Send log*) are matched by name and description and listed first. 🧪
- **Modes** are Day, Night and Parking. Modes made by hand (*+ New mode*, *Duplicate*) are gone; saved ones are dropped at the first start and an active one becomes Day, or Parking if it was a parking mode.
- **Advanced** 🧪 is a folded section at the end of a page: high-resolution codecs (Android) and HDR video in *Recording: advanced*, the diagnostic mode under signs, the car axis in *Log and score*, silent messages and Chat ID in *Telegram*, heat protection steps in *System*. Search finds what is inside (`folded` on `Section` in `ui.tsx`).
- The layout is configurable and saved: OBD values (how many, style, theme), overlay choices, front camera window position (resettable).
- `settings.json` is also written to `settings.bak.json`; if the main file is broken, the copy is loaded.

## Language

English by default. On first start a language screen (the phone's language preselected); later *Settings → System → Language*. Romanian and English. Details for developers: [build.md](build.md#translations).

## Phone role and setup 🧪

The first start asks which phone it is (`src/screens/SetupScreen.tsx`, values in `src/lib/role.ts`). The role only sets starting values; every setting stays in the menu.

| | Everyday phone | Left in the car |
|---|---|---|
| Quality, clip length | 1080p, 3 min | same |
| Storage limit | a quarter of the free space, 8–32 GB | half of it, 8–128 GB |
| Minimum battery | 20 % | 10 % |
| Gallery copy (Android) | on | off |
| Opens by itself on the charger (Android) | off | on |
| Extra steps | | where to put it, Telegram |

- *Settings → System → This phone*: change the role, *Go back to the previous settings* (the values before the last change), *Run setup again*. Existing installs skip the setup and keep their values.
- **Test recording**: ten real seconds through the normal recorder (`src/lib/probe.ts`), no trip and no alert.
- **Opens by itself on the charger** (`AutoOpen.kt`): when power arrives, or after the phone restarts plugged in. Needs *Display over other apps* and no screen lock. It only opens the app; Auto-record starts filming when the car moves. If the app was killed, the system decides when to run the job, usually soon after charging starts. Closed from recents, it stays closed for two hours. After *Force stop* Android runs nothing until the app is opened by hand.

## System status

*Settings → System status*: checklist with a *Fix* button for each item: camera, microphone (only if a mode records sound), location (+ precise), GPS on, battery optimization and Samsung "Restricted", power saving, display over other apps, notifications (Android 13+), space, Impact and Saved over half of the space, the last interruption, SD card. The setup shows what is not green; existing installs saw it once. Red items also appear in the startup check.

## Widget and shortcuts

- Android home screen widget: Start/Stop and Save (brings the app to the front).
- Long press on the app icon (Android + iPhone): start/stop, save, parking mode.

## When the camera is off 🧪

*Settings → Screen and theme → When the camera is off* (`settings.cameraOff`, `src/components/CameraOff.tsx`): **Map** (default), **Sensor dashboard** or **OBD dashboard** (while the car is connected, otherwise the map); the same choice is in *Quick access* while the camera is off, then a switch for each dashboard value. The order is set by dragging the tiles on the dashboard itself; *Original order* resets it. The OBD section appears only while OBD is on; with the car connected it lists only what the car reports. See [recording.md](recording.md#camera-off-).

## Debug log 🧪

*Settings → Send log* opens the phone's mail app with a draft to the support address and `debug-log.txt` attached (share sheet if there is no mail app). Nothing leaves the phone without that.

- `src/lib/debugLog.ts` writes one file per day in `Documents/debug`, 7 days, at most about 2 MB a day: console, uncaught errors, on-screen messages, journal events, screens, camera and recording state, settings changes (values only for switches and numbers), and once a minute the free space and temperature.
- `redact()` runs on every line: tokens, passwords, chat ids, e-mail addresses, full links and exact coordinates (2 decimals stay). New code must not log a secret and count on it.
- `src/lib/debugLogSend.ts` adds the app's own lines from the system log (`logcat` / `OSLogStore`) and, on Android 11+, why the app was closed the last times. After an abrupt close those lines are saved at the next start.
- The build number comes from `EXPO_PUBLIC_BUILD` in `build.yml` and is shown in *About*.

## Developer mode

Not reachable in the public app. Only the test APK (`IronGateDrive-test.apk`, CI job `android-test`, built with `EXPO_PUBLIC_DEV_TOOLS=1`, kept 14 days as an artifact, never in a release) has the developer panel: metrics, probes, dropped frames per segment, exposure values.
