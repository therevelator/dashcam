# User flows

What to press, in order, for the main things the app does. Names are the ones in the English app; the Romanian app has the same screens in the same places. How each part works is on its own page.

✅ / 🧪 as in [docs/README.md](README.md#status-markers).

| Everyday | Offroad and maps | Connect and share |
|---|---|---|
| [1. First start](#1-first-start-) | [9. Download the maps](#9-download-the-maps-) | [13. Connect the car over OBD](#13-connect-the-car-over-obd-) |
| [2. Record a drive](#2-record-a-drive-) | [10. Offroad track](#10-offroad-track-) | [14. Telegram alerts](#14-telegram-alerts---) |
| [3. Save a clip](#3-save-a-clip-) | [11. Navigate to a place](#11-navigate-to-a-place-) | [15. Watch the car live](#15-watch-the-car-live-) |
| [4. Park and leave the phone watching](#4-park-and-leave-the-phone-watching-) | [12. Find the way back](#12-find-the-way-back-) | [16. Someone else drives](#16-someone-else-drives-) |
| [5. Find and send a clip](#5-find-and-send-a-clip-) | | [17. GoPro as a rear camera](#17-gopro-as-a-rear-camera-) |
| [6. Look at a trip](#6-look-at-a-trip---) | | [18. Google Drive and the day report](#18-google-drive-and-the-day-report-) |
| [7. Change what is on screen](#7-change-what-is-on-screen-) | | [19. Start with the car](#19-start-with-the-car-) |
| [8. Drive with the camera off](#8-drive-with-the-camera-off-) | | [20. Report a problem](#20-report-a-problem-) |

## Screens

```mermaid
flowchart LR
  CAM[Camera screen]
  QA[Quick access]
  MENU[Menu]
  OFF[Offroad]
  CLIPS[Clips]
  DASH[Dashboard]
  OBD[OBD screen]
  MAP[3D map]
  NAV[Navigation]
  CAM -->|sliders button| QA
  CAM -->|menu button| MENU
  CAM <-->|P button| PARK[Parking]
  QA --> OFF
  QA --> OBD
  QA --> MAP
  QA --> NAV
  QA --> DASH
  MENU -->|Recordings| CLIPS
  MENU --> DASH
  MENU --> OBD
  MENU --> OFF
  OFF --> MAP
  OFF --> NAV
  OFF -->|Finish| SUM[Track summary]
```

## 1. First start ✅

1. Choose the language (English is preselected) and tap *Continue*.
2. Allow camera, microphone and location; on Android also the gallery and notifications.
3. *System status* opens once. Tap *Fix* next to anything that is not green (battery optimization, GPS, space), then *Continue*.
4. The camera screen opens. **Nothing records until you press Record.**

More: [settings.md](settings.md#system-status).

## 2. Record a drive ✅

1. Put the phone in its mount, in portrait or landscape.
2. Press the red **Record** button. The clip loop and the trip start together.
3. Drive. Speed, the speed limit and signs show over the picture; you get beeps over the limit.
4. Press Record again to stop. The *Trip summary* card appears; *See the full trip* opens the details.

- If you stand still for 5 minutes while recording, the app switches to Parking by itself, and back when you drive off 🧪.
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

1. Press **P**, next to Record. The drive stops recording and the trip is paused.
2. Leave the phone in its mount, on a power bank or the car's USB. On iPhone keep the app on screen.
3. The app records only when something happens. Alerts go to Telegram if it is [set up](#14-telegram-alerts---).
4. When you come back, press **Resume driving** (the same button, green), or just drive off. Within 20 minutes it is the same trip, later a new one.
5. See what happened in *Menu → Recordings → Loop*, then the *Parking* tab. The bookmark keeps a clip; the others are deleted, oldest first, when they pass 5 GB.

P is not available in Offroad. More: [parking.md](parking.md).

## 5. Find and send a clip ✅

1. *Menu → Recordings*: *Saved*, *Impact* or *Loop* (all of them, saved ones green, impacts red). *Parking* and *Offroad* clips have their own tabs.
2. Tap a clip to play it. The icons beside it: bookmark (keep a loop clip), ⓘ (details of a kept clip), map, padlock, share, delete.
3. Tap share and choose:
   - **No blur**: the clip as it is.
   - **Blur plates** 🧪: a copy with the plates pixelated. Check it before you publish it.
   - **Evidence pack (ZIP)** 🧪: clips, PDF report, route, data and signed hashes, for insurance or the police.

   *With overlay* (speed, limit, signs, position, g-force, OBD) and *No sound* 🧪 are switches above these and apply to the first two.
4. Pick the app to send it with. The original on the phone does not change.

More: [overlay-export.md](overlay-export.md), [privacy.md](privacy.md).

## 6. Look at a trip ✅ / 🧪

1. *Menu → Recordings → Trips*, then a trip.
2. At the top: duration, distance, top speed, score and the exports (PDF, ZIP with clips, GPX, CSV, JSON, text).
3. Below: map with events, speed and altitude, traffic, stops, signs, potholes, OBD, kept clips.
4. *Driver score* and *Potholes* are tabs of the same screen.

A drive is kept in full only with *Settings → Driving → Trip log* on (the default). More: [driving.md](driving.md#trips---).

## 7. Change what is on screen 🧪

1. Press the sliders button for *Quick access*.
2. Switch parts on and off (speed, g-force, coordinates, compass, signs, OBD widgets, zoom buttons), pick the theme, HUD preset, top bar or orientation. It applies at once and is kept.
3. **Small map:** the map button in the top bar. Tap the map for the full one. Touch and hold it, then drag it anywhere; portrait and landscape keep their own place. *Settings → Display → On the camera screen → Small map position → Reset* puts it back.

More: [themes.md](themes.md), [settings.md](settings.md#quick-access-), [offroad-map.md](offroad-map.md#small-map-over-the-camera).

## 8. Drive with the camera off 🧪

For a phone in a mount that cannot see the road.

1. Press the video camera button. The clip closes and the picture is replaced by the map.
2. *Quick access → On screen, with the camera off*: map, sensor dashboard or OBD dashboard (while the car is connected).
3. Press Record to keep the trip and its values without video. The status shows *TRIP*.
4. The same button turns the camera back on. The app remembers the choice when reopened.

More: [recording.md](recording.md#camera-off-).

## 9. Download the maps 🧪

*Settings → Driving → Offroad*, first section. Best on Wi-Fi, with the app open. Romania only, except the areas.

| Download | Size | What it gives |
|---|---|---|
| Romania | 495 MB | the map without signal: track grades, paths, contour lines |
| 3D terrain, Romania | 150 MB | hill shading without signal |
| Navigation, Romania | 180 MB | search, routes, marked trails **and the names of the peaks** |
| Areas in other countries | up to 50 MB each | the area on screen, up to 70 by 70 km, without track grades or contour lines |

The speed limit map and the sign model are separate and download by themselves when needed.

## 10. Offroad track 🧪

1. *Quick access → Offroad mode*. The normal trip is set aside; the track starts by itself (if *Start the track automatically* is off, press *Track*).
2. The level opens. On level ground, with the phone in its mount, press **Set to zero**. Without it there are no tilt angles and no rollover warning.
3. Phone in a pocket? Switch *Phone in mount* off: track and backtrack still work.
4. Once: tap the gauges to **choose your car** by make and model, or type it by hand, then colour and drive. It is drawn on both gauges, and the drive sets the *4x4 recommended* limit.
5. The corner button of the compass switches between camera and map; the full-screen buttons enlarge them.
6. **Peaks:** the mountain button by the compass (while the camera is in it, phone upright) opens the full-screen camera with names over the peaks. With the phone sideways, open the full-screen camera and use the mountain button there. The same button is on the full-screen 3D map, where the names sit on the horizon. If none show, the message on the camera says why; usually the navigation file is missing.
7. *Obstacle* marks a boulder, ditch or ford at the car's position; you are told when you get near it again.
8. *Finish* (or *Exit*) ends the track after a question. The summary opens: contour map, profile, climbs, tilt, PDF and GPX.
9. Older tracks: *Tracks* on the same screen, or *Clips → Offroad*.

After *Finish* nothing records until you press Record. More: [offroad.md](offroad.md), [offroad-map.md](offroad-map.md).

## 11. Navigate to a place 🧪

1. *Navigation* in *Quick access*, on the Offroad screen or on the full map. The first time, download the file (180 MB).
2. Search a place (*vf Leaota*, a street) or open *Marked trails*.
3. Compare the options (by car, on foot, car then on foot); one is marked *Recommended*.
4. *Start navigation*. Arrows show over the camera picture, the route on the map, and turns are spoken.
5. *Stop navigation* on the same screen ends it.

Romania only, without traffic. More: [navigation.md](navigation.md).

## 12. Find the way back 🧪

1. In Day or Night: *Quick access → Show the way back*. In Offroad: *Backtrack*.
2. Follow the big blue arrow over the camera, or the blue line on the map. Orange means you are off the track.
3. It ends within 20 m of the start, or with *Stop the way back* / *Stop*.

It follows only a road you have recorded. More: [offroad.md](offroad.md#backtrack).

## 13. Connect the car over OBD 🧪

1. Plug the adapter in and turn the ignition on.
2. *Settings → Sensors and car → OBD-II → Use the OBD-II adapter*.
3. Bluetooth LE: *Search BLE adapters* and pick it; do not pair it in the phone's settings. Classic (Android): pair it in the phone's Bluetooth settings first, then pick it from the list.
4. *Quick access → OBD screen* shows gauges and charts. The pin puts a value on the camera screen; the check mark also puts it in the overlay.
5. An engine problem shows on the camera screen as *Stop now* or *You can continue*. *Read errors* and *Clear errors* are on the OBD screen.

More: [obd.md](obd.md).

## 14. Telegram alerts ✅ / 🧪

1. On your own phone, in Telegram: `@BotFather` → `/newbot`, copy the token.
2. On the car phone: *Settings → Notifications → Telegram alerts*, paste the token, *Verify*.
3. On your own phone, open the new bot and press *Start*.
4. On the car phone: *Detect*, then *Send a test*.

Alerts go out in Parking; while driving only the exceptions listed in [telegram.md](telegram.md#when-messages-are-sent).

## 15. Watch the car live 🧪

Video is Android only.

1. *Settings → Parking → Live*, turn it on and choose who can watch: *Same Wi-Fi* or *From anywhere*.
2. *Send link*, or open the link that arrives on Telegram.
3. In the browser: picture, map, speed, camera, zoom and quality. The car phone shows how many are watching.
4. *New key* makes the links sent so far stop working.

For Parking only, turn on *Settings → Parking → Parking → Live link in alerts*. More: [live.md](live.md).

## 16. Someone else drives 🧪

1. Set up [Telegram](#14-telegram-alerts---) first.
2. *Settings → Parking → Monitoring → Monitoring mode*. **Tell the driver**: a badge on the camera screen says it too.
3. Choose the alerts: speed, leaving a zone, harsh driving, impact.
4. You get the position on a map, the alerts and an end-of-trip report on Telegram, plus the Live link on Android.

More: [live.md](live.md#supervision-mode-).

## 17. GoPro as a rear camera 🧪

HERO5, 6 and 7.

1. On the camera: *Connections → Connect New Device → GoPro App*. Close the GoPro app on the phone.
2. *Settings → Recording → GoPro → Find camera → Connect*, then *Test*.
3. From then on it starts and stops with the phone. Impacts and saved moments are copied to *Clips → Impact* after the drive.

More: [gopro.md](gopro.md).

## 18. Google Drive and the day report 🧪

1. *Settings → Recording → Google Drive*, sign in with Google. Impact and saved clips upload on Wi-Fi, with the app open, not while driving.
2. *Menu → Recordings → Trips → Day report*: pick the day, then the PDF or *ZIP with clips*. With Drive on, the PDF has a QR code for each clip.
3. To get it by itself every day, set *Daily summary time* in *Telegram alerts*.

More: [overlay-export.md](overlay-export.md#google-drive-backup-), [driving.md](driving.md#daily-report-).

## 19. Start with the car 🧪

1. *Settings → Parking → Auto start*: when the charger connects, when the car's Bluetooth connects, or both. Pick the car from the list.
2. Leave the app open; the camera cannot be started from the background.
3. When power or Bluetooth goes, the app records a few more seconds and closes the clip.

More: [recording.md](recording.md#graceful-stop-and-auto-start).

## 20. Report a problem 🧪

1. *Settings → System → System status* first: most problems show there, with a *Fix* button.
2. *Settings → System → Send log* opens an e-mail draft with what the app did in the last 7 days. Nothing is sent until you send it.

More: [settings.md](settings.md#debug-log-).
