# Parking

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

The phone stays in the car (on a power bank or the car's USB) with the app open, watching. Both cameras when the phone can.

> Android 🧪: keeps watching with the screen off or another app open, see [recording.md](recording.md#background-). iPhone: the app must stay on screen, iOS stops the camera otherwise.

## Detection

- **iPhone**: person detection. **Android**: motion detection (CameraX has no person detection).
- **Far** motion (anything moving for 3 s): local recording only, no alert.
- **Near** (largest moving blob ≥ 10 / 7 / 5 % of the frame and ≥ 40 % of its height or width; on iPhone a person box ≥ 0.4) for `presenceSec` (default 8 s): alert.
- **Phone movement** (`parking.motion`): tilt or shake from the accelerometer; a shock peak ≥ 0.6 / 0.4 / 0.25 g starts recording.
- Recording stops after `recordSec` of quiet (default about 1 minute). Clips are named `PARCARE_…`, see [Clips](#clips-).
- **Only a real hit** (`impactDetector.ts`, see [recording.md](recording.md#impact-and-hard-braking-)) marks the clip as an impact. Everything else (person, tilt, shake, small shock, so also getting in and driving off) is recorded unmarked.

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
- `parking.liveLink` (off on a new install, kept on for older ones) is *Live in Parking* in *Settings → Live and Monitoring*, separate from Live while driving. Video is only sent while someone has the page open. See [live.md](live.md).

## Park button 🧪

- Parking starts from the **P** button next to Record (drawn like the other buttons of each theme; under Record where the bar is vertical), the mode chooser or the widget, or **by itself** after the car stands still for `parking.autoMin` while a drive is recorded: 5, 10 (default) or 15 min, or off. By itself only with the app on screen or the phone plugged in: unplugged and out of sight it may be in a pocket, so the drive goes on recording, see [recording.md](recording.md#starting-resuming-stopping-). Plugged in later, it switches then. Suite `spare` in `tools/e2e/run.py`.
- **P** stops the driving recording, pauses the trip and switches to Parking. From then on only parking events are recorded.
- In Parking the same button turns green with a car: **Resume driving**, back to the last driving mode. Within `parking.resumeMin` (default 20 min) it is the same trip and the stop is a pause (left out of the average). Otherwise the trip ended when you stopped. Picking Parking from the mode chooser does not pause the trip.
- Leaving is also automatic: at 10 km/h or more for 3 s, with GPS accuracy of 30 m or better (10 s right after entering Parking, until the car has been seen standing, because GPS speed lags when you press Parking as you stop), or when the position moves 150 m away for 10 s, the screen lights up and the app records in the last driving mode (Day or Night by the sun when auto night is on). Code: `src/hooks/useParkingAuto.ts`, `src/lib/parkingAutoCore.ts`; check: `tools/parking/check_parking.mts`.

Code: `src/components/hud/ParkButton.tsx`, `goParking` in `src/screens/CameraScreen.tsx`.

## Clips 🧪

- Everything filmed in Parking is named `PARCARE_…` and shown in *Clips → Parking* and in *All*.
- They have their own space, `parking.maxGb` (*Settings → Storage → Space for parking clips*, default 5 GB). When they no longer fit, or free space drops under the minimum, the **oldest are deleted automatically**, hits included. The newest one is never deleted. Clips from older versions follow the same rule.
- The bookmark keeps a clip for good (green border); tapping it again gives the clip back to automatic deletion.
- *Delete all* empties the section, kept clips included, after one confirmation.

## Limitations

- Traffic signs are off in Parking.
- Android 9 and older with detection: max 1080p.
- iPhone: locked screen or another app = no surveillance (a Telegram message says so).
