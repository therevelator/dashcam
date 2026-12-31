# Privacy, retention and evidence integrity 🧪

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

How long data is kept is in *Settings → Storage*, what leaves the phone and the fingerprints in *Export and privacy*, what a Live viewer sees in *Live and Monitoring* (`src/components/PrivacySettings.tsx`, `settings.privacy`). Built from the proposal in `privacy-security.md` (PR #6). Not legal advice.

## Retention 🧪

`src/lib/retention.ts` runs 15 s after start and every 6 hours. It only reads and rewrites the small per-clip track files (`NAME.json`); clips themselves are never touched.

| Data | Default | What happens |
|---|---|---|
| Raw telemetry (`tele` = g per axis 5/s, `obd` rows per second) | 30 days | removed from the track file; GPS samples, peak g, signs stay (map, overlay, evidence pack keep working) |
| Debug log (`debug/`) | 7 days | deleted at start and every 6 hours |
| Trip journals | 90 days | existing setting, *Storage → How long data is kept* |
| Loop / Parking / Saved / Impact clips | — | loop and parking by size (oldest first), Saved / Impact until you delete them |

*Clean up now* runs it immediately.

The app no longer reads licence plates. Plates saved by older versions are deleted from the track files once, at the first start (`purgeOldPlates`), and never reach an export.

## Hash chain 🧪

`src/lib/integrity.ts`. When a segment closes (`writeTrack`), the app hashes the clip with the native streaming `File.digest('SHA-256')` on a background thread and appends one line to `Documents/integrity/chain-YYYYMMDD.jsonl`:

```json
{"v":1,"seq":1832,"file":"LOOP_20261218_081720.mp4","sha256":"9f2c…","size":187654321,"t_start":…,"t_end":…,"t_logged":…,"prev":"…","hash":"…"}
```

`hash = SHA-256(prev + canonical_json(entry without hash))` (sorted keys, `src/lib/sha256.ts`). `integrity/head.json` keeps the last `seq`/`hash` so the chain continues across days. Saving a clip into Saved / Impact waits for its hash first (`whenHashed`), so the chain always has the original. Toggle: *SHA-256 hash chain* (on by default).

**Signature** 🧪: each new entry carries `sig` and `kid`, an ECDSA P-256 signature over `hash`, made with a key created in the phone's security chip (Android Keystore, StrongBox when there is one; Secure Enclave on iPhone) that can't be taken out of it (`EvidenceKey.kt` / `EvidenceKey.swift`). It proves the entries were written by that phone and not changed later. It does not prove the phone or the app was not modified before recording. A phone without such a key keeps the unsigned chain and the pack says `"signed": false`.

## Evidence pack additions 🧪

On top of the clips, GPX and CSVs (see [overlay-export.md](overlay-export.md#evidence-pack)):

File names follow the app language; the Romanian ones are used here. In English: `rear` / `front` (clips), `track.gpx`, `track.json`, `data.csv`, `g_force.csv`, `signs.csv`, `hash_chain.jsonl`, `VERIFY.txt`, `report.pdf`, `trip_details.pdf`, and the ZIP is `EVIDENCE_…`. `verify.js` accepts both.

- `manifest.json` (`dashcam.evidence/1.0`): app version, platform, device model, chain head, and every file in the ZIP with SHA-256, size and role. Clips have `recorded_as`, `original` (hash found in the chain) and `chain_seq`.
- `manifest.sig`, `public_key.pem` and, on Android, `attestation.pem`: the signature of the manifest, the public key, and the certificate chain by which Google confirms that the key lives in the phone's chip.
- `lant_amprente.jsonl`: the chain entries for these clips plus the next entry (shows the link onwards).
- `VERIFICARE.txt`: how to check the hashes by hand and what it proves / doesn't prove.
- `raport.pdf` (`src/lib/clipReport.ts`): the full report: frames (Android), route map, speeds, g-force, events, potholes, signs, OBD, per-second table, and every file with its SHA-256, saying per clip whether it is unchanged since recording. If the phone cannot print a PDF, a shorter `raport.txt` takes its place.
- `detalii_calatorie.pdf` (`journalHtml` on `sliceJournal`, `src/lib/journalSlice.ts`): everything *Trip details* shows, cut to the clip's start and end, with every figure recalculated for that interval (3-minute clip = 3 minutes of data). Works for the trip in progress and for saved ones; without a journal it uses only the clip's track file. The driver score in it covers the clip only, so a few events weigh more than on the whole trip.

Verify on a computer: `node tools/evidence/verify.js <unzipped folder>` (no dependencies). It also checks the signatures and the attestation. Test: `npm run test:integrity` (app SHA-256 vs Node crypto, chain building, tampered file and tampered entry are caught).

## Sound and VIN 🧪

- **Without sound**: *No sound* in the export sheet, and *Settings → Export and privacy* for every clip that leaves the phone, trip and day ZIPs included (`privacy.muteExports`, off by default). The audio track is dropped without re-encoding (`VideoMute.kt` / `VideoMute.swift`). The evidence pack keeps the original with sound, because its hash would no longer match.
- **VIN**: journals, exports and the debug log show only the last 4 characters (`maskVin`, `hideVins` in `src/lib/obd/elm.ts`), also in journals saved earlier.

## What leaves the phone 🧪

- **Live is private until you ask for it**: on a new install Live, the public link and the Parking link are off. Turning one on asks *Who can watch?*: same Wi-Fi, or from anywhere. Phones that already had the app keep their settings.

- **Live**: two toggles decide what the page shows: *OBD values and engine* and *g-force, tilt and trip*. With OBD off the app also stops reading every PID for the viewer. While a video viewer is connected the camera screen shows a blue **"Live: N watching"** badge (also on the black battery-saver screen). The public link goes through a free tunnel service (Serveo or a backup one), which can see the video.
- **Telegram**: explained in the same screen (Telegram keeps what we send).
- **Blur**: the export sheet and the privacy screen say what automatic blur can miss (small/angled/dirty plates, night, faces, audio, car, street names, house numbers) and that the person publishing is responsible under GDPR. Local recordings are never blurred.
- **Google ML Kit** (Android text recognition, helps the plate blur): the pictures stay on the phone, but the library sends Google technical data about its own use ([list](https://developers.google.com/ml-kit/android-data-disclosure)).
- **Map with the camera off and the small map over the camera** (off until you press its button): without a downloaded map, the tiles around the car come from OpenFreeMap, as on the full-screen map.
- **Debug log**: only when you press *Send log*, as an e-mail draft you send yourself. See [settings.md](settings.md#debug-log-).
- **Map in PDF reports**: making a trip or evidence PDF downloads the few OpenStreetMap tiles around the route (as the in-app map does) and asks the phone's geocoder for the start and end address.

## Still open

- Live key in the URL fragment instead of `?k=` (needs a bootstrap page on the phone server).
