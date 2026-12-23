// @ts-nocheck (Node-only verification script)
/** Semne și camioane simulate (cameră la 1,3 m, focală 920 px la 1280×720), cu tremurat și cutii imprecise. */
import assert from 'node:assert/strict'
import { inOurPlace, sideOf, SignTracks } from '../../src/lib/signTrack.ts'

let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1
const F = 920
/** obiect la X m dreapta, `up` m față de cameră, latura D, la Z m */
const see = (o, z, W, H, id = o.id) => {
  const f = F
  const size = (o.D * f) / z * (1 + 0.05 * rnd())
  const cx = 0.5 + ((o.X * f) / z + 6 * rnd()) / W
  const cy = 0.5 - ((o.up * f) / z + 6 * rnd()) / H
  return size >= 24 && cx > 0.01 && cx < 0.99 && cy > 0.01 && cy < 0.99
    ? { id, sure: true, aspect: 1, cx, cy, size, W, H, limit: true, panel: false }
    : null
}
/** closing(t) = distanța la obiect după t secunde; întoarce dacă vreun semn e acceptat (2 vederi) */
const pass = (objs, kmh, dist, { W = 1280, H = 720, step = 0.33, secs = 12 } = {}) => {
  const tr = new SignTracks()
  let ok = false
  const phase = Math.abs(rnd()) * step
  for (let t = phase; t < secs; t += step) {
    const z = dist(t)
    if (z < 3) break
    const list = objs.map((o) => see(o, z, W, H)).filter(Boolean)
    for (const r of tr.push(1000 + t * 1000, list, kmh, 0, 4000)) if (r.verdict === 'ok' && r.hits >= 2) ok = true
  }
  return ok
}
const share = (f, n = 400) => {
  let k = 0
  for (let i = 0; i < n; i++) if (f(i)) k++
  return k / n
}
const report = (name, v) => console.log(`${name}: ${(v * 100).toFixed(0)}%`)

// semne reale, pe care trebuie să le acceptăm
for (const [name, o, kmh, opt] of [
  ['30 pe stâlp, 30 km/h', { id: 1, X: 3.5, up: 1.1, D: 0.6 }, 30],
  ['30 pe stâlp, 50 km/h', { id: 1, X: 3.5, up: 1.1, D: 0.6 }, 50],
  ['50, din banda a doua, 50 km/h', { id: 1, X: 6.8, up: 1.2, D: 0.65 }, 50],
  ['50 portret, 50 km/h', { id: 1, X: 3.5, up: 1.1, D: 0.65 }, 50, { W: 720, H: 1280 }],
  ['90 în afara localității, 90 km/h', { id: 1, X: 4, up: 1.2, D: 0.7 }, 90],
  ['130 autostradă, 130 km/h', { id: 1, X: 5, up: 1.6, D: 1.0 }, 130],
  ['30 jos, la lucrări, 40 km/h', { id: 1, X: 2.8, up: -0.3, D: 0.6 }, 40],
]) {
  const v = share(() => pass([o], kmh, (t) => 60 - (kmh / 3.6) * t, opt))
  report(name, v)
  assert.ok(v >= 0.85, name)
}
// limite lipite pe spatele camionului
const st = (id, X) => ({ id, X, up: -0.35, D: 0.2 })
for (const [name, objs, kmh, dist, max] of [
  ['camion, un abțibild, mergem după el', [st(1, 0.9)], 50, (t) => 6 + Math.sin(t), 0.05],
  ['camion, trei abțibilde', [st(1, 0.5), st(2, 0.75), st(3, 1)], 50, (t) => 12 - 0.8 * t, 0.02],
  ['camion, ne apropiem încet', [st(1, 0.9)], 40, (t) => 12 - 1.2 * t, 0.15],
  ['camion, ne apropiem repede', [st(1, 0.9)], 50, (t) => 14 - 2.8 * t, 0.15],
  ['camion oprit, trecem pe lângă', [st(1, 1.5)], 30, (t) => 40 - 8.3 * t, 0.15],
  ['camion, abțibild în stânga', [st(1, -1)], 50, (t) => 14 - 2.8 * t, 0.02],
  ['stăm la semafor după camion', [st(1, 0.9)], 0, () => 6, 0],
]) {
  const v = share(() => pass(objs, kmh, dist))
  report(name, v)
  assert.ok(v <= max, name)
}
// strada alăturată, la 11 m în dreapta
const side = share(() => pass([{ id: 1, X: 11, up: 1.1, D: 0.6 }], 50, (t) => 60 - 13.9 * t))
report('strada alăturată, 11 m', side)
assert.ok(side <= 0.05)

const at = (cx, cy, size = 40, limit = true) => ({ id: 1, sure: true, aspect: 1, cx, cy, size, W: 1280, H: 720, limit, panel: false })
assert.equal(inOurPlace(at(0.65, 0.4), 0), true)
assert.equal(inOurPlace(at(0.45, 0.45), 0), false)
assert.equal(inOurPlace(at(0.45, 0.45), 30), true)
assert.equal(inOurPlace(at(0.3, 0.15), 0), true)
assert.equal(inOurPlace(at(0.95, 0.4), 0), false)
assert.ok(sideOf(at(0.75, 0.4)) > 0)
console.log('sign track: OK')
