# Handoff

Read this first, whichever AI you are. It says what the app is, where things stand and how the owner wants the work done.
Feature details live in [docs/](docs/README.md); this file does not repeat them.

**Last updated:** 2026-12-26. Covers the code up to `98523a4`: peaks over the Offroad camera say what is missing and have a button by the compass, the car chosen by make and model or typed by hand; Parking pressed just as the car stops no longer goes back to Day by itself; with the camera off, an OBD dashboard while the car is connected, the choice of screen in *Quick access*, and the camera-off state remembered after reopening; Auto exposure that no longer jumps and a picked EV that stays put, Record with the camera off (trip and values, no video), see-through way-back arrows, peaks and landmarks over the camera only in Offroad, the track drawn on the road, offline navigation with search, routes and spoken turns, the owner's car drawn on the inclinometers, *4x4 recommended* on steep roads, HTTPS on Android 7, no OBD button in the button bar, recording and the app in the background, iPhone screen rotation on *Auto*, small map over the camera while driving, 2D / 3D button and two-finger tilt on the map shown with the camera off, OBD icon only while connected, map that glides between GPS positions, 3D view close to the ground with a horizon, tilt alerts as a red pulsing screen with the sound off by default, way-back arrows over the camera picture in every driving mode, full-screen Offroad camera, 3D map with shaded terrain.

## Keep this file current

Every push to `main` includes an update of this file, in the same push:

