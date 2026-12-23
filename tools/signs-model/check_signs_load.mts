// @ts-nocheck (Node-only verification script)
import assert from 'node:assert/strict'
import { LOAD_SAMPLE_MS, SignsLoad, strainOf } from '../../src/lib/signsLoad.ts'

/** rulează `secs` secunde; strain(pace) = cât sacadează telefonul la ritmul dat */
const run = (load, secs, strain, analysisMs = 500, from = 1000) => {
  for (let t = from; t < from + secs * 1000; t += LOAD_SAMPLE_MS) {
    const why = load.step({ strain: strain(load.pace), analysisMs }, t)
    if (why) return { why, at: (t - from) / 1000 }
  }
  return { why: null, at: secs }
}

// telefon fluid: nu se schimbă nimic
let l = new SignsLoad()
assert.equal(run(l, 600, () => 0.05).why, null)
assert.equal(l.pace, 'normal')
// sacadează din cauza semnelor, și pe ritmul rar: se opresc în cel mult un minut
l = new SignsLoad()
const off = run(l, 600, (p) => (p === 'hold' ? 0.05 : 0.5))
assert.equal(off.why, 'strain')
assert.ok(off.at >= 30 && off.at <= 60, `oprit la ${off.at} s`)
// ritmul rar ajunge: rămân pornite
l = new SignsLoad()
assert.equal(run(l, 300, (p) => (p === 'normal' ? 0.3 : 0.1)).why, null)
// sacadează la fel și fără ele: nu sunt de vină
l = new SignsLoad()
assert.equal(run(l, 500, () => 0.5).why, null)
// un blocaj scurt nu contează
l = new SignsLoad()
let n = 0
assert.equal(run(l, 300, () => (n++ % 10 < 2 ? 0.8 : 0)).why, null)
assert.equal(l.pace, 'normal')
// iPhone: fără măsurarea ecranului; analiza prea lentă oprește oricum
l = new SignsLoad()
assert.equal(run(l, 300, () => null).why, null)
assert.equal(run(new SignsLoad(), 300, () => null, 4000).why, 'useless')

assert.equal(strainOf({ ms: 2000, frames: 120, stuckMs: 0 }, true), 0)
assert.equal(strainOf({ ms: 2000, frames: 30, stuckMs: 0 }, true), 0.5)
// ecran nou, coborât singur la 24 Hz: nu e sacadare
assert.equal(strainOf({ ms: 2000, frames: 48, stuckMs: 0 }, false), 0)
assert.equal(strainOf({ ms: 2000, frames: 20, stuckMs: 1000 }, false), 0.5)
assert.equal(strainOf({ ms: 100, frames: 0, stuckMs: 100 }, true), null)

console.log('signs load: OK')
