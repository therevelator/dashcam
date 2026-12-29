# Scoring & On-Device Driver Intelligence

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

All sensor fusion, calibration, event detection, and scoring run **100% on-device** with zero cloud ML.

## 1. Vehicle Axis Learning (`src/lib/vehicleFrame.ts`)

Phone mounts vary in orientation. `VehicleFrame` learns the car's axes `(forward, right, up)` in phone coordinates:
- **Up (`up`)**: Low-pass filtered static gravity vector (or user-calibrated level).
- **Forward (`fwd`)**: Learned from straight-line GNSS acceleration/braking (`speed >= 3 m/s`, `|dV/dt| >= 0.8 m/s²`, `yaw <= 4°/s`). Requires `LEARN_NEEDED = 12` clean samples.
- **Re-learn trigger**: If the phone shifts in its mount (static gravity rotates by `> 12°` for `5 s`), the learned forward axis is reset and re-learned automatically.

## 2. Horizon Level (`src/components/hud/HorizonLevel.tsx`)

- **Auto mode**: Uses the phone's pitch and roll from `src/lib/attitude.ts` (see [telemetry.md](telemetry.md#pitch-and-roll-)); saving stores the measured vertical as the `VehicleFrame` reference.
- **Calibrated mode**: Locks the reference gravity vector when the car is parked on level ground.

## 3. Harsh Driving & Kinematics (`src/lib/harshEvents.ts`, `src/lib/impactDetector.ts`)

For the score and the trip figures, counted after the trip from telemetry (or GPS speed and heading without it):

- **Hard Braking**: longitudinal `<= -0.50 g`, counted only when GPS speed drops too, at `0.30 g` or more (ignored `< 7 km/h`). `0.60 g` and up costs double.
- **Hard Acceleration**: longitudinal `>= +0.45 g`, confirmed by a GPS speed rise.
- **Sharp Cornering (Lateral G)**: `|lat_g| >= 0.47 g`, confirmed by the GPS heading.
- The live detectors (journal entries, *Monitoring* alerts) keep their own lower thresholds (acceleration `0.3 g`, turns `0.4 g`, braking per `useHardBrake`). They count in the score only when nothing was recorded; braking also when there is only GPS.
- **Impact Detection (`src/lib/impactDetector.ts`)**: High-rate accelerometer peak + duration + delta-V classification (`low` / `medium` / `high`).

## 4. Pothole Detection & False-Positive Filtering (`src/lib/potholeDetector.ts`)

- **Input**: vertical acceleration without gravity (`vert_g`, 20 Hz) paired with GNSS coordinates.
- **Threshold**: peak `>= 1.2 / 0.9 / 0.75 g` (low / medium / high sensitivity).
- **False-positive filtering**:
  - Speed gate: ignored below `20 km/h`.
  - Road vibration: the peak must be `>= 4x` the vertical RMS of the previous `3 s`.
  - Shape: at most `180 ms` (3 samples) above half of the peak; longer swings are speed bumps or road waves.
  - From `2.5 g` up, the shock must be more vertical than horizontal, otherwise it is an impact.
- **Cooldown**: `2 s` after a pothole, `0.5 s` after a rejected shock.
- **Old data**: potholes saved below `0.75 g` are kept on disk but hidden (`listPotholes`, `readJournal`).
- **Deduplication**: Hits within `15 m` (`MERGE_M`) are merged; hits within `20 s` (`sameRun`) are not double-counted for front + rear axles.

## 5. Fatigue Proxy (`src/lib/score.ts`, `src/hooks/useDrivingSensors.ts`)

- Continuous driving `> 120 min` without a `>= 15 min` break triggers a fatigue toast + beep.
- **Agitation proxy**: Triggers after `1 h` if harsh events in the last `30 min` are `>= 4` and at least `2x` the first `30 min`.

## 6. Explainable Driver Score (`src/lib/score.ts`)

Starts at 100 per component; unmeasured components (e.g., no recognized speed limits on a trip) are excluded (`score: null`) rather than skewing the average.

| Component | Weight | Rule |
|---|---|---|
| Speed vs. Limit | 10% | `-1` pt per 1% of the judged time spent `10–20 km/h` over the limit, `-5` pts per 1% above `20 km/h`. Runs under `5 s` and the first `10 s` after a drop in the limit are free. Limit = the higher of sign and map; `30` and lower, and limits only estimated, are not judged (`src/lib/speedJudge.ts`) |
| Braking | 20% | `-4` pts per hard brake (`>= 0.5 g`, confirmed by GPS at `0.3 g`) per 100 km (min 20 km), `-8` from `0.6 g` |
| Acceleration | 20% | `-3` pts per hard accel (`>= 0.45 g`, confirmed by GPS) per 100 km |
| Lateral G | 20% | `-3` pts per sharp turn (`>= 0.47 g`, confirmed by GPS) per 100 km |
| Impacts | 20% | `-50` pts per impact after which the car's speed dropped sharply |
| Fatigue & Night | 10% | `-10` pts per 30 min over 2 h continuous (max `-60`); `-0.4` pts per 1% night driving 22:00–06:00 (max `-40`) |

Stop / Yield checks are listed in the trip journal but are not part of the score. When weights or rules change, raise `SCORE_VERSION`: scores saved in the trip index are then recalculated once, and those in `trips.json` whenever they are read.

Every deduction includes human-readable `why[]` reasons and `moments[]` timestamps.
