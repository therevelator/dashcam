# IronGate Drive

Dashcam app for Android and iPhone, shared code in React Native (Expo 58) + [VisionCamera 5](https://github.com/mrousavy/react-native-vision-camera). English and Romanian UI.

**Download**: [latest release](https://github.com/therevelator/dashcam/releases/latest) (`IronGateDrive.apk` for Android 7+, `IronGateDrive-unsigned.ipa` for iPhone via Sideloadly / AltStore).

**Full documentation**: [docs/](docs/README.md), one page per topic. **How to use it, step by step**: [user flows](docs/user-flows.md).

## Features

✅ used on a phone · 🧪 built, not yet confirmed on a phone. Where a line has both, the linked page says which part is which.

### Recording ([docs](docs/recording.md))

- ✅ **Loop recording** in 1, 3 or 5 minute clips; the oldest are deleted when the loop is full. 🧪 Clips overlap by one second, so nothing is lost between them.
- ✅ **Saving a clip**: triple tap on the picture; double tap takes a screenshot. 🧪 The *Save clip* tile in *Quick access*. Also from the Android widget or a long press on the app icon.
- 🧪 **Impact detection**: a hit from the front, back or side saves and locks the clip; potholes and hard braking do not.
- ✅ **Cameras**: every lens of the phone, front camera, Rear + Front at the same time on phones that can. Up to 4K / 8K where the camera allows it, five bitrate levels.
- 🧪 **Auto exposure** measured on the road, or your own value; zoom up to 3x; photos at full resolution.
- 🧪 **Background**: Android keeps filming with another app open or the screen off; iPhone keeps the trip, not the video.
- 🧪 **Camera off**: map, sensor dashboard or OBD dashboard instead of the picture; Record then keeps the trip without video.
- 🧪 **Care for the phone**: heat protection in steps, SD card, recovery of a trip after a crash.
- 🧪 **Films by itself**: starts when the car moves, goes on while you stand, resumes after a stop, recovers when the camera gets stuck, and stops at the battery level you choose.

### Driving ([docs](docs/driving.md))

- ✅ **Day, Night and Parking modes**; Day and Night can switch by themselves.
- 🧪 **Speed limit** from signs read by the camera and an offline map of Romania, with a beep and colours over the limit.
- 🧪 **Traffic signs** recognised on the phone, with a button in *Quick access*; they turn off by themselves if the phone cannot keep up.
- ✅ / 🧪 **Trips**: route, speeds, stops, traffic, events; export as PDF, ZIP, GPX, CSV, JSON or text.
- 🧪 **Driver score** with every deduction explained, **pothole map**, fatigue reminder, **day report** as PDF.

### Maps, navigation and offroad 🧪 ([offroad](docs/offroad.md), [map](docs/offroad-map.md), [navigation](docs/navigation.md))

- **Offroad mode**: camera or map inside a large compass, inclinometer, rollover warning, obstacles, *4x4 recommended* on steep roads, track history with contour map and GPX.
- **Your car** drawn on the inclinometers, chosen by make and model (183 models) or typed by hand.
- **Peaks and landmarks** named over the Offroad camera and on the horizon of the 3D map.
- **Offline topographic map** of Romania with track grades and contour lines, in 2D or 3D; areas of other countries.
- **Offline navigation** in Romania, by car and on foot: search, marked trails, spoken turns.
- **Way back** along the road you came on, with a large arrow over the camera, in every driving mode, along any recorded track, from any place on it, also days later.
- **Tent and car** saved as places, follow an older track or an imported GPX.
- **Small map** over the camera picture; touch and hold it to move it anywhere.

### Parking ([docs](docs/parking.md))

- ✅ / 🧪 Person (iPhone) or motion (Android) detection, tilt and hit detection, with a clip of what happened.
- 🧪 Alerts filtered against false alarms; the **P** button; the trip continues if you are back within 20 minutes.
- 🧪 Switches to Parking by itself after 5, 10 or 15 minutes standing still, back when you drive off.
- 🧪 Parking clips have their own space and clean up by themselves.

### Car and sensors

- 🧪 **OBD-II** ([docs](docs/obd.md)) over Bluetooth LE or classic: about 100 standard values, gauges, charts, widgets, and engine problems as *Stop now* / *You can continue*.
- ✅ / 🧪 **Telemetry** ([docs](docs/telemetry.md)): g-force, pitch and roll, horizon level, compass, barometer, CSV.

### Sharing and evidence

- ✅ **Overlay chosen at export** ([docs](docs/overlay-export.md)): clips on the phone stay clean. 🧪 Plate blur, export without sound, photo stamp.
- 🧪 **Evidence pack** ([docs](docs/privacy.md)): clips, PDF report, data and signed SHA-256 hashes that show whether a file was changed.
- ✅ / 🧪 **Telegram** ([docs](docs/telegram.md)): parking alerts with place, clip and Live link, trip and day summaries; they wait when there is no internet.
- ✅ / 🧪 **Live** ([docs](docs/live.md), Android): picture, map and car data in any browser, on the same Wi-Fi or from anywhere. Off until you turn it on.
- 🧪 **Monitoring** ([docs](docs/live.md#supervision-mode-)) for when someone else drives: speed, zone and harsh driving alerts, plus a report.

### Screen and settings ([settings](docs/settings.md), [themes](docs/themes.md), [tablet](docs/tablet.md))

- 🧪 Nine themes: Slate (default), Glass, Carbon, Neon, Retro, Military, Time Machine, Classic, Avionics (old cockpit, with a green head-up overlay that follows the real horizon); ✅ or text only.
- 🧪 **Quick access** for what changes during a drive, with *Save clip* and *OBD screen* as big green tiles.
- 🧪 Settings on 14 pages, one *Downloads* list. ✅ Searchable menu, English and Romanian, *System status* with *Fix* buttons. 🧪 Tablet layout.

## User flows

The short version. Every step, with the exact names on screen, is in [docs/user-flows.md](docs/user-flows.md).

| I want to | Steps |
|---|---|
| [Start for the first time](docs/user-flows.md#1-first-start-) | language → which phone it is → permissions → *Fix* what can stop recording → test recording → camera |
| [Record a drive](docs/user-flows.md#2-record-a-drive-) | Open the app → drive (starts by itself 🧪, or press **Record**) → Record again → *Trip summary* |
| [Save a clip](docs/user-flows.md#3-save-a-clip-) | triple tap, or *Quick access → Save clip* |
| [Leave the phone watching the parked car](docs/user-flows.md#4-park-and-leave-the-phone-watching-) | **P** → leave → alert on Telegram → **Resume driving**, or just drive off |
| [Send a clip](docs/user-flows.md#5-find-and-send-a-clip-) | *Menu → Clips* → share → overlay, blur or evidence pack |
| [Look at a trip](docs/user-flows.md#6-look-at-a-trip---) | *Menu → Trips* → trip → PDF, ZIP, GPX… |
| [Change the screen](docs/user-flows.md#7-change-what-is-on-screen-) | *Quick access* → switches, theme; map button for the small map |
| [Drive without the camera](docs/user-flows.md#8-drive-with-the-camera-off-) | camera button → map, sensors or OBD → Record for the trip only |
| [Go offroad](docs/user-flows.md#10-offroad-track-) | [download the maps](docs/user-flows.md#9-download-the-maps-) → *Quick access → Offroad mode* → *Set to zero* → drive → *Stop* |
| [Camp overnight and drive back](docs/user-flows.md#10-offroad-track-) | *Stop* → close the app → in the morning *Offroad → Backtrack* → pick the track → follow the blue arrow |
| [See the names of the peaks](docs/user-flows.md#10-offroad-track-) | download *Navigation, Romania* → Offroad → mountain button |
| [Navigate](docs/user-flows.md#11-navigate-to-a-place-) | *Quick access → Navigation* → search → option → *Start navigation* |
| [Go back the way I came](docs/user-flows.md#12-find-the-way-back-) | *Quick access → Show the way back* → follow the blue arrow |
| [Connect the car](docs/user-flows.md#13-connect-the-car-over-obd-) | adapter in, ignition on → *Settings → OBD-II* → search → pick |
| [Get alerts on Telegram](docs/user-flows.md#14-telegram-alerts---) | `@BotFather` token → *Connect* → *Start* in the bot |
| [Watch from a browser](docs/user-flows.md#15-watch-the-car-live-) | *Settings → Live and Monitoring* → who can watch → *Send link* |

Also there: [Monitoring](docs/user-flows.md#16-someone-else-drives-), [the day report](docs/user-flows.md#17-the-day-report-), [starting with the car](docs/user-flows.md#18-start-with-the-car-), [reporting a problem](docs/user-flows.md#19-report-a-problem-).

## Build

```bash
npm ci
npx expo run:android   # or run:ios
```

No `android/` / `ios/` folders in the repo (`npx expo prebuild` generates them). CI builds the APK and IPA on every push to `main` and publishes a `build-N` release. Details: [docs/build.md](docs/build.md).

## Known limitations

- On iPhone the camera stops while another app is on screen (iOS rule); GPS, sensors and the trip continue. Android records in the background too.
- Live video is Android only.
- The speed limit map, the detailed offroad map and navigation cover Romania only.
- Traffic signs need Android 8 or newer, or an iPhone.
- Phones differ; what each Android and iOS version can do is in [docs/build.md](docs/build.md#feature-gating-matrix-srclibdevicets).

## License

Copyright © 2026 IronGate Software LTD. All rights reserved.

This is proprietary software, not open source. You may not copy, modify, redistribute or create derivative works from any part of it without written permission from IronGate Software LTD. See [LICENSE](LICENSE).

---

## Pe scurt, în română

IronGate Drive e o aplicație de dashcam pentru Android și iPhone. Interfața e în engleză (implicit) și română.

**Ce știe să facă:** înregistrare în buclă cu detecție de impact, Spate + Față simultan, mod Parcare cu alerte pe Telegram, limite de viteză și semne de circulație, călătorii cu scor și rapoarte PDF, mod Offroad cu înclinometru, mașina ta și numele vârfurilor, hartă și navigație offline pentru România, OBD-II cu alerte de motor, bord cu hartă, senzori sau OBD când camera e oprită, export cu overlay și blur pe numere, pachet de probe semnat și pagină Live în browser.

**Cum se folosește, pe scurt:**

| Vreau să | Pași |
|---|---|
| Înregistrez un drum | deschid aplicația → conduc (pornește singură 🧪, sau apăs **Record**) → Record din nou → rezumatul călătoriei |
| Salvez un clip | triplu tap pe imagine sau *Acces rapid → Salvează clipul* |
| Las telefonul de pază în parcare | **P** (sau singur, după 10 minute pe loc) → plec → alertă pe Telegram → **Reia condusul** sau pornesc pur și simplu |
| Trimit un clip | *Meniu → Clipuri* → partajare → overlay, blur sau pachet de probe |
| Merg offroad | descarc hărțile → *Acces rapid → Mod Offroad* → *Pune la zero* → conduc → *Stop* |
| Dorm la cort și mă întorc | *Stop* → închid aplicația → dimineața *Offroad → Întoarcere* → aleg traseul → urmez săgeata albastră |
| Văd numele vârfurilor | descarc fișierul *Navigație, România* → Offroad → butonul cu munte |
| Navighez fără semnal | *Acces rapid → Navigație* → caut → aleg varianta → *Pornește navigația* |
| Mă întorc pe unde am venit | *Acces rapid → Arată drumul înapoi* → urmez săgeata albastră |
| Mut harta mică | o țin apăsat și o trag unde vreau |

Toți pașii, pentru toate fluxurile, sunt în [docs/user-flows.md](docs/user-flows.md) (în engleză).

- Descărcare: [ultimul release](https://github.com/therevelator/dashcam/releases/latest) (APK pentru Android, IPA nesemnat pentru iPhone cu Sideloadly / AltStore).
- Documentația completă, pe teme, e în [docs/](docs/README.md) (în engleză). Ce a mers deja pe telefon e marcat ✅, ce nu e încă verificat pe telefon 🧪, ce e în lucru 🚧.

**Licență:** Copyright © 2026 IronGate Software LTD. Toate drepturile rezervate. Nu e open-source: copierea, modificarea, redistribuirea sau lucrările derivate sunt interzise fără permisiunea scrisă a IronGate Software LTD. Detalii în [LICENSE](LICENSE).
