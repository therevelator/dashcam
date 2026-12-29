# User flows

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

What to press, in order, for the main things the app does. Names are the ones in the English app; the Romanian app has the same screens in the same places. How each part works is on its own page.

✅ / 🧪 as in [docs/README.md](README.md#status-markers).

| Everyday | Maps | Connect and share |
|---|---|---|
| [1. First start](#1-first-start-) | [9. Download the maps](#9-download-the-maps-) | [11. Connect the car over OBD](#11-connect-the-car-over-obd-) |
| [2. Record a drive](#2-record-a-drive-) | [10. Navigate to a place](#10-navigate-to-a-place-) | [12. Telegram alerts](#12-telegram-alerts---) |
| [3. Save a clip](#3-save-a-clip-) | | [13. Watch the car live](#13-watch-the-car-live-) |
| [4. Park and leave the phone watching](#4-park-and-leave-the-phone-watching-) | | [14. Someone else drives](#14-someone-else-drives-) |
| [5. Find and send a clip](#5-find-and-send-a-clip-) | | [15. The day report](#15-the-day-report-) |
| [6. Look at a trip](#6-look-at-a-trip---) | | [16. Let it film by itself](#16-let-it-film-by-itself-) |
| [7. Change what is on screen](#7-change-what-is-on-screen-) | | [17. Report a problem](#17-report-a-problem-) |
| [8. Drive with the camera off](#8-drive-with-the-camera-off-) | | |

## Screens

```mermaid
flowchart LR
  CAM[Camera screen]
  QA[Quick access]
  MENU[Menu]
  CLIPS[Recordings]
  DASH[Dashboard]
  OBD[OBD screen]
  MAP[Full-screen map]
  NAV[Navigation]
  CAM -->|sliders button| QA
  CAM -->|menu button| MENU
  CAM <-->|P button| PARK[Parking]
  QA --> OBD
  QA --> MAP
  QA --> NAV
  QA --> DASH
  MENU -->|Recordings| CLIPS
  MENU --> DASH
  MENU --> OBD
  MENU --> NAV
  CAM -->|tap the small map| MAP
  MAP -->|Navigation button| NAV
```

## 1. First start 🧪

1. Choose the language (the phone's own is preselected) and tap *Continue*.
2. Say which phone it is: *My everyday phone* or *An old phone, left in the car*. Each has its own steps and starting values.
3. Tap *Allow*. Only the camera is required.
4. Left in the car only: where to put the phone.
5. *Fix* what can stop recording (battery optimization, GPS, space), then *Next*.
6. Choose sound (off until you turn it on), when to switch to Parking, and the space for recordings.
7. Left in the car only: connect Telegram, or *Skip*.
8. *Record the test*: ten seconds, then the clip plays. *Looks good, done* opens the camera screen.

Leaving halfway is fine, it continues from the same step. Everything chosen here is also in *Settings*; *Settings → System → Run setup again* repeats it. **Recording starts when you drive off or press Record.**

More: [settings.md](settings.md#phone-role-and-setup-).

## 2. Record a drive ✅

1. Put the phone in its mount, in portrait or landscape.
2. Drive off: recording starts by itself (*Auto-record*) 🧪. Or press the red **Record** button. The clip loop and the trip start together.
3. Drive. Speed, the speed limit and signs show over the picture; you get beeps over the limit.
4. Press Record again to stop; for 5 s you can take it back with *Keep recording* 🧪. The *Trip summary* card appears; *See the full trip* opens the details.

- Standing still does not stop the recording: after 5 minutes only the trip is paused, and it continues when you drive off 🧪.
- With another app in front or the screen off, Android keeps filming; iPhone keeps the trip but not the video 🧪.
- Mode, camera and resolution are in the top bar (tap it first if it is collapsed).

More: [recording.md](recording.md), [driving.md](driving.md).

## 3. Save a clip ✅

Any of these, while recording:

- **Triple tap** on the picture.
- *Quick access → Save clip* (big green tile) 🧪.
- The *Save* button of the Android home screen widget, or a long press on the app icon.
- Nothing: a real hit saves the clip by itself, in *Impact* 🧪.

The clip from before the event is kept too, and recording goes on for a few seconds after it (15 by default). A **double tap** takes a screenshot with everything on it instead.

More: [recording.md](recording.md#saving-clips-).

## 4. Park and leave the phone watching 🧪

1. Press **P**, next to Record, or just leave the car: after 10 minutes standing still it switches by itself, if the app is on screen or the phone is plugged in (*Settings → Parking → Switches to Parking by itself*: 5, 10, 15 min or off). The drive stops recording and the trip is paused.
2. Leave the phone in its mount, on a power bank or the car's USB. On iPhone keep the app on screen.
3. The app records only when something happens. Alerts go to Telegram if it is [set up](#12-telegram-alerts---).
4. When you come back, press **Resume driving** (the same button, green), or just drive off. Within 20 minutes it is the same trip, later a new one.
5. See what happened in *Menu → Clips → Parking*. The bookmark keeps a clip; the others are deleted, oldest first, when they pass 5 GB.

More: [parking.md](parking.md).

## 5. Find and send a clip ✅

1. *Menu → Clips*: *All* (saved ones green, impacts red), or only *Saved*, *Impact* or *Parking*.
2. Tap a clip to play it. The icons beside it: bookmark (keep a loop clip), ⓘ (details of a kept clip), map, padlock, share, delete.
3. Tap share and choose:
   - **No blur**: the clip as it is.
   - **Blur plates** 🧪: a copy with the plates pixelated. Check it before you publish it.
   - **Evidence pack (ZIP)** 🧪: clips, PDF report, route, data and signed hashes, for insurance or the police.

   *With overlay* (speed, limit, signs, position, g-force, OBD) and *No sound* 🧪 are switches above these and apply to the first two.
4. Pick the app to send it with. The original on the phone does not change.

More: [overlay-export.md](overlay-export.md), [privacy.md](privacy.md).

## 6. Look at a trip ✅ / 🧪

1. *Menu → Trips*, then a trip.
2. At the top: duration, distance, top speed, score and the exports (PDF, ZIP with clips, GPX, CSV, JSON, text).
3. Below: map with events, speed and altitude, traffic, stops, signs, potholes, OBD, kept clips.
4. *Driver score* and *Potholes* are tabs of the same screen.

A drive is kept in full only with *Settings → Log and score → Write a log for every trip* on (the default). More: [driving.md](driving.md#trips---).

## 7. Change what is on screen 🧪

1. Press the sliders button for *Quick access*.
2. Switch parts on and off (speed, g-force, coordinates, compass, signs, OBD widgets, zoom buttons), pick the theme, HUD preset, top bar or orientation. It applies at once and is kept.
3. **Small map:** the map button in the top bar. Tap it for the full-screen map, drawn in the theme you use, with the compass and the *Navigation* button. Touch and hold it, then drag it anywhere; portrait and landscape keep their own place. *Settings → Screen and theme → Small map position → Reset* puts it back.

More: [themes.md](themes.md), [settings.md](settings.md#quick-access-), [map.md](map.md#small-map-over-the-camera).

## 8. Drive with the camera off 🧪

For a phone in a mount that cannot see the road.

1. Press the video camera button. The clip closes and the picture is replaced by the map.
2. *Quick access → On screen, with the camera off*: map, sensor dashboard or OBD dashboard (while the car is connected).
3. Press Record to keep the trip and its values without video. The status shows *TRIP*.
4. The same button turns the camera back on. The app remembers the choice when reopened.

More: [recording.md](recording.md#camera-off-).

## 9. Download the maps 🧪

*Settings → System → Downloads*, or the layers button on the full-screen map. Best on Wi-Fi, with the app open. Romania only, except the areas.

| Download | Size | What it gives |
|---|---|---|
| Romania | 495 MB | the map without signal: forest and field tracks with their grade, paths, contour lines |
| 3D terrain, Romania | 150 MB | hill shading without signal |
| Navigation, Romania | 180 MB | search, routes, marked trails |
| Areas in other countries | up to 50 MB each | the area on screen, up to 70 by 70 km, without track grades or contour lines |

The speed limit map and the sign model are in the same list; they also download by themselves when needed.

## 10. Navigate to a place 🧪

1. *Navigation* in *Quick access*, in the *Menu* or at the bottom of the full-screen map. The first time, download the file (180 MB).
2. Search a place (*vf Leaota*, a street) or open *Marked trails*.
3. Compare the options (by car, on foot, car then on foot); one is marked *Recommended*.
4. *Start navigation*. Arrows show over the camera picture, the route on the map, and turns are spoken.
5. *Stop navigation* on the same screen, or *Stop* on the full-screen map, ends it.

Romania only, without traffic. More: [navigation.md](navigation.md).

## 11. Connect the car over OBD 🧪

1. Plug the adapter in and turn the ignition on.
2. *Settings → OBD-II → Use the OBD-II adapter*.
3. Bluetooth LE: *Search BLE adapters* and pick it; do not pair it in the phone's settings. Classic (Android): pair it in the phone's Bluetooth settings first, then pick it from the list.
4. *Quick access → OBD screen* shows gauges and charts. The pin puts a value on the camera screen; the check mark also puts it in the overlay.
5. An engine problem shows on the camera screen as *Stop now* or *You can continue*. *Read errors* and *Clear errors* are on the OBD screen.

More: [obd.md](obd.md).

## 12. Telegram alerts ✅ / 🧪

1. On your own phone, in Telegram: `@BotFather` → `/newbot`, copy the token.
2. On the car phone: *Settings → Telegram*, paste the token, *Connect*.
3. On your own phone, open the new bot and press *Start*. The car phone notices by itself and sends a test message.

Alerts go out in Parking. While driving, a probable accident always goes out, plus the exceptions listed in [telegram.md](telegram.md#when-messages-are-sent).

## 13. Watch the car live 🧪

Video is Android only.

1. *Settings → Live and Monitoring*: turn on *Live in Parking*, *Live while driving* or both, and choose who can watch: *Same Wi-Fi* or *From anywhere*.
2. *Send link*, or open the link that arrives on Telegram.
3. In the browser: picture, map, speed, camera, zoom and quality. The car phone shows how many are watching.
4. *New key* makes the links sent so far stop working.

While driving the page has video only with *Video while driving too* on (the default). More: [live.md](live.md).

## 14. Someone else drives 🧪

1. Set up [Telegram](#12-telegram-alerts---) first.
2. *Settings → Live and Monitoring → Monitoring mode*. **Tell the driver**: a badge on the camera screen says it too.
3. Choose the alerts: speed, leaving a zone, harsh driving, impact.
4. You get the position on a map, the alerts and an end-of-trip report on Telegram, plus the Live link on Android.

More: [live.md](live.md#supervision-mode-).

## 15. The day report 🧪

1. *Menu → Trips → Day report*: pick the day, then the PDF or *ZIP with clips*.
2. To get it by itself every day, set *Daily summary time* in *Settings → Telegram*.

More: [driving.md](driving.md#daily-report-).

## 16. Let it film by itself 🧪

1. Open the app when you get in and put the phone on the charger. A closed app cannot start the camera. On Android, a phone left in the car can open the app by itself on the charger (*Settings → System → Opens by itself on the charger*).
2. Drive. Recording starts when the car moves and goes on at lights, at the petrol station and without the charger, until it switches to Parking (flow 4).
3. It stops when you press Stop, or at *Minimum battery* with the phone unplugged. If you drive off within 30 minutes of a stop, it resumes.
4. *Settings → Recording* has what you may want to change: Auto-record, Auto-resume, quality, clip length, storage limit, minimum battery.

More: [recording.md](recording.md#starting-resuming-stopping-).

## 17. Report a problem 🧪

1. *Settings → System status* first: most problems show there, with a *Fix* button.
2. *Settings → Send log* opens an e-mail draft with what the app did in the last 7 days. Nothing is sent until you send it.

More: [settings.md](settings.md#debug-log-).
