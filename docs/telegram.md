# Telegram alerts

The car phone talks to the Telegram Bot API over HTTP. The Telegram app does not need to be installed on the car phone. Token and chat ID live only on the phone (the repo is public).

## Setup

1. In Telegram, send `/newbot` to @BotFather and copy the token.
2. Open your bot and send it `/start` from the account that should receive alerts.
3. In DashCam: *Settings → Telegram alerts* → paste the token, tap *Detect* (fills the chat ID), enable, then *Send a test*.

As long as no token is saved, the app reminds you at start and when entering Parking. After that, no more reminders.

Clips sent to Telegram have other cars' plates pixelated (setting *Blur plates on Live and Telegram*, on by default, 🧪). See [overlay-export.md](overlay-export.md#plate-blur-).

## When messages are sent

- **Only in Parking** (central gate `telegramAllowed()` in `src/lib/telegramQueue.ts`). Exceptions: trip summary, daily summary, the tests in Settings, a probable accident.
- **Supervision mode** ([live.md](live.md#supervision-mode-)): the only exception while driving. Everything is allowed and *Alerts off* does not stop the messages.
- *Alerts* muted on the main screen = nothing is sent (summaries still go).

## What is sent

| Event | Content |
|---|---|
| Enter Parking | location (address, pin, Maps / Waze buttons) + Live link (or why it is missing) |
| Parking alert / impact | text right away, then a 15 s 720p clip + Live link |
| Possible accident | message + clip, also while driving |
| Power, battery, GPS, space, thermal, engine | info messages (silent if `silentInfo`) |
| End of trip | trip summary |
| Daily summary | PDF report at `dailyHour` (waits until you stop) |
| Recorder stuck | after 6 failed recovery rounds |

`richDetails` adds address, speed, battery, temperature and free space to each alert. Every event type can be toggled (`telegram.events`).

Clips: only the rear camera, converted to H.264 High@L4.0, ≤ 30 fps, 720p, with size and duration so Telegram plays it inline. Uploaded with `uploadAsync` (multipart).

## Offline queue

`src/lib/telegramQueue.ts`: persistent queue, survives restarts, max 60 videos (stores only the path; conversion happens when sending). Under pressure it drops the Telegram copy of less important clips first and says so ("clip saved on the phone"). Late messages are marked *sent with delay*. Local saving never depends on the queue.

## Live location

`live.telegramLocation`: a moving map in the chat (updated every 2 s) plus a speed message edited every 10 s. Bypasses the queue, no notification sound, works while driving too.
