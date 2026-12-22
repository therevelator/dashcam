# Live

Watch the car's camera and telemetry in any browser. Android only for video (iPhone does not allow the camera in the background).

## How it works ✅ / 🧪

- `LiveServer.kt` serves a page (`LivePage.kt`, Drive theme), an MJPEG stream (`/stream`) and the state (`/state`) on the phone. The link carries a random key that becomes a cookie.
- **Video transport** 🧪: the page reads `/stream?sid=…` itself (fetch, not `<img>`), so it notices a dead link after 5 s and resumes by itself. It reports the last frame it displayed (`got` on `/state`, plus `/ack` in between) and the phone never keeps more on the way than the network delivers, so the image does not fall behind. On a weak network the phone lowers the image size (`scale`) and the frame rate (`autoFps`), then raises them again. A proxy that buffers the stream falls back to single pictures (`/snap.jpg`) for a minute. A hidden page stops the video.
- The line under the video shows image width and frames/s. *The camera gives no image now* means the network is fine but the camera screen is not open on the car phone.
- Frames come from the preview (rear, or front on request) and are only produced while someone is watching. There is no sign on the car phone that someone is watching.
- A foreground service (`LiveForegroundService.kt`) keeps the server and the tunnel alive when you leave the app. Video only while the screen shows the app. 🧪
- In Parking the Live link is in every Telegram message (see [parking.md](parking.md)). While driving the link is not sent on Telegram.

## The page

- Big speed, cards, g-g bubble, horizon, trip km and average.
- Rear / Front / GoPro tab (switches the camera live; GoPro only when it is connected, see [gopro.md](gopro.md)).
- Zoom 1x–10x, resolution 360 / 480 / 720 / 1080, frames 1–60 or *Auto* (drops to Auto by itself when the network cannot keep up).
- Flash button (blinking torch).
- Endpoints: `/`, `/state`, `/ack`, `/stream`, `/snap.jpg`, `/cam`, `/flash`, `/quality`, `/fps`, `/zoom`.

## Static Netlify page (`#hash` fragment, €0 server)

`src/lib/liveHash.ts` (`buildLiveHashUrl`) generates an optional `https://.../live.html#p=<base64url>` link carrying only the user-selected telemetry snapshot (`ts`, `lat`, `lon`, `speedKmh`, `heading`, `mode`, `recording`, `parking`, `tempC`, `batteryPct`, `event`) in the URL `#hash` fragment. Because browsers never send URL fragments to HTTP servers, the static page renders everything client-side with zero video relay and zero data stored on any server.

## Tunnel (link from anywhere)

`live.tunnel` (default on): an SSH reverse tunnel from the app (JSch, no extra binary), rotating between services when one fails: serveo.net:443, pinggy (free.pinggy.io:443), then localhost.run:22 and serveo:22 as backup. On mobile data port 22 is often blocked. pinggy closes a free tunnel after 60 minutes. These links change on every connection, so an open page dies with the old link, and the free services are not reliable; that is why the Cloudflare relay below is being built.

## Cloudflare relay (stable link) 🧪

The phone opens a WebSocket to your own Cloudflare Worker + Durable Object (`tools/live-relay`), and you open a fixed link: `https://dashcam-live.<subdomain>.workers.dev/v/<id>/?k=…`. Free plan, no domain, no extra binary. The link never changes. serveo / pinggy stay as the fallback when no relay is set, and also when the relay does not answer for 20 s (`src/lib/relayFallback.ts`): the tunnel link goes to Telegram, and the fixed link comes back once the relay is connected. The tunnel stops after the relay has been stable for a minute and nobody is watching. If the network's DNS does not know the `workers.dev` address, the phone asks 1.1.1.1 over HTTPS (`RelayDns.kt`).

- Deployed automatically by CI (job `relay` in `build.yml`). Its address goes into the app (`EXPO_PUBLIC_LIVE_RELAY_URL`), so there is nothing to configure on the phone. *Settings → Live → Own relay* overrides it.
- One-time setup (phone browser, ~5 min): a free Cloudflare account, an API token from the **Edit Cloudflare Workers** template, then the GitHub secret `CLOUDFLARE_API_TOKEN`. Exact steps: [tools/live-relay/README.md](../tools/live-relay/README.md).
- Per install: its own `id` + `secret` (`live.relayId` / `live.relaySecret`) and its own isolated Durable Object. Limits per link: 3 streams, 20 GB of video/day. For large scale, see the WebRTC note in the relay README.
- The page uses relative paths (`state`, `stream`…), so it works both at `/` (local) and under `/v/<id>/` (relay).
- Tested on desktop: Worker in `wrangler dev` + the real `LiveRelay.kt` (kotlinc) + Playwright through the relay (page, state, MJPEG). Not yet tested on a phone or on the real Cloudflare network.

## Full overlay on the page 🧪

`/state` also carries the whole app overlay: speed colour vs. limit, the limit circle, the last recognised sign, every fresh OBD value (`obd`, label / value / unit / warning level), engine problems (stop / service), altitude, phone temperature and the trip max. While someone watches, OBD reads **all** of the car's values (like the OBD screen), then goes back to the minimum. There is an *Overlay* button on the video, plus the OBD cards under it.

## Supervision mode 🧪

*Settings → Supervision* (`settings.surveillance`), for when someone else drives the car. The camera screen shows a discreet 👁 *Supervision* badge (under the Parking / Alerts buttons), so the driver knows.

While it is on:
- Live is always active (relay link), video while driving optional (`video`).
- Telegram is allowed while driving (the only exception to `telegramAllowed()`). The *Alerts off* button only mutes the beeps here.
- Live position on a Telegram map with speed (`liveLocation`).
- Alerts: speed above a threshold for N seconds (`speedKmh`, `speedHoldSec`, then a silent "episode over, max X"), leaving the zone (`zoneOn`, centre = current position, radius `zoneKm`, 2 fixes outside, back under 90%), harsh braking / acceleration / turns (`harsh`, from sensors or GPS, at most one alert per minute, the rest batched), impact / possible accident (`impact`, with clip and Live link).
- End-of-trip report (`report`): route (Google Maps link with up to 10 points), score, top and average speed, stops with time, duration and map link, events, plus the trip PDF. It replaces the short trip summary.
- Messages when the mode is turned on / off.

Code: `src/hooks/useSurveillance.ts`, `src/lib/surveillance.ts` (logic, testable in Node), `src/lib/surveillanceReport.ts`, `src/components/SurveillanceSettings.tsx`. On iPhone there is no Live page; alerts, map and report work. Not tested on a phone.
