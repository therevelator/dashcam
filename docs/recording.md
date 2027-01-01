# Recording

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## Loop recording ✅

- The camera records continuously in segments (1, 3 or 5 minutes, per mode) into the app's own `Loop` folder (`LOOP_…mp4`, `PARCARE_…mp4` in Parking).
- When the loop goes over its size limit, or free space drops under the minimum (default 2 GB), the oldest segments are deleted. The limit is one for all resolutions (*Settings → Recording → Storage limit*, default 16 GB); 32 GB or more is a good choice at 4K.
- Segments overlap by 1 s, so nothing is lost at the joint. **iPhone**: persistent recorder. **Android** 🧪: one CameraX recording keeps running and its encoded frames are written into two files for that second (`LoopRecording.kt` in the VisionCamera patch). The new file starts from the last key frame, kept in memory; nothing is encoded twice. A segment that ends before the next one is asked for leaves the recording running 1.5 s without a file, so the next one still joins. If the phone was turned since the recording began, the old way applies once: close, then start (the direction is written once per recording).
- 🧪 **Watchdog on what is really written** (`check()` in `useLoopRecorder.ts`, every 2 s): a recorder that starts but writes nothing for 10 s, one that does not answer at the change of clip, or a camera that is not ready for 20 s counts as *not recording*. *REC* shows only while something is written. It retries with a new video output, then a full camera session reset, with pauses that grow from 2 s to one minute, and **never gives up**. After 6 rounds it says so once, on the screen and on Telegram, and goes on trying.
- 🧪 **Gaps are named**: a break in the recording goes into the Timeline of the trip as *Not recorded 16:36 – 16:41 (5 min): reason*. Every stop also notes who asked for it: the REC button, the widget, *Stop* in the notification, the app closed from the recent apps list, battery, heat.
- 🧪 Known limit: phones differ in how a camera fails. The recovery was checked in a simulation of six failures, not on a phone.
- With another app in front or the screen off, see [Background](#background-).

Code: `src/hooks/useLoopRecorder.ts`, `src/hooks/useCameraEngine.ts`, `src/lib/storage.ts`.

## Background 🧪

Works while something is being recorded: a drive or Parking. It starts by itself and ends 15 s after the recording and the trip are over. After a stop with *Auto-resume* on, Android stays awake for up to 30 min, waiting for the car to leave, with a notification that says so; see [Starting, resuming, stopping](#starting-resuming-stopping-).

| | Android | iPhone |
|---|---|---|
| Video and sound | yes | **no**: iOS takes the camera from any app that is not on screen (only video-call apps are exempt, see [Apple's answer](https://developer.apple.com/forums/thread/855269)). The clip closes when you leave and a new one starts when you return, with a message and a journal entry |
| GPS, speed, trip, map limits | yes | yes, with the blue location mark; stops after 30 min of standing still in the background. |
| Accelerometer, gyroscope: impacts, braking, turns, potholes | yes | yes, without a clip |
| OBD over Bluetooth | yes | yes |
| Parking | yes | no, it needs the camera. A drive never switches to Parking by itself |
| Traffic signs | yes, from camera frames; paused where they are read from the preview (Rear + Front, old Android above 1080p) | no |
| Live video, Auto exposure | paused (they read the preview); exposure keeps its last value | – |

- **Android**: `KeepAliveService.kt`, a foreground service of type camera, microphone and location. Permanent notification with **Stop**. Stop closes the clip and the trip and leaves Parking. Closing the app from the recent apps list does the same. It must start while the app is on screen: Android does not give the camera to a service started from the background.
- The service also keeps JavaScript timers running (a headless task that never ends, registered in `index.ts`), the GPS and sensors of Expo (`patches/expo-location`, `patches/expo-sensors`, both built from source through `expo.autolinking` in `package.json`) and React Native's drawing, which would otherwise pile up until you return.
- **iPhone**: `BackgroundKeeper.swift` follows the location with the *While using the app* permission, which keeps the whole app awake. Background positions come from there, the ones on screen from `expo-location`. Background modes in `app.json`: `location`, `bluetooth-central`.
- Phones that kill background apps (Samsung, Oppo, Xiaomi): take the app out of battery optimization in *Settings → System status*.

Code: `src/lib/background.ts`, `src/hooks/useBackground.ts`. Test: `bg` suite in `tools/e2e/run.py`.

## Saving clips ✅

- **Save clip** tile in *Quick access*, **triple tap** on the image, or a real hit from the front, back or side (driving or parked) saves the previous + current segment and keeps recording for 5–60 s after the event (`postEventSec`). Nothing else saves a clip: not potholes, not hard braking, not movement around a parked car.
- Saved clips go to `Saved`, impacts, parked ones included, to `Impact` (`IMPACT_…`, `PARCARE_…`). Impact clips are locked: nothing deletes them automatically (parking clips have their own limit, see [parking.md](parking.md#clips-)), and every manual delete asks twice. Any clip can be locked or unlocked with the padlock.
- **Recordings screen** 🧪 (`ClipsScreen.tsx`) has two sections. *Trips*: drives, driver score, potholes. *Clips*: *All*, *Saved*, *Impact*, *Parking*.
- *All* lists every file in chronological order, newest first: saved ones with a green border, impact ones with a red border, Parking included. *Saved* and *Impact* show only driving clips, *Parking* everything filmed there. Nothing is copied; the lists read the same files.
- **Deleting:** *Delete all* touches only the clips of its own filter (*Impact* asks twice). *Delete…* in *All* touches only driving clips, never Parking, and says so; it asks whether to delete the unsaved ones or everything (asks twice). Parking clips have their own limit. `OffRoad_…` clips from older versions count as driving clips. The name decides the filter, so it survives moving to the SD card and saving. Clips filmed before this change stay where they were.
- Copy to the phone gallery (album *IronGate Drive*) is optional. From Android 11 on it needs no permission, so none is asked. On iPhone it is off by default and the Photos permission is only asked when you turn it on. iPhone clips are also visible in *Files → On My iPhone → IronGate Drive*. 🧪 on iPhone

## Tap gestures ✅

| Gesture | Action |
|---|---|
| Single tap | Nothing (no accidental saves) |
| Double tap | Screenshot of the screen with the whole overlay (`doubleTapShot`) |
| Triple tap | Save the clip (`tapToSave`) |
| Two-finger pinch | Zoom (never saves) |

The tap window is 250 / 350 / 500 ms (`tapWindowMs`). Known open issue: on some phones the first tap is sometimes ignored; cause not found yet.

## Impact and hard braking 🧪

- `src/lib/impactDetector.ts`: gravity is filtered out, then the **horizontal** force over a 300 ms window is compared with the threshold: 2.2 / 1.5 / 1.0 g (low / medium / high sensitivity; one for driving, one for Parking, in *Settings → Impact and saving*). A single-sample spike is not enough. Only hits from the side, front or back count: if the vertical peak is larger than the horizontal one (potholes, kerbs) the clip is not saved as an impact, however strong the shock is. Below 4 g horizontal the rules are stricter: the vertical peak, including the 0.4 s before the shock, must stay under 70 % of the horizontal one; a shock that swings back and forth (the phone rocking in its mount) is ignored, because a real hit pushes one way; a single-sample spike with a vertical part is ignored; and the phone must still be in the same position 1 s later (within 40°), otherwise it was picked up. Turning the phone in the hand moves gravity to another axis and looks like a horizontal force, so the total felt force must change as well. Severity (*Low / Medium / High*) comes from the number shown next to it: from 2 g medium, from 4 g high. Impacts are only detected **while recording or in Parking**: with recording off the phone is usually in the hand, so nothing counts as an impact and nothing starts by itself. With the car standing, a shock within 4 s of touching the screen is ignored too. The vertical is measured from gravity, so the phone can sit in any position.
- Same thresholds on Android and iPhone (decision: no per-platform tuning).
- Hard braking (`useHardBrake`, 0.45–0.75 g) is noted in the trip and the score, and sent as text on Telegram if that alert is on. It does not save the clip.
- Possible accident (`useDrivingSensors`): ≥ 2.5 g with the same shape as an impact (the phone may fall out of its mount), above 25 km/h followed by a stop within 10 s → saved and sent on Telegram.
- Test: `node --experimental-strip-types tools/impact/check_impact.mts`.

## Photos

- File names start with `FOTO_` and the date.
- Photo button while recording, at the sensor's maximum resolution (`photoMaxResolution`). In Rear + Front mode, and on Android while sign recognition is running, the photo is a snapshot of the preview, so it is smaller.
- Each photo gets a `.json` sidecar (location, speed, OBD values) so the overlay can be chosen at export, see [overlay-export.md](overlay-export.md).

## Cameras ✅

- Every lens the phone exposes (ultra wide, wide, tele, virtual cameras) plus front. Ultra wide via zoom below 1x on Androids that do not expose it separately.
- Camera chip on the main screen: tap = next camera (rear → other lenses → front → rear + front).
- **Rear + Front** (multi-cam): road full screen, cabin in a small window you can drag (`pipPos`, separate for portrait and landscape). Two clips (`…_FATA.mp4` for the front). Only on phones that support concurrent cameras; resolutions come from what the phone reports (`SCALER_MANDATORY_CONCURRENT_STREAM_COMBINATIONS`), with a safe fallback. If it is missing, the app says why.
- If the app crashes on a chosen camera, the next start falls back to the default rear camera with a message (`src/lib/cameraBoot.ts`).

## Resolution, codec and bitrate

- 720p / 1080p / 2K / 4K / 8K or *Native max*; only what the camera supports is selectable.
- **Quality** 🧪 (`videoQuality`, *Settings → Recording*): Low / Medium / High, the same at any resolution, 3 levels instead of the old five. **Advanced** on the same page: codec (`videoCodec`: H.265 by default, H.264, and AV1 only where the chip encodes it), 30 or 60 fps (`videoFps`), bitrate set by hand (`videoMbps`, 0 = by quality). Everything is decided in `src/lib/videoCodec.ts`, checked by `tools/storage/check_codec.mts`.
- **Bitrate at 4K** (decimal MB and GB, with sound, calculated):

  | 4K | Quality | H.265 Mbps | MB per 3 min | GB per hour | H.264 Mbps | MB per 3 min | GB per hour |
  |---|---|---|---|---|---|---|---|
  | 30 fps | Low | 8 | 181 | 3.6 | 13.6 | 307 | 6.1 |
  | | Medium (default) | 10 | 226 | 4.5 | 17 | 384 | 7.7 |
  | | High | 12 | 271 | 5.4 | 20.4 | 460 | 9.2 |
  | 60 fps | Low | 14 | 316 | 6.3 | 23.8 | 537 | 10.7 |
  | | Medium | 17 | 384 | 7.7 | 28.9 | 652 | 13.0 |
  | | High | 20 | 451 | 9.0 | 34 | 766 | 15.3 |

  30 days with an hour of driving a day at 4K30 H.265: 109 / 136 / 163 GB. H.264 gets 1.7 times the H.265 bitrate for about the same picture, AV1 0.75. Other resolutions scale with pixels to the power of 0.75: at 1080p30 H.265 2.8 / 3.5 / 4.2 Mbps. Rear + Front adds the second camera. *Storage limit* goes up to 256 / 512 / 1024 GB where they fit, and its hint says how many hours fit and what 30 days need.
- **What the phone can do** (`planVideo`): `VideoEncoders.kt` reads `MediaCodecList` for hardware encoders only (below Android 10, where the system does not say, `OMX.google.*` and other software names are excluded) and tests each size at 30 and at 60 fps. Order: chosen codec, H.265, H.264 at the same size and frame rate; then the same at 30 fps; then the largest smaller resolution. If the list is empty, no codec is asked for and the phone picks it, at 30 fps.
- **If the camera does not start with the codec**, or the recorder stays stuck twice, the next codec in the order is used, with a message. After 10 s of good recording the failed one is remembered (`codecsBroken`); picking a codec in Settings tries again. On iPhone a refused codec or bitrate falls back inside the recorder.
- **60 fps** stays at 30 in Parking, with Rear + Front, on a hot phone, on Android 9 and older above 1080p, and on cameras that do not offer it. On Android the frame rate is a request: CameraX takes the closest range the camera supports with all the outputs in use.
- **Clearer at night** 🧪 (`videoNightBoost`, on by default, under *Advanced*): clips that start while Night mode is on or the sun is more than 3° below the horizon get 50% more bitrate (`NIGHT_FACTOR`), so 4K30 H.265 is 12 / 15 / 18 Mbps and takes 50% more space for those hours. The front camera and a bitrate set by hand are not changed. The bitrate goes with each clip (`targetBitRate` in `RecorderSettings`, VisionCamera patch), so the recording does not stop: on iPhone every clip has its own writer; on Android `LoopRecording.kt` sends `PARAMETER_KEY_VIDEO_BITRATE` to the running encoder. CameraX has no call for that, so the encoder is reached by reflection (`Recorder.mVideoEncoder`, `EncoderImpl.mMediaCodec`); if that fails, the day bitrate stays.
- **Encoder parameters.** Bitrate is variable (VBR) around the target: `AVVideoAverageBitRateKey` on iPhone, `setTargetVideoEncodingBitRate` on Android, where CameraX leaves the mode to the phone and has no option for it. A key frame every second on Android, fixed inside CameraX (and `LoopRecording.kt` relies on it); at most every 2 seconds on iPhone. Sound: AAC mono 64 kbps, or none (*Record sound*).
- **After a crash or power loss** the Android file stays playable up to the last fragment. On iPhone the clip being written is lost, because the MP4 index is written at the end; finished clips are safe.
- **Plates.** Motion blur comes from the exposure time, not from the bitrate, so no codec setting removes it; 60 fps limits the exposure to 1/60 s, which gives sharper frames in motion but darker ones at night. Blocks (macroblocking) come from too few bits: at night sensor noise uses them up, so High is the safer choice there.
- The debug log (tag `codec`) says what was asked for, what the chip can do and, after the first clip, what was written: codec, size, measured fps and Mbps.
- Android goes through `Recorder.Builder.setVideoMimeType`, iPhone through the writer settings, both from the `videoMimeType` option added in the VisionCamera patch. The container is MP4 for all.
- Sign analysis runs at background priority (`LowPriority.hpp` in the fast-tflite patch) and at most ~10 camera frames per second are converted to RGB, so the encoder keeps its share of a slow processor. 🧪
- Old Android (API < 29) at more than 1080p uses a lighter pipeline (photo 2160×2880, signs from preview, no stabilization) to avoid stutter.

## Zoom 🧪

- Buttons on the right (`zoomButtons`) and pinch with two fingers, up to 3x (`MAX_ZOOM`) or the camera's max, if lower. Applied directly on the camera controller, so recording does not restart. Saved per camera (`zoom`). Rear camera only in Rear + Front. Hidden in Parking.

## Exposure 🧪

Auto runs while driving until you pick a value yourself. A picked value stays exactly there, in every mode, until you go back to Auto (`exposureCtl.comp`, null = Auto).

- Metering on the road area (lower half of the image), not the sky (`exposureCtl.roadMetering`).
- **Auto**: a loop measures a tiny camera image about 10 times a second (4 on old Android, 2 to 3 when the phone is hot; on a slow phone less often, so that it never takes more than a quarter of the screen thread; black bars around the image are ignored). Android reads the preview (`PreviewSampler.kt`). iPhone picks pixels from the recording frames (`LumaSampler.swift` in the VisionCamera patch, `LumaRequest.swift`). An image that does not come within 1.5 s is dropped, and a value the camera did not take is sent again after a second. Night = Night mode or sun below −3°.
- **How Auto decides** (`AutoExposure` and `exposureError` in `src/lib/exposureCore.ts`, checked by `tools/exposure/check_exposure.mts`): the phone keeps its own exposure on the road and the app only corrects it, −1.3…+0.3 EV by day, −1…+1.5 at night starting at +1, always inside what the camera can do. Every image says how far off the exposure is: towards the target brightness of the road, but not so far that more than 5 % of the sky (8 % at night) or 4 % of the traffic area (3 %) turns white, as long as the road stays visible. The exposure moves a little towards it: down at up to 1.2 EV per second, up at up to 0.5 EV per second and only after the image has been too dark for 4 s (1 s when it is very dark, as in a tunnel), so shade, trees and clouds do not make it wander. Errors under 0.35 EV are left alone.
- **Why it is not faster:** build 144 computed the right value from each image and went there in 0.2 to 0.4 s, assuming how fast the camera follows. On a real phone it jumped between −2 and +2 EV. The checks now drive for 40 s past changing shade, trees and lamps, with cameras up to about 2 s behind.
- Every visible change goes to the debug log with what was measured (tag `expunere`), together with the reason when there is nothing to measure and what the camera reports back. *Send the log* is the way to see what Auto did on a phone.
- **Oncoming headlights**, only at night and with a dark sky in the image: when 0.4 % or more of the traffic area is burnt white, the exposure drops 0.7–1.7 EV at the first image (never below −1 EV), so the plate has a chance to be readable. It starts to come back 0.8 s after the lights are gone, slowly, and waits up to 4 s when more cars follow. A light that stays longer than 6 s (lamps, shop windows) only keeps the picture 0.5 EV darker while Auto carries on; high beams on top of it still cut at once. All values go straight to the camera; only the ☀ pill is redrawn (`src/lib/autoExposureState.ts`). How fast the picture follows still depends on the phone's camera.
- **Your own value**, −2…+2 EV in 1/3 steps: slider in *Settings → Recording: advanced* and under the ☀ pill on the camera screen. The pill turns yellow and shows the value (*☀ +1 EV*); Auto stays off. *Back to Auto* under the slider, or a long press on the pill, starts it again. In portrait the pill is at the top: in the status row (panel and dial themes) or above the zoom column (the others). In landscape it stays next to the zoom.
- Exposure is in EV on both platforms. On Android, VisionCamera passed the number to CameraX as a raw step index (1/10 to 1/2 EV each) until the fix in `patches/` (`ExposureEv.kt`), so neither Auto nor the slider had a visible effect.
- HDR video (`hdrVideo`) is experimental, single camera only.

## Camera off 🧪

- Button with a video camera icon on the camera screen, in every theme and mode. It closes the current clip, then the camera; the same button or the camera button on the map or dashboard turns it back on.
- **Record with the camera off records the trip without video** 🧪, for a phone in a mount that cannot see the road: route, speed, g-force, pitch and roll, braking, turns, potholes, OBD, map limits, trip report and score. The status shows *TRIP* instead of *REC*. The dashboard has its own *Record the trip* button. Impacts are counted and can send the Telegram text, without a clip; the Save button only says there is no clip. It also goes on in the background, on iPhone too, and Parking works the same.
- Turning the camera off while recording keeps the trip going without video; turning it back on resumes the video in the same trip. A trip with no video at all says *Recorded without video* in its summary (`TripSummary.noVideo`).
- While it is off nothing else starts it (Auto-record, Auto-resume, driving off from Parking, cooling down): these start the trip without video. In Parking the accelerometer still sends alerts, without a clip. The Live page gets no video.
- Remembered 🧪: after the app is reopened the camera stays as it was left (`settings.cameraOff.off`, `src/lib/cameraPower.ts`). Nothing starts recording by itself.

**On screen while it is off** (Day, Night, Parking), chosen in *Quick access* (first row while the camera is off) or *Settings → Screen and theme*:

- **Map**, the same one as in [map.md](map.md), under the theme's own controls; it follows the car. A 2D / 3D button, and in 3D two fingers change the angle. The map source is written at the very bottom, under the theme's dashboard; it is readable on the full map. With no downloaded map and no internet, the dashboard takes its place and the map returns by itself.
- **OBD dashboard** 🧪, full screen: RPM and the car's own speed on two large gauges (in the OBD gauge theme), then the OBD values chosen in Settings, only those this car reports. It shows while the car is connected; without a connection, or 15 s after it is lost, the map shows and the dashboard returns by itself (`useOffView`).
- **Sensor dashboard**, full screen: speed with the road's limit, direction, altitude, slope, g-force, trip, average and top speed, GPS accuracy, phone, and optionally free space, time and OBD values. What the phone does not measure is "—". Touch and hold a tile to move it; the others make room, and the list scrolls near the edges. The speed tile goes to the top or bottom, or left or right in landscape. The order is kept (`cameraOff.order`, `speedEnd`; `src/components/DragTiles.tsx`), and *Original order* in Settings resets it. Screen readers get *move* actions.

Traffic signs are not read while the camera is off; the limit from the map still works. A photo in progress is finished before the camera closes (at most 5 s).

## Storage

- Internal memory or SD card (*Settings → Storage*). Any non-primary writable volume counts as a card, checked with a real write; *Search the card again* button. The camera screen says *Internal (no SD)* when the card is chosen but missing. 🧪
- **Cleaning** 🧪: the size limits add up phone and card, oldest first. The minimum free space counts only on the volume being recorded to, and only clips on that volume are deleted for it. Checked at every new segment, and every 30 s when almost nothing is free.
- **Impact and Saved are never deleted by the app.** When they take more than half of the space (over 1 GB), the start warning and *System status* say so. The gallery copy is skipped when it would leave less than the minimum free space.
- **Kept clips survive a crash** 🧪: the moment something is worth keeping, the clip is written to `protected.json` (`src/lib/protect.ts`) and the cleaning leaves it alone. If the app dies or the move fails, it is moved to Impact or Saved at the next start or segment. If the chosen volume is full, it stays in the Impact folder of the volume it is on. Check: `tools/storage/check_storage.mts`, suite `guard`.

## Starting, resuming, stopping 🧪

The goal, in the owner's words: *Plug in. Drive. Unplug. Done.* Five settings are on *Settings → Recording* (Auto-record, Auto-resume, quality, clip length, storage limit), plus *Minimum battery*. Everything else runs by itself and can be changed in *Recording: advanced*.

- **Auto-record** (on): recording starts when the car moves, at 10 km/h or more for 3 s. Opening the app does not start it. The app has to be open: Android and iOS do not let a closed app start the camera.
- **Recording stops only** from *Stop* (REC button, widget, notification, closing the app), at the minimum battery, or at the emergency heat step, which protects the phone. Unplugging the charger and losing the car's Bluetooth do not stop it. Standing still does only by [switching to Parking](parking.md#park-button-).
- **Stop can be taken back** for 5 s: a bar says *Recording stops in 5 s*, with *Keep recording* and *Stop now* (`StopUndo.tsx`, `stopAsk.ts`).
- **Auto-resume** (on): after a stop, recording resumes when the car leaves, within 30 min. Stopped with the finger while driving, it stays stopped until the car has stood still once. On Android also with another app open or the screen off; on iPhone only with the app on screen. After that, or if Android closes the app, it has to be opened again.
- **Standing still**: after 5 min the trip is paused (the stop stays out of the average) and recording goes on. After `parking.resumeMin` (20 min) that trip is closed and driving off starts a new one.
- **Leaving** is seen from the GPS speed or, when the speed is missing, from the position moving 150 m away for 10 s.
- **Minimum battery** (`minBatteryPct`: 5, 10, 15 or 20 %, default 10) counts only while the phone is not charging. Below it recording stops, and it does not start.

Code: `src/hooks/useAutoRecord.ts`, `src/hooks/useParkingAuto.ts`, `src/lib/parkingAutoCore.ts`, `src/lib/battery.ts`. Checks: `tools/parking/check_parking.mts`, suite `auto` in `tools/e2e/run.py`.

If the app is killed during a drive (swiped away, dead battery, stopped by the system), the trip is not lost: `src/lib/tripRecovery.ts` writes it to disk every 30 s and the next launch closes it at its last sample and puts it in Trips. Nothing starts by itself. 🧪

**Why it was cut off** 🧪: while it records or guards, the app writes a sign of life every 30 s (`working.json`, `src/lib/lastRun.ts`). If it is still there at the next start, the start warning, *System status* and the trip say when and why: phone turned off or restarted, out of memory, an error of the app, closed by the phone, closed by the user, permission changed, updated. The reason comes from Android 11+ (`ApplicationExitInfo`) and the phone's boot time (`exitCause.ts`); without proof it says *we don't know why*. iPhone gives no reason. While recording is wanted but the camera belongs to another app, the pill says *Camera in use*.

## Thermal protection 🧪

Based on battery temperature (iPhone: system thermal state). Steps relative to *First step* (45 / 47 / 50 °C, default 45; nothing is said or changed below 45):

| Step | Default | What happens |
|---|---|---|
| Warm | 45 °C | error alert on screen, max 1080p, no stabilization, signs 1/s, screen 30 %, Live 1 frame/s |
| Hot | 48 °C | signs off, screen 15 %, Live without video |
| Critical | 52 °C | Telegram warning |
| Emergency | 55 °C | safe stop, restart below 50 °C |

2 °C hysteresis. The resolution comes back by itself after cooling. There is no early warning any more: it guessed from the heating rate and could appear at 29 °C (removed on 2026-12-31). The system thermal status only matters at emergency and above 48 °C. Touching the screen cancels the dimming for 1 minute.

## Screen and battery

- The app does not lower the brightness while driving, day or night: *Screen during the trip* (`keepScreenOn`) is *Always on* by default and Night uses the phone's brightness. Both were set once on existing installs (`brightMigrated`). Only a hot phone still dims the screen, see above. Parking goes dark as before.
- *Screen during the trip* can be set back to dim / black out per mode.
- Battery saver: after 30 s without touch the brightness drops to 30 % (both adjustable).
- Startup check: warns about low space or battery.
