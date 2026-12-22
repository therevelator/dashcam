# IronGate Drive

Dashcam app for Android and iPhone, shared code in React Native (Expo 58) + [VisionCamera 5](https://github.com/mrousavy/react-native-vision-camera). English and Romanian UI.

**Download**: [latest release](https://github.com/therevelator/dashcam/releases/latest) (`IronGateDrive.apk` for Android 7+, `IronGateDrive-unsigned.ipa` for iPhone via Sideloadly / AltStore).

**Full documentation**: [docs/](docs/README.md), one page per topic, with markers for what is not yet confirmed on a phone.

## Features

- **Recording** ([docs](docs/recording.md)): loop recording in 1–5 min segments with automatic cleanup, save with a button or triple tap, double tap screenshot, impact and hard brake detection, photos at full resolution, any lens incl. ultra wide, Rear + Front at the same time, up to 4K/8K, bitrate levels, zoom, road-metered auto exposure, SD card, graceful stop on power loss, auto start on charger / car Bluetooth, thermal protection.
- **Driving** ([docs](docs/driving.md)): Day / Night / Parking modes (+ your own), auto night, speed limit from an offline OSM map, traffic sign recognition and per-country rules, speed beep and speed colours, fatigue reminder, trips with map and jams, journal, driver score, potholes, daily PDF report.
- **Parking** ([docs](docs/parking.md)): person (iPhone) / motion (Android) detection, smart alert filter against false alarms, Parking / Resume driving button, automatic parking.
- **OBD-II** ([docs](docs/obd.md)): BLE and Bluetooth classic adapters, ~100 standard values, gauges with themes, widgets, values in the overlay, engine problem alerts (*Stop now* / *You can continue*) with 5 loud beeps.
- **Telemetry** ([docs](docs/telemetry.md)): g-meter, car axis learning, horizon level, compass, barometer, CSV.
- **Overlay and export** ([docs](docs/overlay-export.md)): clean clips with the overlay chosen at export, plate blur, evidence pack, photo stamp, Google Drive backup.
- **Telegram** ([docs](docs/telegram.md)): alerts only in Parking, with location, Live link and a short clip; offline queue; trip and daily summaries.
- **Live** ([docs](docs/live.md)): video + telemetry in any browser, camera switch, zoom, quality, flash, tunnel from anywhere, fixed link through your own Cloudflare relay, full overlay with OBD. **Supervision mode** for when someone else drives (alerts and report on Telegram).
- **Settings and themes** ([settings](docs/settings.md), [themes](docs/themes.md)): searchable menu, quick panel, system status check, widget and shortcuts, Drive / Glass / Cluster / HUD themes with a responsive layout.

## Build

```bash
npm ci
npx expo run:android   # or run:ios
```

No `android/` / `ios/` folders in the repo (`npx expo prebuild` generates them). CI builds the APK and IPA on every push to `main` and publishes a `build-N` release. Details: [docs/build.md](docs/build.md).

## Known limitations

- Recording only with the app in the foreground; iOS never allows the camera in the background.
- On Android segments cannot overlap, so a few frames can be lost between segments.
- Live video is Android only.

## License

Copyright © 2026 IronGate Software LTD. All rights reserved.

This is proprietary software, not open source. You may not copy, modify, redistribute or create derivative works from any part of it without written permission from IronGate Software LTD. See [LICENSE](LICENSE).

---

## Pe scurt, în română

IronGate Drive e o aplicație de dashcam pentru Android și iPhone: înregistrare în buclă, salvare la buton sau la triplu tap, detecție de impact, Spate + Față simultan, mod Parcare cu alerte pe Telegram, OBD-II cu alerte de motor, telemetrie (forța g), overlay ales la export, blur pe numere, pagină Live în browser și backup pe Google Drive. Interfața e în engleză (implicit) și română.

- Descărcare: [ultimul release](https://github.com/therevelator/dashcam/releases/latest) (APK pentru Android, IPA nesemnat pentru iPhone cu Sideloadly / AltStore).
- Documentația completă, pe teme, e în [docs/](docs/README.md) (în engleză). Funcțiile încă neverificate pe telefon sunt marcate 🧪, cele în lucru 🚧.
- Pentru linkul Live stabil (în lucru) e nevoie de un cont gratuit Cloudflare: https://dash.cloudflare.com/sign-up

**Licență:** Copyright © 2026 IronGate Software LTD. Toate drepturile rezervate. Nu e open-source: copierea, modificarea, redistribuirea sau lucrările derivate sunt interzise fără permisiunea scrisă a IronGate Software LTD. Detalii în [LICENSE](LICENSE).
