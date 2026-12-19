# Privacy & Security

## 100% Local Processing

- **Blur**: Face/plate detection (`plates-model-v2` INT8 YOLOv8n) runs locally via LiteRT (Android) / Core ML (iOS).
- **TSR**: Traffic sign recognition runs locally (`signs-model-v3` + offline OSM `speed-map`).
- **Telemetry & Scoring**: Sensor fusion, pothole detection, and driver scoring run exclusively on-device (`src/lib/vehicleFrame.ts`, `src/lib/score.ts`).
- **Zero Cloud Backend**: No video frames, GPS tracks, or personal data are ever uploaded to developer servers (€0 server cost).

## Evidence Pack Integrity (`src/lib/integrity.ts`)

- Each recorded segment generates a local SHA-256 hash (`src/lib/sha256.ts`).
- `lant_amprente.jsonl` records a sequential hash chain where $H_n = \text{SHA256}(H_{n-1} \parallel \text{Content}_n)$.
- `manifest.json` (`schemaVersion: 1`) lists every file's SHA-256, byte size, and `verified` status.
- Offline verification script: `tools/evidence/verify.js` (unit-tested via `npm run test:integrity`).

## Automated Blur Limitations

- **Detection recall**: Motion blur, extreme night glare, heavy rain, acute angles, or occluded plates/faces may be missed by the quantized detector.
- **False positives**: Burned-in overlay text can be pixelated if stamped before blur; always keep `stampVideo` off and apply blur before overlay at export.
- **Legacy devices**: On Android < 10 / iOS < 15 / low-RAM (`DeviceCapabilities`), live blur is disabled to preserve loop recording stability; export-time blur (`export-strict`) or OCR fallback (Android 7) remains available.

## Bring Your Own Telegram Bot Key Storage

- Bot tokens are stored exclusively in **Android Keystore** (AES-256-GCM) / **iOS Keychain** (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) via `DashcamStorageModule`, never in plain `settings.json` or logs, and wiped on **Disconnect**.
