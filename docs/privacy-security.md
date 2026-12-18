# Privacy, security and integrity

Status: 🚧 **proposal**, based on the code on `main` (`7dd4769`). Not legal advice: the GDPR points below are an engineering reading and need a check by someone qualified before a store release.

## 1. What leaves the phone

| Channel | What goes out | To whom (who can read it) | Transport | Blur today | Retention outside the phone |
|---|---|---|---|---|---|
| **Live via Cloudflare relay** (`live.md`) | MJPEG video (rear/front), `/state`: GPS position, speed, every OBD value, engine codes, phone temperature | anyone with the link; **Cloudflare** (TLS ends at the Worker, so the relay sees plaintext frames) | WSS phone → Worker, HTTPS viewer | none | none stored by our Worker (streams only); Cloudflare logs per their policy |
| **Live via SSH tunnels** (serveo, pinggy, localhost.run) | same as above | anyone with the link; **the tunnel operator** (they terminate HTTPS) | SSH reverse tunnel | none | unknown, third party |
| **Live link key** | `?k=<key>` in the URL | ends up in browser history, Telegram chat, possibly referrer/logs | | | |
| **Telegram** (`telegram.md`) | text alerts with address/position, 15 s / 30 s clips (rear camera), trip and daily PDF reports, live location every 2 s (if on), Live link | the chat members; **Telegram servers** (bot chats are not end-to-end encrypted) | HTTPS Bot API | none | kept by Telegram until deleted from the chat |
| **Google Drive backup** (`overlay-export.md`) | *Impact* and *Saved* clips (original quality), daily report PDFs | the account owner; **anyone with the link** if *public links* is on | HTTPS, `drive.file` scope | none | until the size limit removes old copies |
| **Share / export** | clip (optionally blurred ≤ 1080p), photos, evidence pack ZIP | whoever the user sends it to | system share sheet | optional, plates only | out of our control |
| **Map tiles** | tile requests reveal the area being viewed | `tile.openstreetmap.org` | HTTPS | | OSM server logs |
| **Model / speed map downloads** | IP address, nothing else | GitHub releases | HTTPS | | |

Plate OCR text (clip details) and the journal (positions, stops, plates) stay on the phone. They are inside `Documents/`, see §3.

## 2. Findings in code

