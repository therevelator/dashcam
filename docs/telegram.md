# Telegram alerts (Bring Your Own Bot)

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

The car phone talks directly to the official Telegram Bot API (`https://api.telegram.org`) over HTTPS. **Telegram does not need to be installed on the IronGate Drive phone** — it typically runs on the user's second/personal phone. No `tg://` deep links are used.

## Secure token storage

- **Android**: stored in `SharedPreferences` encrypted with an **Android Keystore** (`AES/GCM/NoPadding`, 256-bit key) via `DashcamStorageModule.setSecureValue`.
- **iOS**: stored in **iOS Keychain** (`kSecClassGenericPassword`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) via `DashcamStorageModule.setSecureValue`.
- Never written to `settings.json` on disk, never logged, and never sent to any developer server.
- **Disconnect** calls `deleteSecureValue('telegram_bot_token')` to wipe the token completely and clears `chatId` and `telegramStatus`.

## Cross-device pairing flow

1. On your **personal phone**, open Telegram and send `/newbot` to `@BotFather`, then copy the `bot_token`.
2. In IronGate Drive on the **car phone**: *Settings → Telegram* → paste `bot_token` and tap **Connect**. The app checks the token (`getMe`), saves it in Keystore/Keychain and shows the bot's name.
3. On your **personal phone**, open the bot and tap **Start** (`/start`). The app waits up to 3 minutes (`getUpdates`), remembers the chat and sends a test (`✅ IronGate Drive connected`). 🧪
4. Once connected, the page shows only the state, *Send a test* and *Disconnect*. To send alerts to another chat, such as a group, change *Chat ID* under *Advanced*.
5. Security note: if a token is ever exposed, use `/revoke` in `@BotFather` and **Disconnect** in IronGate Drive.

With Telegram alerts switched off, the app does not warn about a missing token (at startup, when Parking starts, or in Surveillance settings). The same with *Alerts* muted. The warning shows only when alerts are on and no token is saved. 🧪

Clips sent to Telegram have other cars' plates pixelated (setting *Blur plates on Live and Telegram*, on by default, 🧪). See [overlay-export.md](overlay-export.md#plate-blur-).

## When messages are sent

- **Only in Parking** (central gate `telegramAllowed()` in `src/lib/telegramQueue.ts`). Exceptions: the Live link and location at the start of a drive (when Live is on and alerts are not muted), trip summary, daily summary, the tests in Settings.
- **A probable accident always goes out** 🧪, while driving and with *Alerts off* too, as long as Telegram is connected and on (`force` in `sendAlert`, `CameraScreen.tsx`). Before, the central gate stopped it while driving.
- A clip saved by hand and hard braking never send anything by themselves.
- **Supervision mode** ([live.md](live.md#supervision-mode-)): everything is allowed and *Alerts off* does not stop the messages.
- *Alerts* muted on the main screen = nothing is sent, in Parking or while driving 🧪: no alert, no Live link or location at the start of a drive, no live position on the map (it stops), and alerts still waiting in the queue are dropped with a note in the journal. The missing-token warning does not show either. What still goes: trip and daily summaries, a probable accident, Supervision mode, the tests in Settings.

## What is sent

| Event | Content |
|---|---|
| Enter Parking / Trip start | location (address, pin, Maps / Waze buttons) + optional Live `#hash` link |
| Parking alert / impact (one switch, *Car hit while parked*) | text right away, then a 15–30 s 720p clip (or JPEG snapshot fallback on weak signal) |
| Possible accident | message + clip, also while driving |
| Power, battery, GPS, space, thermal, engine | info messages (silent if `silentInfo`) |
| End of trip | trip summary |
| Daily summary | PDF report at `dailyHour` (waits until you stop) |
| Recorder stuck | after 6 failed recovery rounds |

## Offline queue & isolation

`src/lib/telegramQueue.ts`: persistent queue (`telegram-queue.json`), survives restarts, max 120 jobs / 60 videos, 1.1 s rate-limit gap, exponential backoff (15 s up to 30 min; max 1 min when offline). Completely isolated from the loop recorder and CSV telemetry writers — network or Telegram failures never stop or delay recording. On weak signal (after 2 failed video attempts), it automatically falls back to text + JPEG snapshot (`sendPhoto`) while keeping the full video on the phone. With no internet, nothing is shown on screen: alerts wait and go out by themselves, and the queue state is in *Settings → Telegram*. 🧪

## App Store / Google Play review notes

- **Optional integration**: Bring Your Own Telegram Bot is strictly optional and disabled by default; core dashcam recording, telemetry, and exports work without it.
- **No local Telegram dependency**: The app communicates solely with `api.telegram.org` over HTTPS using user-provided credentials and does not require or launch the Telegram app on the same device.
- **Zero developer backend**: Credentials and alerts never pass through developer servers.
