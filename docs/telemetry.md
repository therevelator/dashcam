# Telemetry and g-meter

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## g-meter ✅ / 🧪

- On the camera screen g-force is part of the theme (panel, dial or text line) and is shown or hidden with one switch, *G-force*. The g-g circle (front/back × lateral) is on the Dashboard and in the trip details. Recorded only while recording.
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
- Full data in the evidence pack (`date.csv`, `semne.csv`) and in Trips (CSV per second, PDF).
