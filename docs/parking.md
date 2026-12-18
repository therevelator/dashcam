# Parking

The phone stays in the car (on a power bank or the car's USB) with the app open, watching. Both cameras when the phone can.

> The app must stay in the foreground. In the background Android and iOS stop the camera and the sensors.

## Detection

- **iPhone**: person detection. **Android**: motion detection (CameraX has no person detection).
- **Far** motion (anything moving for 3 s): local recording only, no alert.
- **Near** (largest moving blob ≥ 10 / 7 / 5 % of the frame and ≥ 40 % of its height or width; on iPhone a person box ≥ 0.4) for `presenceSec` (default 8 s): alert.
- **Phone movement** (`parking.motion`): tilt or shake from the accelerometer; a shock peak ≥ 0.6 / 0.4 / 0.25 g counts as an impact.
- Recording stops after `recordSec` of quiet (default about 1 minute). Clips are locked in *Impact* (`PARCARE_…`).

## Smart alert filter 🧪

`src/lib/parkingAlerts.ts`:

| Level | Example | What happens |
|---|---|---|
| 3 | impact, shock | Alert every time (30 s between peaks) |
| 2 | tilt, person near the car | Alert, then a pause of `alertCooldownMin` (default 10 min) with a silent summary |
| 1 | small shake, motion far away | Local recording only. Two different weak types within 60 s become level 2 |

- Quiet hours (off by default, 23–6): below level 3 alerts arrive silently.
- `alertFar` brings back the old behaviour (far motion also alerts).
- One Telegram clip per alert: 15 s, 720p, plus the Live link.

## Entering Parking

- Every time you enter Parking the first Telegram message has the location (address, Maps/Waze buttons, pin) and the Live link. The app waits up to 40 s for the tunnel; otherwise it says why the link is missing.
- All Parking messages (alert, clip, summary, resume) include the location and the Live link.
- `parking.liveLink` (default on) starts the Live server and tunnel in Parking even if Live is otherwise off. Video is only sent while someone has the page open. See [live.md](live.md).

## Parking / Resume driving button 🧪

- **Parking** button on the main screen (left side, all themes): pauses the trip and switches to Parking.
- It becomes **Resume driving**: back to the last driving mode. If you resume within `parking.resumeMin` (default 20 min), it is the same trip and the stop is a pause (left out of the average). Otherwise the trip ended when you stopped.
- Picking Parking from the mode chooser does not pause the trip.

## Automatic parking 🧪

`engine.autoParking` (default on): switches to Parking after `parkAfterMin` (default 10 min) without engine signs, and back to driving when you leave. Engine signs: OBD (RPM / voltage), the car's Bluetooth, calibrated engine vibrations, GPS. Lost GPS while moving does not count as stopped.

## Limitations

- Traffic signs and plate OCR are off in Parking.
- Android 9 and older with detection: max 1080p.
- No foreground service for the camera: locked screen = no recording.
