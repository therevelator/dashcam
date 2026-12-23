# Telemetry and g-meter

## g-meter ✅ / 🧪

- g-g circle (front/back × lateral) in the Drive theme. In the other themes the separate g-g widget appears only when the theme's own g-force panel is off (*G-force* hidden); it has a fixed place, on the left. Live whenever the camera is visible, recorded only while recording.
- Before the car axis is learned it shows a ring.
- Max over 5 s and the impact threshold; tapping it changes the mode's impact sensitivity.

## Vehicle axis learning

`src/lib/vehicleFrame.ts`: learns the "forward" axis from GPS speed changes on straight roads (≥ 12 samples), gravity with a slow filter (τ ≈ 12 s). If the phone is moved by more than 12°, it re-learns. State saved in `Documents/vehicle-frame.json`.

## Telemetry buffer

`src/lib/telemetry.ts`: 10 h ring buffer, 5 samples/s: `[ms, front/back, lateral (+right), vertical, horizontal, pitch, roll]` (pitch and roll are missing in older recordings). Stored in each clip's track (`tele`) and in the journal every second.

## Pitch and roll 🧪

`src/lib/attitudeCore.ts` (filter) and `src/lib/attitude.ts` (sensors): one source for the HUD, the horizon level, the Live page and the trip history.

- Angles of the **phone** relative to gravity, on its own axes. Pitch = where the rear camera points (+ up). Roll = rotation around the camera axis (+ right), measured from the nearest upright position (portrait or either landscape), which only changes past 60°. Flat phone: no roll.
- Gyroscope for fast changes, accelerometer for the true vertical and for the gyro bias. While braking, accelerating or cornering (GPS speed, gyro × speed, or an accelerometer change the gyro did not see) the accelerometer is almost ignored. Without a gyroscope it is a 1 s accelerometer filter.
- They include the mounting angle and the road slope.
- History: *Trips → trip details*, the current trip on the Drive screen, clip details, the trip PDF and `raport.pdf`. Needs `sensors.telemetry`.
- Check: `node --experimental-strip-types tools/attitude/check_attitude.mts`.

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
