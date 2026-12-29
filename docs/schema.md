# Data Contract & Schema (v1)

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

Authoritative local data contract for telemetry, OBD-II logs, tracks, and evidence manifests (`src/lib/schema.ts`). All files stay 100% on-device.

## Timestamps & Clock Domains

| Field | Domain | Units | Purpose |
|---|---|---|---|
| `at_ms` / `at` | Wall-clock UTC | `ms` since epoch | UI display, journal entries, Telegram timestamps |
| `mono_ns` / `atMono` | Monotonic clock | `ns` | Sensor fusion (IMU + GPS + OBD), RTT latency, immune to NTP/DST jumps |
| `ms` / `t` | Segment-relative | `ms` from segment start | Video/subtitle/overlay synchronization |
| `gps_t` | GNSS fix time | `ms` since epoch | Speed delta-V for `VehicleFrame` axis learning |
| `rtt_ms` | OBD round-trip | `ms` | `ObdBudget` polling scheduler & stale detection |

## Sampling Rates (Hz)

- **IMU (Accelerometer + Gyroscope)**: ~50 Hz raw input -> downsampled to **5 Hz** (`200 ms` slots) in `src/lib/telemetry.ts` circular buffer (10 h capacity) and **1 Hz** in exported `date.csv`.
- **GNSS (Location)**: **1 Hz** (`speed_ms`, `lat`, `lon`, `alt_m`, `head_deg`, `acc_m`).
- **OBD-II (ELM327)**: Dynamic budget-scheduled (`src/lib/obd/budget.ts`), fast tier (RPM, speed, throttle) up to ~5–12 Hz total adapter budget, medium/slow tiers (coolant, voltage, fuel) at 2–30 s intervals.

## Raw vs. Derived Signal Separation

- **Raw**: Direct sensor readings (`lat`, `lon`, `alt_m`, `head_deg`, `acc_m`, `speed_ms`, raw OBD `pid` + `raw_hex` + `value`).
- **Derived**: Computed values (`lon_g`, `lat_g`, `vert_g`, `horiz_g` projected through `VehicleFrame`, `driverScore`, `grade %`, `active_speed_limit`, `potholeLevel`). Derived values are never fed back as raw sensor inputs.

## Missing Values (`null` vs `NaN`)

- `null` / empty CSV cell (`""`): Sensor disconnected, GPS fix unavailable, or PID unsupported.
- `NaN` / `Infinity`: Invalid arithmetic result; **always filtered out** by `sanitizeCsvNumber()` before CSV serialization so `NaN` never appears on disk.

## Versioned CSV Formats (`schema_v = 1`)

### Telemetry (`date.csv`)

```csv
schema_v,ms,at_ms,mono_ns,lon_g,lat_g,vert_g,horiz_g,speed_ms,lat,lon,alt_m,head_deg,acc_m,speed_src
1,1000,1766148171000,98412000000,-0.042,0.015,0.008,0.045,13.89,44.426767,26.102538,85.2,182.4,4.5,gps
```

- Units: `g` (9.80665 m/s²), `m/s`, degrees (`lat`, `lon`, `head_deg`), meters (`alt_m`, `acc_m`).
- `speed_src`: `gps` | `obd` | `none`.

### OBD-II (`obd.csv`)

```csv
schema_v,ms,mono_ns,pid,raw_hex,value,unit,quality,rtt_ms
1,1050,98462000000,010C,410C1AF8,1726.000,rpm,ok,42
```

- `quality`: `ok` (fresh within tier) | `stale` (expired > 2 periods) | `hold` (retained briefly after connection drop).

## JSON Manifest (`manifest.json` in Evidence Pack)

- `schemaVersion`: `1`
- `createdAt`: ISO-8601 timestamp
- `verified`: boolean (`true` if all segment SHA-256 hashes and `lant_amprente.jsonl` hash chain verify)
- `files`: array of `{ name, sha256, bytes }`.
