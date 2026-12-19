# Privacy, retention and evidence integrity 🧪

*Settings → System → Privacy and evidence* (`src/components/PrivacySettings.tsx`, `settings.privacy`). Built from the proposal in `privacy-security.md` (PR #6). Not legal advice.

## Retention 🧪

`src/lib/retention.ts` runs 15 s after start and every 6 hours. It only reads and rewrites the small per-clip track files (`NAME.json`); clips themselves are never touched.

| Data | Default | What happens |
|---|---|---|
| Raw telemetry (`tele` = g per axis 5/s, `obd` rows per second) | 30 days | removed from the track file; GPS samples, peak g, signs stay (map, overlay, evidence pack keep working) |
| Recognised plates (`plates`, OCR text) | 7 days | removed from the track file (only shown when *Save plates* is on, which is off by default) |
| Google Drive copies | until the size limit | copies older than N days are deleted from Drive, except clips already deleted from the phone (only copy) |
| Trip journals | 90 days | existing setting, *Driving → Trip journal* |
| Loop / Saved / Impact clips | — | loop by size (existing), Saved / Impact until you delete them |

*Clean up now* runs it immediately.

## Hash chain 🧪

`src/lib/integrity.ts`. When a segment closes (`writeTrack`), the app hashes the clip with the native streaming `File.digest('SHA-256')` on a background thread and appends one line to `Documents/integrity/chain-YYYYMMDD.jsonl`:

```json
{"v":1,"seq":1832,"file":"LOOP_20261218_081720.mp4","sha256":"9f2c…","size":187654321,"t_start":…,"t_end":…,"t_logged":…,"prev":"…","hash":"…"}
```

`hash = SHA-256(prev + canonical_json(entry without hash))` (sorted keys, `src/lib/sha256.ts`). `integrity/head.json` keeps the last `seq`/`hash` so the chain continues across days. Saving a clip into Saved / Impact waits for its hash first (`whenHashed`), so the chain always has the original. Toggle: *SHA-256 hash chain* (on by default).

Not done yet: **signing** the chain (ECDSA P-256 in Android Keystore / Secure Enclave). It needs a native signing key; secrets are already in SecureStore (see below). Until then the pack says `"signed": false`.

## Evidence pack additions 🧪

On top of the clips, GPX and CSVs (see [overlay-export.md](overlay-export.md#evidence-pack)):

- `manifest.json` (`dashcam.evidence/1.0`): app version, platform, device model, chain head, and every file in the ZIP with SHA-256, size and role. Clips have `recorded_as`, `original` (hash found in the chain) and `chain_seq`.
- `lant_amprente.jsonl`: the chain entries for these clips plus the next entry (shows the link onwards).
- `VERIFICARE.txt`: how to check the hashes by hand and what it proves / doesn't prove.
- `raport.txt` says per clip whether it is unchanged since recording.

Verify on a computer: `node tools/evidence/verify.js <unzipped folder>` (no dependencies). Test: `npm run test:integrity` (app SHA-256 vs Node crypto, chain building, tampered file and tampered entry are caught).

## Secrets in SecureStore 🧪

The Telegram bot token, the Google refresh token and client secret, the Live relay secret and the Live key are no longer written to `Documents/settings.json` (which is visible in the iPhone Files app and included in Android auto-backup). They live in `expo-secure-store`: Keychain on iPhone (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, not copied to iCloud), Android Keystore on Android, excluded from auto-backup by the plugin's backup rules.

- In memory the settings object still holds them, so the rest of the code didn't change; only the write to disk splits them out (`src/lib/secrets.ts`).
- **Migration**: on the first start after the update the secrets found in `settings.json` move to SecureStore, are read back to check, and only then the file (and `settings.bak.json`) is rewritten without them. A non-empty value in the file always wins (it can only come from an older version).
- If SecureStore fails, the app keeps the secrets in the file as before instead of losing them.
- After restoring a backup or moving to a new phone, the tokens have to be entered again (by design: they are bound to the device).

## What leaves the phone 🧪

- **Live**: two toggles decide what the page shows: *OBD values and engine* and *g-force, tilt and trip*. With OBD off the app also stops reading every PID for the viewer. While a video viewer is connected the camera screen shows a blue **"Live: N watching"** badge (also on the black battery-saver screen). The relay stores nothing.
- **Telegram / Drive**: explained in the same screen (Telegram keeps what we send; Drive sees only app files, public links off).
- **Blur**: the export sheet and the privacy screen say what automatic blur can miss (small/angled/dirty plates, night, faces, audio, car, street names, house numbers) and that the person publishing is responsible under GDPR. Local recordings are never blurred.

## Still open

- Live key in the URL fragment instead of `?k=` (needs a bootstrap page on the phone server and on the relay).
- VIN masking in exports / journal text.
- "Remove audio" on export.
