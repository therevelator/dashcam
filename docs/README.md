# DashCam documentation

Detailed docs for every feature of the app, one page per topic. The top-level [README](../README.md) has the short overview.

| Page | What it covers |
|---|---|
| [recording.md](recording.md) | Loop recording, saving clips, gestures, impact detection, cameras, resolution, bitrate, zoom, exposure, storage, thermal protection |
| [driving.md](driving.md) | Modes (Day/Night/Parking), speed limits (signs + offline map + traffic rules), alerts, fatigue, trips, journal, driver score, potholes, daily report |
| [parking.md](parking.md) | Parking mode: detection, smart alert filter, Parking / Resume driving button, automatic parking |
| [obd.md](obd.md) | OBD-II over Bluetooth (classic + BLE), OBD screen, gauges, widgets, engine problem alerts |
| [telemetry.md](telemetry.md) | g-meter, vehicle axis learning, horizon level, extra sensors, telemetry CSV |
| [overlay-export.md](overlay-export.md) | Overlay at export, plate blur, evidence pack, photo stamp, screenshots, sharing, Google Drive backup |
| [telegram.md](telegram.md) | Telegram bot setup, which events are sent and when, offline queue |
| [live.md](live.md) | Live page (video + telemetry in a browser), tunnels, remote controls, Cloudflare relay (fixed link), full overlay with OBD, Supervision mode |
| [settings.md](settings.md) | Settings menu and search, main screen, quick panel, language, system status, widget and shortcuts, developer build |
| [themes.md](themes.md) | Drive, Glass, Cluster, HUD themes and the responsive layout |
| [build.md](build.md) | Building and installing on Android and iPhone, CI, model workflows, patches, known limitations |

### Technical specs (🚧 proposals, not implemented)

| Page | What it covers |
|---|---|
| [sensors-obd-audit.md](sensors-obd-audit.md) | Gap audit: phone sensors ↔ OBD-II / UDS, time base, polling budget, failure cases |
| [schema.md](schema.md) | Versioned data contract: trip folder, manifest, CSV/JSON formats, missing values, events |
| [signals.md](signals.md) | Signal catalogue: units, rates, raw vs derived |
| [scoring-and-ml.md](scoring-and-ml.md) | Vehicle axis + grade, harsh events, potholes, fatigue, driver score with deduction ledger |
| [blur-pipeline.md](blur-pipeline.md) | Zero-copy GPU blur, detect-and-track, `live-fast` vs `export-strict`, faces |
| [tsr.md](tsr.md) | Sign recognition: diagnosis, ROI tiling, voting + state machine, offline map matching |
| [privacy-security.md](privacy-security.md) | What leaves the phone, findings, retention, evidence pack manifest + signature |
| [testing-benchmark.md](testing-benchmark.md) | Scope line per feature, benchmark plan for blur / TSR / sensors |

## Status markers

The app is developed mostly without a phone at hand, so many features were only checked by type checking, unit tests or a browser harness. Each page marks this:

- ✅ **Used on a phone**: seen working (or reported) on a real device.
- 🧪 **Not yet confirmed on a phone**: built and compiled, but nobody has confirmed it on a real device yet.
- 🚧 **Work in progress**: not on `main` yet (also used for the spec pages above).

Each marker can carry a **scope** line (device / OS / dongle · test · date · build), see [testing-benchmark.md](testing-benchmark.md#1-scope-line).

Test phones so far: Galaxy Z Fold 8 (main), Galaxy Note 8 (Android 9, no multi-camera), an iPhone (sideloaded IPA).
