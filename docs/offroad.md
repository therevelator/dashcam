# Offroad mode 🧪

*Settings → Driving → Offroad*. Off by default. Quick access always has *Offroad screen*, which turns the mode on and opens it, and an *Offroad mode* tile: turning it on goes straight to the screen, turning it off saves the current track. The switch in Settings opens the screen too. When on, the screen is also reachable from the bottom bar of the dashboard and the settings page. The camera stays mounted and keeps recording underneath. The app must stay open on the screen: there is no background GPS.

Code: `src/lib/offroadCore.ts` (calculations, runs in Node), `src/lib/offroad.ts` (state, files, warnings), `src/hooks/useOffroad.ts` (mounted in `CameraScreen`, so it works on every screen), `src/screens/OffroadScreen.tsx`, `src/components/offroad/`.

## Where the phone is

*Settings → Offroad → Where the phone is*, also a button on the Offroad screen. **In the mount** uses everything. **In a pocket or elsewhere** turns off roll, pitch, the rollover warning and the magnetometer, because they describe the phone and not the car; the heading then comes only from GPS above 1 m/s and keeps the last value when stopped. A phone without a magnetometer uses the same GPS heading. Track, backtrack and obstacles work in both.

*Settings* in the bottom bar of the Offroad screen (the same list is in Settings → Driving → Offroad) shows each data source with its state (phone sensors, GPS, car) and lets you hide each value, show it as a number, or as a number with a chart. The first choice is ours (`src/lib/offroadTiles.ts`); values from OBD beyond the usual ones are in the same list. With OBD-II on, the screen shows car values, the connection state and engine problems; they come over Bluetooth, so they work wherever the phone is. The app still needs the screen on: a locked phone records no track.

## Phone and tablet

Chosen from the screen size (tablet = the short side is at least 600 points), in portrait and landscape. A tablet shows the gauges next to the compass, taller charts and more car values (oil temperature, fuel level, battery). A phone shows coolant, RPM and engine load, plus the values picked on the OBD screen, until you choose others.

## Camera in the compass

- The middle of the compass is the live camera or the map with the track ([offroad-map.md](offroad-map.md)); the button in the corner switches (`settings.offroad.center`).
- There is one preview, not two. The Offroad screen leaves a round hole (`Mask`), and `CameraScreen` moves its own preview under it (`src/lib/lens.ts`). The preview view is never remounted, because that used to leave it black.
- Switch camera, photo, record, save clip, microphone and zoom call the same functions as the camera screen, so clips and photos land in the same place with the same settings. With front + back, the front camera is a small frame at the bottom of the circle; on Android the photo taken in that mode is a picture of the preview, so from here it is smaller. A GoPro picked as the camera fills the circle.

## Values and charts

- Car (only what the car answers), terrain (altitude, climb, highest roll and pitch), trip (speed, top speed, distance, duration), GPS accuracy and the OBD state. Tap a card for the larger chart. The range is 1, 5 or 20 minutes, kept in memory only.
- Highest roll and pitch, and top speed, count from the start of the track. An angle has to last 0.4 s, so one bump does not count.
- Transmission temperature and 2WD/4WD state are not shown: standard OBD-II has no PID for them.
- The extra OBD values are read often only while this screen is open (`useObdKeys`).

## Compass

- The top is always where the car points. Heading comes from GPS above 4 m/s, otherwise from the magnetometer with the correction learned from GPS. Until the car has driven faster than that once, metal nearby can throw it off.
- In the middle, when it does not show the camera: the map (or, without one, only the drawing), with the track (orange), the way back (blue), the start (green) and obstacles (triangles). A tap changes the radius: 100 m to 2.5 km.

## Track

- One point every 5 m or more, accuracy 30 m or better. Written to `Documents/offroad/current.csv` about every 10 s, so closing the app loses only the last seconds. A track left open is resumed for 6 h, then saved.
- Saved tracks: summary, map (offline, with the Romania file), backtrack, GPX with the obstacles within 60 m as waypoints. They are kept until deleted by hand.

## Trip summary

Shown in *Clips → Trips* for a trip filmed with Offroad on (orange `OFFROAD` badge), and from *Tracks → Summary* for any saved track, filmed or not. Ending a track opens it. It replaces the street map of *Trip details*; everything else there stays (speed, acceleration, g-force, car data from OBD, timeline, clips, exports).

- **Contour map** with the track coloured by grade, altitude, speed or side tilt; tap for the full map. The contours come from the downloaded Romania file; without it the online map has none and the screen says so.
- **Elevation profile** over distance, coloured by grade. A finger on it moves a marker on the map and shows distance, altitude, grade, speed, tilt and time.
- **Figures:** lowest and highest point, finish vs. start, distance per grade step, distance steeper than 15%, the five biggest climbs, steepest climb and descent, largest roll left / right and pitch up / down with time and place, time per roll step, marked obstacles.
- Grades are computed over about 60 m from GPS altitude, so a short ramp can be steeper than shown. Tilt needs the phone in the mount and the inclinometer set to zero, and only exists while recording.
- The trip PDF has the same section. Its contour image is drawn on the phone (`src/lib/map/snapshot.ts`) and is left out when the Romania file is missing or drawing takes over 8 s.
- No driver score, no speed-limit time, no traffic jams, no signs.

Code: `src/lib/offroadSummary.ts` (calculations, runs in Node), `src/lib/offroadReport.ts` (texts, PDF), `src/components/offroad/TripSummary.tsx`, `TrailReport.tsx`.

## Clips, signs and Parking

- Clips, photos and GoPro copies are named `OffRoad_…` and have their own section in Clips, see [recording.md](recording.md).
- Traffic signs are not watched and the map speed limit is off, so there is no limit on screen and no over-limit alert.
- Parking cannot be entered while Offroad is on, see [parking.md](parking.md).

## Backtrack

Follows the recorded track in reverse, for the current track or a saved one. Loops and dead ends you already came back from are skipped, but the way back is always a road you drove. More than 30 m off the track, the arrow points to the nearest part of it and there is one beep. It ends within 20 m of the start.

## Obstacles

Boulder, ditch, water, mud, fallen tree, steep slope, other. Saved at the car's position. One warning per approach (50 to 300 m), only for obstacles ahead when the speed is above 1.5 m/s, from any direction when slower.

## Inclinometer and rollover warning

- Angles of the **car**: pitch and roll measured from the position saved with *Set to zero*, on level ground with the phone in its mount. The level screen (the camera's `HorizonLevel`) opens by itself when you enter Offroad with the car stopped, and closes when you drive off; the orange message and the *Set to zero* button open it again. The forward axis is the one learned from GPS (see [telemetry.md](telemetry.md)); without it, forward is where the rear camera points. No warning before the zero is set.
- Caution from 70% of the chosen limit, alarm at the limit after 0.4 s, repeated every 4 s, at most 5 times. The limits are set by the user; the app does not know the car's real rollover angle.
- Above 65° the phone is assumed to have moved in the mount.
- *Alerts off* silences the sounds; messages and vibration stay.

Check: `node --experimental-strip-types tools/offroad/check_offroad.mts`.
