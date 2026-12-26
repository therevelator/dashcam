# IronGate Drive documentation

Detailed docs for every feature of the app, one page per topic. The top-level [README](../README.md) has the short overview.

| Page | What it covers |
|---|---|
| [user-flows.md](user-flows.md) | **Start here to use the app**: what to press, step by step, for the main things it does, and a map of the screens |
| [recording.md](recording.md) | Loop recording, saving clips, gestures, impact detection, cameras, resolution, bitrate, zoom, exposure, storage, thermal protection |
| [driving.md](driving.md) | Modes (Day/Night/Parking), speed limits (signs + offline map + traffic rules), alerts, fatigue, trips, journal, driver score, potholes, daily report |
| [offroad.md](offroad.md) | Offroad mode: large compass, inclinometer and rollover warning, backtrack, obstacles, GPX, trip summary with contour map |
| [offroad-map.md](offroad-map.md) | Offline offroad map: Romania file with track grades and contour lines, online fallback, areas of other countries |
| [navigation.md](navigation.md) | Offline navigation: search, routes by car and on foot, marked trails, voice, places over the camera picture |
| [parking.md](parking.md) | Parking mode: detection, smart alert filter, Park button (manual only), parking clips |
| [gopro.md](gopro.md) | GoPro HERO6 as a rear camera: pairing, start and stop with the phone, impact marks, live image, card, phone internet |
| [obd.md](obd.md) | OBD-II over Bluetooth (classic + BLE), OBD screen, gauges, widgets, engine problem alerts |
| [telemetry.md](telemetry.md) | g-meter, vehicle axis learning, horizon level, extra sensors, telemetry CSV |
| [overlay-export.md](overlay-export.md) | Overlay at export, plate blur, evidence pack, photo stamp, screenshots, sharing, Google Drive backup |
| [telegram.md](telegram.md) | Telegram bot setup, which events are sent and when, offline queue |
| [live.md](live.md) | Live page (video + telemetry in a browser), tunnel, remote controls, full overlay with OBD, Supervision (*Monitoring*) mode |
| [privacy.md](privacy.md) | Retention of personal data, signed SHA-256 hash chain and evidence manifest, what Live / Telegram / Drive send, blur limits |
| [settings.md](settings.md) | Settings menu and search, main screen, quick panel, language, system status, widget and shortcuts, developer build |
| [themes.md](themes.md) | Drive, Glass, Cluster, HUD themes and the responsive layout |
| [tablet.md](tablet.md) | Phone and tablet mode: how it is chosen and what changes on each screen |
| [privacy-security.md](privacy-security.md) | Technical: local processing, blur limits, where secrets are kept |
| [schema.md](schema.md) | Technical: format of the telemetry, OBD and evidence files |
| [scoring-and-ml.md](scoring-and-ml.md) | Technical: car axis, harsh driving, potholes, score |
| [build.md](build.md) | Building and installing on Android and iPhone, CI, model workflows, patches, known limitations |

## Status markers

The app is developed mostly without a phone at hand, so many features were only checked by type checking, unit tests or a browser harness. Each page marks this:

- ✅ **Used on a phone**: seen working (or reported) on a real device.
- 🧪 **Not yet confirmed on a phone**: built and compiled, but nobody has confirmed it on a real device yet.
- 🚧 **Work in progress**: not on `main` yet.

Test phones so far: Galaxy Z Fold 8 (main), Galaxy Note 8 (Android 9, no multi-camera), an iPhone (sideloaded IPA).
