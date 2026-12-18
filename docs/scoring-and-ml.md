# Driver & Data Intelligence: scoring and ML

Status: 🚧 **proposal**. Current behaviour is in [driving.md](driving.md#driver-score) and [telemetry.md](telemetry.md); code in `src/lib/vehicleFrame.ts`, `harshEvents.ts`, `score.ts`, `potholes.ts`, `src/hooks/useDrivingSensors.ts`. This page proposes practical, explainable logic. No black-box models for scoring: every number must be traceable to events the driver can see on a map and in a clip.

Signals and units: [signals.md](signals.md). Event format: [schema.md §6](schema.md#6-events-eventsjsonl).

## 1. Vehicle axis learning, horizon and grade

### Today (found in code)

- Forward axis learned from GPS speed changes on straight road (≥ 12 moments, |Δv| ≥ 0.8 m/s, yaw ≤ 4°/s). Gravity from an LPF with τ ≈ 12 s. Re-learn after > 12° phone movement held 5 s.
- Weakness 1: a sustained acceleration (motorway merge, 0.2 g for 8–10 s) leaks into the "gravity" estimate (τ = 12 s), so `a_long` is underestimated and the horizon tilts.
- Weakness 2: long grades. On a 6 % descent the LPF gravity rotates by 3.4°, which is correct for "gravity" but the app can't tell grade from mount pitch, so the horizon level and grade display drift.

### Proposal `vf/2`

1. **Mount rotation is fixed; grade varies.** Estimate the mount rotation `R_mount` (phone → vehicle) only when the car is **stopped** (speed < 0.5 m/s for ≥ 3 s, gyro norm < 0.02 rad/s): accelerometer mean = gravity in phone frame. Stops on a slope bias it, so keep a robust running median over many stops (≥ 5 stops, weighted by 1/|grade_from_map_or_baro|).
2. **Forward axis**: least-squares fit over all straight-road samples of `f_phone(t)` projected on the horizontal plane vs. `dv/dt` from GNSS Doppler speed (or OBD speed). Solve for the yaw angle ψ that maximises correlation; accept when R² ≥ 0.8 over ≥ 30 s of excitation. This replaces "12 moments" with a fit that has a quality number.
3. **Separate acceleration from grade** with three estimates fused in a small Kalman filter (state: grade θ, accel bias b):
   - IMU: `f_long = a + g·sin θ` (specific force along forward axis)
   - Kinematic: `a = dv/dt` from GNSS Doppler (1 Hz, low noise) or OBD (2–5 Hz, quantised to 1 km/h → differentiate over ≥ 1 s)
   - Barometer / GNSS altitude: `sin θ ≈ (dh/dt) / v` when v > 5 m/s (barometer: 0.1 m noise, drifts with weather and ventilation; good for 5–30 s windows)
   - → `θ = asin((f_long − dv/dt) / g)`, smoothed; `a_long_true = f_long − g·sin θ`.
4. **Horizon level** = roll and pitch of `R_mount` (not of the instantaneous gravity), so it doesn't move on hills.
5. Output confidence: `vf.conf` = f(R², number of stops used, time since mount moved). Events computed with `vf.conf < 0.6` are flagged `low_confidence` and **don't count in the score**.

Test: synthetic IMU traces (constant 6 % grade + 0.25 g pulses) in Node; then a known hill with the phone in a fixed mount, comparing `grade_pct` to map elevation.

## 2. Jerk, harsh braking / acceleration, cornering

### Signal processing

- Input: `a_long_true`, `a_lat` at 100 Hz (from the sensor hub), low-pass 2nd-order Butterworth 3 Hz (removes engine / road vibration and mount resonance 10–25 Hz).
- Jerk: `j = d(a_long)/dt` on the filtered signal, central difference over 100 ms.
- Lateral cross-check: `a_lat_gyro = v · yaw_rate`; `a_lat_imu` from accelerometer. Use the gyro one when they disagree by > 0.15 g (phone not level, mount slipping).

### Event definitions (`harsh/2`)

| Event | Enter | Exit | Min duration | Min speed | Today |
|---|---|---|---|---|---|
| Harsh brake | `a_long_true ≤ −3.4 m/s²` (≈ 0.35 g) | > −2.4 m/s² | 300 ms | 10 km/h at start | 0.3 g (score), 0.45–0.75 g saves clip |
| Severe brake | `≤ −5.9 m/s²` (0.6 g) or `jerk ≤ −10 m/s³` with ≤ −3.4 | | 200 ms | | |
| Harsh accel | `≥ 2.9 m/s²` (0.3 g) **and** Δv ≥ 2.5 m/s within the event | < 2.0 | 500 ms | | 0.3 g + GPS +9 km/h |
| Harsh corner | `|a_lat| ≥ 3.9 m/s²` (0.4 g), speed-dependent: ≥ 0.45 g under 30 km/h | < 2.9 | 500 ms | 20 km/h | 0.4 g |
| Combined (brake in curve) | `sqrt(a_long² + a_lat²) ≥ 4.4 m/s²` | | 300 ms | | — |

- Hysteresis (enter/exit thresholds) prevents one long braking from becoming three events. Merge events of the same type < 3 s apart (exists: `MERGE_MS = 3000`).
- Thresholds are **starting values** from common telematics practice; they must be tuned on recorded trips (see §7). Don't claim they match any insurer.
- Each event stores peak, duration, Δv, peak jerk, grade, speed, limit, and the clip offset.

## 3. Potholes with false-positive filtering

### Today (found in code)

Vertical peak above 0.9 / 0.6 / 0.4 g (sensitivity 1–3) at 20 Hz, window 250 ms, ≥ 15 km/h, 1 s cooldown; merge within 15 m. No filter for speed bumps, tram tracks or rail crossings.

### Proposal `pot/2`

Run at 100 Hz on the sensor hub. Features over a 400 ms window around the peak:

| Feature | Pothole | Speed bump / hump | Tram / rail crossing, expansion joint |
|---|---|---|---|
| First vertical excursion | **down** then up (wheel drops) | **up** first | up/down short, symmetric |
| Duration of main pulse | 20–60 ms | > 120 ms at < 40 km/h | 10–30 ms |
| Roll rate (gyro around forward axis) | **high** (one side) | low (both wheels) | low (both wheels) |
| Pitch-rate double pulse at `Δt = wheelbase / v` (~2.6 m / v) | yes | yes | yes |
| Speed before | any | usually decelerating to < 30 km/h | any |
| OSM nearby (≤ 15 m on matched way) | — | `traffic_calming=*` | `railway=level_crossing`, `railway=tram` crossing or along the way, `bridge=yes` ends |

Rules:

1. Candidate if `|a_vert|` peak-to-peak / speed-normalised (`a_pp / max(v, 5)`) exceeds the sensitivity threshold **and** the double pulse at the wheelbase delay is present (rejects single phone knocks and mount rattle).
2. Classify: `pothole` if down-first **and** roll-rate peak ≥ 0.25 rad/s; `speed_bump` if up-first and long; `crossing` if OSM says so or both-sides symmetric short pulse.
3. Only `pothole` goes to the pothole map. `speed_bump` and `crossing` are events (useful later) but not potholes.
4. **Confirmation**: a new pothole is "unconfirmed" (grey) until hit on ≥ 2 separate passes within 30 days, or one hit with `a_pp ≥ 1.6 g`. Each pass over the location **without** a hit (within 10 m along the matched way; lane position can't be resolved with phone GNSS) lowers confidence; after 3 clean passes it is hidden.
5. Severity from speed-normalised value, not raw g (a 0.8 g hit at 20 km/h is a worse pothole than 0.8 g at 90 km/h).

Limitations to write in the UI: phone mount stiffness changes amplitude a lot; values are comparable only for the same car + mount. Wheelbase default 2.6 m, editable per car profile (VIN).

## 4. Overspeed

- Use `active_speed_limit` from the TSR state machine ([tsr.md](tsr.md)) only when `confidence ≥ 0.8`. Otherwise the speed component is "not measured" for that stretch (today: measured only if a limit was recognised; keep that, but per stretch).
- Severity integral instead of "% of time": `S = Σ Δt · max(0, v − (L + tol)) / L` over the trip, tol = max(5 km/h, 5 % of L). Episodes: start after 5 s over, end after 3 s under.
- Speed source: GNSS Doppler (true speed). Don't apply the dashboard over-read; the driver sees a higher number on the cluster than the app, which is in their favour, and the UI should say so.

## 5. Fatigue: proxy vs real signals

Be explicit in the UI: **today the app measures time, not fatigue.**

| Level | Signal | Available | Quality |
|---|---|---|---|
| Proxy (today) | continuous driving time > 2 h without a 15 min stop | ✅ | weak, but standard advice |
| Proxy | time of day (circadian dips 02:00–06:00, 14:00–16:00) | easy | weak |
| Proxy | monotony: motorway, constant speed, low traffic for > 45 min | GNSS + map class | weak |
| Vehicle-based | steering micro-corrections: yaw-rate reversal rate at stable speed on straight motorway (> 80 km/h, curvature from map ≈ 0); rising reversal rate + occasional large corrections | gyro | **experimental**, noisy on phone mounts, must be per-driver baseline |
| Vehicle-based | lane departures | needs lane detection | not available |
| Vehicle-based | speed variability (std of speed on cruise) | GNSS/OBD | weak |
| Driver-based | eye closure (PERCLOS), yawns, head nod from the front camera | multi-cam phones only (Fold 8 yes, Note 8 no) | strongest, but heavy privacy cost, needs a face landmark model, IR at night not available |

Proposal `fat/1`: a risk score 0–1 = logistic of (time-on-task, circadian, monotony, optional steering reversal z-score vs the driver's own first 30 min). Output "elevated risk, take a break" — never "you are drowsy". Front-camera PERCLOS only as an opt-in experiment, processed on device, no frames stored, and never on by default.

## 6. Driver score `score/2`

### What changes vs `score/1`

- Exposure-normalised with a smooth curve instead of linear deductions that hit 0 fast: component score `= 100 · exp(−k · rate)`, rate per 100 km (min distance 5 km, as today). Example: harsh brakes with k = 0.15 → 1/100 km = 86, 3/100 km = 64, 6/100 km = 41.
- Only events with `confidence ≥ 0.6` and not `low_confidence` count.
- Every deduction is written to a **ledger**.

### Weights (unchanged unless real data says otherwise)

| Component | Weight | Input | k / rule |
|---|---|---|---|
| Speed vs limit | 30 | severity integral S (per hour of driving with a known limit) | `100·exp(−8·S_per_h)` |
| Braking | 20 | harsh + 2× severe brakes / 100 km | k = 0.15 |
| Acceleration | 10 | harsh accel / 100 km | k = 0.10 |
| Cornering | 10 | harsh corners + combined / 100 km | k = 0.10 |
| Impacts | 10 | impacts (not potholes) | −50 each (as today) |
| Stop / Yield | 10 | % respected (as today) | |
| Fatigue + night | 10 | as today, plus `fatigue_risk` events | |

Missing components are left out and the weights renormalised (as today). The UI shows which components were measured.

### Ledger (`score.json`)

```json
{
  "schema": "dashcam.score/2.0",
  "trip_id": "20261218-081502-a3f9",
  "total": 78,
  "distance_km": 23.4,
  "components": [
    {"key": "brakes", "weight": 20, "score": 64, "measured": true, "rate_per_100km": 3.0,
     "deductions": [
       {"event": "ev_20261218_081733_0007", "type": "harsh_brake", "t_wall": "08:17:33", "peak_g": 0.48, "speed_kmh": 51, "clip": "IMPACT_20261218_081720.mp4#t=13"},
       {"event": "ev_20261218_082201_0011", "type": "harsh_brake", "t_wall": "08:22:01", "peak_g": 0.37, "speed_kmh": 38, "clip": null}
     ]},
    {"key": "speed", "weight": 30, "score": 81, "measured": true, "coverage_pct": 74,
     "deductions": [{"event": "ev_…", "type": "overspeed_episode", "duration_s": 42, "max_over_kmh": 17, "limit_kmh": 50, "limit_source": "sign", "limit_conf": 0.94}]},
    {"key": "signs", "weight": 10, "score": null, "measured": false, "why": "no Stop or Yield sign recognised"}
  ],
  "excluded": [{"event": "ev_…", "type": "harsh_corner", "reason": "low_confidence: mount moved 40 s before"}]
}
```

UI: tap a component → list of events with time, map pin and "play clip at this moment". The `excluded` list is shown too, so the driver can see we didn't count them.

## 7. ML where it helps (and where not)

| Task | Approach | Why |
|---|---|---|
| Scoring, harsh events | rules (above) | must be explainable and stable across app versions |
| Pothole vs bump vs crossing | rules first; later a tiny gradient-boosted tree on the §3 features, trained on labelled events | features are physical, easy to inspect |
| Signs, plates, faces | CNN detectors (LiteRT / Core ML) | see [tsr.md](tsr.md), [blur-pipeline.md](blur-pipeline.md) |
| Fatigue from steering | per-driver statistics, no model | not enough labelled data |

Labelling loop: Developer build only (`DEV_TOOLS`), a "wrong event" button on each event writes a label next to the trip. Labels never leave the phone unless exported by hand.

## 8. Test plan

| Test | How | Pass |
|---|---|---|
| Grade separation | Node synthetic traces; real hill drive | grade error ≤ 1.5 pp vs map, `a_long_true` RMS error ≤ 0.3 m/s² vs `dv/dt` |
| Harsh events | 10 scripted brakes (5 harsh, 5 normal) on an empty road, Fold 8 + iPhone | ≥ 9/10 classified right on each phone |
| Potholes | 3 known potholes, 2 bumps, 1 tram crossing, 5 passes each | potholes ≥ 80 % hit, bumps/crossings 0 on the pothole map |
| Score stability | re-score 20 stored trips after a change | ledger diff reviewed; no total changes > 5 without a ledger reason |
