# Privacy & Security

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## 100% Local Processing

- **Blur**: Plate detection (plates only, no faces) (`plates-model-v3` or newer, YOLOX INT8) runs locally via LiteRT (Android) / Core ML (iOS).
- **TSR**: Traffic sign recognition runs locally (`signs-model-v6` or newer + offline OSM `speed-map`).
- **Telemetry & Scoring**: Sensor fusion, pothole detection, and driver scoring run exclusively on-device (`src/lib/vehicleFrame.ts`, `src/lib/score.ts`).
- **Zero Cloud Backend**: No video frames, GPS tracks, or personal data are ever uploaded to developer servers (€0 server cost).

## Evidence Pack Integrity (`src/lib/integrity.ts`)

- Each recorded segment generates a local SHA-256 hash (`src/lib/sha256.ts`).
- `lant_amprente.jsonl` records a sequential hash chain where $H_n = \text{SHA256}(H_{n-1} \parallel \text{Content}_n)$.
- `manifest.json` (`schemaVersion: 1`) lists every file's SHA-256, byte size, and `verified` status.
- Offline verification script: `tools/evidence/verify.js` (unit-tested via `npm run test:integrity`).

## Automated Blur Limitations

- **Detection recall**: Motion blur, extreme night glare, heavy rain, acute angles, or occluded plates may be missed; faces are never blurred by the quantized detector.
- **False positives**: Burned-in overlay text can be pixelated if stamped before blur; always keep `stampVideo` off and apply blur before overlay at export.
- **Legacy devices**: On Android < 10 / iOS < 15 / low-RAM (`DeviceCapabilities`), live blur is disabled to preserve loop recording stability; export-time blur (`export-strict`) or OCR fallback (Android 7) remains available.

## Bring Your Own Telegram Bot Key Storage

- Bot tokens are stored exclusively in **Android Keystore** (AES-256-GCM) / **iOS Keychain** (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) via `DashcamStorageModule`, never in plain `settings.json` or logs, and wiped on **Disconnect**.

## Secrets in Keychain / Keystore 🧪

The Live key and the last Live link sent (it contains the key) use the same secure storage as the Telegram token. In memory they stay in `AppSettings`; only the write to disk separates them (`src/lib/secrets.ts`).

- **Migration**: on the first start after the update, secrets found in `settings.json` are moved to secure storage and read back. Only then are `settings.json` and `settings.bak.json` rewritten without them.
- **Fallback**: if secure storage refuses a value, it stays in the file instead of being lost, and the move is retried on the next start.
- **Reinstall**: the iPhone Keychain survives uninstalling, so a fresh install clears the old values first.
- **New phone**: the values are bound to the device, so Telegram must be connected again.
- Test: `node --experimental-strip-types tools/secrets/check_secrets.mts`.
