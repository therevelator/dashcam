// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Trecerea linkului public de pe relay pe tunelul de rezervă și înapoi.
// Rulare: node --experimental-strip-types tools/live-page/check_relay_fallback.mts
import assert from 'node:assert/strict'
import { DOWN_MS, STABLE_MS, fallbackStart, fallbackStep, pickPublic } from '../../src/lib/relayFallback.ts'

let s = fallbackStart(0)
let now = 0
const run = (ms: number, connected: boolean, viewers = 0) => {
  for (const end = now + ms; now < end; ) s = fallbackStep(s, connected, viewers, (now += 1000))
  return s.on
}
assert.equal(run(DOWN_MS - 1000, false), false, 'la pornire așteaptă relay-ul')
assert.equal(run(1000, false), true, 'relay mort de la început: tunel')
assert.equal(run(5000, true), true, 'revenit de puțin: tunelul rămâne')
assert.equal(run(5000, false), true)
assert.equal(run(STABLE_MS, true), true)
assert.equal(run(2000, true), false, 'relay stabil: tunelul se oprește')
assert.equal(run(DOWN_MS - 2000, false), false, 'o întrerupere scurtă nu pornește tunelul')
assert.equal(run(3000, true), false)
assert.equal(run(DOWN_MS + 1000, false), true)
assert.equal(run(STABLE_MS * 3, true, 1), true, 'cu cineva care se uită nu îi tăiem linkul')
assert.equal(run(1000, true, 0), false)

const relay = { connected: false, link: 'R', error: 'dns' }
assert.deepEqual(pickPublic({ ...relay, connected: true }, { link: 'T', error: null }), { url: 'R', error: null })
assert.deepEqual(pickPublic(relay, { link: 'T', error: null }), { url: 'T', error: null })
assert.deepEqual(pickPublic(relay, { link: null, error: 'ssh' }), { url: null, error: 'dns · ssh' })
assert.deepEqual(pickPublic(relay, null), { url: null, error: 'dns' })
console.log('OK: relay -> tunel -> relay')
