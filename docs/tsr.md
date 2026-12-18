# Traffic sign recognition (TSR): reliability plan

Status: 🚧 **proposal**. Current behaviour is in [driving.md](driving.md#speed-limit); code in `src/hooks/useSignRecognizer.ts`, `src/lib/signs.ts`, `src/lib/trafficRules.ts`, `src/lib/speedMapCore.ts`, `src/hooks/useMapSpeedLimit.ts`. The sign model "had problems on the phones in the past" (driving.md); nothing below claims it works on a device until tested per [testing-benchmark.md](testing-benchmark.md#5-tsr).

## 1. What exists today (found in code)

| Stage | Implementation |
|---|---|
| Input | rear camera frame output, RGB **1280×720**, every 330 ms (600 ms on Android < 10, 1000 ms when thermally "moderate", 300 ms preview snapshots in Rear+Front) |
| Detector | YOLOv8n, the **whole 1280×720 frame letterboxed** into the detector square, threshold 0.35, max 4 boxes |
| Classifier | crop resized to **32×32**, 212 classes (incl. MTSD labels), threshold 0.75; "sure" = cls ≥ 0.95 and det ≥ 0.5 |
| Geometry filters | min sign size 24 px; boxes with centre in the left 40 % and below the top 30 % are dropped as "oncoming traffic" |
| Confirmation | sure → 1 hit; otherwise same class 2× within 4 s; prohibition and road-type signs need 2 (sure) / 3 hits |
| Expiry | limit: 1 km in town / 5 km outside without seeing it again (odometer), or road-type sign change, end-of-limit sign, or 30 min |
| Map | offline OSM speed map, nearest segment within 20–45 m with heading penalty and "prefer previous way"; road class incl. `*_link`, `oneway`, `explicit`, `urban` flags |
| Fusion | priority: explicit map > confirmed sign > estimated map > fixed |

## 2. Why it misses or lies (diagnosis)

| Symptom | Likely cause | Evidence / hypothesis |
|---|---|---|
| Signs missed at speed | **motion blur**: at night or overcast, auto-exposure goes to 1/30 s; at 90 km/h a sign 20 m away moves ~25 px during exposure | hypothesis; log `exp_ms` per frame (not logged today) |
| Signs missed until very close | **small in frame**: a 60 cm sign at 40 m on a 1280 px wide frame (≈ 75° HFOV) is ~13 px; the letterbox into a 640 square halves that again → **~6–7 px at the detector**. YOLOv8n's useful floor is ~10–12 px. | geometry; `MIN_SIGN_PX = 24` at 1280 confirms signs are only seen within ~20 m |
| 30 ↔ 50 ↔ 80 confusion | 32×32 classifier input: digits are ~8 px tall | geometry |
| Ramp / parallel road signs applied | no map context in sign acceptance; left-40 % filter only removes one case | found in code |
| Limit kept after a turn | expiry is distance-only; RO rule: restriction signs apply until the next intersection unless repeated | found in code; legal rule to double-check per country |
| RO-specific misses | **domain gap**: MTSD/GTSDB are mostly non-RO; RO signs follow the Vienna Convention like DE, but fonts, supplementary panels ("Excepție", distance plates) and dirt/fading differ | hypothesis; measure per-class recall on RO clips |
| Night | headlight glare, reflective signs saturate (white disc → no digits) | hypothesis |

## 3. Fixes on the image side

### 3.1 Exposure and motion blur

- Cap exposure time for the analysis stream: ask Camera2 for `CONTROL_AE_TARGET_FPS_RANGE = [30, 30]` (min 30 fps forces exposure ≤ 33 ms) via CameraX `Camera2Interop`; check if VisionCamera 5 exposes it, otherwise patch (we already patch VisionCamera). Better ≤ 1/250 s, but auto-exposure won't allow that without ISO cost; this is a trade-off with the recording quality, so do it only on a **separate analysis output** if the device supports an extra stream (Fold 8 likely, Note 8 no).
- Per-crop sharpness: variance of Laplacian on the sign crop. Crops below a threshold get **lower vote weight**, not discarded (a blurred "50" is still evidence).
- Log `exp_ms`, `iso`, sharpness per analysed frame (`tsr_raw.jsonl`, see [schema.md](schema.md)) so misses can be explained.

### 3.2 ROI tiling without losing ramps

Signs are on the right side (RO, right-hand traffic), on gantries above the road, and sometimes on the left (one-way roads, motorway medians, ramps splitting left).

```
1920×1080 frame (or 1280×720 on old devices)
┌───────────────────────────────────────────────┐
│ T0: top band, full width (gantries)           │  0–35 % height
├──────────────┬───────────────┬────────────────┤
│ L: left 1/3  │  (road, skip) │ R: right 1/3   │  20–70 % height
└──────────────┴───────────────┴────────────────┘
```

- Pass A every frame: **full frame** at detector size (finds near/large signs; as today).
- Pass B: **one native-resolution tile per frame in round-robin**: R, T0, R, L, R, T0, … (right side gets 50 % of tile slots). Tiles are 640×640 cut from the full-res frame, so a 40 m sign is ~20 px instead of ~6.
- The left tile is never dropped (that's where ramp splits and one-way signs are); instead, left-side detections go through **map gating** (§5) rather than the current hard left-40 % filter.
- Cost: 2 detector runs per analysis instead of 1. Budget on Fold 8: *hypothesis* ≤ 25 ms each on GPU delegate → still ≥ 3 analyses/s. On Note 8: pass B only every 2nd analysis.
- Requires a frame bigger than 1280: on devices where the analysis frame can be 1920×1080 without hurting recording. Otherwise keep 1280 and tile at 1280 (still 2× better than letterbox).

### 3.3 Classifier

- Input 48×48 or 64×64 (from the full-res crop, not the downscaled frame). Cost is negligible vs. the detector.
- A dedicated **speed-limit head**: class "limit" + digit classifier on the inner disc (10–130 step 10, plus 5/15/25 rare). Reduces 30/50/80 confusions and allows a "digits unclear" output instead of a wrong number.
- Add negative classes from our own false positives (red round objects, brake lights, shop signs, "30" on trucks / speed stickers on lorries — common source of false limits).

### 3.4 Domain gap EU/RO

- Collect: Developer build saves crops (not full frames) where `0.5 ≤ cls_p ≤ 0.9` or where the fused limit disagrees with the map. Labelled by hand, added to training.
- Synthetic: the repo already has `tools/signs-model/synth.py`; render RO sign templates with blur, glare, fading, perspective.
- Report per-class recall/precision on a held-out **RO test set** (Bucharest urban, DN, A1/A2), not only on MTSD val.
- **Licence check**: MTSD is distributed for non-commercial research use (verify the exact terms). The app is proprietary and aimed at the stores, so a model trained on MTSD may need a commercial licence or retraining without it. Same check for GTSDB.

## 4. Temporal fusion: per-frame vs active limit

Two separate signals, never mixed:

- **`sign_detected_raw`**: one record per box per analysed frame (class, probabilities, box, size, sharpness, tile, timestamp). Not shown to the driver except in the diagnostic overlay.
- **`active_speed_limit`**: the value the app uses for display, beeps and score; produced by the state machine below, with `source` and `confidence`.

### 4.1 Voting

For each candidate limit class `c`, accumulate evidence over a sliding window measured in **distance**, not time (60 m, or 4 s if speed is unknown):

```
w_i  = det_i · cls_p_i · sharp_i · size_i · geom_i
size_i  = clamp((px_i − 10) / 30, 0.2, 1)          # bigger = closer = more reliable
sharp_i = clamp(lapvar_i / 150, 0.3, 1)
geom_i  = 1 on the right / gantry, 0.5 on the left before map gating
E_c = Σ_i w_i · [class_i == c]  −  0.5 · Σ_i w_i · [class_i is another limit]
```

Promote `c` when `E_c ≥ θ_new` (start: 1.2, e.g. two clear frames or one very clear + one average) **and** `E_c − E_second ≥ 0.6`.

### 4.2 State machine

```
            evidence ≥ θ_new                 replace: other limit with E ≥ θ_replace
 NONE ──────────────────────▶ ACTIVE ◀─────────────────────────────────────────┐
  ▲                              │                                              │
  │  TTL distance / time,        │ cancel event                                  │
  │  end sign, town exit         ▼                                               │
  └──────────────────────── EXPIRED ─────── map limit available ──▶ MAP_FALLBACK ┘
```

| Transition | Condition |
|---|---|
| NONE → ACTIVE | vote passes `θ_new`, map gating not "reject" |
| ACTIVE → ACTIVE (other value) | **hysteresis**: `θ_replace = 1.5 · θ_new`, except an end-of-restriction sign or a town sign, which apply at `θ_new` |
| ACTIVE refresh | same class seen again: reset TTL |
| ACTIVE → EXPIRED | TTL distance reached (keep today's 1 km urban / 5 km outside as defaults, from `veh.odo_m` fused GNSS + OBD speed, so tunnels count); end-of-limit sign; town exit; **intersection exit** (§4.3); **ramp exit** (matched way changes to/from `*_link`); 30 min safety |
| EXPIRED → MAP_FALLBACK | map has a limit for the matched way (explicit or estimated) |
| any → NONE | TSR disabled, Parking |

Confidence of the active limit: `conf = min(1, E_c / (2·θ_new))` at promotion, decayed linearly with distance toward TTL to 0.5, so the score (see [scoring-and-ml.md §4](scoring-and-ml.md#4-overspeed)) can ignore stale limits.

### 4.3 Intersection and ramp exit

- **Intersection**: the speed map has no junction nodes today. Proposal: add a junction flag per segment end in `tools/speed-map/build_speed_map.py` (node shared by ≥ 3 ways of class ≥ `residential`). Expire when the vehicle passes a junction **and** heading changes ≥ 45° within 50 m after it, or the matched way id changes to a way with a different `name`/`ref`.
- Without junction data (fallback): heading change ≥ 60° held 3 s at speed < 40 km/h = probable turn → expire.
- **Ramp**: matched way switches between main road and `*_link` → expire the sign limit, use map limit for the link (often unset → country default for that class).

## 5. Offline map matching and gating

### 5.1 Matching

Today: nearest segment within 20–45 m with a heading penalty and "prefer previous way". Upgrade to a small **HMM** (Newson–Krumm style) over the last 5–10 fixes:

- Candidates: ways within `max(20, 2·h_acc)` m.
- Emission: Gaussian on perpendicular distance (σ ≈ h_acc, min 5 m) × heading agreement (von Mises on `course − way bearing`, respect `oneway`).
- Transition: `exp(−|route_dist − gc_dist| / β)` with β ≈ 5–10 m; requires way connectivity (needs node ids or endpoint snapping in the tile format; if too big for the tile, approximate with "endpoints within 3 m").
- Output: `map.way_id`, `road_class`, `maxspeed`, `explicit`, `urban`, and a match confidence.

### 5.2 Gating rules for signs

| Situation | Rule |
|---|---|
| Parallel road ≤ 40 m with a different class (service road next to a DN, frontage road next to the motorway) | a sign whose limit matches the parallel road's `maxspeed`/class default **and not** ours, seen on the side toward that road → reject (log `gated:parallel`) |
| We're on the main road; a ramp diverges on the right within 150 m ahead | right-side limit signs lower than the main road's limit by ≥ 30 km/h → hold as "pending" until the matched way is the ramp; otherwise drop after 200 m |
| Left-side sign | accept only if our way is `oneway` or has ≥ 2 lanes per direction (`lanes` tag, if added to tiles), or the sign is on a gantry (top band) |
| Motorway, sign "50" or lower without roadworks context | require `θ_replace` even from NONE (common false positives from trucks' speed stickers) |
| Map says `explicit` limit and a confirmed sign disagrees | **sign wins** for its TTL (temporary roadworks, outdated OSM), but conf is capped at 0.8 unless seen ≥ 3 times; log `map_disagree` for map QA |

### 5.3 Final `active_speed_limit` decision

| Inputs | Result | source | conf |
|---|---|---|---|
| sign ACTIVE (conf c) | sign value | `sign` | c |
| no sign, map explicit | map | `map_explicit` | 0.85 |
| no sign, map estimated (`~`) | map | `map_estimated` | 0.6 |
| none, road type from town signs | `trafficRules` default | `rule` | 0.5 |
| nothing | `null` | `none` | 0 |

Change vs today: a fresh confirmed sign overrides an explicit map limit (today map wins). Reason: roadworks and outdated OSM data; the map is still the fallback when the sign expires. OBD speed only feeds the odometer and the overspeed check when GNSS is lost; it is not a limit source.

### 5.4 OSM data notes

- OSM data is ODbL: the app must show "© OpenStreetMap contributors" where map data is used (also for the speed map), and a shared derived database (our tile file) is subject to share-alike. Check before publishing.
- `tile.openstreetmap.org` (used by the route and pothole maps) has a usage policy that doesn't allow heavy use from distributed apps; for a store release use a commercial tile provider or our own tiles.

## 6. Implementation steps

1. Log `exp_ms`, `iso`, sharpness, tile id, raw detections (`tsr_raw.jsonl`), in dev build first. 🚧
2. Voting + state machine as a pure TS module (`src/lib/tsrFusion.ts`), unit-tested on recorded `tsr_raw` logs replayed in Node. 🚧
3. ROI tiling (round-robin) + 48/64 px classifier input. 🚧 (needs model retrain for the classifier size)
4. Junction flag + `lanes` in the speed map builder; HMM matcher. 🚧
5. Gating rules. 🚧
6. Exposure cap on a separate analysis stream where supported. 🚧

Replay test: record 10 drives with `tsr_raw` logs + GNSS; hand-label the true limit timeline once; every change in fusion is scored offline (precision of `active_speed_limit` per km, time-to-correct after a sign, false limit km). Device tests: [testing-benchmark.md](testing-benchmark.md#5-tsr).
