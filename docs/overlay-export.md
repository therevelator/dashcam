# Overlay, export and sharing

## Clean clips, overlay at export ✅

Saved clips stay clean. The overlay is chosen when you export (**Send** → *With overlay* / without), and the choice is remembered (`settings.overlay`, `exportOverlay`). Optional: burn the overlay right at save time (`stampVideo`, off by default).

Overlay elements (each can be checked in Settings and per export): speed, sign limit (round sign, red background over the limit), signs (stay until the next one; Stop, Yield and keep-right / left signs 12 s, as on screen), position, altitude, grade, heading, g-force, street, OBD values. The limit circle follows the limit that was on screen at each second (stored in every GPS sample of the clip's track, 7th value; older clips rebuild it from the signs). The text is computed in JS per second (`src/lib/overlay.ts`); signs are 1/9 of the frame height at most, never taller than the text box; native code only draws it (Media3 on Android, AVFoundation on iPhone).

## Re-encoding for sharing 🧪

All exports go through one native pipeline (`ShareFormat.kt` / `VideoStamper.kt`): H.264 + AAC, SDR (HDR is tone-mapped), output verified. This fixes the "unsupported format" problem with 4K HEVC/HDR originals.

## Plate blur 🧪

- **Pipeline**: Zero-copy GPU/MediaCodec surface pipeline on export (`PlateBlur.kt` / `PlateBlurEffect.kt` on Android, `PlateBlur.swift` Core Image / Metal on iOS) — avoids full-resolution CPU frame readbacks.
- **Detect-and-track**: Quantized INT8 YOLOv8n detector (`plates-model-v2` on LiteRT, Core ML on iOS) runs at 5–10 Hz on downscaled frames, paired with an IoU/Kalman tracker (`PlateTracker.kt`) using 15–25% bounding-box padding and Dual-Kawase / GPU mosaic blur.
- **`live-fast` vs `export-strict`**: `DeviceCapabilities` (`src/lib/device.ts`) separates `live-fast` (disabled on Android < 10 / iOS < 15 / low-RAM to protect loop recording) from `export-strict` (full-frame export-time blur up to 1080p ~16 Mbps; without blur you get the 4K original).
- Android 7: OCR only (no LiteRT). Known false positive: burned-in overlay text can be pixelated if stamped before blur.

## Plates in clip details

Optional local OCR, Romanian plate format only (county + 2 digits + 3 letters, B + 2–3 digits + 3 letters), with O/0 I/1 S/5 B/8 correction and voting across frames. Stored only on the phone, next to the clip.

## Clip details (ⓘ)

Distance, speeds (average over the whole duration and moving average), altitude, climb/descent, max grade, max g, time over the limit, signs seen, plates, acceleration chart, route map coloured by speed (OpenStreetMap, dark map).

## Evidence pack

ZIP with the clip(s) (rear + front), a full PDF report (`raport.pdf`), the trip report for the clip's stretch of road (`detalii_calatorie.pdf`), route, `date.csv` (speed / g per second), `semne.csv`, `numere.csv`.

🧪 Also `manifest.json` (SHA-256 of every file, whether each clip is unchanged since recording), `lant_amprente.jsonl` (hash chain excerpt) and `VERIFICARE.txt`. Details and the verify script: [privacy.md](privacy.md).

## Photo stamp 🧪

Photos have a sidecar `.json` from capture time; at export you pick plain / with location / with overlay / with OBD (`settings.photoOverlay`). Native `PhotoStamp` draws on a copy.

## Screenshots

Double tap = screenshot with everything on screen (Android `PixelCopy`; iPhone draws the camera photo under the UI layers, since the camera layer itself comes out black).

## Sharing

`src/lib/share.ts` → on Android a native share with the app's own FileProvider (works for internal storage and SD), on iPhone `expo-sharing`.

## Google Drive backup 🧪

- *Settings → Google Drive*. **Android**: *Connect with Google* (native sign-in, no client ID in the app). **iPhone**: code on google.com/device (OAuth device flow, needs GitHub secrets `GDRIVE_CLIENT_ID` / `GDRIVE_CLIENT_SECRET`).
- Scope `drive.file` (the app only sees its own files).
- Backs up *Impact* + *Saved* (not the loop), Wi-Fi only, app open, not while driving. Size limit (default 10 GB, oldest copies removed), optional local delete after a verified upload, optional public links (default: only your account).
- Files are reserved first (metadata only, works on mobile data) so the QR code in the daily report exists before the upload.
- Google Cloud setup (one time, already done for the official build): Drive API on, consent screen External and published, Android client `com.dashcam.app` with the SHA-1 of the signing key. Privacy policy: irongate.ie/dashcam/privacy-policy.
