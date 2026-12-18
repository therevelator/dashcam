# Sensors ↔ OBD-II: gap audit

Status: 🚧 **proposal**. This page is an audit of what exists on `main` (commit `7dd4769`) and what is missing to tie the phone sensors (IMU, GNSS, barometer, camera, audio) to OBD-II / UDS / CAN. Nothing here is implemented unless it says so. Everything marked *found in code* was read in the source; everything marked *hypothesis* needs a test on a phone.

Related: [schema.md](schema.md) (data contract), [signals.md](signals.md) (signal catalogue), [scoring-and-ml.md](scoring-and-ml.md), [testing-benchmark.md](testing-benchmark.md).

## 1. What exists today

| Area | Current implementation | File | Status |
|---|---|---|---|
| Accelerometer | `expo-sensors`, 50 ms (20 Hz) in 7 hooks, separate subscriptions | `useImpact`, `useHardBrake`, `useGForce`, `useGLog`, `useDrivingSensors`, `useOrientationSensors`, `useParkingMotion` | ✅ / 🧪 |
| Gyroscope | 20 Hz, only yaw magnitude × speed for lateral force | `useDrivingSensors.ts` | 🧪 |
| Magnetometer | 5 Hz, compass pill only | `useOrientationSensors.ts` | 🧪 |
| Barometer | 5 Hz, levelled against GPS altitude | `useOrientationSensors.ts` | 🧪 |
| GNSS | `expo-location`, `BestForNavigation`, 1 Hz, heading from fix or from two fixes | `useLocation.ts`, `useMapSpeedLimit.ts` | ✅ |
| Vehicle frame | forward axis from GPS Δv on straight road (≥ 12 samples), gravity LPF τ ≈ 12 s | `vehicleFrame.ts` | ✅ / 🧪 |
| Telemetry buffer | 5 Hz tuples `[ms, lon, lat, vert, horiz]`, 10 h ring | `telemetry.ts` | ✅ |
| OBD | ELM327 over SPP (Android) and BLE GATT (Android + iOS), one PID per request, `ATAT1`, timeouts 2.5 s | `src/lib/obd/obd.ts`, `elm.ts`, `DashcamObdModule.*` | 🧪 (no real adapter yet) |
| OBD history | value + arrival time (`Date.now()`), 20 min ring, journal every 2 s | `src/lib/obd/history.ts` | 🧪 |
| Camera → data | signs (YOLOv8n + classifier), plates (export only), exposure loop | `useSignRecognizer.ts`, `PlateBlur.kt` | 🧪 |
| Audio | recorded in clips, not analysed | — | — |
| UDS / raw CAN | none | — | — |

## 2. Gaps found in code

| # | Gap | Evidence | Impact | Fix (see section) |
|---|---|---|---|---|
| G1 | **All timestamps are `Date.now()` at JS receipt** | `track.ts:67`, `useGLog.ts:34`, `useDrivingSensors.ts:127`, `history.ts:23` | Wall clock can jump (NTP, time zone, manual change). JS thread jitter (10–100 ms under load) lands directly in jerk and event timing. OBD values are stamped at response arrival, not at sampling. | §3 time base |
| G2 | **Accelerometer interval is global per sensor type in `expo-sensors`** and is set by several hooks; `useLive.ts:159` sets **100 ms** | `useLive.ts:159` vs `useImpact.ts:20` (50 ms) | *Hypothesis, verify on device:* while the Live page is open, impact / pothole detection may silently drop to 10 Hz (last setter wins). | §4 single sensor hub |
| G3 | **20 Hz IMU is too low for potholes and impacts** | `POTHOLE_WINDOW_MS = 250`, interval 50 ms | A pothole hit is 10–40 ms. At 20 Hz the peak is sampled or missed by luck, so the g value on the pothole card is not repeatable. | §4: 100 Hz native, decimate for UI |
| G4 | **OBD: one PID per request, no latency measurement** | `send(\`01${pid}\`, 2500)` in `obd.ts:539/582` | Each PID = one round trip (BLE clones: 60–250 ms). 6 PIDs ≈ 0.5–1.5 s per cycle. No record of request/response time, so OBD speed can't be aligned with GNSS / IMU. | §5 polling budget |
| G5 | **No explicit missing-value policy** | `NaN` = absent sensor in `pids.ts`; JSON export can't hold `NaN` | Exported JSON either drops keys or breaks. CSV mixes "not measured" and "0". | [schema.md](schema.md) |
| G6 | **Raw and derived signals are mixed** | `TeleTuple` stores only vehicle-frame values; raw axes are not kept | When `vehicleFrame` learning is wrong, old trips can't be recomputed. | [schema.md](schema.md) §raw vs derived |
| G7 | **Heading only from GNSS** | `useMapSpeedLimit.ts:73` | Below ~10 km/h or in urban canyons heading is noise; map matching and sign attribution fail at exactly the places where signs are dense. | §6 heading fusion |
| G8 | **No GNSS quality beyond `accuracy`** | `useLocation.ts` | No satellites / fix type / speed accuracy / mock-location flag. | [signals.md](signals.md) `gnss.*` |
| G9 | **Thermal state not in the data** | `useThermalGuard.ts` acts, but the trip data doesn't say when sign recognition / Live / resolution were degraded | A missed sign during the "Hot" step looks like a model failure. | §7 degradation log |
| G10 | **No sensor-capability snapshot per trip** | — | Note 8 vs Fold 8 vs iPhone results can't be compared without knowing which sensors existed and at what real rate. | [schema.md](schema.md) `manifest.json` |

