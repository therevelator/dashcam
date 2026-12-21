# Handoff

Read this first, whichever AI you are. It says what the app is, where things stand and how the owner wants the work done.
Feature details live in [docs/](docs/README.md); this file does not repeat them.

**Last updated:** 2026-12-22. Covers `main` up to `2ed717b` (dial themes, Offroad, pitch and roll, Live video).

## Keep this file current

Every push to `main` includes an update of this file, in the same push:

1. Change the date and the "covers up to" commit above (the last code commit of the push).
2. Add the push to [Recent pushes](#recent-pushes), newest first, and keep the last 10.
3. Correct *Current state*, *Not tested on a phone* and *Open items*. Delete what is no longer true.

The repository is **public**. Never write keys, tokens, passwords, Live links, e-mail addresses, device identifiers, or signing or account details here.

## Working rules

- **Work on a branch.** Push to `main` only when the owner says "push". That approval covers the work ready at that moment, not later work.
- **A push to `main` builds the APK and IPA** and publishes a public `build-N` release. A newer push cancels a build still running, so check the Actions tab first. If the owner asks for a push without a build, put `[skip ci]` in the message of the last commit pushed: no build starts and a running one is left alone.
- **The owner does the phone testing.** Say when something is ready and what was not tested. Never report a feature as working on a phone unless the owner confirmed it.
- **Reply in Romanian.** Commit messages and code comments are mostly Romanian; `docs/` is in English.
- When a feature changes, update its page in `docs/`, with ✅ / 🧪 / 🚧 as explained in [docs/README.md](docs/README.md).

## What the app is

A dashcam app for Android 7+ and iPhone, with an English and Romanian interface. It records in a loop, saves clips on impact or on demand, and adds speed limits and traffic signs, trips and reports, parking alerts on Telegram, OBD-II data, a Live page in the browser and Google Drive backup. Recognition and scoring run on the phone. Proprietary license (IronGate Software LTD).

Stack: Expo SDK 58, React Native 0.88, VisionCamera 5, TypeScript, plus a local native module in Kotlin and Swift.

## Layout

| Path | What is there |
|---|---|
| `App.tsx` | Entry: permissions, orientation, and switching screens with plain state |
| `src/screens/` | Camera, Clips, Drive, OBD, Offroad, Settings, System status, Language |
| `src/components/` | UI pieces. `hud/` = camera-screen themes; `hud/deck/` = Frost, Neon; `hud/dials/` = Crystal, Military, Carbon, Retro. `offroad/` = compass, inclinometer |
| `src/hooks/` | Camera engine, loop recorder, sensors, sign recognition, Live, parking, Telegram |
| `src/lib/` | Logic: settings, secrets, trips, reports, signs, speed map, score, integrity, pitch and roll (`attitude*.ts`), Offroad (`offroad*.ts`), `obd/` |
| `src/i18n/` | Translations. The key is the Romanian text; `en.ts` maps it to English |
| `modules/dashcam-storage/` | Native code: storage, Live server and page, tunnel and relay, video export, plate blur, OBD |
| `tools/` | Check scripts, model training, speed map, Cloudflare Live relay, evidence verifier |
| `patches/` | Fixes to VisionCamera and fast-tflite, applied by `npm ci` |
| `.github/workflows/` | `build.yml` (app), model training, monthly speed map |

## Traps

- **No Expo Router and no `src/app/`**, although `AGENTS.md` describes them. Navigation is the `screen` state in `App.tsx`.
- **No `android/` or `ios/` folders at the root.** `expo prebuild` generates them; native code goes in `modules/dashcam-storage/`.
- **ESLint is not set up**, so there is no lint baseline. CI runs `npx tsc --noEmit` and the check scripts listed in `build.yml`.
- **New text goes through `t()`** and needs an entry in `src/i18n/en.ts`. The Live page puts translations inside JavaScript strings in `LivePage.kt`: an unescaped apostrophe once broke the whole English page. `node tools/live-page/check_live_page.mjs` catches this.
- **Secrets never go in `settings.json`.** Use `src/lib/secrets.ts` (Keychain / Keystore). Do not add `expo-secure-store`.
- **Every `Modal` uses `ALL_ORIENTATIONS`**, otherwise iOS crashes in locked landscape.
- **Edit `patches/` by hand.** Regenerating a patch can lose older fixes.
- **Pushing some paths on a `claude/**` branch starts a long workflow:** `tools/plates-model/**`, `tools/speed-map/**`, `plates-model.yml` or `speed-map.yml`. Sign model v4 trains only on demand.
- **Native classes looked up by name need a keep rule** in `modules/dashcam-storage/android/consumer-rules.pro`. R8 renamed `PreviewView` in release builds and Live had no video; `build.yml` now checks the APK for it.
- **Pitch and roll have one source**, `src/lib/attitude.ts`. Roll is `null` when the phone lies flat.

## Current state

- The app uses sign model v3. Model v4 is being trained and is published as release `signs-model-v4` only if it reads better than v3.
- Build 113 is the last one installed by the owner. For newer ones see [releases](https://github.com/therevelator/dashcam/releases) and the Actions tab.

All the work that started on 2026-12-21 and is on `main`:

- **Themes:** Frost (default) and Neon with panels at the bottom; Crystal, Military, Carbon and Retro with two dials. Cockpit is gone and a saved Cockpit setting becomes Carbon. Satellite count (Android; GPS signal quality on iPhone), OBD values in the bottom area, top bar Permanent / Collapsed, zoom capped at 3x. See [docs/themes.md](docs/themes.md).
- **Text-only HUD:** the buttons are back (record, settings, quick access, save, photo). In build 113 it had none, so there was no way out of it.
- **Offroad mode**, off by default: large compass, recorded track with backtrack and GPX, obstacles, inclinometer with rollover warning, OBD values, and a choice for a phone in the mount or in a pocket. See [docs/offroad.md](docs/offroad.md).
- **Pitch and roll** on the real axes of the phone, with history in trip details, the Drive screen, clip details and the PDF reports. Older trips have no history. See [docs/telemetry.md](docs/telemetry.md).
- **Traffic signs:** several signs per frame, yellow temporary signs, a filter for signs of other roads, the map limit after a turn, the limit in exported video follows the drive, "wrong way" is never shown.
- **Trips and reports:** the trip map no longer frames an empty area, potholes on the map and in the PDF, and a full `raport.pdf` in the evidence ZIP.
- **Secrets** moved from `settings.json` to Keychain / Keystore.
- **Live page:** the English page starts again; the video, missing in Android release builds, is fixed, and changing camera or resolution no longer restarts the stream. The same fix restores the sky exposure measurement.
- **CI:** check scripts for pitch and roll, Offroad, secrets and the Live page; a check for `PreviewView` in the APK.

## Not tested on a phone

From the latest pushes:

- **Dial themes Crystal, Military, Carbon, Retro:** type-checked, never run on a device or simulator.
- **Text-only HUD buttons.**
- **Offroad mode**, and **pitch and roll** with their history. The calculations pass the check scripts; the screens were not run on a phone.
- **Live video fix:** checked on a desktop with the real relay and server code, not on a phone. The owner confirmed on build 113 that everything else on the shared link works.
- **Themes Frost (default) and Neon**, the Permanent / Collapsed top bar and the 3x zoom limit. Existing installs switch to Frost once.
- **Traffic signs:** several signs per frame, yellow temporary signs, the filter for signs of other roads, returning to the map limit after a turn.
- **Secrets:** moving existing values out of `settings.json` on the first start after the update.
- **Trip map, potholes on the map, and `raport.pdf` in the evidence ZIP.** Checked in desktop Chromium with synthetic data. No video frames in the PDF on iPhone.

Older features still unconfirmed include OBD-II with a real adapter, plate blur, the Cloudflare relay, automatic parking, thermal protection, Supervision and Drive backup. The 🧪 marks in `docs/` are the full list.

## Open items

- **Phone test** of everything above, by the owner.
- **Sign model v4:** [training run](https://github.com/therevelator/dashcam/actions/runs/50894649109). Delete the temporary branch `signs-data` after it ends, and never merge that branch.
- **GoPro as a second camera:** branch `claude/project-thread-tfupfj`, set aside by the owner on 2026-12-22. Do not merge it until the owner asks. Never tried with a real camera.
- **GPU plate blur**, also for Live and Telegram clips: branch `claude/project-thread-8y75vy`, not merged, conflicts with `main` in `src/i18n/en.ts`.
- **Single time base and sensor hub:** branch `claude/project-thread-livk3g`, not merged. Do not take its secrets or settings changes; `main` already has a newer version.
- **[PR #6](https://github.com/therevelator/dashcam/pull/6)** (technical specs) is open and was in conflict with `main`.
- **Clean-up:** `.gradle/` cache files under `modules/dashcam-storage/android/` were committed by mistake, and many old `claude/project-thread-*` branches remain. Ask before deleting.
- **Known leftover:** `telegram-queue.json` can briefly hold a Live link in unsent messages.

Do not start these unless the owner asks:

- Departure and accident alerts: cancelled by the owner.
- The 100 ms accelerometer in `useLive`, gaps in plate blur, and signs that are only a few pixels wide at 40 m: left as they are for now.

## Recent pushes

| Date | Up to commit | Build | What changed |
|---|---|---|---|
| 2026-12-22 | `2ed717b` | 118 | Four dial themes instead of Cockpit, buttons in the text-only HUD, Offroad mode, pitch and roll with history, Live video in release builds, sign model v4 trains only on demand |
| 2026-12-21 | `c732b01` | none (`[skip ci]`) | `Handoff.md` added, and the rule in `AGENTS.md` to read and update it |
| 2026-12-21 | `700b10c` | 113 | Live page: English version works again, video restarts after a network pause, CI check for the page script |
| 2026-12-21 | `5da4bfe` | 112 (cancelled, included in 113) | New themes, traffic signs, secrets in Keychain / Keystore, trip map, potholes and PDF report |
