# IronGate Moto

A second app for motorcyclists, built from the same code as IronGate Drive, with only the [Offroad mode](offroad.md). 🚧 🧪 Nobody has tried it on a phone or on a motorcycle yet.

## How it is built

`EXPO_PUBLIC_VARIANT=moto` at build time. Without it the result is IronGate Drive, unchanged.

| What | Where |
|---|---|
| Name, id (`com.dashcam.moto`), icon, iPhone permission texts | `app.config.js`, on top of `app.json` |
| The switch in code: `MOTO`, `APP_NAME` | `src/lib/variant.ts` |
| Texts: the app name, and motorcycle instead of car, in both languages | `src/i18n/moto.ts` |
| Motorcycle drawings in the inclinometer | `src/components/offroad/MotoArt.tsx` |
| APK, IPA, emulator run (`moto` suite), release `moto-build-N` on `main` | `.github/workflows/moto.yml` |
| Checks | `tools/moto/check_moto.mts` |

Locally: `EXPO_PUBLIC_VARIANT=moto npx expo run:android`. The two apps have different ids, so they install side by side and share no clips or settings. A fix in Offroad reaches both.

## What differs from Offroad in IronGate Drive

- Offroad is always on: the app opens on its screen, and *Menu* replaces *Exit*.
- Nothing starts by itself. *Track* starts the track and, with the phone in the mount, the recording; *Finish* stops both, shows the summary and leaves the screen ready for another track. The option *Track starts by itself* is hidden.
- Back closes the app when no track is open.
- One place for *Tracks and clips*. Trips, driver score, potholes, dashboard, signs, speed limits, driving alerts, Parking, Supervision and automatic start are not in the menu.
- The red tilt screen is off by default and the default side angle is 45° instead of 30°: a motorcycle leans that much in an ordinary bend. It can be turned on in the Offroad settings.

## Not known yet

- How well lean is measured in long bends and with handlebar vibration. The calculation is the one made for cars.
- Whether handlebar vibration triggers false impacts. The impact level is in *Menu → Modes*.
