# Live

Watch the car's camera and telemetry in any browser. Android only for video (iPhone does not allow the camera in the background).

## How it works ✅ / 🧪

- `LiveServer.kt` serves a page (`LivePage.kt`, Drive theme), an MJPEG stream (`/stream`) and the state (`/state`) on the phone. The link carries a random key that becomes a cookie.
- Frames come from the preview (rear, or front on request) and are only produced while someone is watching. There is no sign on the car phone that someone is watching.
- A foreground service (`LiveForegroundService.kt`) keeps the server and the tunnel alive when you leave the app. Video only while the screen shows the app. 🧪
- In Parking the Live link is in every Telegram message (see [parking.md](parking.md)). While driving the link is not sent on Telegram.

## The page

- Big speed, cards, g-g bubble, horizon, trip km and average.
- Rear / Front tab (switches the camera live).
- Zoom 1x–10x, resolution 360 / 480 / 720 / 1080, frames 1–60 or *Auto* (drops to Auto by itself when the network cannot keep up).
- Flash button (blinking torch).
- Endpoints: `/`, `/state`, `/stream`, `/snap.jpg`, `/cam`, `/flash`, `/quality`, `/fps`, `/zoom`.

## Tunnel (link from anywhere)

`live.tunnel` (default on): an SSH reverse tunnel from the app (JSch, no extra binary), rotating between services when one fails: serveo.net:443, pinggy (free.pinggy.io:443), then localhost.run:22 and serveo:22 as backup. On mobile data port 22 is often blocked. These links change on every connection and the free services are not reliable; that is why the Cloudflare relay below is being built.

## Cloudflare relay (stable link) 🚧 work in progress

Not on `main` yet. Plan: the phone opens a WebSocket to your own Cloudflare Worker + Durable Object, and you open a fixed link like `https://dashcam-live.<your-account>.workers.dev/v/<id>/?k=…`. Free plan, no domain, no extra binary. serveo / pinggy stay as backup if the Worker is not configured.

What you will need to do once:

1. Create a free Cloudflare account: **https://dash.cloudflare.com/sign-up**
2. When the code is on `main`, deploy the Worker: `npx wrangler deploy` (logs you in through the browser). Exact steps will be added here.

## Supervision mode 🚧 work in progress

Not on `main` yet. Planned: a *Supervision* mode turned on in Settings (when the car is driven by someone else, with a discreet indicator on screen so the driver knows), Telegram allowed while driving only in this mode, Live with the stable link and the full overlay including OBD, live position on a Telegram map with speed, alerts (speed threshold, geofence, harsh braking / cornering, impact) and a report at the end of the drive (route, score, max speed, stops). This page will be updated when it lands.
