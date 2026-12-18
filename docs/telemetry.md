# Telemetry and g-meter

## g-meter ✅ / 🧪

- g-g circle (front/back × lateral) in the Drive theme and the telemetry widget. Live whenever the camera is visible, recorded only while recording.
- Before the car axis is learned it shows a ring.
- Max over 5 s and the impact threshold; tapping it changes the mode's impact sensitivity.

## Vehicle axis learning

`src/lib/vehicleFrame.ts`: learns the "forward" axis from GPS speed changes on straight roads (≥ 12 samples), gravity with a slow filter (τ ≈ 12 s). If the phone is moved by more than 12°, it re-learns. State saved in `Documents/vehicle-frame.json`.

Proposed `vf/2` (mount rotation from stops, least-squares forward axis, grade separated from acceleration): 🚧 [scoring-and-ml.md](scoring-and-ml.md#1-vehicle-axis-learning-horizon-and-grade).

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

Data contract for raw vs derived signals, time base and missing values: 🚧 [schema.md](schema.md), [signals.md](signals.md), [sensors-obd-audit.md](sensors-obd-audit.md).

## Export

- *Clip details (ⓘ) → Telemetry CSV*.
- Full data in the evidence pack (`date.csv`, `semne.csv`, `numere.csv`) and in Trips (CSV per second, PDF).
