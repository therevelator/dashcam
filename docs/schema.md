# Data Contract & Schema (v1)

## Timestamps
- `at`: Wall time (ms since epoch), used for UI and journal.
- `atMono`: Monotonic clock (ns), used for sensor fusion (IMU + GPS + OBD).
- `t`: Relative time from segment start (ms).

## Signal Types
- **Raw**: Direct sensor output (G-force, RPM, GPS coords).
- **Derived**: Calculated values (Driver score, grade %, filtered speed).

## CSV Formats

### Telemetry (`date.csv`)
`ms, lon_g, lat_g, vert_g, horiz_g, speed_ms, lat, lon, alt, head, accuracy`
- `null` / empty: Data missing or sensor disconnected.
- `NaN`: Invalid calculation (filtered out before write).

### OBD (`obd.csv`)
`ms, pid, raw_hex, value, unit, quality`
- `quality`: `ok` | `stale`.

## JSON Manifest (`manifest.json`)
Includes SHA-256 hashes for all segment files and a `verified` boolean indicating if the chain is intact.
