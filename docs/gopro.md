# GoPro as a rear camera

Status: 🧪 not yet confirmed with a real camera. Built for the **HERO6 Black**; HERO5 and HERO7 use the same protocol. Newer models use the official Open GoPro API and are not covered.

The camera records on its own card. The phone starts it, stops it, marks moments and shows its live image. After the drive, videos with an impact or a manual save are copied to the phone at the camera's resolution. Telegram clips and trip reports do not contain GoPro video.

## Connecting

1. On the camera: swipe down, *Connections → Connect New Device → GoPro App*. Close the GoPro app on the phone.
2. In IronGate Drive: *Settings → GoPro → Find camera → Connect*, and accept the phone's Bluetooth pairing request. This is needed once.
3. Live image: Android asks once to join the camera's Wi-Fi. On iPhone (and Android 9 or older) choose the network in the phone's Wi-Fi settings; the page shows its name and password, read from the camera over Bluetooth.
4. *Test* on the same page records 5 seconds, marks a moment, stops, and names the step that failed.

After that, opening IronGate Drive in a driving mode connects to the camera, which also wakes it from sleep.

## What goes over which link

| | Bluetooth LE | Camera Wi-Fi |
|---|---|---|
| Start / stop, HiLight mark, status | yes | fallback when Bluetooth is down |
| Live image | no | yes |
| Card: list, delete, copy | no | yes, only while not recording |

- **Phone internet**: Bluetooth does not touch it. On Android 10+ the camera's Wi-Fi is requested as a separate network (`WifiNetworkSpecifier`) and only the GoPro sockets use it, so Live, Telegram and other apps are expected to stay on mobile data. Another Wi-Fi (car hotspot, wireless Android Auto) can be interrupted.
- **iPhone**: the GoPro sockets are pinned to the Wi-Fi interface. iOS decides where other traffic goes; if the internet drops, set the camera network to a manual IP (10.5.5.100, mask 255.255.255.0) with an empty router.
- Joining automatically on iPhone needs the Hotspot Configuration entitlement in the signing profile, so it is not used.

## Behaviour

- Records while the phone records, in driving modes. A phone pause under 5 s (segment or resolution change) does not stop the camera. In Parking mode it stops and disconnects; in the background it keeps recording as long as the app does (see [recording.md](recording.md#background-)) 🧪.
- Every impact, hard brake, accident and manual save adds a HiLight tag. If the camera was still starting, the tag is sent when recording begins (up to 30 s).
- If the link drops while recording, the camera keeps recording and the app reconnects (3 s to 30 s backoff). If the app is killed, stop the camera with its button.
- Only a recording the app asked for, or found running while the phone records, is stopped by the app.
- Warnings, once per session: no card, card full or faulty, under 15 min left, overheating, battery at 10 %.
- *Camera* on the main screen (⟳) has GoPro as its last step: its image fills the screen, while phone and GoPro keep recording. The Live page then shows it too; viewers can also pick *GoPro* on the page (Android, like the rest of Live). The stream is at most 720p, 4 Mbps; the app falls back to 480p if no image comes.
- The live frame can be dragged; the *GoPro* tile in the quick panel turns the feature on and off. The camera may stop sending an image in some recording modes; the frame then says so and the stream is requested again.

## Video settings

*Settings → GoPro* has resolution (4K, 2.7K, 1440p, 1080p) and frame rate (30 or 60; 25 or 50 on a camera set to PAL). *As set on camera* changes nothing. The app writes only the values that differ, while the camera is not recording, then reads them back. If the camera refused or changed one, the journal says so and recording starts anyway.

## Loop

- **Made by the app** (default): normal video in 3-minute files, with a gap of a few seconds between them. Before each file the app makes sure 4 GB are free on the card, deleting the oldest videos it started itself. Needs the camera's Wi-Fi; without it the camera records on until the card is full.
- **Camera** (5, 20, 60, 120 min, whole card): the camera's own *Looping* mode, which works without Wi-Fi and has no stabilisation. After an impact, accident or manual save the app stops it 20 s later, so that loop stays on the card, and starts another. With *whole card* the impact is only tagged.
- **None**: records until the card is full.

The app loop deletes only videos that the app both started and stopped (`gopro-clips.json`), matched on the card by order, spacing and time. On any mismatch (card formatted, videos made by hand in between) it deletes nothing. Impacts and saves are kept until copied.

## Card and copying

- *Settings → GoPro* shows free space and the videos on the card, with *Copy* and *Delete*.
- *Copy to the phone after the drive*: impacts and saves (default), the whole drive, or nothing. Runs after recording stops, with the app open; starting to record stops it, and it resumes later. Impacts and saves go to *Clips → Impact*.
- Sizes at 33 Mbps (1080p) and 66 Mbps (4K 30): about 0.75 GB and 1.5 GB per 3-minute file.
- On the card the videos are in `DCIM/100GOPRO` (then `101GOPRO`, …).

## Code

- `src/lib/gopro/protocol.ts`: commands and status parsing, checked by `node --experimental-strip-types tools/gopro/check_gopro.mts`.
- `src/lib/gopro/card.ts`: the card's file list and what the loop may delete, checked by the same script. `clips.ts` stores the app's own videos.
- `src/lib/gopro/gopro.ts`: the link loop. `src/hooks/useGopro.ts` ties it to the camera screen.
- `modules/dashcam-storage/`: `DashcamGoproModule`, `GoproBle`, `GoproWifi` / `GoproNet`, `GoproPreviewView`, `TsDemuxer` (MPEG-TS over UDP port 8554 → H.264 → MediaCodec / AVSampleBufferDisplayLayer).
- The camera's Wi-Fi password is kept in Keychain / Keystore, not in `settings.json`.
- Protocol source: [KonradIT/goprowifihack](https://github.com/KonradIT/goprowifihack) (unofficial).