1. Change the date and the "covers up to" commit above (the last code commit of the push).
2. Add the push to [Recent pushes](#recent-pushes), newest first, and keep the last 10.
3. Correct *Current state*, *Not tested on a phone* and *Open items*. Delete what is no longer true.

The repository is **public**. Never write keys, tokens, passwords, Live links, e-mail addresses, device identifiers, or signing or account details here.

## Working rules

- **Work on a branch.** Push to `main` only when the owner says "push". That approval covers the work ready at that moment, not later work.
- **A push to `main` builds the APK and IPA** and publishes a public `build-N` release. A newer push cancels a build still running, so check the Actions tab first. If the owner asks for a push without a build, put `[skip ci]` in the message of the last commit pushed: no build starts and a running one is left alone.
- **The owner does the phone testing.** Say when something is ready and what was not tested. Never report a feature as working on a phone unless the owner confirmed it.
- **Reply in Romanian.** Commit messages and code comments are mostly Romanian; `docs/` is in English.
- When a feature changes, update its page in `docs/`, with ✅ / 🧪 / 🚧 as explained in [docs/README.md](docs/README.md).

- **The public page follows the app:** every app change also updates the dashcam page on irongate.ie, including its settings guide. The site is not in this repository; pass on what changed and which settings were added, removed or renamed.

## What the app is

**IronGate Drive** (called DashCam until build 124): a dashcam app for Android 7+ and iPhone, with an English and Romanian interface. It records in a loop, saves clips on impact or on demand, and adds speed limits and traffic signs, trips and reports, parking alerts on Telegram, OBD-II data, a Live page in the browser and Google Drive backup. Recognition and scoring run on the phone. Proprietary license (IronGate Software LTD).

Stack: Expo SDK 58, React Native 0.88, VisionCamera 5, MapLibre (`@maplibre/maplibre-react-native`, Offroad map), TypeScript, plus a local native module in Kotlin and Swift.

## Layout

| Path | What is there |
|---|---|
| `App.tsx` | Entry: permissions, orientation, and switching screens with plain state |
| `src/screens/` | Camera, Clips, Drive, OBD, Offroad, Settings, System status, Language |
| `src/components/` | UI pieces. `hud/` = camera-screen themes; `hud/deck/` = Frost, Neon; `hud/dials/` = Crystal, Military, Carbon, Retro. `offroad/` = compass, inclinometer, value cards, map. `NavFrame.tsx` = navigation bar; `scaled.tsx` = text and icons that grow on a tablet |
| `src/hooks/` | Camera engine, loop recorder, sensors, sign recognition, Live, parking, Telegram |
| `src/lib/` | Logic: settings, secrets, trips, reports, signs, speed map, score, integrity, pitch and roll (`attitude*.ts`), Offroad (`offroad*.ts`), offline map (`map/`), phone / tablet rule (`screenLayout.ts`), `obd/` |
| `src/i18n/` | Translations. The key is the Romanian text; `en.ts` maps it to English |
| `modules/dashcam-storage/` | Native code: storage, Live server and page, tunnel, video export, plate blur, OBD |
| `tools/` | Check scripts, model training, speed map, offroad map, evidence verifier |
| `patches/` | Fixes to VisionCamera, fast-tflite, MapLibre, expo-location and expo-sensors, applied by `npm ci` |
| `.github/workflows/` | `build.yml` (app), `native-check.yml` (trial compile on branches), model training, monthly speed map and offroad map |

## Traps

- **No Expo Router and no `src/app/`**, although `AGENTS.md` describes them. Navigation is the `screen` state in `App.tsx`.
- **No `android/` or `ios/` folders at the root.** `expo prebuild` generates them; native code goes in `modules/dashcam-storage/`.
- **ESLint is not set up**, so there is no lint baseline. CI runs `npx tsc --noEmit` and the check scripts listed in `build.yml`.
- **New text goes through `t()`** and needs an entry in `src/i18n/en.ts`. The Live page puts translations inside JavaScript strings in `LivePage.kt`: an unescaped apostrophe once broke the whole English page. `node tools/live-page/check_live_page.mjs` catches this.
- **Secrets never go in `settings.json`.** Use `src/lib/secrets.ts` (Keychain / Keystore). Do not add `expo-secure-store`.
- **Every `Modal` uses `ALL_ORIENTATIONS`**, otherwise iOS crashes in locked landscape.
- **`LumaSampler.swift` and `LumaRequest.swift` talk through notifications** (`DashcamLumaWant`, `DashcamLuma`), because the two native modules do not see each other. Rename both sides together.
- **Exposure is in EV on both platforms** only because of `ExposureEv.kt` in the VisionCamera patch. When upgrading VisionCamera, check that Android still converts EV to the CameraX index.
- **After regenerating a patch, compare it with the old one.** Edit `patches/` by hand or check that every older file is still in it: an outdated `node_modules` silently drops fixes (it once lost the iPhone light measurement).
- **Two recorders at once on Android** work only through `LoopRecording.kt` in the VisionCamera patch, which plugs its own muxer into CameraX's `Recorder` (a library-internal interface). When upgrading CameraX or VisionCamera, check that it still compiles and run the `joints` step in `tools/e2e/run.py`.
- **Pushing some paths on a `claude/**` branch starts a long workflow:** `tools/speed-map/**` or `speed-map.yml`. The offroad map does the same: `tools/offroad-map/**` and `offroad-map.yml`, and its heights: `tools/offroad-relief/**` and `offroad-relief.yml`. The sign and plate models train only on demand.
- **For a trial compile on a branch** use `native-check.yml`, which only compiles both apps. `build.yml` is for `main`.
- **`expo-location` and `expo-sensors` are built from source on Android** (`expo.autolinking.android.buildFromSource` in `package.json`). Without it Expo uses its prebuilt libraries and our two patches, which keep GPS and sensors on in the background, do nothing. No error shows it.
- **Working in the background on Android rests on four things together:** the foreground service, the endless headless task `DashcamKeepAlive` in `index.ts` (without it React Native stops every timer), the `dashcam.keepAlive` property read by the two patches, and drawing turned back on in `KeepAliveService.kt`. When the camera is reconfigured with the window hidden (Parking to driving), the preview gets an off-screen surface from `HybridPreviewView.kt` in the VisionCamera patch, otherwise the camera never opens. Check all of these when upgrading React Native, Expo or VisionCamera; the `bg` emulator suite covers them. Do not use `AppState` alone to stop work: ask `backgroundRuns()` from `src/lib/background.ts`.
- **`metro.config.js` is needed:** it lets the map fonts (`.pbf`) into the app. Text on the map disappears without it.
- **A new map file gets a new version in its name:** the map engine remembers the old file's directory by address.
- **Native classes looked up by name need a keep rule** in `modules/dashcam-storage/android/consumer-rules.pro`. R8 renamed `PreviewView` in release builds and Live had no video; `build.yml` now checks the APK for it.
- **Local HTTP to 127.0.0.1 from Kotlin must use a plain socket:** release builds block HttpURLConnection and OkHttp over `http://`.
- **The old name stays in the ids on purpose:** `com.dashcam.app`, the `dashcam://` scheme, the slug, storage and keychain ids, module names. Changing them would install a second app without the owner's clips and settings. `expo prebuild` names the iOS project `IronGateDrive`, and `build.yml` uses that name.
- **Translations live in the single `en` object** of `src/i18n/en.ts`. A second object there is never read. `node scripts/check-i18n.js` must say OK after a merge.
- **MapLibre layer properties set from JSX can close the app on Android** when the type is not what the native side expects: `icon-padding` must be a list there. Run the emulator after adding one.
- **Never show a guessed value.** The owner asked for this in the whole app: what isn't measured is "—", *not measured* or missing.
- **Trip details and the trip PDF go together:** a new section on the screen (`JournalDetail` in `src/components/Journal.tsx`) also goes in `journalHtml` (`src/lib/tripReport.ts`).
- **The first letters of a clip's name decide its section** in Clips and which limit deletes it: `OffRoad_`, `PARCARE_`, otherwise road (`src/lib/storage.ts`). Do not rename these prefixes.
- **Offroad and Parking exclude each other** in `updateSettings` (`withoutOffroadParking`), not only in the buttons.
- **Pitch and roll have one source**, `src/lib/attitude.ts`. Roll is `null` when the phone lies flat.
- **File writes:** in `expo-file-system` 58 `write`, `move` and `copy` return promises. Without `await` the next line reads or shares a file that is not there yet, and TypeScript says nothing. Use `writeSync` / `moveSync` / `copySync` or `await`; `node scripts/check-file-writes.js` checks it in CI.
- **Real runs:** `.github/workflows/emulator.yml` runs the release APK on Android emulators with simulated GPS and sensors (`tools/e2e`), on pushes to `claude/**` that touch `tools/e2e`.

## Current state

- The app uses sign model v4, published on 2026-12-22 as release `signs-model-v4`. On 1,128 validation photos it found 98% of the signs (v3: 73%) and read 95% right (v3: 65%); not confirmed on the road. New models take the next number, without gaps: see [docs/build.md](docs/build.md#newer-models).
- The owner has used build 118. For newer ones see [releases](https://github.com/therevelator/dashcam/releases) and the Actions tab.

All the work that started on 2026-12-21 and is on `main`:

- **New name, IronGate Drive**, everywhere the user sees it: icon label, texts, permissions, reports, Telegram, Live page, stamp on video, file names of the APK and IPA. The Google Drive folder `DashCam` is renamed in place, so its files and links stay. New gallery copies go to an album with the new name; older copies stay in `DashCam`.
- **Themes:** Frost (default) and Neon with panels at the bottom; Crystal, Military, Carbon and Retro with two dials. Cockpit is gone and a saved Cockpit setting becomes Carbon. Satellite count (Android; GPS signal quality on iPhone), OBD values in the bottom area, top bar Permanent / Collapsed, zoom capped at 3x. See [docs/themes.md](docs/themes.md).
- **Text-only HUD:** the buttons are back (record, settings, quick access, save, photo). In build 113 it had none, so there was no way out of it.
- **Offroad mode**, off by default, always reachable from Quick access; turning it on opens its screen. The live camera is a circle inside the compass, with the camera controls and the normal recorder, so clips go to the usual place. Value cards with charts over time are beside it, next to a new inclinometer. *Settings* in its bottom bar chooses the data sources and what is shown. Track with backtrack and GPX, obstacles, rollover warning, and a choice for a phone in the mount or in a pocket stay. See [docs/offroad.md](docs/offroad.md).
- **Offroad is a separate area:** while it is on, its screen replaces the camera and the dashboard, the normal trip is paused and the track is recorded on its own. Only *Finish* or *Exit* ends it: the full summary with exports opens (contour map, profile, tilt, car data), the normal trip closes at the moment Offroad began, and nothing records until the user starts it. The offline map and the Offroad options are in one settings screen. The inclinometer zero is kept per phone position; the rollover alarm stays silent without one. Own history for 30 / 60 / 90 days, not in Trips. No signs, limits or speed beeps; obstacles are announced only there. The level screen opens on entry. Clips are named `OffRoad_…`.
- **Nothing starts by itself when the app opens;** the setting *Start recording on open* is gone. From a recorded drive, 5 minutes at 0 km/h switch to Parking (*Settings → Parking*: 3, 5, 10, 15 min or never) and 10 km/h for 3 s switch back to Day or Night, with the screen on and recording. The P button stays. Never from Offroad.
- **Parking clips** have their own section in Clips with *Delete all*. The oldest are deleted when they no longer fit in *Space for parking clips* (default 5 GB); ones kept with the bookmark stay. See [docs/parking.md](docs/parking.md).
- **Telegram at the start of a session,** when it is set up: entering Parking (also from the P button) sends the location and the Live link; the start of driving sends the Live link and location when Live is on. Unchanged on purpose, the owner asked to keep it.
- **Offroad topographic map that works without signal:** relief contours, tracks coloured by grade, fords. The Romania file (495 MB) is downloaded once in the app from release `offroad-map-ro-v1`, which `offroad-map.yml` rebuilds monthly; areas of other countries can be saved separately, and there is an online fallback. See [docs/offroad-map.md](docs/offroad-map.md).
- **Phone and tablet mode**, chosen automatically (tablet = short side of the window at least 600 dp), portrait and landscape. On a tablet the HUD and text are larger, navigation stays on screen, and trips show the list and the details side by side.
- **Pitch and roll** on the real axes of the phone, with history in trip details, the Drive screen, clip details and the PDF reports. Older trips have no history. See [docs/telemetry.md](docs/telemetry.md).
- **Traffic signs:** several signs per frame, yellow temporary signs, a filter for signs of other roads, the map limit after a turn, the limit in exported video follows the drive, "wrong way" is never shown. Each sign is announced once. A 30 limit holds for 300 m or until another limit, then the map or legal limit returns; truck stickers, side-road signs and signs turned away are filtered by following each sign between frames. Faster analysis on Android 9 and older (up to 4 threads, image conversion in native code). A limit that cannot exist on the current road (120 on a national road, 5 / 10 from a factory entrance) is ignored, as is the map limit of a service road above about 40 km/h, and only one speed limit is shown at a time. See [docs/driving.md](docs/driving.md).
- **Signs button and automatic turn-off**: a Signs tile in Quick access, and signs that slow down, then turn off with a message, when they make the phone stutter. See [docs/driving.md](docs/driving.md).
- **Exported overlay:** signs are at most 1/9 of the frame height (video and photos); Stop, Yield and keep-right / left signs leave it after 12 s. See [docs/overlay-export.md](docs/overlay-export.md).
- **Newer models:** at app start the app looks for a newer sign model and, on Android, plate model, and downloads it in the background.
- **Clips screen:** Loop lists every clip in chronological order, saved ones with a green border and impact ones with a red border; Saved and Impact show only their own. *Delete all* in all three lists; anything that touches impact clips asks twice. See [docs/recording.md](docs/recording.md).
- **What saves a clip:** triple tap, the Save button, or a real hit from the side, front or back, felt while recording or in Parking. Potholes, the phone being handled, hard braking and leaving Parking never save one. Hard braking still counts in the trip, the score and the Telegram text. Severity follows the shown value: medium from 2 g, high from 4 g. See [docs/recording.md](docs/recording.md).
- **P button and themes:** P is drawn like the other buttons of each theme, next to Record. Retro in portrait is redrawn. The separate g-force widget is hidden in themes that already show g-force, and its position setting is gone.
- **Trip recovery:** the open trip is copied to disk every 30 s; after a force close or a dead battery it is saved in Trips at the next start (`src/lib/tripRecovery.ts`). Nothing restarts by itself.
- **Trip numbers are only measured ones:** maximum speed comes from the saved route, every GPS fix is recorded with its own time, OBD appears only when the car answered, fuel consumption only from PID 5E. The exports (PDF, ZIP with clips, GPX, CSV, JSON, text) and the six score components are at the top of *Trip details*. See [docs/driving.md](docs/driving.md).
- **Trips and reports:** the trip map no longer frames an empty area and shows potholes. The trip PDF has everything *Trip details* shows, with streets under the route when there is internet. The evidence ZIP holds a full `report.pdf` and `trip_details.pdf`, the trip report cut to exactly the clip's interval. See [docs/privacy.md](docs/privacy.md).
- **Driver score:** milder deductions, potholes no longer count as harsh manoeuvres, estimated limits don't count, and lists, Telegram and details use the same formula. Weights are speed 10, braking 20, acceleration 20, turns 20, impacts 20, fatigue and night 10. Stop / Yield no longer counts, but stays listed in the trip.
- **English:** about 330 texts that stayed in Romanian are translated, including evidence file names, sign names, mode and clip reasons in trips already saved.
- **Telegram off means no warning:** with Telegram alerts switched off, the app no longer says that no token is set (at startup, when Parking starts, in Surveillance settings). The confirmation shown when Surveillance is turned on still mentions it.
- **App icon:** a dashcam over a night road.
- **Auto exposure** runs while driving until the user picks a value on the slider; a picked value stays exactly there until *Back to Auto* or a long press on the ☀ pill. In build 144 Auto jumped between −2 and +2 EV on a real phone: it assumed how fast the camera follows, and by day it took a white sky for headlights. It now makes small, slower corrections in a narrower range, and headlights count only at night with a dark sky. Each change is logged (*Send the log*, tag `expunere`). Details in [docs/recording.md](docs/recording.md).
- **Secrets** moved from `settings.json` to Keychain / Keystore.
- **Serveo link and old Android:** without an account Serveo closes the tunnel after 10 minutes; the app now reconnects at once with the same name, so the link stays valid. On Android 9 and older, sign analysis and Live frames leave more processor time for the recording. Without internet, Telegram errors no longer show on the screen. See [docs/live.md](docs/live.md).
- **Camera off button** on the camera screen, in every mode and theme and in Offroad. Nothing but the user turns the camera back on. See [docs/recording.md](docs/recording.md).
- **Record with the camera off** records the trip and all its values without video, in Day and Night, also in the background; turning the camera off or on while driving no longer splits the trip. The app remembers that the camera was turned off when it is reopened. See [docs/recording.md](docs/recording.md).
- **With the camera off** the screen shows the Offroad map, a sensor dashboard or an OBD dashboard (only while the car is connected, otherwise the map), in Day, Night, Parking and Offroad. The choice is in *Quick access* and *Settings → Screen and theme*, the dashboard values in Settings; OBD values only with OBD on. See [docs/recording.md](docs/recording.md).
- **Debug log:** the last 7 days, kept on the phone; *Settings → System → Send log* opens a mail draft with it. Every new feature should log its main steps with `debugLog()`. See [docs/settings.md](docs/settings.md#debug-log-).
- **Screen brightness:** the app no longer lowers it while driving, day or night. Only a hot phone still dims it; Parking goes dark as before.
- **Live page:** the English page starts again; the video, missing in Android release builds, is fixed, and changing camera or resolution no longer restarts the stream. The same fix restores the sky exposure measurement. The video now adapts to a weak network and resumes by itself after an interruption.
- **Live link:** only through the free tunnel (serveo first, then the backup services); the address changes on reconnect and the new one is sent on Telegram. The Cloudflare relay is gone from the app, its settings, the native code and CI, at the owner's request (too hard for an ordinary user): do not bring it back. The app deletes the old Cloudflare token from the phone at start. See [docs/live.md](docs/live.md).
- **GoPro Hero 6 as a second (rear) camera**, off until paired in *Settings → GoPro*: starts and stops with the phone over Bluetooth, marks impacts, brakes and saves, live image over the camera Wi-Fi, on the camera screen and on the Live page (Android). It records on its own card; impact and manually saved videos are copied to the phone after the drive. See [docs/gopro.md](docs/gopro.md).
- **Live is private on a new install:** Live, the public link and the Parking link are off, and turning one on asks who can watch. Existing installs keep their settings. See [docs/privacy.md](docs/privacy.md).
- **Clips overlap by 1 s on Android too**, so no frame is lost between them. See [docs/recording.md](docs/recording.md).
- **Plate blur on the GPU**, also on Telegram clips and on Live (Android 10+), on by default. The clips on the phone are never blurred. See [docs/overlay-export.md](docs/overlay-export.md).
- **Signed evidence:** the hash chain and the evidence pack are signed with a key from the phone's security chip. Exports without sound; the VIN is hidden in journals, exports and the debug log. See [docs/privacy.md](docs/privacy.md).
- **Dashboard tiles** move by touch and hold. See [docs/recording.md](docs/recording.md).
- **Way back with one big see-through blue 3D arrow that hovers over its shadow** (ahead, left, right, turn around) over the camera picture in Day, Night and Offroad, and in the compass. Straight on it is the wide blue steps along the road. The owner wants one kind at a time and none on the map line. Outside Offroad it starts from *Quick access → Show the way back* and follows the recorded trip. It follows the recorded trip only; for routes to a place see *Offline navigation*. See [docs/offroad.md](docs/offroad.md#backtrack).
- **Full-screen camera in Offroad**, from the corner of the compass, with the arrows, a small map and the compass tape.
- **4x4 recommended** in Offroad: when the measured road slope passes what one driven axle can climb on that surface (13–26%, from the downloaded map; 20% without it). See [docs/offroad.md](docs/offroad.md#4x4-recommended-).
- **HTTPS on Android 7:** the app brings the root certificates that old Android lacks (Let's Encrypt among them), so maps, sign models and the Live link work there again. New server in the app: add it to `tools/tls/check.sh`. See [docs/build.md](docs/build.md#android-7-check).
- **Tilt alerts**: a see-through red pulsing screen (on by default) and a loud sound (off by default, button under the gauges), both only with the phone in the mount, from an angle chosen in the Offroad settings. They no longer fire when the phone was moved in its mount: a saved zero is used only within 12°, sudden moves drop it. See [docs/offroad.md](docs/offroad.md#inclinometer-and-rollover-warning). Passed on the Android 14 emulator, not tried on a phone.
- **3D map**, on by default with a 2D / 3D button, also from Quick access in Day and Night. Seen from close to the ground, with a horizon and sky; shaded, but the map engine has no real terrain. Tilt above 60° and lighter tile loading need our MapLibre patch (`patches/@maplibre+…`): after a library upgrade check that `SteepCamera.java` still works (`tools/e2e` fails if not); it also carries the two-finger tilt past 60°. Tilt, zoom and north up are kept in `offroad.mapView`, the small map in `miniMap`. Between GPS positions the map glides at the car's speed (`src/lib/map/glide.ts`). The shading works without signal with a second download, `romania-relief.pmtiles` (150 MB, same release as the map, made once by `offroad-relief.yml`); without it the phone asks Amazon (`s3.amazonaws.com`) for heights. See [docs/offroad-map.md](docs/offroad-map.md#3d).
- **Recording and the app in the background:** Android keeps filming with another app open or the screen off (foreground service, permanent notification with *Stop*); iPhone keeps GPS, speed, sensors, trip, OBD and GoPro, but not the camera, which iOS never allows. Starts and ends with the recording; no new setting. See [docs/recording.md](docs/recording.md#background-).
- **Offline navigation** 🧪 for Romania, by car and on foot, in Day, Night and Offroad: search (peaks, lakes, streets), marked trails, a recommendation before the start, spoken turns, a new route when the car leaves the old one, names of places over the camera picture in Offroad. Routes are computed on the phone by Valhalla (`modules/offline-nav/`) from a separate 180 MB download, release `nav-ro-v1`. See [docs/navigation.md](docs/navigation.md).
- **Peaks and landmarks over the camera** show only in Offroad, on the full-screen camera; the mountain button there or the Offroad settings turn them off (`nav.sights`), and a mountain button next to the compass opens them. They need the navigation download (180 MB), not only the Romania map; the camera now says what is missing instead of showing nothing.
- **Track drawn on the road** 🧪: on the Offroad map the track, the way back and the car are drawn on the road when it is within 12 m; saved data stays as measured. See [docs/offroad-map.md](docs/offroad-map.md#the-track-on-the-road-).
- **Your car** in Offroad: make, then model (183 models, 8 general shapes) or a model typed by hand, colour and drive, drawn on both inclinometers. The drive also sets the *4x4 recommended* limit. See [docs/offroad.md](docs/offroad.md#your-car-).
- **CI:** check scripts for GoPro, pitch and roll, Offroad, secrets, the Live page and the public Live links; a check for `PreviewView` in the APK.

## Not tested on a phone

From the latest pushes:

- **Peaks messages and buttons, car by make and model (build 148):** passed on the Android 14 emulator (run 59, new suite `sights`): the missing-file message, the 180 MB download from the mountain button, peak names over the camera in both orientations, a car picked by make and model, and one typed by hand. Not on a phone. In landscape the labels can stack up and hide each other's points. To check on a phone: whether the names sit over the real peaks.
- **Build 148 as a whole:** released with APK and IPA. Emulator runs 59 and 60 (same app code; 60 has a corrected test script): `sights`, `offroad`, `themes`, `route`, `way`, `slope`, `mini`, `flow`, `expo` and `tls` found no fault in run 60. The tilt alert, which failed in `offroad` in run 59, passed on Android 14 and 9: the script had pressed the *Pune la zero* button behind the level dialog. Still failing, as in run 58: the double tap in `drive`, the new route in `nav`, the Parking settings page in `settings` and `old`. `camoff` passed in 59 but in 60 did not show the OBD dashboard and then stopped with an error; cause not looked into. `bg` once did not find the Record button. The crash reported by `old` is Android's own `cmd` tool, not the app.
- **Double tap on the camera picture (takes a photo), to check on a phone:** the `drive` suite on the Android 14 emulator found no photo after a double tap in its last four runs (54, 55, 57 and 58); it passed in run 53. Not known yet whether the app or the slow emulator is at fault. The photo button itself works there. The owner was asked to try it on a phone; if it fails there too, fix it.
- **Parking pressed just as the car stops (build 147):** passed on the Android 14 emulator (run 58, suites `route` and `bg`), not on a phone. To check: press P while braking to a stop.
- **Build 147 as a whole:** released with APK and IPA. In run 58 `flow`, `themes`, `expo`, `mini`, `offroad`, `slope`, `way`, `route`, `bg` and `tls` found no fault; `camoff` failed from a screen rotation on, as in some older runs (it passed in run 57 on the same camera-off code), and `nav` missed the next turn and the new route, both seen before.
- **Build 146 as a whole:** pushed on the owner's word before the emulator suites had finished; only the type check, the check scripts and the emulator suites that were already done covered it. The rest ran after the push (run 57): the OBD dashboard, the choice in *Quick access* and the remembered camera state passed. `route` failed once, where Parking pressed just as the car stopped went back to Day (fixed in 147, see [docs/parking.md](docs/parking.md)). As in older runs, `drive` failed the double tap, and on Android 9 `old` failed the Parking settings page and the tilt alert; not looked into.
- **Build 145 as a whole:** the merged code passed the type check and all check scripts; on the Android 14 emulator (run 55, after the merge) the suites `route`, `way`, `slope`, `offroad`, `flow`, `expo`, `themes`, `mini` and `bg` found no app fault. `camoff` froze the emulator while turning the screen, as before. In `nav` the next turn showed up later than the script waits, and double tap in `drive` failed, as it does in some earlier runs.
- **OBD dashboard with the camera off:** Android 14 emulator with a simulated car (test build only), never with a real adapter. To check: connect, disconnect, ignition off.
- **Record with the camera off:** Android 14 emulator only (`route` suite, with the camera still off after reopening the app). To check: a real drive with the phone in a vent mount, and on iPhone with another app open.
- **Build 144 as a whole:** the merged code passed the type check and all check scripts, and on the Android 14 emulator the suites `flow`, `themes`, `drive`, `bg`, `offroad`, `way`, `mini`, `slope` and `expo`, plus `tls` on Android 9 with the certificates of Android 7.0. The `camoff` suite, and once `mini`, freezes the whole emulator while turning the screen; it did so on older code too and passes when run again. Once, the trip summary in `drive` showed a top speed of 159 km/h at a simulated 135 (four other runs were right): look at top speeds after a real drive.
- **Track on the road, the see-through arrow, the landmark buttons:** check scripts, browser pictures and the Android 14 emulator only. With the GPS moved 4 m aside, the track stayed in the middle of the road. To check on a phone: whether the line stays on the right road where two run side by side.
- **Offline navigation and the car drawing:** on build 144, search, routes, start, next turn, marked trails, places over the camera and the car pass on the Android 14 emulator (`nav` suite). A new route after leaving the road is not confirmed: in the test the car drives cross-country and the script does not recognise the answer. On iPhone compiled only. The voice was never heard, and names over the camera assume a 66° lens.
- **HTTPS on Android 7:** the servers were checked against the certificate list of Android 7.0, not on an Android 7 phone. To check: the map download on the Galaxy S6 Edge+.
- **4x4 recommended:** simulated drives and emulator only. To check on a real hill: whether the shown slope matches a road sign, and that it stays quiet on ordinary roads.
- **Button bar without the OBD button:** browser pictures of all ten themes in both orientations only.
- **The merge of build 141:** the three parts passed their own checks on separate branches; together they passed the type check and the check scripts before the push (`check_speed_map.mts` does not start, as before this batch: it imports a folder).
- **iPhone screen rotation on *Auto*:** the cause was found in the library code (iPhones without a Home button refuse the lock that includes upside-down portrait); type check, generated iPhone configuration and trial compile only. To check: rotation both ways, and starting in portrait and in landscape. With the rotation lock on in Control Center, iPhone does not rotate the app.
- **Background:** see the `bg` emulator suite for Android; never tried on a phone or an iPhone. To check: an hour of driving with navigation in front, screen off, a phone call during recording, battery use and heat, phones that kill background apps (Oppo, Samsung), and on iPhone the trip continuing after 10 minutes with another app open.

- **Clip overlap, tiles moved by touch and hold, Live off on a new install:** Android emulator only.
- **Signed evidence, GPU plate blur (export, Telegram, Live), export without sound, hidden VIN:** compiled for both platforms and covered by check scripts where there is one; the key in the security chip, the blur speed and the sound removal were never run on a phone.

- **Map and dashboard with the camera off, photo while the camera is turned off, debug log and Send log:** Android emulator only (Android 14: all ten themes with the map, dashboard in Day and Offroad, no internet, mail app opened; the draft itself was not seen, because Gmail had no account there). Not on an iPhone.

- **Small map over the camera, 2D / 3D with the camera off, two-finger tilt, remembered map view:** Android 14 emulator (`mini` suite: all ten themes in both orientations, tilt 64° → 35° → 80° with two simulated fingers, kept after a restart). To check on a phone: how the gesture feels, and heat with the small map on while recording. The gesture uses the library's own code on iPhone and was never run there.
- **Gliding map and the low 3D view with a horizon:** the view was seen on the Android 14 emulator; the smooth movement is proven only by simulation (`check_map.mts`), because the emulator without a graphics card draws the map too rarely (flat map: about 2–3 frames a second, evenly spaced, no stop between positions; 3D: a frame every 1–3 s). On iPhone only compiled. To check: smoothness while driving, heat and speed on an old phone.
- **Blue way-back arrows in every driving mode, full-screen Offroad camera, 3D map and its terrain file:** type check, check scripts and browser pictures; passed on the Android 14 emulator (`way` suite). Not checked on Android 7: its emulator freezes at boot on GitHub. Arrow direction with a real compass, and speed on an old phone, were never tried.
- **Themes identical in portrait and landscape, full-screen Offroad map** (compass tape and way back at the bottom): type check, browser pictures and the Android emulator only.
- **The whole merge of 2026-12-24:** ran on an Android 14 emulator: all settings pages, all themes, recording, clips, Parking, Offroad and Live, without a crash. Not on an iPhone.
- **Offroad map on Android, silent rollover alarm in portrait, nothing recorded after Finish, offline map download:** fixed from the owner's phone test, not tried again on a phone.
- **Clip saving rules, impact severity, P button, Retro in portrait:** simulated shocks and browser pictures only. To check: leaving Parking, a big pothole and the phone in the hand must not save a clip; a real hit must.
- **Trip recovery, photo with signs on, files written before use:** on an Android 14 emulator, recording, loop clips, saving, coming back after a forced close, Parking and Offroad ran without a crash. Live service on Android 15 was not run. On Android 9 the app was closed by the system during the first start when Live restarted too quickly (`LiveForegroundService`); fixed.
- **On an Android 9 emulator** the whole app opens and runs without a crash, but its video encoder gives no picture, so recording there was not checked, and the map in the Offroad summary stayed blank (`std::bad_alloc` in the map renderer). Look at both on a real Android 9 phone. Since build 137 the full-screen map also turns black there in landscape, with the same `std::bad_alloc` from the map renderer (never on Android 14); whether a real Android 9 phone does it is unknown, to check on the Note 8. The three tilt-alert failures of the `old` suite come from the script: it taps the *Pune la zero* button behind the dialog.
- **GPS on the first install without a restart, Offroad button row in portrait, Back closing Quick access, startup warning hiding after 20 s, stopping a recording that receives no picture after 15 s (Android), button names for screen readers in Drive, Glass, Cluster and HUD:** emulator only.

- **Maximum speed, driver score, exports at the top of *Trip details*, trip ZIP, no OBD without the car:** type check, `tools/trip/check_trip.mts` (simulated drives through the real trip code) and browser pictures. The cause of the wrong maximum (130 driven, 60 reported) is deduced from the code. To check on the road: maximum speed against the dashboard, the score of a normal trip, and every export button.

- **Separate Offroad, automatic Parking and return to driving:** type check, check scripts and browser pictures of the Offroad screens. Pausing and resuming the trip, starting and stopping the recording around Offroad, the 5-minute switch and the wake-up when the car moves were never run on a phone.
- **The P button, parking clip clean-up, Offroad summary and sections in Clips:** type check, check scripts, a JavaScript bundle, and browser pictures with made-up data (P button in all ten themes, Offroad summary, PDF). The map inside the summary, the contour image in the PDF, cutting the clip when a mode changes and automatic deletion were never run on a phone.
- **Signs button in Quick access and the automatic turn-off:** type check and a check script with simulated load. The thresholds (a quarter of the time stuck, or under about 22 fps on Android 9 and older) were never tried on a phone.
- **Serveo link after 10 minutes and smoother recording on old Android:** the reconnection was tried only against a test server on a computer, not with Serveo or on a phone. That sign analysis caused the stutter on Android 9 is a guess from the code.
- **Camera off, screen brightness:** type check and a trial compile only.
- **Auto exposure:** checked on simulated drives with fast and slow cameras and on an Android emulator, whose image does not react to exposure. To look at on the road, on both phones: does it stay calm, sky by day, oncoming high beams at night, tunnel, city at night. A picked value must not move. The iPhone measurement (`LumaSampler.swift`) was run only on frames made on a Mac.
- **Telegram warning hidden when alerts are off, and the "Terrain" title on the English Offroad screen:** type check and translation check only.
- **New Offroad screen, camera inside the compass and the offline map:** type check, check scripts and drawings in desktop Chromium, with the real Romania file. The camera circle, the map engine, the 495 MB download and use without signal were never tried on a phone or iPad.
- **Phone and tablet mode:** screenshots in a desktop browser at iPad, Android tablet and phone sizes only. On an iPad the Drive, Glass, Cluster and HUD themes are enlarged as a whole and text may look slightly soft.
- **`trip_details.pdf` and the fuller trip PDF:** checked in desktop Chromium with synthetic data. Never made on a phone, and the real street map in the PDF was not seen.
- **New name:** type check, translation check and `expo prebuild` for both platforms only. Renaming the Google Drive folder was never run on a real account.
- **English texts, new score weights, app icon, map limit of service roads:** checks and type check only.
- **Live without Cloudflare:** type check and check scripts. Deleting the old token and the link through the tunnel were not tried on a phone.
- **Implausible limits and smaller overlay signs:** type-checked; the limit rules were tried on a few cases on a desktop. The Kotlin and Swift drawing code was compiled only by CI. The limit is stored in the clip, so a wrong one in an older clip stays there.
- **Stable Live video and the tunnel fallback:** checked on a desktop with simulated networks. On build 118 the owner saw video only some of the time.
- **Clips list, Delete all, impact without potholes:** type-checked; simulated shocks pass the check script.
- **30 limit for 300 m and the filter for truck stickers and side roads:** type check and simulated signs and trucks only, no real footage. If real signs are now missed, look first at the limits in `src/lib/signTrack.ts`.
- **Signs announced once, the 30 limit ending after 50 m, the search for newer models, faster analysis on Android 9:** type-checked only. The last one changes C++ in `patches/react-native-fast-tflite+3.0.1.patch`.
- **GoPro:** never tried with a real camera. To check first: *Settings → GoPro → Test*, the live image while recording, and copying and deleting over Wi-Fi.
- **Dial themes Crystal, Military, Carbon, Retro:** type-checked, never run on a device or simulator.
- **Text-only HUD buttons.**
- **Offroad mode**, and **pitch and roll** with their history. The calculations pass the check scripts; the screens were not run on a phone.
- **Themes Frost (default) and Neon**, the Permanent / Collapsed top bar and the 3x zoom limit. Existing installs switch to Frost once.
- **Traffic signs:** several signs per frame, yellow temporary signs, the filter for signs of other roads, returning to the map limit after a turn.
- **Secrets:** moving existing values out of `settings.json` on the first start after the update.
- **Trip map, potholes on the map, and `raport.pdf` in the evidence ZIP.** Checked in desktop Chromium with synthetic data. No video frames in the PDF on iPhone.

Older features still unconfirmed include OBD-II with a real adapter, plate blur, thermal protection, Supervision and Drive backup. The 🧪 marks in `docs/` are the full list.

## Open items

- **Phone test** of everything above, by the owner.
- **Temporary branch `signs-data`:** training of model v4 is over, so the owner can delete it. Never merge it.
- **Single time base and sensor hub:** branch `claude/project-thread-livk3g`, not merged. Do not take its secrets or settings changes; `main` already has a newer version.
- **[PR #6](https://github.com/therevelator/dashcam/pull/6)** (technical specs) is open and was in conflict with `main`.
- **IronGate Moto:** a second app for motorcyclists from the same code, only with Offroad, on branch `claude/project-thread-ta2gfv`; not in build 145 and never tried on a phone. It was made before build 143, so it has to be merged with the navigation and car changes in Offroad first (`Inclinometer.tsx`, `OffroadSettings.tsx`, `OffroadScreen.tsx`).
- **Clean-up:** `.gradle/` cache files under `modules/dashcam-storage/android/` were committed by mistake, and many old `claude/project-thread-*` branches remain. Ask before deleting.
- **Known leftover:** `telegram-queue.json` can briefly hold a Live link in unsent messages.

Do not start these unless the owner asks:

- **Android 7: 2K and 4K clips play badly** (to-do, reported by the owner on 2026-12-25): on the Android 7 phone, playing a 2K or 4K clip, whatever the resolution, stutters, looks interlaced and the picture jumps quickly left and right. Cause not known yet; first find out whether the file or only the playback is bad, by playing the same clip on another device.
- Departure and accident alerts: cancelled by the owner.
- The 100 ms accelerometer in `useLive`, gaps in plate blur, and signs that are only a few pixels wide at 40 m: left as they are for now.

## Recent pushes

| Date | Up to commit | Build | What changed |
|---|---|---|---|
| 2026-12-26 | `98523a4` | 148 | Peaks over the Offroad camera: the owner could not turn them on because the navigation download was missing and nothing said so; now a message gives the reason, and a mountain button by the compass opens them or the download. Labels stay when the phone is lifted towards the peaks. The car is chosen by make, then model (183 models), or typed by hand with the closest shape |
| 2026-12-26 | `857f81a` | 147 | Parking pressed just as the car stops stays in Parking; until the car is seen standing, going back to driving takes 10 s of movement instead of 3 |
| 2026-12-26 | `c1b9a76` | 146 | With the camera off, the screen can also show an OBD dashboard (only while the car is connected, otherwise the map); map, sensors or OBD chosen in *Quick access* or Settings; the app remembers that the camera was turned off |
| 2026-12-26 | `bb7a65d` | 145 | Auto exposure calmer, in a narrower range, and a value picked on the slider stays until *Back to Auto*; Record with the camera off keeps the trip and its values without video; way-back arrows see-through, one kind at a time, none on the map line; peaks and landmarks over the camera only in Offroad, with a button to hide them; on the Offroad map the track, the way back and the car are drawn on the road |
| 2026-12-26 | `7fba86c` | 144 | Offline navigation for Romania (search, routes by car and on foot, spoken turns, marked trails, places over the camera); the owner's car on the inclinometers; *4x4 recommended* from the measured slope; Auto exposure continuous and never stuck; map and model downloads work on Android 7 |
| 2026-12-25 | `48b3d2e` | 143 | OBD widgets button removed from the button bar in every theme (the owner had asked for it; build 141 only dimmed it); the values still show by themselves when the car connects, and can be hidden in Quick access, Settings or on the OBD screen. Offroad settings no longer say the screen must stay on |
| 2026-12-25 | `f7c3a7a` | 141 | Small map over the camera while driving, with its own button; OBD icon only while connected, green save icon removed from the top bar; 2D / 3D button on the map shown with the camera off, two-finger tilt, map view remembered; Android keeps recording with another app open or the screen off, iPhone keeps GPS, sensors and the trip but not the camera; iPhone rotates again on *Auto* and starts the way the phone is held |
| 2026-12-25 | `92e44ee` | 140 | The map no longer stops between GPS positions; 3D view close to the ground, with horizon and sky; tall buildings no longer hide the road |
| 2026-12-25 | `4f8b95c` | 139 | Tilt alerts only with the phone in the mount: red pulsing screen on by default, sound off until turned on by a button, alert angle in the Offroad settings; a phone moved in its mount no longer counts as a tilted car |
| 2026-12-25 | `ade6e30` | 138 | Way-back arrows redrawn as solid 3D bodies that hover over their shadow (the owner found the flat outline of build 137 wrong) |