## 3. Time base (fixes G1)

Three clocks, kept separately, never mixed silently:

| Clock | Source Android | Source iOS | Used for |
|---|---|---|---|
| `t_mono_ns` (primary) | `SystemClock.elapsedRealtimeNanos()`; `SensorEvent.timestamp` (same base on modern devices, check once per device); `Location.getElapsedRealtimeNanos()` | `mach_continuous_time` / `CMLogItem.timestamp` / `ProcessInfo.systemUptime` (converted) | ordering, deltas, jerk, alignment |
| `t_gps_ms` | `Location.getTime()` | `CLLocation.timestamp` | absolute time when the device clock is wrong |
| `t_wall_ms` | `System.currentTimeMillis()` | `Date()` | display, file names |

- Every stream stores `t_mono_ns`. A `clock_anchor` record (mono ↔ wall ↔ gps) is written at trip start and every 60 s, so wall time is reconstructed by interpolation and clock jumps are visible.
- **Sensor timestamps must come from the native event**, not from `Date.now()` in JS. `expo-sensors` exposes a `timestamp` field on measurements; check units per platform (seconds vs ms) before using it. If a platform doesn't give it, the native hub (§4) stamps it.
- OBD: record `t_req_mono_ns` (written to the adapter) and `t_resp_mono_ns` (last byte received). Sample time estimate = midpoint; the half round trip goes into `latency_ms`. For ISO-TP multi-frame answers use the first frame time.
- Camera frames: use the frame's sensor timestamp (`Image.getTimestamp()` / `CMSampleBufferGetPresentationTimeStamp`), not processing time. Detections inherit it.

## 4. One sensor hub instead of seven subscriptions (fixes G2, G3)

Proposal: a native `SensorHub` (Kotlin `SensorManager` / Swift `CMMotionManager`) that owns all subscriptions.

- Accelerometer + gyroscope at **100 Hz** (`SENSOR_DELAY_GAME` ≈ 50 Hz is not enough; ask for 10 000 µs). Above 200 Hz Android 12+ needs `HIGH_SAMPLING_RATE_SENSORS`; we don't need that.
- Prefer `TYPE_ACCELEROMETER` (raw) and compute gravity ourselves; `TYPE_LINEAR_ACCELERATION` is a vendor fusion with unknown lag. Record which one was used.
- Native ring buffer (60 s at 100 Hz × 7 floats ≈ 170 KB). JS gets **batches** at 10 Hz (not 100 calls/s across the bridge) plus derived values at 5 Hz for UI.
- Detectors that need full rate (impact, pothole, harsh event) run natively on the batch or in a worklet; they emit events with `t_mono_ns` of the peak.
- Report the **measured** rate per stream (count / Δt) in the manifest, because devices often deliver less than asked.

## 5. OBD-II polling budget and failure cases (fixes G4)

