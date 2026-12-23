// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Ce link Live pleacă pe Telegram și când.
// Rulare: node --experimental-strip-types tools/live-page/check_public_links.mts
import assert from 'node:assert/strict'
import { buildLinks, shouldSend } from '../../src/lib/publicLinks.ts'

const sv = { url: 'https://abc.serveousercontent.com/k/1/', error: null }
const pg = { url: 'https://abc.free.pinggy.link/k/1/', error: null }
const down = { url: null, error: 'x' }
const kinds = (t) => buildLinks(t).map((l) => l.kind).join()

assert.equal(kinds(sv), 'serveo')
assert.equal(kinds(pg), 'tunnel', 'serviciul de rezervă')
assert.equal(kinds(down), '')
assert.equal(kinds(null), '', 'tunel oprit din Setări')

assert.equal(shouldSend(buildLinks(sv), []), true)
assert.equal(shouldSend(buildLinks(sv), [sv.url]), false, 'același link: nimic')
assert.equal(shouldSend(buildLinks(sv), [pg.url]), true, 'adresă nouă: se trimite')
assert.equal(shouldSend(buildLinks(down), []), false)
// după actualizare, ultimul mesaj poate avea și linkul Cloudflare vechi
assert.equal(shouldSend(buildLinks(sv), ['https://dashcam-live.x.workers.dev/v/a/?k=1', sv.url]), false)
console.log('OK: linkul public Live')
