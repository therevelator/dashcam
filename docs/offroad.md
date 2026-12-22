# Offroad mode 🧪

*Settings → Driving → Offroad*. Off by default. Quick access always has *Offroad screen*, which turns the mode on and opens it, and an *Offroad mode* tile that turns it on or off (off saves the current track). When on, the screen is also reachable from the bottom bar of the dashboard and the settings page. The camera stays mounted and keeps recording underneath. The app must stay open on the screen: there is no background GPS.

Code: `src/lib/offroadCore.ts` (calculations, runs in Node), `src/lib/offroad.ts` (state, files, warnings), `src/hooks/useOffroad.ts` (mounted in `CameraScreen`, so it works on every screen), `src/screens/OffroadScreen.tsx`, `src/components/offroad/`.

## Where the phone is

*Settings → Offroad → Where the phone is*, also a button on the Offroad screen. **In the mount** uses everything. **In a pocket or elsewhere** turns off roll, pitch, the rollover warning and the magnetometer, because they describe the phone and not the car; the heading then comes only from GPS above 1 m/s and keeps the last value when stopped. A phone without a magnetometer uses the same GPS heading. Track, backtrack and obstacles work in both.

Roll and pitch, altitude, speed, track length, climb and OBD can each be switched off. With OBD-II on, the screen shows the values picked on the OBD screen, the connection state and engine problems; they come over Bluetooth, so they work wherever the phone is. The app still needs the screen on: a locked phone records no track.

## Compass

- The top is always where the car points. Heading comes from GPS above 4 m/s, otherwise from the magnetometer with the correction learned from GPS. Until the car has driven faster than that once, metal nearby can throw it off.
- In the middle, drawn without internet: the track (orange), the way back (blue), the start (green) and obstacles (triangles). A tap changes the radius: 100 m to 2.5 km.

## Track

- One point every 5 m or more, accuracy 30 m or better. Written to `Documents/offroad/current.csv` about every 10 s, so closing the app loses only the last seconds. A track left open is resumed for 6 h, then saved.
- Saved tracks: map (needs internet for tiles), backtrack, GPX with the obstacles within 60 m as waypoints. They are kept until deleted by hand.

## Backtrack

Follows the recorded track in reverse, for the current track or a saved one. Loops and dead ends you already came back from are skipped, but the way back is always a road you drove. More than 30 m off the track, the arrow points to the nearest part of it and there is one beep. It ends within 20 m of the start.

## Obstacles

Boulder, ditch, water, mud, fallen tree, steep slope, other. Saved at the car's position. One warning per approach (50 to 300 m), only for obstacles ahead when the speed is above 1.5 m/s, from any direction when slower.

## Inclinometer and rollover warning

- Angles of the **car**: pitch and roll measured from the position saved with *Set to zero*, on level ground with the phone in its mount. The forward axis is the one learned from GPS (see [telemetry.md](telemetry.md)); without it, forward is where the rear camera points. No warning before the zero is set.
- Caution from 70% of the chosen limit, alarm at the limit after 0.4 s, repeated every 4 s, at most 5 times. The limits are set by the user; the app does not know the car's real rollover angle.
- Above 65° the phone is assumed to have moved in the mount.
- *Alerts off* silences the sounds; messages and vibration stay.

Check: `node --experimental-strip-types tools/offroad/check_offroad.mts`.
