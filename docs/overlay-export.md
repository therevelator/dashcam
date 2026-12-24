# Overlay, export and sharing

## Clean clips, overlay at export ✅

Saved clips stay clean. The overlay is chosen when you export (**Send** → *With overlay* / without), and the choice is remembered (`settings.overlay`, `exportOverlay`). Optional: burn the overlay right at save time (`stampVideo`, off by default).

Overlay elements (each can be checked in Settings and per export): speed, sign limit (round sign, red background over the limit), signs (stay until the next one; Stop, Yield and keep-right / left signs 12 s, as on screen), position, altitude, grade, heading, g-force, street, OBD values. The limit circle follows the limit that was on screen at each second (stored in every GPS sample of the clip's track, 7th value; older clips rebuild it from the signs). The text is computed in JS per second (`src/lib/overlay.ts`); signs are 1/9 of the frame height at most, never taller than the text box; native code only draws it (Media3 on Android, AVFoundation on iPhone).

## Re-encoding for sharing 🧪

All exports go through one native pipeline (`ShareFormat.kt` / `VideoStamper.kt`): H.264 + AAC, SDR (HDR is tone-mapped), output verified. This fixes the "unsupported format" problem with 4K HEVC/HDR originals.

## Without sound 🧪

*No sound* in the export sheet, or always from *Settings → Privacy and evidence*. See [privacy.md](privacy.md#sound-and-vin-).

## Plate blur 🧪

Plates only (no faces). The local loop recording is never blurred: it is the evidence. Blur applies to what leaves the phone.

- At export: *Blur plates* / *No blur* (mode **strict**: detector on every frame).
- Telegram clips (Parking alert 15 s, accident, whole clip) and Live frames: *Settings → Overlay and plates → Blur plates on Live and Telegram* (on by default). Telegram uses mode **fast** (detector on every 3rd frame of the 720p copy, same bitrate so it stays under 50 MB). If blurring fails, the alert still goes out, unblurred.
- Mosaic: 6 × 2 cells per plate box plus a small per-cell brightness jitter (the old 10 × 3 grid was about one cell per character, too weak). Boxes have a safety margin.

### Android
- Detector: YOLOv8n INT8 from release `plates-model-v2` (falls back to v1, then to OCR without internet).
- Frames for the detector: the hardware decoder writes into a GL texture (`GpuFrames.kt`), the GPU rotates and downsizes it to the model width (960), only that small image is read back. The 4K frame never goes through the CPU. Falls back to the old CPU YUV→RGB path (`VideoFrames.kt`) if the device can't do it.
- Offline tracker (`PlateTracker.kt`) fills gaps and extends tracks; mosaic in a Media3 `GlEffect` (`PlateBlurEffect.kt`) during re-encode, in parallel with the analysis. Output max 1080p (~16 Mbps).
- Live (`LivePlateBlur.kt`): the frame is already small (GPU `TextureView.getBitmap(w, h)`). The detector runs on its own thread at up to ~8 Hz on the latest frame, never blocking the stream; a causal tracker (constant velocity, 25 % margin + speed × time since last detection, kept 0.7 s) moves the boxes in between. The Live page shows “🔒 Plates hidden”.
- Android 9 and older (e.g. Note 8): no Live blur, the page says “Plates are not hidden on this phone”. Export and Telegram blur still run, slower. Android 7: OCR only (no model).

### iPhone
- Detector: the same weights converted to Core ML (release `plates-model-coreml-v1`, workflow `plates-coreml.yml`), downloaded on first blur and compiled on the phone. Runs on the Neural Engine / GPU. Without it: Vision text recognition as before.
- Two passes, all on GPU: `AVAssetReader` frames (IOSurface) → Core Image on Metal (rotate + letterbox to 640) → Core ML → offline tracker; then `AVAssetReader` → Core Image mosaic rendered straight into the encoder's buffers → `AVAssetWriter` (H.264, controlled bitrate, audio copied). Max 1080p.
- No Live on iPhone.

Not done yet (see the proposal in PR #6): review bar with low-confidence seconds, manual boxes, `anonymisation.json`, a model trained on EU/RO plates.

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
