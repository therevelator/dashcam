# Live

> **Separated on 2026-12-29** from commit `ea17877`: this page is about IronGate Drive (DashCam). Everything Offroad is in [IronGate Overland](https://github.com/therevelator/offroad). [What went where](../README.md#separation-dashcam--overland).

Watch the car's camera and telemetry in any browser. Android only for video (iPhone does not allow the camera in the background).

## How it works ✅ / 🧪

- `LiveServer.kt` serves a page (`LivePage.kt`, Drive theme), an MJPEG stream (`/stream`) and the state (`/state`) on the phone. The link carries a random key that becomes a cookie.
- **Video transport** 🧪: the page reads `/stream?sid=…` itself (fetch, not `<img>`), so it notices a dead link after 5 s and resumes by itself. It reports the last frame it displayed (`got` on `/state`, plus `/ack` in between) and the phone never keeps more on the way than the network delivers, so the image does not fall behind. On a weak network the phone lowers the image size (`scale`) and the frame rate (`autoFps`), then raises them again. A proxy that buffers the stream falls back to single pictures (`/snap.jpg`) for a minute. A hidden page stops the video.
- The line under the video shows image width and frames/s. *The camera gives no image now* means the network is fine but the camera screen is not open on the car phone.
- Frames come from the preview (rear, or front on request) and are only produced while someone is watching. `LivePreviewFrames` paces them natively, not from JS; the UI thread only reads the texture (at most a quarter of its time, with a smaller image when the read is slow). The camera screen shows how many are watching.
- A foreground service (`LiveForegroundService.kt`) keeps the server and the tunnel alive when you leave the app. Video only while the screen shows the app, even when recording goes on in the background. 🧪
- In Parking the Live link is in every Telegram message (see [parking.md](parking.md)). At the start of a drive, with Live on, one silent message has the link and the location; later link changes while driving are not sent.
- Other cars' plates are pixelated in the frames before they leave the phone (Android 10+, 🧪), see [overlay-export.md](overlay-export.md#plate-blur-).

- **When it runs** 🧪: *Live in Parking* (`parking.liveLink`) and *Live while driving* (`live.enabled`) are separate switches; turning either on asks who can watch. The frame rate is chosen on the page.

## The page

- Big speed, cards, g-g bubble, horizon, trip km and average.
- Rear / Front tab (switches the camera live).
- Zoom 1x–3x (as far as the camera goes), resolution 360 / 480 / 720 / 1080, frames 1–60 or *Auto* (drops to Auto by itself when the network cannot keep up).
- Flash button (blinking torch).
- Endpoints: `/`, `/state`, `/ack`, `/stream`, `/snap.jpg`, `/cam`, `/flash`, `/quality`, `/fps`, `/zoom`.

## Static Netlify page (`#hash` fragment, €0 server)

`src/lib/liveHash.ts` (`buildLiveHashUrl`) generates an optional `https://.../live.html#p=<base64url>` link carrying only the user-selected telemetry snapshot (`ts`, `lat`, `lon`, `speedKmh`, `heading`, `mode`, `recording`, `parking`, `tempC`, `batteryPct`, `event`) in the URL `#hash` fragment. Because browsers never send URL fragments to HTTP servers, the static page renders everything client-side with zero video relay and zero data stored on any server.

## Tunnel (link from anywhere)

`live.tunnel` (off on a new install, like Live itself; turning Live on asks *Who can watch?*: same Wi-Fi or from anywhere): an SSH reverse tunnel from the app (JSch, no extra binary), rotating between services when one fails: serveo.net:443, pinggy (free.pinggy.io:443), then localhost.run:22 and serveo:22 as backup. On mobile data port 22 is often blocked. pinggy closes a free tunnel after 60 minutes. serveo closes a tunnel without an account after 10 minutes ([docs](https://serveo.net/docs)), so the app asks for the same random name every time (`live.tunnelName`, also used as SSH user), reconnects at once, and requests its own public link every minute to notice a tunnel that is dead while SSH stays open. An open page should resume and a reload should work. serveo may still give another address if the name is taken; the new link then arrives on Telegram by itself. 🧪 not tried against the real service. This is the only way in from the internet: when none of the free services answers, Live works only on the same Wi-Fi / hotspot, and Telegram says why. The service can see the traffic, because HTTPS ends there.

The Cloudflare relay (fixed link) was removed on 2026-12-23, because it was too hard to set up for an ordinary user. On the first start after the update the app deletes the saved Cloudflare token and relay secret from the phone. A Worker already deployed in someone's Cloudflare account stays there until they delete it.

## Full overlay on the page 🧪

`/state` also carries the whole app overlay: speed colour vs. limit, the limit circle, the last recognised sign, every fresh OBD value (`obd`, label / value / unit / warning level), engine problems (stop / service), altitude, phone temperature and the trip max. While someone watches, OBD reads **all** of the car's values (like the OBD screen), then goes back to the minimum. There is an *Overlay* button on the video, plus the OBD cards under it.

## Supervision mode 🧪

Not in the Google Play version, which has no *Monitoring* ([why](play-store.md#risks-at-review)).

*Settings → Live and Monitoring → Monitoring* (`settings.surveillance`; the English app calls it *Monitoring*, the Romanian one *Supraveghere*), for when someone else drives the car. The camera screen shows a discreet 👁 *Monitoring* badge (under the Alerts button), so the driver knows.

While it is on:
- Live is always active (public link). Video while driving follows the Live switch *Video while driving too* (`live.videoWhileDriving`).
- Telegram is allowed while driving (besides it, only a probable accident passes `telegramAllowed()`). The *Alerts off* button only mutes the beeps here.
- Live position on a Telegram map with speed (`liveLocation`).
- Alerts: speed above a threshold for N seconds (`speedKmh`, `speedHoldSec`, then a silent "episode over, max X"), leaving the zone (`zoneOn`, centre = current position, radius `zoneKm`, 2 fixes outside, back under 90%), harsh braking / acceleration / turns (`harsh`, from sensors or GPS, at most one alert per minute, the rest batched), impact / possible accident (`impact`, with clip and Live link), GPS lost / back (`telegram.events.gpsLost`).
- End-of-trip report (`report`): route (Google Maps link with up to 10 points), score, top and average speed, stops with time, duration and map link, events, plus the trip PDF. It replaces the short trip summary.
- Messages when the mode is turned on / off.

Code: `src/hooks/useSurveillance.ts`, `src/lib/surveillance.ts` (logic, testable in Node), `src/lib/surveillanceReport.ts`, `src/components/SurveillanceSettings.tsx`. On iPhone there is no Live page; alerts, map and report work. Not tested on a phone.
