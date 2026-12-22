// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Ce linkuri Live pleacă și când; plus: relay-ul nu face cereri locale prin clienți HTTP blocați de Android.
// Rulare: node --experimental-strip-types tools/live-page/check_public_links.mts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { allUp, buildLinks, shouldSend, TUNNEL_NEWS_MS, WAIT_ALL_MS } from '../../src/lib/publicLinks.ts'

const cf = { url: 'https://dashcam-live.x.workers.dev/v/a/?k=1', error: null }
const sv = { url: 'https://abc.serveousercontent.com/k/1/', error: null }
const pg = { url: 'https://abc.free.pinggy.link/k/1/', error: null }
const down = { url: null, error: 'x' }
const kinds = (s) => buildLinks(s).map((l) => l.kind).join()

assert.equal(kinds({ relay: cf, tunnel: sv }), 'cloudflare,serveo', 'Cloudflare setat: ambele')
assert.equal(kinds({ relay: null, tunnel: sv }), 'serveo', 'fără Cloudflare: doar serveo')
assert.equal(kinds({ relay: down, tunnel: sv }), 'serveo')
assert.equal(kinds({ relay: cf, tunnel: pg }), 'cloudflare,tunnel')
assert.equal(allUp({ relay: down, tunnel: sv }), false)
assert.equal(allUp({ relay: null, tunnel: sv }), true)
assert.equal(allUp({ relay: cf, tunnel: null }), true)

const send = (s, sent, waitedMs = 0, sinceSentMs = 0) => shouldSend({ links: buildLinks(s), sent, allUp: allUp(s), waitedMs, sinceSentMs })
const both = { relay: cf, tunnel: sv }
assert.equal(send(both, []), true)
assert.equal(send(both, [cf.url, sv.url]), false, 'aceleași linkuri: nimic')
assert.equal(send({ relay: cf, tunnel: down }, [], 5000), false, 'așteaptă și serveo')
assert.equal(send({ relay: cf, tunnel: down }, [], WAIT_ALL_MS), true)
assert.equal(send({ relay: down, tunnel: down }, [], WAIT_ALL_MS), false)
assert.equal(send(both, [cf.url, pg.url], 0, 60_000), false, 'tunel nou: nu la fiecare cădere')
assert.equal(send(both, [cf.url, pg.url], 0, TUNNEL_NEWS_MS), true)
assert.equal(send(both, [sv.url], WAIT_ALL_MS, 1000), true, 'Cloudflare și-a revenit: anunțăm')
assert.equal(send({ relay: null, tunnel: sv }, [pg.url], 0, 1000), true, 'doar tunel: orice adresă nouă')

const relay = fs.readFileSync(new URL('../../modules/dashcam-storage/android/src/main/java/expo/modules/dashcamstorage/LiveRelay.kt', import.meta.url), 'utf8')
const code = relay.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
assert.ok(!/HttpURLConnection|"http:\/\/127/.test(code), 'LiveRelay: Android blochează HTTP necriptat prin HttpURLConnection / OkHttp')
console.log('OK: linkurile publice Live')
