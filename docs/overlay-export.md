# Overlay, export and sharing

## Clean clips, overlay at export ✅

Saved clips stay clean. The overlay is chosen when you export (**Send** → *With overlay* / without), and the choice is remembered (`settings.overlay`, `exportOverlay`). Optional: burn the overlay right at save time (`stampVideo`, off by default).

Overlay elements (each can be checked in Settings and per export): speed, sign limit (round sign, red background over the limit), signs (stay until the next one), position, altitude, grade, heading, g-force, street, OBD values. The text is computed in JS per second (`src/lib/overlay.ts`); native code only draws it (Media3 on Android, AVFoundation on iPhone).

## Re-encoding for sharing 🧪

All exports go through one native pipeline (`ShareFormat.kt` / `VideoStamper.kt`): H.264 + AAC, SDR (HDR is tone-mapped), output verified. This fixes the "unsupported format" problem with 4K HEVC/HDR originals.

## Plate blur 🧪

- At export: *Blur plates* / *No blur*.
- Android: YOLOv8n plate detector on every frame (INT8 model from release `plates-model-v2`, falls back to v1), tracker, pixelation. Analysis runs in parallel with re-encoding. Blurred output is max 1080p (~16 Mbps); without blur you get the 4K original.
- Android 7: OCR only (no model). Known false positive: burned-in overlay text can be pixelated.
- iPhone: Vision text recognition every 0.25 s (no plate model yet), `CIPixellate`.
- Not covered: faces, Live stream, Telegram clips.
- Target architecture (GPU-resident two-pass export, faces, `live-fast` for Live/Telegram, `export-strict` with review step): 🚧 [blur-pipeline.md](blur-pipeline.md). Privacy limits of automatic blur: [privacy-security.md](privacy-security.md#on-device-anonymisation-rules).

## Plates in clip details

Optional local OCR, Romanian plate format only (county + 2 digits + 3 letters, B + 2–3 digits + 3 letters), with O/0 I/1 S/5 B/8 correction and voting across frames. Stored only on the phone, next to the clip.

## Clip details (ⓘ)

Distance, speeds (average over the whole duration and moving average), altitude, climb/descent, max grade, max g, time over the limit, signs seen, plates, acceleration chart, route map coloured by speed (OpenStreetMap, dark map).

## Evidence pack

ZIP with the clip(s) (rear + front), route, `date.csv` (speed / g per second), `semne.csv`, `numere.csv`, and a report with the SHA-256 of each clip. Proposed signed manifest + hash chain: 🚧 [privacy-security.md](privacy-security.md#5-evidence-pack-integrity).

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