| # | Finding | Evidence | Severity | Fix |
|---|---|---|---|---|
| P1 | **Secrets in a plain JSON file that is visible in the iOS Files app**: Telegram bot token, Google refresh token / client secret, relay secret live in `Documents/settings.json`; `UIFileSharingEnabled = true` exposes `Documents/` in *Files → On My iPhone → DashCam* | `settings.ts:803`, `app.json:17` | **High** | move secrets to `expo-secure-store` (Keychain / Android Keystore-backed); or keep `settings.json` in `Library/Application Support` (not exposed) and only clips in `Documents/` |
| P2 | Same file is in Android auto-backup by default (unless excluded) | default `allowBackup` | Medium | exclude secrets (they'll be in SecureStore after P1); add backup rules via a config plugin |
| P3 | Live key in the URL query | `useLive.ts:99` | Medium | put the key in the URL **fragment** (`#k=…`, never sent to servers or in referrers); the page JS exchanges it for the cookie it already sets; rotate key from Settings |
| P4 | SSH tunnel fallbacks give plaintext video to third parties | `LiveTunnel.kt`, `live.md` | Medium | when the relay is configured, turn the SSH fallbacks **off by default**; label them "third-party, not private" |
| P5 | No sign on the car phone that someone is watching Live | `live.md` ("There is no sign on the car phone") | Medium (privacy of passengers/driver) | small persistent "👁 Live" indicator while a viewer is connected; required in Supervision mode anyway (exists as a badge) |
| P6 | Outbound clips and Live are never blurred | `telegram.md`, `live.md` | Medium | `live-fast` blur, see [blur-pipeline.md](blur-pipeline.md) |
| P7 | Evidence pack has SHA-256 of the clips in a text report, but no signature and no chain to recording time | `export.ts:250–330` | Low → Medium for insurance use | manifest + signature, §5 |
| P8 | Raw VIN in exports (trip CSV / journal JSON, if included) | `obd.ts` reads `0902` | Low | salted hash in exports, raw only on the phone |
| P9 | Supervision mode tracks another person | `live.md` | Legal/ethical | keep the visible badge, add a one-time consent screen on the supervised phone ("this phone sends position, speed and video to …") |

## 3. Minimal protection model

### Data classes

| Class | Examples | Default location | Leaves the phone |
|---|---|---|---|
| S0 secrets | bot token, OAuth tokens, relay secret, Live key, signing key | SecureStore / Keystore / Keychain | never (key only as part of the link) |
| S1 evidence | loop and saved clips, raw telemetry | app storage / SD | only on explicit export / backup |
| S2 personal derived | journal, positions, stops, plates OCR text, score | app storage, not in Files/Gallery | only on explicit export |
| S3 outbound | Live frames, Telegram clips, Drive copies, exports | — | yes, minimised and blurred where possible |

### Retention (defaults to propose)

| Data | Default | Setting |
|---|---|---|
| Loop segments | by size limit (exists) | exists |
| Saved / Impact clips | until deleted (locked) | exists |
| Raw telemetry per trip | 30 days, then keep only derived + events | new |
| Journal | 90 days | new |
| Plate OCR text | 7 days, off by default | new |
| Drive copies | size limit (exists), plus "delete after N days" | new |
| Telegram | outside our control; say so in the settings screen | text |
| Live | not stored by our relay; keep it that way (document in the relay README) | — |

### On-device anonymisation rules

- Never blur the local recording (evidence, legitimate interest in an accident).
- Blur by default everything that is **published**: `export-strict` default on for "Share" targets that aren't a direct message to a known contact; `live-fast` for Live and Telegram where the device supports it.
- **Limits of automatic blur** (must be in the UI next to the toggle): it can miss plates/faces (small, angled, dirty, at night, partially hidden), it doesn't cover other identifying data (car model + colour + location + time, street names, house numbers, audio with voices). Under GDPR the person publishing a recording is responsible; automatic blur reduces risk, it doesn't remove responsibility. Audio: offer "remove audio" on export (cheap and often the bigger privacy issue).
- Background on the legal side (to verify): the household exemption doesn't cover a camera filming public space (CJEU C-212/13 *Ryneš*), and it certainly doesn't cover publishing. Dashcam rules differ per EU country.

## 4. Transport hardening

- Relay: keep TLS (workers.dev). Add per-link rate limits (exist: 3 streams, 8 req, 3 GB/day). Add viewer count to `/state` so the phone can show P5.
- Optional later: end-to-end encryption of Live frames (AES-GCM with a key in the URL fragment, decrypted in the page JS). Cloudflare would then see only ciphertext. Cost: CPU on phone (small at 720p MJPEG), more complex page.
- Telegram: say clearly in Settings that Telegram stores what we send. Option "text only, no clips" for privacy-minded users.
- Drive: public links stay off by default (exists).

## 5. Evidence pack integrity

Goal: show that a clip wasn't modified after it was recorded, and record how it was produced. A rooted phone can still fake everything; this is tamper-evidence, not proof of truth. Write that in the pack.

### At recording time

- When a segment closes, compute SHA-256 (streaming, on a background thread; ~1–2 s per GB on modern phones, *hypothesis*, measure on Note 8).
- Append to a **hash chain** `Documents/integrity/chain.jsonl`: `{seq, file, sha256, size, t_start_wall, t_end_wall, t_gps, prev_hash, entry_hash}` where `entry_hash = SHA-256(prev_hash || canonical_json(entry_without_hash))`.
- Every 10 minutes (and at each saved clip), sign the latest `entry_hash` with a per-install key: **ECDSA P-256** in Android Keystore (hardware-backed where available) / Secure Enclave on iPhone. P-256 is the common denominator of both.

### In the pack

```
evidence_20261218_081720.zip
  clips/IMPACT_20261218_081720.mp4
  clips/IMPACT_20261218_081720_FATA.mp4
  data/                         # contract files from schema.md (gnss, vehicle, events)
  date.csv  semne.csv  numere.csv   # human-readable, as today
  manifest.json
  manifest.sig                  # ECDSA P-256 over manifest.json
  public_key.pem
  chain_excerpt.jsonl           # chain entries covering these clips + signed checkpoint
  README.txt                    # how to verify, what it does and doesn't prove
```

`manifest.json`:

```json
{
  "schema": "dashcam.evidence/1.0",
  "created_wall": "2026-12-18T08:31:02+02:00",
  "app": {"version": "1.0.0+60", "platform": "android"},
  "device": {"model": "SM-F976B", "os": "Android 16", "key_attested": true},
  "time": {"source": "gnss+ntp", "offset_gps_minus_wall_ms": -13},
  "files": [
    {"path": "clips/IMPACT_20261218_081720.mp4", "sha256": "9f2c…", "size": 187654321, "role": "rear", "chain_seq": 1832, "original": true},
    {"path": "data/gnss.csv", "sha256": "41aa…", "size": 51234, "role": "gnss"}
  ],
  "anonymisation": null,
  "notes": "Original, unblurred. For police / insurer only."
}
```

- `original: true` only for files whose hash matches the chain entry from recording time. A blurred or re-encoded export gets `original: false` and points to the original hash it was made from.
- Verification script (`tools/evidence/verify.py`, to add): checks file hashes, chain links, signature, and prints what's proven.
- Android Key Attestation (`key_attested`) lets a verifier check that the key lives in hardware on a real device; optional.

## 6. Implementation order

1. P1: secrets to SecureStore + move `settings.json` out of the Files-visible folder (iOS). Migration on first start. 🚧 **do first**
2. P3/P4/P5: key in fragment, tunnels off by default when relay exists, viewer indicator. 🚧
3. Retention settings + "remove audio" on export. 🚧
4. Hash chain + signed checkpoints + evidence manifest + verify script. 🚧
5. `live-fast` / `export-strict` blur (see [blur-pipeline.md](blur-pipeline.md)). 🚧
6. Optional E2E for Live. 🚧

Tests: unit tests for chain building/verification (Node + Kotlin), migration test for settings (old file → SecureStore, old file removed), manual check in the iOS Files app that no JSON with secrets is visible.
