# GoPro as a rear camera

Status: 🧪 not yet confirmed with a real camera. Built for the **HERO6 Black**; HERO5 and HERO7 use the same protocol. Newer models use the official Open GoPro API and are not covered.

The camera records on its own card. The phone starts it, stops it, marks moments and shows its live image. Clips are not copied to the phone, and Live, Telegram and trip reports do not contain GoPro video.

## Connecting

1. On the camera: swipe down, *Connections → Connect New Device → GoPro App*. Close the GoPro app on the phone.
2. In DashCam: *Settings → GoPro → Find camera → Connect*, and accept the phone's Bluetooth pairing request. This is needed once.
3. Live image: Android asks once to join the camera's Wi-Fi. On iPhone (and Android 9 or older) choose the network in the phone's Wi-Fi settings; the page shows its name and password, read from the camera over Bluetooth.
4. *Test* on the same page records 5 seconds, marks a moment, stops, and names the step that failed.

After that, opening DashCam in a driving mode connects to the camera, which also wakes it from sleep.

## What goes over which link

| | Bluetooth LE | Camera Wi-Fi |
|---|---|---|
| Start / stop, HiLight mark, status | yes | fallback when Bluetooth is down |
| Live image | no | yes |

- **Phone internet**: Bluetooth does not touch it. On Android 10+ the camera's Wi-Fi is requested as a separate network (`WifiNetworkSpecifier`) and only the GoPro sockets use it, so Live, Telegram and other apps are expected to stay on mobile data. Another Wi-Fi (car hotspot, wireless Android Auto) can be interrupted.
- **iPhone**: the GoPro sockets are pinned to the Wi-Fi interface. iOS decides where other traffic goes; if the internet drops, set the camera network to a manual IP (10.5.5.100, mask 255.255.255.0) with an empty router.
- Joining automatically on iPhone needs the Hotspot Configuration entitlement in the signing profile, so it is not used.

## Behaviour

- Records while the phone records, in driving modes. A phone pause under 5 s (segment or resolution change) does not stop the camera. In Parking mode and in the background it stops and disconnects.
- Every impact, hard brake, accident and manual save adds a HiLight tag. If the camera was still starting, the tag is sent when recording begins (up to 30 s).
- If the link drops while recording, the camera keeps recording and the app reconnects (3 s to 30 s backoff). If the app is killed, stop the camera with its button.
- Only a recording the app asked for, or found running while the phone records, is stopped by the app.
- Warnings, once per session: no card, card full or faulty, under 15 min left, overheating, battery at 10 %.
- The live frame can be dragged; the *GoPro* tile in the quick panel turns the feature on and off. The camera may stop sending an image in some recording modes; the frame then says so and the stream is requested again.

## Video settings and loop

*Settings → GoPro* has resolution (4K, 2.7K, 1440p, 1080p), frame rate (30 or 60; 25 or 50 on a camera set to PAL) and loop (none, 5, 20, 60, 120 min, whole card). The default for each is *As set on camera*, which changes nothing.

- The app writes only the values that differ, while the camera is not recording, then reads them back. If the camera refused or changed one, the journal says so and recording starts anyway.
- Loop uses the camera's own *Looping* mode, which has no stabilisation. The camera keeps the last chosen minutes and overwrites older footage; stopping keeps the last loop.
- After an impact, accident or manual save, the app stops the camera 20 s later so that loop stays on the card, waits 2 s and starts a new one. Hard brakes are only tagged. With *whole card* the app does not restart, so old parts are overwritten even if tagged.
- Kept loops take card space, and the camera does not delete them.

## Where the footage is

On the microSD card in the camera, in `DCIM/100GOPRO` (then `101GOPRO`, …). It is not in *Clips* and takes no phone storage. Copy it with a card reader, USB cable or the GoPro app.

## Code

- `src/lib/gopro/protocol.ts`: commands and status parsing, checked by `node --experimental-strip-types tools/gopro/check_gopro.mts`.
- `src/lib/gopro/gopro.ts`: the link loop. `src/hooks/useGopro.ts` ties it to the camera screen.
- `modules/dashcam-storage/`: `DashcamGoproModule`, `GoproBle`, `GoproWifi` / `GoproNet`, `GoproPreviewView`, `TsDemuxer` (MPEG-TS over UDP port 8554 → H.264 → MediaCodec / AVSampleBufferDisplayLayer).
- The camera's Wi-Fi password is kept in Keychain / Keystore, not in `settings.json`.
- Protocol source: [KonradIT/goprowifihack](https://github.com/KonradIT/goprowifihack) (unofficial).
