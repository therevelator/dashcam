# IronGate Drive Live relay (Cloudflare Worker)

A fixed public link for the Live page, on the free Cloudflare Workers plan. No domain, no extra binary on the phone, nothing to set up in the app.

## How it works

1. The car phone opens an outgoing WebSocket to this Worker: `wss://<worker>/phone/<id>?s=<secret>`. Outgoing connections pass any mobile network or NAT.
2. You open `https://<worker>/v/<id>/?k=<live key>`. The Worker forwards each HTTP request over the WebSocket. The phone runs it on its local Live server (127.0.0.1) and streams the answer back, MJPEG video included.
3. The link never changes: reconnects, restarts and network changes don't touch it. The Live key is still checked by the phone, as before.

The protocol is described at the top of `src/index.js`. The phone side is `LiveRelay.kt`.

## Many users

- Every install generates its own `id` + `secret` (and its own Live key). Each `id` gets its own Durable Object, isolated from the others. There is no global state.
- The first connection pins the secret for that `id` (a SHA-256 hash is stored), so nobody else can take it over.
- Limits per link: 3 video streams, 8 parallel requests and 20 GB of video per day (UTC). Over the limit only the video stops; the map, speed and buttons keep working.
- Costs: everything runs on the account that deployed the Worker. The free plan allows 100,000 requests per day (WebSocket messages from phones count 20:1; one video frame ≈ one message). That is enough for a family, roughly 30 h of video per day in total. For hundreds of users, the Workers Paid plan ($5/month) raises the limits about 100×.
- At large scale, the next step would be **WebRTC**: video goes straight from the phone to the viewer, and the Worker only does signaling. Server cost stays near zero, but some mobile networks still need a TURN server. Not built.

## Deployment (automatic, from CI)

`.github/workflows/build.yml` → job `relay`: on every build it deploys this Worker with `wrangler`, finds its workers.dev address and builds it into the app (`EXPO_PUBLIC_LIVE_RELAY_URL`). Without the secret, the job is skipped and the app keeps using the free SSH tunnels.

One-time setup, from a phone browser:

1. Create a free Cloudflare account: https://dash.cloudflare.com/sign-up (confirm the email).
2. https://dash.cloudflare.com/profile/api-tokens → *Create Token* → template **Edit Cloudflare Workers** → *Account Resources*: your account → *Continue to summary* → *Create Token* → copy it.
3. https://github.com/therevelator/dashcam/settings/secrets/actions → *New repository secret*, name `CLOUDFLARE_API_TOKEN`, paste the token.

The next build deploys the Worker. If the account has no workers.dev subdomain yet, the job creates `dashcam-<6 characters of the account id>`. The address is then `https://dashcam-live.<subdomain>.workers.dev`, and `/health` answers `IronGate Drive Live relay OK`.

Without a build: in the app, *Settings → Live → Automatic Cloudflare setup*, paste the same token and tap *Configure* (`src/lib/cloudflareDeploy.ts`, which holds a copy of this Worker: change both together).

*The token cannot see your account*: the token has no account selected under *Account Resources* or lacks *Account Settings: Read*. Account tokens (`cfat_…`, created under *Manage account*) always need the Account ID; for CI, add it as the secret `CLOUDFLARE_ACCOUNT_ID`. Create a token under *My Profile*, or paste the Account ID after the token, separated by a space.

Manual (optional, from a computer): `cd tools/live-relay && npx wrangler deploy`. Then put the address in *Settings → Live → Own relay*, which takes priority over the built-in one.
