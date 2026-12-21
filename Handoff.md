# Handoff

Read this first, whichever AI you are. It says what the app is, where things stand and how the owner wants the work done.
Feature details live in [docs/](docs/README.md); this file does not repeat them.

**Last updated:** 2026-12-21. Covers `main` up to `700b10c` (Live page fix).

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
| `src/screens/` | Camera, Clips, Drive, OBD, Settings, System status, Language |
| `src/components/` | UI pieces. `hud/` = camera-screen themes; `hud/deck/` = Frost, Neon, Cockpit |
| `src/hooks/` | Camera engine, loop recorder, sensors, sign recognition, Live, parking, Telegram |
| `src/lib/` | Logic: settings, secrets, trips, reports, signs, speed map, score, integrity, `obd/` |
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
- **Pushing some paths on a `claude/**` branch starts a long workflow:** `tools/signs-model/europe-run.txt`, `tools/plates-model/**`, `tools/speed-map/**`, `plates-model.yml` or `speed-map.yml`.

## Current state

- `main` contains all the work from 2026-12-21: new themes, traffic sign fixes, secrets in Keychain / Keystore, trip map, potholes and PDF report, and the Live page fix.
- Build 113 is the first one meant to contain all of it. When this was written its APK was built and the IPA was still building; 112 was cancelled. See [releases](https://github.com/therevelator/dashcam/releases) for the result.
- The app uses sign model v3. Model v4 is being trained and is published as release `signs-model-v4` only if it reads better than v3.

## Not tested on a phone

From the latest pushes:

- **Themes Frost (default), Neon, Cockpit**, the Permanent / Collapsed top bar and the 3x zoom limit. Existing installs switch to Frost once.
- **Traffic signs:** several signs per frame, yellow temporary signs, the filter for signs of other roads, returning to the map limit after a turn.
- **Secrets:** moving existing values out of `settings.json` on the first start after the update.
- **Trip map, potholes on the map, and `raport.pdf` in the evidence ZIP.** Checked in desktop Chromium with synthetic data. No video frames in the PDF on iPhone.
- **Live page fix:** checked in desktop Chromium with a fake phone server, not in Safari or through the public link.

Older features still unconfirmed include OBD-II with a real adapter, plate blur, the Cloudflare relay, automatic parking, thermal protection, Supervision and Drive backup. The 🧪 marks in `docs/` are the full list.

## Open items

- **Phone test** of everything above, by the owner.
- **Sign model v4:** [training run](https://github.com/therevelator/dashcam/actions/runs/50894649109). Delete the temporary branch `signs-data` after it ends, and never merge that branch.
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
| 2026-12-21 | this file | none (`[skip ci]`) | `Handoff.md` added, and the rule in `AGENTS.md` to read and update it |
| 2026-12-21 | `700b10c` | 113 | Live page: English version works again, video restarts after a network pause, CI check for the page script |
| 2026-12-21 | `5da4bfe` | 112 (cancelled, included in 113) | New themes, traffic signs, secrets in Keychain / Keystore, trip map, potholes and PDF report |
