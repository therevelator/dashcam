# Data contract (`dashcam.data` v1)

Status: 🚧 **proposal**. Today the app writes `TeleTuple` arrays (5 Hz, vehicle frame only), clip tracks (`track.ts`), the journal (`journal.ts`), OBD logs every 2 s and CSVs with ad-hoc columns (`date.csv`, `semne.csv`, `numere.csv`, trip CSV). This page defines one versioned contract for raw telemetry, derived signals and events. The signal list itself is in [signals.md](signals.md).

## 1. Principles

1. **Raw is immutable, derived is recomputable.** Raw streams are what a sensor gave us. Derived streams carry the algorithm name + version that produced them. A new algorithm version can re-derive old trips if the raw is still there.
2. **One time base**: `t_mono_ns` everywhere (see [sensors-obd-audit.md §3](sensors-obd-audit.md#3-time-base-fixes-g1)). Wall and GPS time are reconstructed from `clock_anchor` records.
3. **SI units in storage**: m, s, m/s, m/s², rad/s, Pa, °C, V, deg for angles that people read (lat/lon/heading). Conversions (km/h, g, mph) happen only in UI and in "human" CSV exports.
4. **Missing ≠ zero.** Explicit rules below.
5. **Versioned**: `schema` field in every file, semantic versioning (`MAJOR.MINOR`). MINOR = new optional fields (readers must ignore unknown fields). MAJOR = renamed / removed / changed meaning.

## 2. Trip folder layout

```
Documents/trips/<trip_id>/
  manifest.json            # capabilities, versions, rates, clock anchors
  raw/
    imu.csv.gz             # 100 Hz around events (±30 s), 10 Hz decimated otherwise
    gnss.csv               # 1 Hz (or device rate)
    baro.csv               # 5 Hz
    mag.csv                # 5 Hz, only if present
    obd.csv                # one row per response
    camera_frames.csv      # per analysed frame: timestamp, exposure, iso, blur metric
  derived/
    vehicle.csv            # 10 Hz: a_long, a_lat, a_vert, jerk, grade, yaw_rate
    tsr_raw.jsonl          # sign_detected_raw, one line per detection
    speed_limit.csv        # active_speed_limit timeline (state changes only)
  events.jsonl             # one event per line
  score.json               # driver score + deduction ledger
```

`trip_id` = `YYYYMMDD-HHMMSS-<4 hex>` (local wall time at start + random). Clips keep their own names; events link to clips by file name + offset.

Storage estimate: IMU 10 Hz × 7 cols ≈ 2.5 MB/h uncompressed (~0.8 MB gz); full-rate windows add ~60 KB per event. GNSS ≈ 0.4 MB/h. OBD ≈ 1–3 MB/h at 4 req/s. Acceptable next to video (≈ 4–8 GB/h).

## 3. `manifest.json`

```json
{
  "schema": "dashcam.manifest/1.0",
  "trip_id": "20261218-081502-a3f9",
  "app": {"version": "1.0.0+60", "platform": "android", "build": "release"},
  "device": {"model": "SM-F976B", "os": "Android 16", "soc": "Snapdragon 8 Elite", "thermal_api": true},
  "clock_anchors": [
    {"t_mono_ns": 81234000000000, "t_wall_ms": 1797574502000, "t_gps_ms": 1797574501987, "tz": "Europe/Bucharest"}
  ],
  "streams": {
    "imu":  {"requested_hz": 100, "measured_hz": 98.7, "accel_type": "TYPE_ACCELEROMETER", "gyro": true},
    "gnss": {"requested_hz": 1, "measured_hz": 1.0, "provider": "fused"},
    "baro": {"present": true, "measured_hz": 4.9},
    "mag":  {"present": true, "used_for_heading": false},
    "obd":  {"transport": "ble", "adapter": "vLinker MC+", "protocol": "ISO 15765-4 CAN 11/500", "vin_hash": "sha256:…", "gateway_limited": false, "tiers_hz": {"A": 3, "B": 0.5, "C": 0.1}}
  },
  "algorithms": {
    "vehicle_frame": "vf/2.0", "harsh": "harsh/2.0", "pothole": "pot/2.0",
    "tsr_detector": "signs-model-v3/det", "tsr_classifier": "signs-model-v3/cls", "tsr_fusion": "tsrfsm/1.0",
    "score": "score/2.0"
  },
  "mount": {"learned": true, "learned_at_mono_ns": 81240000000000, "rotation_quat": [0.99, 0.01, -0.12, 0.03]},
  "degradations": 2
}
```

`vin_hash` is a salted hash, never the raw VIN in exported files (see [privacy-security.md](privacy-security.md)).

## 4. Missing values

| Situation | CSV | JSON | Example |
|---|---|---|---|
| Not measured / sensor absent | empty field | `null` | no barometer |
| Measured but invalid (out of range, parse error) | empty field + `q` flag | `null` + `"q":"invalid"` | OBD returned `?` |
| Stale (older than 2× expected period) | value + `q=stale` | value + `"q":"stale"` | OBD after disconnect, ≤ 2 s |
| Real zero | `0` | `0` | speed when stopped |

- **Never write `NaN` or `Infinity`** to files. `NaN` stays an in-memory convention (as in `pids.ts`) and is converted to `null` at the writer.
- Quality column `q` per row: `ok` (default, may be omitted), `stale`, `invalid`, `interp` (interpolated), `dr` (dead reckoning).
- Booleans: `0`/`1` in CSV, `true`/`false` in JSON.

## 5. CSV conventions

- UTF-8, `,` separator, `.` decimal, header line, no thousands separator. (The current Romanian exports use `;`. Keep those for "human" exports opened in Excel with RO locale; machine files use this contract.)
- First column always `t_mono_ns` (integer). Optional `t_wall_ms` for convenience in human exports.
- Fixed decimals per unit to keep files small: m/s² 3 decimals, rad/s 4, deg 6 for lat/lon, 1 for heading.

### `raw/imu.csv`

```csv
t_mono_ns,ax,ay,az,gx,gy,gz,q
81234010000000,0.142,9.731,1.208,0.0012,-0.0031,0.0207,
81234020000000,0.151,9.744,1.199,0.0010,-0.0029,0.0211,
```
Phone frame, m/s² and rad/s, as delivered (gravity included).

### `raw/gnss.csv`

```csv
t_mono_ns,t_gps_ms,lat,lon,alt_m,h_acc_m,v_acc_m,speed_mps,speed_acc_mps,course_deg,course_acc_deg,sats,mock,q
81234500000000,1797574501987,44.426767,26.102538,82.4,3.8,6.0,13.42,0.4,87.3,4.0,17,0,
```

### `raw/obd.csv` (one row per response)

```csv
t_req_mono_ns,t_resp_mono_ns,latency_ms,mode,pid,raw_hex,key,value,unit,q
81235000000000,81235142000000,71,01,0D,410D2E,speed,12.78,m/s,
81235000000000,81235142000000,71,01,0C,410C1AF8,rpm,1726,rpm,
81235200000000,,,01,05,,coolant,,degC,invalid
```
Multi-PID answers produce one row per PID with the same `t_req` / `t_resp`. Sample time = `(t_req + t_resp) / 2`.

### `derived/vehicle.csv` (10 Hz)

```csv
t_mono_ns,a_long,a_lat,a_vert,jerk_long,grade_pct,yaw_rate,speed_mps,speed_src,q
81236000000000,-2.941,0.312,0.044,-4.20,1.8,0.0213,15.10,gnss,
```
`speed_src`: `gnss|obd|fused|dr`.

## 6. Events (`events.jsonl`)

Every event has the same envelope:

```json
{
  "schema": "dashcam.event/1.0",
  "id": "ev_20261218_081733_0007",
  "type": "harsh_brake",
  "t_mono_ns": 81291000000000,
  "t_start_mono_ns": 81290400000000,
  "t_end_mono_ns": 81291300000000,
  "pos": {"lat": 44.42711, "lon": 26.10892, "h_acc_m": 4.1},
  "speed_mps": 14.2,
  "algo": "harsh/2.0",
  "confidence": 0.86,
  "values": {"peak_a_long": -4.71, "peak_jerk": -9.8, "duration_s": 0.9, "dv_mps": -3.9},
  "context": {"grade_pct": -2.1, "speed_limit_kmh": 50, "limit_conf": 0.93, "degraded": false},
  "clip": {"file": "IMPACT_20261218_081720.mp4", "offset_s": 13.0},
  "score_impact": {"component": "braking", "penalty": 2.5}
}
```

Event types v1: `harsh_brake`, `harsh_accel`, `harsh_corner`, `impact`, `possible_accident`, `pothole`, `speed_bump`, `overspeed_episode`, `stop_violation`, `fatigue_risk`, `tsr_limit_change`, `obd_disconnect`, `obd_dtc`, `degrade`, `clock_jump`, `mount_moved`.

### `derived/tsr_raw.jsonl` (per frame, before fusion)

```json
{"schema":"dashcam.tsr_raw/1.0","t_mono_ns":81300123000000,"frame":{"w":1920,"h":1080,"exp_ms":8.2,"iso":200,"blur_var":143.0},"tile":"R1","box":[0.812,0.214,0.861,0.301],"det":0.71,"cls":"limit_50","cls_p":0.97,"cls_top2":["limit_30",0.02],"px":52}
```

### `derived/speed_limit.csv` (state changes only)

```csv
t_mono_ns,active_kmh,source,confidence,state,reason,osm_way,dist_since_sign_m
81300500000000,50,sign,0.93,ACTIVE,vote,1234567,0
81340000000000,,none,0,EXPIRED,intersection_exit,1234590,640
```

See [tsr.md](tsr.md) for the state machine.

## 7. Migration from today's formats

| Today | Contract v1 | Migration |
|---|---|---|
| `TeleTuple [ms, lon, lat, vert, horiz]` in clip tracks | `derived/vehicle.csv` | keep reading old tracks; write both for one release |
| Journal OBD values every 2 s | `raw/obd.csv` per response | journal keeps its 2 s summary for UI |
| `date.csv` / `semne.csv` / `numere.csv` in the evidence pack | unchanged (human export) + `data/` folder with contract files | add, don't replace |
| `Date.now()` stamps | `t_mono_ns` + anchors | old data gets `t_mono_ns = null`, `t_wall_ms` kept |

## 8. Tests

- Writer unit tests (Node): `NaN → empty/null`, multi-PID rows, anchor interpolation across a simulated clock jump.
- Round trip: write trip → re-read → re-derive `vehicle.csv` from `raw/imu.csv` with the same algorithm version → identical within float tolerance.
- Schema check: a JSON Schema file per record type in `docs/schemas/` (to add with the implementation), validated in CI on fixture trips.
