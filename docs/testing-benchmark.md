# Test status scope and benchmark plan

Status: 🚧 **proposal**. Keeps the markers from [README.md](README.md#status-markers) (✅ / 🧪 / 🚧) and adds a short **scope** line that says *where* and *how long* something was confirmed.

## 1. Scope line

Format, right under a heading or as the last column of a table:

```
> scope: <marker> <device>/<OS>[/<dongle or accessory>] · <test> · <date> [· <build>]
```

| Field | Values | Example |
|---|---|---|
| marker | ✅ / 🧪 / 🚧 | ✅ |
| device | `Fold8`, `Note8`, `iPhone<model>` | `Fold8` |
| OS | `A16`, `A9`, `iOS18` | `A16` |
| dongle / accessory | adapter model, `noOBD`, `SD`, `PB` (power bank) | `vLinker-MC+` |
| test | `smoke` (it opens and works once), `drive<N>m` (N minutes of real driving), `park<N>h`, `soak<N>h` (continuous run), `unit`, `replay` (recorded data replayed in Node), `ci` (compiled only) | `drive45m` |
| date | ISO date | `2026-12-18` |
| build | CI build number | `b60` |

Rules:

- Several lines are allowed, one per device: confirming on Fold 8 says nothing about Note 8 or iPhone.
- ✅ requires at least `smoke` on a phone; a feature that runs during driving needs `drive≥30m` for ✅.
- A scope older than 10 builds that touched the feature's files turns back into 🧪. Whoever changes the code updates the line.
- `ci` and `unit` never give ✅.

Example for `obd.md`:

```markdown
## Connection
> scope: 🧪 —/—/— · ci · 2026-12-18 · b60
> scope: ✅ Fold8/A16/vLinker-MC+ · drive45m · 2027-01-05 · b71
> scope: 🧪 iPhone15/iOS18/vLinker-MC+ · smoke · 2027-01-06 · b71
```

## 2. Test devices and roles

| Device | Role | Limits to keep in mind |
|---|---|---|
| Galaxy Z Fold 8 | main: performance ceiling, multi-cam, Android 16 | thin chassis → thermal throttling earlier than a thick phone |
| Galaxy Note 8 (Android 9) | old-device floor: no multi-cam, API < 29 pipeline, NNAPI weak | no `live-fast` blur, TSR at 600 ms |
| iPhone (sideloaded IPA) | iOS path: Core ML / Metal, no background camera | no Live page video |

## 3. Common benchmark protocol

- **Conditions recorded every run**: ambient temperature, phone in mount on the windscreen or on a desk, sun on the phone (yes/no), charging (cable/none), screen brightness, battery % at start, build number.
- **Duration**: thermal results are meaningless under 20 minutes. Standard runs: 30 min desk with a replayed video (repeatable), 60 min real drive (realistic), 3 h soak for Parking.
- **Metrics collected by the dev build** (`DEV_TOOLS`, `devMetrics.ts`) into a CSV at 1 Hz: `t_mono_ns, batt_pct, batt_temp_c, thermal_state, cpu_freq_big (Android, if readable), frame_time_ms p50/p95 per pipeline, dropped_frames, rec_fps, tsr_hz, live_fps, mem_mb`.
- **Battery drain**: %/h at a fixed brightness, without charging (charging hides drain and adds heat). On iPhone use the same %/h from `UIDevice.batteryLevel` (1 % steps).
- **Repeatable input**: a set of 5 reference clips (day urban, day motorway, dusk, night urban, rain) at 4K30 and 1080p30, stored outside the repo. Desk benchmarks replay them through the same pipeline.

## 4. Blur

| Metric | How | Target Fold 8 | Target Note 8 | Target iPhone |
|---|---|---|---|---|
| Export speed (`export-strict`) | 60 s 4K30 reference clip → blurred 1080p | ≤ 90 s | ≤ 300 s | ≤ 90 s |
| Pass 1 detect fps | frames / s in pass 1 | ≥ 60 | ≥ 10 | ≥ 60 |
| `live-fast` added latency | camera timestamp → frame sent | ≤ 1 frame @ 15 fps | n/a | n/a (no Live video) |
| `live-fast` frame time p95 | per output frame | ≤ 20 ms | n/a | n/a |
| Recall plates (readable ones) | hand-labelled 600 frames from the reference clips, a plate counts if a human can read it in the original | ≥ 98 % frames blurred in `export-strict`; ≥ 93 % in `live-fast` | same | same |
| Recall faces | same, faces ≥ 20 px | ≥ 95 % / ≥ 85 % | | |
| False blur area | % of frame area blurred with no plate/face | ≤ 1 % | | |
| Thermal | 30 min continuous `live-fast` at 720p15 | stays below "Hot" (48 °C) | n/a | |
| Battery | 30 min `live-fast` vs Live without blur | ≤ +15 %/h | n/a | |

Recall is measured **per frame**, not per object: one exposed frame in a published video is a leak.

## 5. TSR

| Metric | How | Target |
|---|---|---|
| Per-frame detection rate vs distance | reference clips with labelled sign positions; plot recall vs sign pixel size | ≥ 80 % at ≥ 20 px (with tiling) |
| `active_speed_limit` accuracy | replay 10 labelled drives (`tsr_raw` logs) through `tsrFusion`; % of km with correct limit, among km where a limit is known | ≥ 95 % |
| False limit km | km with a wrong active limit / 100 km | ≤ 1 |
| Time-to-correct after a sign | distance from sign to `ACTIVE` | median ≤ 30 m, p95 ≤ 80 m |
| Analysis rate | `tsr_hz` over 60 min drive | Fold 8 ≥ 3, Note 8 ≥ 1.5, iPhone ≥ 3; record time spent in degraded mode |
| Thermal | 60 min drive in sun, TSR + recording 4K | time to "Warm", time in "Hot" (TSR off) |
| Battery | TSR on vs off, 60 min desk replay | delta %/h |

Per-class confusion matrix on the RO test set is attached to every model release (`signs-model-vN`).

## 6. Sensors and OBD

| Test | Scope | Pass |
|---|---|---|
| Real IMU rate | each device, 5 min, sensor hub | measured Hz ≥ 95 % of requested; logged in manifest |
| Live page open → impact rate | each Android device (checks G2 in [sensors-obd-audit.md](sensors-obd-audit.md)) | impact detector keeps ≥ 95 Hz |
| OBD latency | adapter × car, 10 min idle + 30 min drive | p50/p95 round trip, values/s, disconnects/h |
| OBD multi-PID | each car | answers parsed, fallback to single PID logged |
| Disconnect in motion | switch adapter off for 30 s while driving | stale → null within 2 s, reconnect ≤ 35 s, event written |
| Gateway car | any car with a security gateway | `gateway_limited` detected within 60 s, no polling storm |

## 7. Reporting

One CSV per run + a short markdown summary in `docs/bench/<date>-<device>-<test>.md` (to add with the first run): conditions, build, the metric table, and the resulting scope line to paste into the feature page.
