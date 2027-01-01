# Build and install

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

## Stack

Expo SDK 58, React Native 0.88, [VisionCamera 5](https://github.com/mrousavy/react-native-vision-camera) (Nitro API), TypeScript. Navigation with plain state (no Expo Router, despite what `AGENTS.md` says). Native code in the local Expo module `modules/dashcam-storage` (Kotlin + Swift).

There are no `android/` and `ios/` folders in the repo: they are generated with `npx expo prebuild` (CNG).

## Local build

```bash
npm ci                 # also applies patches/ (patch-package)
npx expo run:android   # or run:ios, with a device connected
npx tsc --noEmit       # typecheck
npm run check:i18n     # untranslated Romanian text
```

## CI (`.github/workflows/build.yml`)

On every push to `main`:

| Job | Output |
|---|---|
| `typecheck` | TypeScript + i18n check (warning only) |
| `android` | `IronGateDrive.apk`: release, installs directly; signed with the Expo debug key, or with your own key if the secrets below exist |
| `android-test` | `IronGateDrive-test.apk` with developer mode, artifact only (14 days) |
| `play` | `IronGateDrive-play.aab` for Google Play, id `ie.irongate.drive`, artifact only; see [play-store.md](play-store.md) |
| `ios` | `IronGateDrive-unsigned.ipa` |
| `release` | GitHub release `build-N` with the APK and IPA |

**Own signing key.** The debug key is public, so anyone can sign an update of the app. With the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`, the job signs the APK again with that key. Create it once with `keytool -genkeypair -v -keystore release.jks -alias app -keyalg RSA -keysize 4096 -validity 10000`, keep a copy outside GitHub, never in the repository. Android refuses an update signed with another key: the old version has to be uninstalled first, which **deletes its clips and settings**. So do it before giving the app to other people. Never run on CI yet.

Concurrency cancels an older run on the same branch, so a manual run gets cancelled by a later push. Wait for the push run instead.

## Install

- **Android**: download `IronGateDrive.apk` from the [latest release](https://github.com/therevelator/dashcam/releases/latest) and install (allow unknown sources). Android 7.0+.
- **iPhone**: install `IronGateDrive-unsigned.ipa` with Sideloadly or AltStore using your Apple ID. With a free Apple ID it expires after 7 days.

## Model and data workflows

They run separately and publish releases that the app downloads at runtime (nothing big is inside the APK):

| Workflow | Release | Used for |
|---|---|---|
| `signs-model-europe.yml` (manual) | `signs-model-v6` | Real photos (Panoramax, Roboflow Europe, GTSRB, GTSDB): new classifier and detector (YOLOX Nano, Apache 2.0). The result stays as an artifact of the run; `from_run` publishes a run that passed. `classifier_run` + `detector_run` repeat only the check |
| `plates-model.yml` (manual) | `plates-model-v3`, `plates-model-coreml-v2` | Plate blur detector for Android and iPhone: YOLOX (Apache 2.0) trained on Open Images V7 and UC3M-LP, both CC BY. Three manual steps: train, then `train_run` (picks a model that passed the comparison with the published one, makes the Core ML version and checks it on a Mac), then `from_run` (publishes) |
| `speed-map.yml` (monthly) | `speed-map-ro-v1` | offline speed limits |

Commits that only touch `tools/` should use `[skip ci]` so they do not retrain.

### Model licences

Both detectors are YOLOX (Megvii, Apache 2.0), started from its public COCO weights and trained with our own loop (`tools/signs-model/train_detector_yolox.py`). No AGPL code or weights are used any more.

- **Plates:** [Open Images V7](https://storage.googleapis.com/openimages/web/factsfigures_v7.html) (boxes by Google, CC BY 4.0; photos CC BY 2.0, the author and page of each one in `tools/plates-model/openimages.json.gz`) and [UC3M-LP](https://zenodo.org/records/17152029) (Universidad Carlos III de Madrid, CC BY 4.0). The earlier set (`keremberke/license-plate-object-detection`) is not used: it mixes photos whose origin is not stated.

  Nano 640 INT8 was picked (run 53067372096, 2027-01-01). On 969 photos kept out of training (1,439 plates at least 12 px wide), share of plates covered by the blur, with boxes on nothing per 100 photos in brackets:

  | Model | Video (0.12) | Photo (0.25) | One pass, CI machine |
  |---|---|---|---|
  | Old, INT8 | 84.6% (79) | 81.5% (45) | 13.4 ms |
  | **YOLOX Nano 640 INT8** (Android) | 92.4% (45) | 90.5% (24) | 8.9 ms |
  | YOLOX Nano 640 float (weights used on iPhone) | 94.9% (40) | 94.1% (25) | 19.1 ms |
  | YOLOX Tiny 512 INT8 | 95.2% (43) | 94.2% (26) | 15.2 ms, and 7 passes per frame instead of 5 |

  A third of these plates are from UC3M-LP, a set the old model never saw in training, and the new one trained on other photos of it. On Open Images alone, video: 78.7% before, 88.8% now. Small plates (12 to 40 px): 49.8% before, 72.2% now, so some far away ones are still missed.
- **Signs:** the sources are in the notes of each `signs-model-vN` release.

### Newer models

🧪 At app start (and at most every 12 hours while it stays open) the app asks GitHub for the next release number of the sign model and, on Android once blur was used, of the plate model. If it exists, it is downloaded in the background and the old one works until then. No app update is needed. The speed map is not checked. To publish a new model:

- use the **next number**, without gaps (`signs-model-v7`, `plates-model-v4`), and the same file names;
- set `"version"` in `signs-model.json` / `plates-model.json` to that number, or the app skips it;
- if the model needs new app code (other inputs, other order of the classes), set `"format": 2`: apps that only know format 1 skip it.

## Patches

`patches/` (applied on `npm ci`): VisionCamera (preview rotation, recorder errors, iOS file path for the persistent recorder, HardwareBuffer fallback on Android < 8, iOS preview orientation) and react-native-fast-tflite (safe load on Android 7). Running `npx patch-package` again regenerates the patch from local `node_modules` and can lose old hunks; edit the diffs by hand.

## Translations

Gettext style: the key is the **Romanian** text, `src/i18n/en.ts` maps it to English; a missing key stays Romanian. Keep every entry inside the single `en` object: from 2026-12-19 a second one at the end of the file was never read, and about 330 texts showed in Romanian. Use `t('…')` in components (`useLang()`), `N_()` for module-level tables. Every new text in UI, alerts, Telegram or PDF goes through `t()` and gets an entry in `en.ts`. Native errors use `L.tr("ro", "en")`. Saved data (journal, labels, mode names) stays Romanian and is translated on display. Reasons starting with *Parcare* / *Impact* are parsed; in English they must start with *Parking* / *Impact*.

## Android 7 check

LiteRT needs API 26. Before adding a native library, check the APK: `readelf -V --wide lib/arm64-v8a/*.so | grep LIBC_[O-Z]`; any hit breaks Android 7.

**HTTPS certificates.** Old Android versions get no new root certificates. Android 7.0 lacks ISRG Root X1 (Let's Encrypt), so GitHub downloads (maps, sign models), irongate.ie and the Live tunnels failed with "Trust anchor for certification path not found". The app brings the missing public roots, for every HTTPS request, in `modules/dashcam-storage/android/src/main/res/raw/dashcam_roots.crt`, used by `res/xml/dashcam_network.xml` up to Android 13; from 14 on, the system updates its own. They are added to the system ones and nothing is skipped in the check; certificates installed by the user are still not trusted. Only in release builds, because in debug it would block Metro.

`tools/tls/check.sh` (workflow *Certificate HTTPS*) checks each server against the real Android 7.0 store, with and without our roots: **add every new server to its list**. The emulator suite `tls` downloads the map on Android 9 with its certificates replaced by those of Android 7.0.

## Feature-gating matrix (`src/lib/device.ts`)

Core loop recording, telemetry CSV, and Telegram alerts stay active on all supported devices. Heavy features are gated by `getDeviceCapabilities()` with explicit UI reasons:

| Feature | Modern Android (API 29+) & iOS 15+ | Android 8–9 (e.g. Note 8) | Android 7 (API 24–25) | Legacy iOS (< 15) / Low RAM |
|---|---|---|---|---|
| `scope` | `full` | `core+export` | `core+ocr` | `core+export` |
| Loop recording + Telemetry + Telegram | ✅ | ✅ | ✅ | ✅ |
| Live Blur (`live-fast`) | 🧪 | Disabled (export fallback) | Disabled | Disabled (export fallback) |
| Export Blur (`export-strict`) | 🧪 (`litert-gpu` / `coreml-metal`) | 🧪 (`litert-gpu`) | 🧪 (`ocr-fallback`) | Disabled (`< iOS 15`) |
| Live TSR | 🧪 (`330 ms`) | 🧪 (`600 ms`, 1 s above 1080p; TFLite on up to 4 threads) | Disabled (`LIBC` / API 26) | Disabled |
| Multi-camera | ✅ / 🧪 (HW dependent) | Disabled | Disabled | Disabled |

## Status legend

- ✅ Used on a phone
- 🧪 Not yet confirmed on a phone
- 🚧 Work in progress

## Known limitations

- iOS never allows the camera in the background; Android does, see [recording.md](recording.md#background-).
- Android: segments overlap by 1 s 🧪; if the phone was turned since the recording began, that one joint can lose a few frames, see [recording.md](recording.md#loop-recording-).
- Rear + Front: zoom, exposure and low light boost from the mode apply only partly; signs analysed on the rear only.
- Changing orientation during recording on iPhone may rotate the buffers of the current segment.
