# Telemetry and g-meter

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## g-meter ✅ / 🧪

- On the camera screen g-force is part of the theme (panel, dial or text line) and is shown or hidden with one switch, *G-force*. The g-g circle (front/back × lateral) is on the Dashboard and in the trip details. Recorded only while recording.
- Before the car axis is learned it shows a ring.
- Max over 5 s and the impact threshold; tapping it changes the mode's impact sensitivity.

## Vehicle axis learning

`src/lib/vehicleFrame.ts`: learns the "forward" axis from GPS speed changes on straight roads (≥ 12 samples), the vertical comes from the pitch and roll filter below (without it, a slow filter, τ ≈ 12 s). If the phone is moved by more than 20° it re-learns, the saved level included; a steep ramp is not a moved phone. State saved in `Documents/vehicle-frame.json`.

## Telemetry buffer

`src/lib/telemetry.ts`: 10 h ring buffer, 5 samples/s: `[ms, front/back, lateral (+right), vertical, horizontal, pitch, roll]` (pitch and roll are missing in older recordings). Stored in each clip's track (`tele`) and in the journal every second.

## Pitch and roll 🧪

`src/lib/attitudeCore.ts` (filter) and `src/lib/attitude.ts` (sensors): one source for the HUD, the horizon level, the Live page and the trip history.

- Angles of the **phone** relative to gravity, on its own axes. Pitch = where the rear camera points (+ up). Roll = rotation around the camera axis (+ right), measured from the nearest upright position (portrait or either landscape), which only changes past 60°. Flat phone: no roll.
- Gyroscope for fast changes, accelerometer for the true vertical and for the gyro bias. While braking, accelerating or cornering (GPS speed, gyro × speed, or an accelerometer change the gyro did not see) the accelerometer is almost ignored, but for 12 s at most: the gyro alone drifts. While the car stands still the gyro error is read directly. Without a gyroscope it is a 1 s accelerometer filter.
- Sampling: `patches/expo-sensors` asks Android for 100 readings per second (without the high-rate permission Expo falls back to about 5 on Android 12+) and gives the **mean** of the gyro readings between two events. Single readings of a vibrating holder add up to tens of degrees. On iOS the gyro is read every 10 ms (`GYRO_MS`). The interval is global in expo-sensors: every accelerometer listener asks for 50 ms, Live included.
- They include the mounting angle and the road slope.
- History: *Trips → trip details*, the current trip on the Drive screen, clip details, the trip PDF and `raport.pdf`. Needs `sensors.telemetry`.
- Check: `node --experimental-strip-types tools/attitude/check_attitude.mts`.

## G-meter

The *G-force* tile (`src/hooks/useGForce.ts`): the **horizontal** force (accelerating, braking, cornering), smoothed over 0.2 s, and its maximum over the last 5 s. Slopes and bumps do not count. The clip track and *Max g-force* keep the total shock (difference from 1 g).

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
