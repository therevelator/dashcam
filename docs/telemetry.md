# Telemetry and g-meter

## g-meter ✅ / 🧪

- g-g circle (front/back × lateral) in the Drive theme and the telemetry widget. Live whenever the camera is visible, recorded only while recording.
- Before the car axis is learned it shows a ring.
- Max over 5 s and the impact threshold; tapping it changes the mode's impact sensitivity.

## Vehicle axis learning

`src/lib/vehicleFrame.ts`: learns the "forward" axis from GPS speed changes on straight roads (≥ 12 samples), gravity with a slow filter (τ ≈ 12 s). If the phone is moved by more than 12°, it re-learns. State saved in `Documents/vehicle-frame.json`.

## One time base 🧪

`src/lib/clock.ts` (pure part `clockCore.ts`). Three clocks, never mixed silently:

- `t_mono_ns`: monotonic, never goes back. Android `SystemClock.elapsedRealtimeNanos()` (same base as `SensorEvent.timestamp`), iPhone `ProcessInfo.systemUptime` (same base as CoreMotion). Read natively once every 10 s (`DashcamStorage.clockNow`), in between `performance.now()` + offset, so a sample costs no bridge call.
- `t_wall_ms`: the phone clock (`Date.now()`), only for display and file names.
- `t_gps_ms`: time from the GPS fix (`Location.timestamp`), kept separately on every `GpsFix`.
- **Clock anchors** (mono ↔ wall ↔ gps) at start, every 60 s and whenever the phone clock jumps by ≥ 1 s (NTP, time zone, manual change). Each clip's track stores the anchors of its interval (`clock`), so exports can map any moment to mono time later. A jump becomes a `clock_jump` event in `data/events.jsonl`.
- Sensor samples get `t_mono_ns` from the **native sensor timestamp**, not from JS arrival time. If a phone's sensor base differs from the monotonic clock by > 1 s, the offset is learned on the first sample (and re-learned on drift).
- OBD: every request/response is stamped with `monoNs()` (`t_req` / `t_resp`, see [obd.md](obd.md)).
- Impact detection already runs on sensor time (windows don't depend on JS jitter). The other detectors still use `Date.now()`; moving them is part of the follow-up work.

## Single sensor hub 🧪

`src/lib/sensorHub.ts`. In `expo-sensors` the update interval is **global per sensor type**: every hook that called `setUpdateInterval` changed it for everyone, and Live set 100 ms, so with the Live page open impact and pothole detection silently dropped to 10 Hz. Now:

- one native subscription per sensor (accelerometer, gyroscope, magnetometer, barometer, light), at the **smallest** interval any subscriber asked for;
- each subscriber gets samples thinned to its own interval (`sensorHub.accelerometer.addListener(50, cb)`), so a slow subscriber can't slow a fast one;
- measured rate per stream (`sensorHubStats()`), written in `data/manifest.json`.

No code calls `setUpdateInterval` directly any more. Rates are unchanged (20 Hz for the accelerometer); going to 100 Hz native batches is the next step in the sensor work.

## Data contract `dashcam.data` v1 🧪

`src/lib/schema.ts` + `src/lib/dataPack.ts`. The evidence pack has a `data/` folder next to the human exports (which stay as they are):

| File | Content |
|---|---|
| `manifest.json` | `dashcam.manifest/1.0`: app, platform, clock source + anchors, streams (requested / measured Hz, OBD block from the OBD code), algorithms, file list |
| `gnss.csv` | `t_mono_ns, t_wall_ms, lat, lon, alt_m, speed_mps, course_deg, q` |
| `vehicle.csv` | `t_mono_ns, t_wall_ms, a_long, a_lat, a_vert, a_horiz, q` in m/s², car frame FRU (+front, +right, +up) |
| `events.jsonl` | one `dashcam.event/1.0` envelope per line (the save / impact event, clock jumps) |

The raw OBD responses are `obd.csv` in the root of the pack (same contract). Rules: first line `# schema=…`, `,` separator, `.` decimal, SI units, **missing = empty field in CSV / `null` in JSON, never `NaN`, never 0**. Old clips without anchors have an empty `t_mono_ns` and keep `t_wall_ms`. Test: `npm run test:foundation` (also in CI).

## Telemetry buffer

`src/lib/telemetry.ts`: 10 h ring buffer, 5 samples/s: `[ms, front/back, lateral (+right), vertical, horizontal]`. Stored in each clip's track (`tele`) and in the journal every second.

## Horizon level

Bubble level over the camera; *Save level* stores the mounting angle. `sensors.horizon = 'auto'` shows it only until the level is saved.

## Extra sensors (`settings.sensors`) 🧪

- Motion events (acceleration / cornering from gyro × speed).
- Potholes with sensitivity, possible accident detection.
- Barometer (levelled against GPS) and compass, shown as a pill.
- Light sensor for exposure (replaced by the sky guard when that has data).
- Thermal early warning: estimated time to the hot step.

## Export

- *Clip details (ⓘ) → Telemetry CSV*.
- Full data in the evidence pack (`date.csv`, `semne.csv`, `numere.csv`) and in Trips (CSV per second, PDF).
