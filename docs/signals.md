# Signal catalogue

Status: 🚧 **proposal**, companion to [schema.md](schema.md). One row per signal. `R` = raw (as delivered by a sensor), `D` = derived (computed, carries an algorithm version). Rates are targets; the real rate goes into `manifest.json`.

## Phone sensors (raw)

| Name | Unit | Hz | Type | Source | Absent when | Notes |
|---|---|---|---|---|---|---|
| `imu.ax/ay/az` | m/s² | 100 | R | accelerometer, phone frame, gravity included | never on supported phones | Android `TYPE_ACCELEROMETER`; iOS `CMAccelerometerData` × 9.80665 (iOS gives g) |
| `imu.gx/gy/gz` | rad/s | 100 | R | gyroscope | very cheap phones | required for lateral force and pothole roll check |
| `mag.x/y/z` | µT | 5 | R | magnetometer | some phones | not trusted for heading in the car |
| `baro.p` | Pa | 5 | R | barometer | Note 8 has one; many mid-range phones don't | `expo-sensors` gives hPa → ×100 |
| `gnss.lat/lon` | deg | 1 | R | fused / GPS | indoor, tunnel | WGS84 |
| `gnss.alt_m` | m | 1 | R | | | ellipsoid vs MSL differs per platform; record which |
| `gnss.speed_mps` | m/s | 1 | R | Doppler speed | | more accurate than position differencing |
| `gnss.course_deg` | deg | 1 | R | | speed < ~2 m/s | 0 = north, clockwise |
| `gnss.h_acc_m`, `speed_acc_mps`, `course_acc_deg` | m, m/s, deg | 1 | R | | older Android | |
| `gnss.sats` | count | 1 | R | `GnssStatus` | iOS | |
| `light.lux` | lx | 1 | R | light sensor | iOS (no public API) | |
| `cam.exp_ms`, `cam.iso` | ms, ISO | per analysed frame | R | capture result metadata | when not exposed by VisionCamera | needed to explain TSR misses (motion blur) |
| `batt.temp_c` | °C | 0.1 | R | battery | iOS (only thermal state) | |
| `thermal.state` | enum | on change | R | `PowerManager.getCurrentThermalStatus` / `ProcessInfo.thermalState` | Android < 10 | |

## OBD-II (raw, Mode 01 unless noted)

| Name | PID | Unit (storage) | Tier / Hz | Notes |
|---|---|---|---|---|
| `obd.speed` | 0D | m/s | A / 2–5 | integer km/h resolution; ECU value, not the (over-reading) dashboard |
| `obd.rpm` | 0C | rpm | A / 2–5 | |
| `obd.throttle` | 11 | % | A / 2–5 | |
| `obd.load` | 04 | % | B / 0.5 | |
| `obd.maf` | 10 | g/s | B / 0.5 | |
| `obd.fuel_rate` | 5E | L/h | B / 0.5 | often unsupported |
| `obd.coolant` | 05 | °C | C / 0.1 | engine alert logic uses it (`engineHealth.ts`) |
| `obd.intake_temp` | 0F | °C | C / 0.1 | |
| `obd.module_v` | 42 | V | C / 0.1 | |
| `obd.adapter_v` | `ATRV` | V | 0.2–0.5 | not an ECU value; used for engine-on detection |
| `obd.mil`, `obd.dtc_count` | 01 | bool, count | 1/30 s | |
| `obd.dtc` | 03 / 07 | list of codes | on change / 5 min | |
| `obd.vin` | 09 02 | string | once | stored hashed in exports |

Every OBD row also carries `t_req_mono_ns`, `t_resp_mono_ns`, `latency_ms`.

## Derived — vehicle dynamics

| Name | Unit | Hz | Algorithm | Inputs | Notes |
|---|---|---|---|---|---|
| `veh.a_long` | m/s² | 10 (100 internal) | `vf/2` | IMU, mount rotation | + forward. Specific force, grade not removed |
| `veh.a_long_true` | m/s² | 10 | `vf/2` | `d(speed)/dt` (GNSS/OBD), `veh.a_long` | grade removed, see [scoring-and-ml.md §1](scoring-and-ml.md#1-vehicle-axis-learning-horizon-and-grade) |
| `veh.a_lat` | m/s² | 10 | `vf/2` | IMU, mount | + right (keeps today's sign convention) |
| `veh.a_vert` | m/s² | 10 / 100 in event windows | `vf/2` | IMU, gravity estimate | gravity removed |
| `veh.jerk_long` | m/s³ | 10 | `harsh/2` | `a_long_true` low-passed 3 Hz | |
| `veh.yaw_rate` | rad/s | 10 | `vf/2` | gyro projected on vertical | |
| `veh.grade_pct` | % | 1 | `grade/1` | baro, GNSS, `a_long − dv/dt` | |
| `veh.speed_mps` | m/s | 10 | `speed/1` | GNSS, OBD, IMU | fused, `speed_src` column |
| `veh.odo_m` | m | 1 | `speed/1` | integrated `veh.speed_mps` | used for sign TTL |
| `veh.heading_deg` | deg | 10 | `hdg/1` | GNSS course, gyro yaw | `heading_src` column |
| `veh.pitch_mount`, `veh.roll_mount` | deg | on learn | `vf/2` | gravity at rest | horizon level |

## Derived — perception and context

| Name | Unit | Rate | Algorithm | Notes |
|---|---|---|---|---|
| `tsr.sign_detected_raw` | record | per analysed frame | detector + classifier | one record per box, never shown directly to the driver |
| `tsr.active_speed_limit` | km/h | on change | `tsrfsm/1` | after voting + OSM + odometry; with `confidence` and `source` |
| `map.way_id`, `map.road_class`, `map.maxspeed` | id, enum, km/h | 1 Hz | `mm/1` (map matching) | OSM |
| `plates.track` | record | per tracked object | `blur/2` | box per frame for blur, no text unless OCR is on |
| `fatigue.risk` | 0–1 | 1/min | `fat/1` | proxy, see [scoring-and-ml.md §5](scoring-and-ml.md#5-fatigue-proxy-vs-real-signals) |

## Naming rules

- `source.quantity[_unit_if_ambiguous]`, lower snake case.
- Raw signals keep the platform's axes (phone frame). Only `veh.*` is in the vehicle frame. It keeps today's app convention (longitudinal +forward, lateral +right, vertical +up), written in the manifest as `"frame": "FRU"`. The ISO 8855 / SAE axes (z down) are not used.
- A derived signal changes name or version when its meaning changes, never silently.
