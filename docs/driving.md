# Driving

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## Modes ✅

Day / Night / Parking plus any modes you create. Each mode has: screen brightness, black screen after X s, camera, resolution, segment length, sound, exposure, low light boost, impact sensitivity.

- Day and Night share the recording settings (camera, resolution etc.); Night adds +1 EV. Neither changes the screen brightness by default.
- **Auto night** (`autoNight`): switches Day ↔ Night by the sun position.
- 🧪 **Opening the app starts nothing**, neither driving nor Parking (`resetAtLaunch`). If the app was closed in Parking it opens in a driving mode, not recording. Recording starts when the car moves (*Auto-record*), see [recording.md](recording.md#starting-resuming-stopping-).
- 🧪 Five minutes at 0 km/h pause the trip; recording goes on. Driving off continues the trip, or starts a new one after 20 min.

## Speed limit

Priority order: **accepted sign (yellow temporary signs included) > explicit map limit > legal limit after a town / motorway panel > estimated map limit > fixed value**. A sign read by the camera must first be accepted, see below. Where no sign is valid, the map limit is used.

- 🧪 **Sign, map and speed decided in one place** (`src/lib/limitDecider.ts`; check: `tools/signs-model/check_limit_decider.mts`, with part of a real drive). Screen, beep, score and export use its result:
  - On a motorway, or a main road with separate directions outside towns, a limit more than 40 km/h below the current one is not taken directly. It is taken if the map shows the same or less, if limits go down in steps (130, 100, 70, 50), or at a second post 80 m to 2 km further once the car does at most 30 km/h more than it. If the map then shows that we left the motorway, a sign refused within the last 150 m is judged again.
  - A sign holds for 1 km in town and 2 km outside, 30 for 300 m. Town comes from the map, or from the panel without a map. Without either, 5 km.
  - Entering or leaving a town, or a motorway, ends the old limit, also on national roads (`trunk` in OSM). Kept: a sign read in the last 60 m, and a 30, except onto a motorway.
  - A limit 20 km/h or more away from the explicit map limit needs 3 sightings instead of 2, but only while the car moves at most 5 m between two analyses; faster than that a third one does not fit.
  - The journal says which limits were ignored and whether they were too low or did not fit the road. Map limits are no longer listed there as signs.
  - Known gap: roadworks on a motorway whose first sign is directly 80 or less show the map limit until the second post.
- **Offline speed map** 🧪: built from OpenStreetMap by `tools/speed-map/` (workflow `speed-map.yml`, monthly), published in release `speed-map-ro-v1` (Romania, ~18.6 MB). Downloaded automatically on first need. Roads without `maxspeed` get the legal Romanian limit, marked with `~`. *Settings → Speed, limits and signs → Check here* shows the limit at your position. 🧪 Service roads (factory yards, parking lots; often 5 km/h) are not matched above about 40 km/h, so their limit does not reach the road next to them.
- **Traffic sign recognition** (Android 8+ and iPhone): local model (detector + classifier; v6: YOLOX Nano, trained on real photos). Downloaded from release `signs-model-v4` or newer (falls back to older ones). 🧪 At every app start the app looks for a newer model and gets it in the background (`src/lib/modelUpdates.ts`), see [build.md](build.md#newer-models). Current limit shown as a round sign; last sign next to it. Off in Parking. *Settings → Speed, limits and signs → Test the model* runs a self test. 🧪 A pill says *Signs on* while signs are being analysed, or why they are not (tap it for the diagnostic view). 🧪 If the first download fails, the app tries again by itself every 10 minutes while signs are on; *Delete* the model also turns signs off. 🧪 When the camera gives no frames for 10 s, signs are read from the picture on the screen (`src/lib/signsWatch.ts`; check: `tools/signs-model/check_signs_watch.mts`); time spent in the background no longer counts. Worked offline on the test clip; on the phones it has had problems in the past.
  - Every sign in a frame counts (up to 4 boxes), so a limit on the same pole as a pedestrian crossing is not lost.
  - Yellow / orange (temporary) signs: when a crop is ≥ 12% yellow, it is classified a second time with the yellow turned white, and the better result wins.
  - LED limits and yellow limits that the model reads as "advisory" plates count as normal limits.
  - "Wrong way" (a US panel) is never shown; curve chevrons are shown as "Dangerous curve to the left / right".
  - 🧪 Each sign is announced once: the same sign type counts as a new sign only after 10 s and 80 m without seeing it. Two signs on one pole are shown one after the other, 3 s each, instead of alternating.
  - 🧪 Implausible limits are ignored (`plausibleLimit` in `src/lib/trafficRules.ts`): above the general rural limit (100 in Romania) the map or a panel must say motorway or fast road, and on expressways, links or without a map the car must do at least 80 km/h; above 90 is ignored in towns, above 40 km/h, 5 and 10 are always ignored and 20 is ignored on main roads outside towns or where the map says more than 30 (they belong to a yard, or are a weight limit such as 10 t or 20 t). Otherwise an explicit map limit at least as high allows it.
  - 🧪 Weight, height and width signs: model v4 knows only 3.5 t and 7.5 t, so on drawn signs it read 10 t as 10, 5 t as 50 and 4 m as 40. The classifier for v5 has classes for them (`tools/signs-model/synth.py`, `check_loads.py`). Model v6 shows weights as *Maximum weight*, without the value.
  - 🧪 Model v6: *End of limit* is its own sign and cancels the limit; v5 read most of them as a limit in force. Numbers in [Handoff.md](../Handoff.md).
  - 🧪 Speed values that are not road limits here (5, 15, 25…, yellow advisory panels other than round tens) are never shown, so there is only one limit at a time.
  - 🧪 A 30 km/h limit holds for 300 m after the sign was last seen, or until another limit, an end-of-limit sign or a town / motorway panel; then the map limit or the legal limit comes back. Other signs (a pedestrian crossing on the same pole) do not end it, and neither does the map showing the edge of a town, but entering a motorway does; a real turn onto another road does. Before 2026-12-23 it ended after 50 m, about 4 s in town, and looked ignored.
  - 🧪 Signs that are not ours (`src/lib/signTrack.ts`; check with simulated signs and trucks: `tools/signs-model/check_sign_track.mts`). Each sign is followed from frame to frame, measured in sign widths, so camera and distance do not matter. It counts only after at least 2 sightings, if it grows as fast as we drive (a sticker on the truck ahead keeps its size), does not sink in the picture (stickers sit lower than the camera), and is not far to the right (over 13 widths, about 8.5 m: another road) or, for limits on a straight road, left of the centre. Two limits side by side at the same height are truck stickers: everything at that height is ignored for 5 s. While the car stands still no new sign is accepted. In the simulation about 1 in 10 trucks approached slowly still passes.
  - Only the nearest limit in a frame counts.
  - Motion filter (`src/lib/signFilter.ts`): while turning (35° or more within 5 s, e.g. in a roundabout) Stop, Yield and minor signs are ignored; Stop is also ignored above 60 km/h and Yield above 80 km/h, since they belong to another road. These signs leave the screen after 12 s.
  - After a turn (50° or more) onto another road in the map, the limit read on the old road is dropped and the map limit is shown.
  - Model v4 (`signs-model-europe.yml`): trained on Roboflow "Traffic Signs Detection Europe" (CC BY 4.0) + GTSDB / GTSRB, with yellow variants, without Mapillary. A new model is published only if it reads better than v3.
  - False positives: boxes seen side-on (width / height under 0.75, 0.8 for Stop / Yield and minor signs) are ignored, since those signs face a side street or a petrol station exit. Stop, Yield and minor signs (keep left / right, pass either side, two-way traffic, complementary panels) need 3 sightings within 4 s; other non-limit signs at least 2.
  - 🧪 Slow phones (over 0.9 s per analysis, e.g. Android 9, above 15 km/h) or over 10 m driven between two analyses: a sign fits in one frame, so a very clear one in the upper part of the picture needs one sighting less. There the truck filter is weaker.
  - 🧪 **Signs button** in Quick access: turns recognition on or off while driving (same setting as in *Settings → Speed, limits and signs*; downloads the model if it is missing). On phones that analyse the third camera stream, switching restarts the camera session, so the clip has a short cut.
  - 🧪 **Turns itself off when the phone cannot keep up** (`src/lib/signsLoad.ts`, `useSignsLoad.ts`; check: `tools/signs-model/check_signs_load.mts`). While signs run, Android counts drawn screen frames and time stuck (`UiFrames.kt`). About 10 s of stutter → one analysis per second. Another 10 s → analysis stops for 8 s: if the screen gets clearly smoother, signs are the cause and they turn off with a message on the camera screen and in the Journal; if not, they stay on and the test is not repeated for 10 minutes. Analyses longer than 3 s for 30 s also turn them off; this is the only rule on iPhone. The setting does not change: signs start again at the next app start or from the Quick access button.
- **Traffic rules per country** (`src/lib/trafficRules.ts`): legal limits for town / outside / expressway / motorway / residential zone; country from reverse geocoding (default RO). Town entry/exit signs change the road type. How long a sign limit holds: see above.

## Alerts while driving

- **Speed alert**: beep only (no voice) above the limit + tolerance (default 5 km/h), max 5 beeps per overspeed.
- **Speed colour**: speed digits white up to the limit, then yellow → orange → red at +50 km/h, in all themes.
- **Fatigue** (`fatigue`): one toast + beep after 120 min without a break. *Agitated driving*: discreet sign after 1 h if harsh events in the last 30 min are ≥ 4 and twice the first 30 min.
- **Alerts** button: mutes speed beeps, fatigue and Telegram until restart. Serious engine beeps still play (see [obd.md](obd.md)).
- No Telegram messages while driving, only in Parking (see [telegram.md](telegram.md)).

## Trips ✅ / 🧪

- 🧪 **Full-screen map** in 2D or 3D, in the theme of the app, with compass and navigation: *Quick access → 3D map* or a tap on the small map, see [map.md](map.md#full-screen).
- Tracks recorded in the Offroad mode of older versions are not trips: they stay out of *Trips*, the score and the day report.
- A trip starts when you drive and ends after 3 min stopped (5 min to resume; traffic lights and charging do not end it).
- *Recordings → Trips*: map with event markers, speed/altitude profile, speed bands, departure → arrival addresses, acceleration chart, traffic jams (average under 15 km/h for ≥ 2 min and 150 m, red stripes on the map; 🧪 a break in Parking is not part of a jam and splits it in two).
- Average speed = distance / total duration; *Moving average* separately.
- Trip summary on screen and on Telegram at the end: one switch (`tripSummary`), always the same content.
- **Speeds are only measured ones** (`src/lib/speedCore.ts`). Every GPS fix goes to the trip with its own time, not through React rendering, so a busy phone doesn't lose the fast ones. The maximum is taken from the saved route: a single GPS spike that its neighbours contradict is dropped, a position jump never becomes a speed, and if the GPS speed is missing or stuck, the distance between positions over 10 s gives a lower bound. Unknown stays unknown. Older trips are recomputed from their saved route when opened; fixes that were never saved can't be recovered.
- 🧪 **Exports are at the top of *Trip details***, under the big numbers: PDF, ZIP (PDF, text, JSON, GPX, CSV and the kept clips with their track files), GPX, CSV, JSON, text. A trip with only a summary (journal off, or very old) has PDF, ZIP, JSON and text.
- Nothing about OBD is shown, on screen or in the PDF, if the car didn't answer during the trip.
- PDF report and CSV per second from the trip (`src/lib/tripReport.ts`), including OBD charts if the car answered. The PDF has every section of *Trip details*, in the same order: add new sections in both places (shared parts are in `src/lib/tripView.ts`). The street map under the route (`src/lib/mapTiles.ts`) needs internet when the PDF is made; without it only the route is drawn.

## Journal

Every trip, everything except video: events with time to the second and place, stops with duration and Google Maps link, signs, Stop/Yield checks, temperatures, battery, power, clips, OBD values. Exports: see Trips. 🧪 A trip driven entirely with the camera off shows *Signs seen* as *—*, not 0. Stored in `Documents/journal/`.

## Driver score

0–100 with fixed weights: speed vs limit 10 %, braking 20 %, acceleration 20 %, cornering 20 %, impacts 20 %, fatigue and night 10 %. Stop/Yield checks stay in the trip journal but do not count. Per 100 km (a trip under 20 km counts as 20 km): −4 per hard braking (−8 above 0.6 g), −3 per hard acceleration or sharp turn; −50 per impact. Harsh events are counted from telemetry (braking ≥ 0.5 g, acceleration ≥ 0.45 g, sideways ≥ 0.47 g, ignored under 7 km/h) **only when GPS shows the same manoeuvre**, so potholes shaking the phone don't count; a shock after which the car keeps its speed isn't an impact, and 🧪 nothing felt during a break in Parking (the car tilting as people get in) counts at all. Speed 🧪 (`src/lib/speedJudge.ts`): −1 per 1 % of the time 10–20 km/h over the limit, −5 per 1 % above that. Up to 10 km/h over is free, so is anything shorter than 5 s, and after the limit drops there are 10 s to slow down. Where sign and map disagree the higher limit is used, limits of 30 or lower are never judged, and a limit only estimated from the road type doesn't count. *Over the limit* in the trip figures still follows the limit shown on screen. Older trips have no such measurement: their speed is *not measured*, the rest is recalculated. Unmeasured components are left out of the average. All six components are open near the top of *Trip details*. After changing a rule raise `SCORE_VERSION`. Checked by `tools/trip/check_trip.mts`. Trend over trips and 7/30 days, explanation of every deduction. Rules: `src/lib/score.ts`, and in the app (*How it is calculated*).

## Potholes 🧪

Detected from the accelerometer while driving above 20 km/h. A pothole is a vertical peak that is (`src/lib/potholeDetector.ts`):

- **strong enough:** 1.2 / 0.9 / 0.75 g (low / medium / high sensitivity; medium by default);
- **well above the road itself:** at least 4 times the average (RMS) vertical vibration of the last 3 s, so cobbles and gravel don't fill the map;
- **short:** at most about 150 ms above half of the peak, so speed bumps and long waves don't count.

After a pothole the next one is looked for 2 s later. The earlier thresholds (0.9 / 0.6 / 0.4 g, no other filter) gave 64 "potholes" on 80 km of new road, of which only 3 reach 0.75 g. Potholes saved then below 0.75 g stay in the files but are not shown or counted (map, trips, reports, Telegram). Small potholes can be missed: the sensor is read 20 times a second and may not catch the top of the shock. Potholes never enter the driver score. Test: `node --experimental-strip-types tools/impact/check_potholes.mts`.

Stored in `potholes.json`, shown on a map (*Trips → Potholes*). Tapping one opens a card: g, m/s², speed, address, coordinates, number of passes, Maps / Waze / Share / Delete.

The potholes passed on a trip also appear on the trip map (*Trips → trip details*, brown diamonds, dark = large) and in the trip PDF (map + table); the daily report PDF shows the day's potholes the same way (`potholesIn` / `potholesBetween` in `src/lib/potholes.ts`). Route maps drop broken GPS points (0,0, NaN, jumps faster than ~330 km/h, a stale position at the start) with `cleanRoute` (`src/lib/routeStats.ts`): the longest plausible run of points is kept. Without internet the map still draws the route. They re-fit when the WebView gets its real size.

## Daily report 🧪

*Trips → Day report*: pick a day, get a PDF (each clip = thumbnail + time + ID) or a ZIP (PDF + clips). Also sent on Telegram as a PDF at the chosen hour (never while driving). The last 14 reports are kept in `Documents/reports`.