> Update: tiers A/B/C, multi-PID on CAN, adaptive stretching, request/response timing (`t_req/t_resp_mono_ns`, `obd.csv`), stale values, disconnect events, gateway detection and the service whitelist are on `main` (`fe932ce`, 🧪 no real adapter yet). See [obd.md](obd.md#polling-budget). The rest of this section is the original analysis.

### Budget

| Item | Typical value | Note |
|---|---|---|
| BLE ELM clone round trip, 1 PID | 60–250 ms | connection interval 7.5–50 ms + ELM processing + ECU answer |
| SPP clone round trip | 40–150 ms | |
| ECU answer time (CAN) | 5–50 ms | P2 timer max 50 ms |
| Budget target | ≤ 4 requests/s sustained on clones | above that clones return `BUFFER FULL` / `STOPPED` |

### Proposed changes

1. **Multi-PID requests on CAN** (protocols 6–9): `01 0C 0D 11` asks for up to 6 PIDs in one frame. Parse by PID tag. Fallback to single PID if the answer is shorter than expected (some ECUs/clones don't support it). Expected gain: 2–4× more values per second. 🧪 needs a real car.
2. **Tiered schedule** with explicit rates: tier A (speed `0D`, RPM `0C`, throttle `11`) 2–5 Hz; tier B (load, MAF, fuel rate, coolant) 0.5 Hz; tier C (temperatures, voltages, fuel level) 0.1 Hz; DTC / MIL as today. The existing `duePids` logic stays, with rates written in the manifest.
3. **Adaptive**: measure round trip per PID (EWMA). If cycle time > 2× target, drop tier B/C first. Log the decision (`obd.budget` event).
4. **`ATST`** (timeout) tuned down after the first successful cycle instead of relying only on `ATAT1`; `ATCAF1` on, headers off for speed.
5. Record `t_req`, `t_resp`, `latency_ms`, `ecu` (header when `ATH1` diagnostics are on).

### Failure cases and expected behaviour

| Case | How it shows | Detection | Behaviour |
|---|---|---|---|
| Dongle latency spike | round trip > 500 ms | EWMA | drop tiers, mark values `stale` after 2× expected period |
| BLE disconnect while driving | GATT 8/19/133 on Android | callback | keep last values for ≤ 2 s marked stale, then `null`; reconnect backoff (exists); event `obd.disconnect` with duration |
| CAN gateway / firewall (newer VW/Stellantis/FCA "SGW", many EVs) | `NO DATA` for most Mode 01 PIDs except a few, or nothing | ≥ 80 % of discovered PIDs unanswered for 30 s | mark car `gateway_limited`, keep what answers, don't hammer (costs battery and can wake modules) |
| Speed PID `0D` resolution | integer km/h, ECU value (not dashboard) | — | use for odometry in tunnels, not for speed alerts above GNSS |
| ECU asleep, ignition off | `UNABLE TO CONNECT` | — | existing backoff; never keep the adapter polling in Parking (12 V battery drain) |
| Clone answers garbage (`?`, partial frames) | parse error | `elm.ts` `retry` kind | count per minute; > 10/min = reset adapter (`ATWS`) |
| Hybrid / EV | many PIDs absent | discovery | show "not available", never 0 |

### UDS and raw CAN

- UDS (Mode `22` DIDs) is manufacturer specific. Proposal: **not** in scope for the general app. If added: per-make DID tables, read-only services only (`0x22`, `0x19`), never `0x2E`/`0x31`/`0x11` (write / routine / reset). Safety rule in code: a whitelist of service IDs the transport may send.
- Raw CAN sniffing (`ATMA`) floods clone buffers and is useless behind gateways; out of scope.

## 6. Heading and position fusion (fixes G7, G8)

- Heading source priority: GNSS course when speed ≥ 15 km/h and `bearingAccuracy` ≤ 15°; else gyro-integrated yaw from the last good GNSS course (drift ≈ 1–5°/min on phone gyros, so max 60 s); magnetometer only as last resort, never inside the car without calibration (steel body + mount magnets distort it by tens of degrees).
- **No magnetometer** (some cheap phones, or useless near a magnetic mount): system must work with GNSS + gyro only. Mark `heading.source`.
- Dead reckoning in tunnels: OBD speed (or last GNSS speed) × gyro yaw, max 2 km, then position `null`. Never draw invented positions on the route map; show a dashed segment.
- GNSS: add `speed_accuracy`, `bearing_accuracy` (Android 8+), satellites used (`GnssStatus`, Android), `is_mock`. iOS has `speedAccuracy` / `courseAccuracy`.

## 7. Degradation log (fixes G9)

Every time the app degrades on purpose, write an event:

```json
{"type":"degrade","t_mono_ns":81234567890123,"cause":"thermal_hot","from":{"tsr_hz":3,"live_fps":15},"to":{"tsr_hz":0,"live_fps":0},"battery_c":48.2}
```

Causes: `thermal_warm|thermal_hot|thermal_critical|battery_low|obd_budget|storage_low|camera_rebind`. TSR / pothole statistics must exclude degraded intervals, otherwise benchmarks lie.

## 8. Other real-world failure cases to design for

| Case | Effect | Mitigation |
|---|---|---|
| Phone moved in the mount | vehicle frame wrong until re-learned | exists (12° → re-learn); also flag events computed in the 60 s before re-learn as `low_confidence` |
| IMU bias drift with temperature (phone at 45 °C on a windscreen) | slow offset 0.01–0.05 g | gravity LPF absorbs it; re-estimate bias at every stop (v < 1 km/h for 3 s) |
| Mount resonance (suction cup, 10–25 Hz) | vertical noise, fake potholes | band-stop or report spectrum peak in manifest; pothole detector uses gyro pitch too |
| Thermal throttling | frame drops, TSR rate falls | degradation log; benchmark (see [testing-benchmark.md](testing-benchmark.md)) |
| App backgrounded on Android | camera + sensors stop | documented limitation; a camera foreground service is still missing |
| Audio | not used | possible later: horn / crash sound as an impact co-signal. Privacy cost: needs consent; off by default |

## 9. Implementation order

1. Time base + `clock_anchor` (small, unblocks everything). 🚧
2. Native `SensorHub` at 100 Hz with batches; remove per-hook `setUpdateInterval`. 🚧
3. Manifest per trip with capabilities and measured rates. 🚧
4. OBD timing fields + multi-PID + tiered schedule. 🧪 on `main` (`fe932ce`), needs an adapter on a real car.
5. Heading fusion. 🚧
6. Degradation log. 🚧

Tests: unit tests for clock interpolation and OBD multi-PID parsing in Node (same style as `tools/impact/check_impact.mts`); device test per [testing-benchmark.md](testing-benchmark.md).
