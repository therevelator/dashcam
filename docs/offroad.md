# Offroad mode 🧪

*Quick access → Offroad mode* or *Settings → Offroad*. Off by default. A separate area of the app: while it is on, its screen takes the place of the camera screen and the dashboard. The track continues with another app open or the screen off 🧪, see [recording.md](recording.md#background-); on iPhone without video.

- **Entering** pauses the normal trip, closes its clip and records the track on its own (recording starts if the phone is in the mount). Turning the camera on in Offroad also starts recording.
- **Stopping the recording does not end the track.** Only *Stop* does (also reached from *Exit* at the top, the phone's back button and the switch in Settings, always with a question). All recording then stops and the full summary opens. Nothing starts by itself afterwards, not even a drive that was recording before Offroad: that trip is closed at the moment Offroad began.
- No traffic signs, speed limits, speed beeps or fatigue alert. Obstacle and rollover warnings, with sound, exist only here.
- When the app opens, Offroad is off, unless a track younger than 6 h was left open.

`trip.ts` and `journal.ts` keep the normal trip aside (`setTripAside`, `setJournalAside`) and close it at *Stop*, with the end at the moment it was set aside.

Code: `src/lib/offroadCore.ts` (calculations, runs in Node), `src/lib/offroad.ts` (state, files, warnings), `src/hooks/useOffroad.ts` (mounted in `CameraScreen`, so it works on every screen), `src/screens/OffroadScreen.tsx`, `src/components/offroad/`.

## Where the phone is

*Settings → Offroad → Where the phone is*, also the *Phone in mount* button on the Offroad screen, green while it is on. Every time you enter Offroad it is set to *in the mount*. **In the mount** uses everything. **In a pocket or elsewhere** turns off roll, pitch, the rollover warning and the magnetometer, because they describe the phone and not the car; the heading then comes only from GPS above 1 m/s and keeps the last value when stopped. A phone without a magnetometer uses the same GPS heading. Track, backtrack and obstacles work in both.

**The screen does not rotate while a track is on** (owner's request, 2026-12-28), because roll and pitch depend on how the phone sits. The orientation is held from the moment the level is closed or the car drives off, so there is time to put the phone in the mount; from then until *Stop* it stays the same, also after an app restart (`offroad.held`). With *Phone in mount* off there are no angles to protect, so the screen rotates again; that button is also the way out if it was held in the wrong orientation.

*Settings* in the bottom bar is the only settings entry on the Offroad screen: offline map, phone and warnings, what is on screen, and a link to all app settings. The same list (`OffroadOptions`) is in *Settings → Offroad*, with a link to *System → Downloads* instead of the map list. It shows each data source with its state (phone sensors, GPS, car) and lets you hide each value, show it as a number, or as a number with a chart. The first choice is ours (`src/lib/offroadTiles.ts`); values from OBD beyond the usual ones are in the same list. With OBD-II on, the screen shows car values, the connection state and engine problems; they come over Bluetooth, so they work wherever the phone is.

## Phone and tablet

Chosen from the screen size (tablet = the short side is at least 600 points), in portrait and landscape. A tablet shows the gauges next to the compass, taller charts and more car values (oil temperature, fuel level, battery). A phone shows coolant, RPM and engine load, plus the values picked on the OBD screen, until you choose others.

## Camera in the compass

- The middle of the compass is the live camera or the map with the track ([offroad-map.md](offroad-map.md)); the button in the corner switches (`settings.offroad.center`).
- There is one preview, not two. The Offroad screen leaves a round hole (`Mask`), and `CameraScreen` moves its own preview under it (`src/lib/lens.ts`). The preview view is never remounted, because that used to leave it black.
- Switch camera, photo, record, save clip, microphone and zoom call the same functions as the camera screen, so clips and photos land in the same place with the same settings. With front + back, the front camera is a small frame at the bottom of the circle; on Android the photo taken in that mode is a picture of the preview, so from here it is smaller.

## Values and charts

- Car (only what the car answers), terrain (altitude, climb, highest roll and pitch), trip (speed, top speed, distance, duration), GPS accuracy and the OBD state. Tap a card for the larger chart. The range is 1, 5 or 20 minutes, kept in memory only.
- Highest roll and pitch, and top speed, count from the start of the track. An angle has to last 0.4 s, so one bump does not count.
- Transmission temperature and 2WD/4WD state are not shown: standard OBD-II has no PID for them.
- The extra OBD values are read often only while this screen is open (`useObdKeys`).

## Compass

- The top is always where the car points. Heading comes from GPS above 4 m/s, otherwise from the magnetometer with the correction learned from GPS. Until the car has driven faster than that once, metal nearby can throw it off.
- In the middle, when it does not show the camera: the map (or, without one, only the drawing), with the track (orange), the way back (blue), the start (green) and obstacles (triangles). A tap changes the radius: 100 m to 2.5 km. When there is no map to show, a message says why and offers the download or another try.

## Track

- One point every 5 m or more, accuracy 30 m or better. Written to `Documents/offroad/current.csv` about every 10 s, so closing the app loses only the last seconds. The trip values (speed, g-force) have their own safety copy, `offroad-open*`, apart from the one of a normal drive; after a forced close, tilt and OBD values from before it are not recovered.
- **Standing still:** after 2 minutes within 25 m no more points are added until the car really leaves (40 m away, three positions in a row), so a night of GPS drift does not add kilometres (`RestWatch`).
- **Filming stops after 10 minutes of standing** and starts again when the car drives off (`useOffroadCare.ts`). The track goes on. After 30 minutes the screen suggests *Stop*.
- **Gaps:** a stretch that was not recorded (more than 2 minutes and 200 m) is kept as a gap. On the way back a message says that the arrow shows only the direction there.
- **Battery** without a charger: a message at 30% and at 15%.
- **Imported GPX:** *Import a GPX track* in the history. It can be followed or driven back like your own, and does not count in the totals.
- **History:** *Tracks* on the Offroad screen and *Clips → Offroad → Tracks* list the last 30, 60 or 90 days, or all, with totals, summary, GPX and delete; map and backtrack are on the Offroad screen (`src/components/offroad/History.tsx`). Tracks are kept until deleted by hand; deleting one keeps its clips. Offroad trips are no longer listed in *Trips*.

## Stop, and go back later

For a night at the tent nothing has to stay on (owner's choice, 2026-12-28: no pause, only *Stop*). *Stop* saves the track; the app can be closed and the phone switched off.

- Any recorded track can be driven back later, from any place on it or near it, see *Backtrack*.
- App closed by itself on the track (battery, phone restart): under 6 h the track continues, after that it is saved as it is, with a message.

## Tent and car

*Tent and car* on the Offroad screen: *The tent is here* / *The car is here* saves the place where the phone is now, and it is drawn on the map. *Take me* leads there along your own tracks; if none goes there, it offers the offline navigation or a straight line. Places stay until deleted by hand.

## Trip summary

Opens at *Stop* and from the history, with everything *Trip details* has (speed, acceleration, g-force, car data from OBD, timeline, clips, PDF and other exports). Without a journal covering the whole track (journal off, track under a minute, app closed on the way) it shows the terrain, the figures and GPX. In place of the street map it has:

- **Contour map** with the track coloured by grade, altitude, speed or side tilt; tap for the full map. The contours come from the downloaded Romania file; without it the online map has none and the screen says so.
- **Elevation profile** over distance, coloured by grade. A finger on it moves a marker on the map and shows distance, altitude, grade, speed, tilt and time.
- **Figures:** lowest and highest point, finish vs. start, distance per grade step, distance steeper than 15%, the five biggest climbs, steepest climb and descent, largest roll left / right and pitch up / down with time and place, time per roll step, marked obstacles.
- Grades are computed over about 60 m from GPS altitude, so a short ramp can be steeper than shown. Tilt needs the phone in the mount and the inclinometer set to zero, and only exists while recording.
- The trip PDF has the same section. Its contour image is drawn on the phone (`src/lib/map/snapshot.ts`) and is left out when the Romania file is missing or drawing takes over 8 s.
- No driver score, no speed-limit time, no traffic jams, no signs.

Code: `src/lib/offroadSummary.ts` (calculations, runs in Node), `src/lib/offroadReport.ts` (texts, PDF), `src/components/offroad/TripSummary.tsx`, `TrailReport.tsx`.

## Clips, signs and Parking

- Clips and photos are named `OffRoad_…` and have their own section in Clips, see [recording.md](recording.md).
- Traffic signs are not watched and the map speed limit is off, so there is no limit on screen and no over-limit alert.
- Parking cannot be entered while Offroad is on, see [parking.md](parking.md).

## Backtrack

Follows the recorded track in reverse, for the current track or a saved one, **also after *Stop***:

- *Go back along this track* in the summary, both right after *Stop* and later from the history or *Clips → Offroad*. It turns Offroad on if needed.
- *Backtrack* on the Offroad screen: when the current track is shorter than 500 m and there are saved ones, it asks which track, nearest first.
- **From anywhere:** it starts where you are, not at the end of the track (`wayHome` in `offroadCore.ts`). On a loop or side road you leave it the way you came. Away from the track, the arrow points to its nearest part. Without a GPS signal yet, the way is chosen at the first position.
- A track that ends where it began: from any place on it, back the way you came; at its start, the whole track in reverse.
- It continues after the app is closed and reopened, for 24 h. *Follow it* leads along the track in the direction it was driven.

 Loops and dead ends you already came back from are skipped, but the way back is always a road you drove. More than 30 m off the track, the arrow points to the nearest part of it and there is one beep. It ends within 20 m of the start.

Works in **every driving mode**. In Day and Night it is started from *Quick access → Show the way back* and follows the trip being recorded, or the last one if it ended less than 12 h ago, joined with the Offroad tracks and drives before it from the last 48 h when one starts where the other ended (`wholeWay` in `src/lib/wayBack.ts`); without a recorded trip there is nothing to follow and the app says so. It does not know one-way streets; a message at the start reminds of them. Hidden in Parking. Leaving Offroad stops it; entering does not.

### Blue arrow

Drawn over the camera picture (`src/components/offroad/WayArrows.tsx`, shapes in `src/lib/wayShape.ts`): in the compass, on the full-screen camera, and on the camera screen in Day and Night, in all themes.

- **One kind of arrow at a time** (owner's request, 2026-12-26): no small arrows beside the curved one, no second arrow above the straight one, and no arrows lying on the line on the map. Do not bring them back.
- Straight on: the wide blue steps that lie along the road and bend with it (the owner chose this one from a photo), the same in portrait and landscape. If the road is slightly to the side or leaves the picture: one straight arrow that turns towards it like a compass needle.
- It is a 3D body (thickness, bevelled edges, light from the top left) that hovers slowly over its shadow. The road shows through it: the body is drawn at 50% (`GLASS` in `WayArrows.tsx`), only the edges stay sharp. The opacity belongs to the whole picture, not to each face, otherwise the back faces show through. The maths is in `src/lib/wayShape.ts`, drawn as SVG, so nothing depends on 3D support of the phone.
- Before a turn (about 9 s ahead, 40 to 250 m): an upright curved arrow to the left or right, and the distance. A turn is a change of direction of 40° or more over 50 m.
- The way back is to the side or behind: the curved arrow, or a U-turn arrow above 130°. Orange = off the track.
- It floats: it is not attached to the asphalt and the camera is not calibrated. It needs a heading, so nothing is drawn before the first one.
- No road names: a track holds only positions.

**Full-screen camera** (`WayCamera.tsx`): the button in the lower left corner of the compass while the camera is in it, or the camera button on the full map. It has recording, photo, save clip, obstacle, zoom, a small map (tap for the full map) and the same bottom strip as the map. The preview is the one of `CameraScreen`, see *Camera in the compass*.

## Obstacles

Boulder, ditch, water, mud, fallen tree, steep slope, other. Saved at the car's position. One warning per approach (50 to 300 m), only for obstacles ahead when the speed is above 1.5 m/s, from any direction when slower.

## 4x4 recommended 🧪

A message, vibration and soft beep when the road is steeper than a car with one driven axle can climb: *4x4 recommended: 18% climb (10°), earth road*. On a descent it says *for the way back*, because the same slope has to be climbed if the road is a dead end. The message under the compass stays while the slope lasts. *Settings → Offroad → Tell me when 4x4 is recommended*, on by default. Code: `src/lib/offroad4x4.ts`.

**The slope is the road's, not the phone's.** It is the best straight line through the barometer height over the last 40 m driven (at least 30 m), and it must hold for 10 m more. Bumps and braking do not add up to 40 m of climb. If the inclinometer is set to zero and trusted, the car's mean pitch must agree within 8 points, otherwise the app says nothing. A phone without a barometer uses the mean pitch alone, with 3 points of margin; with neither, there is no message. Not judged above 43 km/h or below 3 km/h, with GPS worse than 20 m, or across a stop longer than 15 s (a door or window changes the cabin pressure).

**The limit depends on the surface** under the car, read without signal from the downloaded map of Romania (`src/lib/map/roadAt.ts`: nearest road within 20 m that runs the way the car goes; if two are equally close, the better one):

| Surface (OSM) | Grip | Rolling resistance | Front-wheel drive | Rear-wheel drive |
|---|---|---|---|---|
| Hard: paved, `tracktype` 1 | 0.50 | 0.015 | 26% | 23% |
| Gravel, `tracktype` 2 | 0.40 | 0.02 | 20% | 17% |
| Mixed, `tracktype` 3, track or path without a grade | 0.36 | 0.04 | 16% | 13% |
| Earth, `tracktype` 4 | 0.40 | 0.08 | 15% | 11% |
| Soft earth, `tracktype` 5 | 0.40 | 0.10 | 13% | 9% |
| No map, or no road here | as gravel | | 20% | 17% |

Limit = (share · grip − rolling) / (1 ± 0.2 · grip), with 60% of the weight on the driven axle for front-wheel drive and 45% for rear-wheel drive. The shares and the 0.2 weight shift are ordinary car values chosen by us. Grip is taken from the low, wet end of [FAO, table 16](https://www.fao.org/4/T0099E/T0099e03.htm); rolling resistance from [this table](https://hpwizard.com/tire-friction-coefficient.html) and the FAO one. These are calculations, not a test of the car: mud, snow, tyres and load change them. The drive comes from the car profile (`offroad.vehicle.drive`); unknown counts as front-wheel drive, and a 4x4 gets no message.

Checks: `check_offroad.mts` (simulated drives with noise) and the `slope` emulator suite (simulated barometer, a real piece of the map in `tools/e2e/drum.pmtiles`).

## Your car 🧪

*Settings → Offroad → Your car*, or the car button or a tap on the gauges: pick the make, then the model (183 models of 35 makes, plus 8 general shapes), or search both. A model that isn't listed can be typed by hand and gets the closest shape (`offroad.vehicle.name`). Then colour and drive (front, rear, 4x4). The chosen car is drawn on both gauges, from the rear and from the side, to the model's proportions. It is a drawing, not a photo. Code: `src/lib/offroadCar.ts`, `src/components/offroad/CarChoice.tsx`; `tools/offroad/check_car.mts` checks that every drawing fits.

## Inclinometer and rollover warning

- Angles of the **car**: pitch and roll measured from the position saved with *Set to zero*, on level ground with the phone in its mount. The level screen (the camera's `HorizonLevel`) opens by itself when you enter Offroad with the car stopped, and closes when you drive off; the orange message and the *Set to zero* button open it again. The forward axis is the one learned from GPS (see [telemetry.md](telemetry.md)); without it, forward is where the rear camera points. No warning before the zero is set.
- Alerts work only with the phone in the mount. Both start at the same angle, chosen in the Offroad settings from 15° to 45° for roll (default 30°) and for pitch (default 35°), after it was held for 0.4 s: the **red screen** (`TiltFlash.tsx`, on by default, one slow pulse per second over any screen, no blinking with the phone's *reduce motion*) and the **alarm sound** (`offroad.tiltSound`, off by default, repeated every 4 s, at most 5 times). From 70% of the angle only the colours change, with no sound. The app does not know the car's real rollover angle.
- Zeros are kept per phone position, so portrait and landscape are each set once. A saved zero is used only when the phone sits within 12° of it, and dropped beyond 65°. Without a matching zero there are no angles and no warning, only the orange message.
- The warning stays silent after entering Offroad, or after the phone was taken out or turned, until you set the zero or the car drives above 9 km/h for 3 s. A phone held in the hand is not a tilted car (`TiltGuard`).
- A phone moved in its mount is not a tilted car either: a turn of more than 25° in 0.4 s drops the zero (put back in the same place within 5 s, it continues), and so does a mean roll above 12° or pitch above 20° over 20 s of driving above 14 km/h. The screen then asks for a new zero instead of sounding the alarm. A mount shifted slowly by hand while standing is not detected until the car drives.
- The button under the gauges turns the sound on and off. The one on the warning turns off the sound first, then the red screen.
- *Alerts off* silences the sounds; messages and vibration stay.

Checks: `node --experimental-strip-types tools/offroad/check_offroad.mts` and `node --experimental-transform-types tools/offroad/check_state.mts` (stop, restart, next morning), and the `camp` emulator suite.
