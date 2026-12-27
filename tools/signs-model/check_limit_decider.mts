// @ts-nocheck (Node-only verification script)
// Verifică ce limită rămâne pe ecran: semn + hartă + viteză (src/lib/limitDecider.ts).
// node --experimental-strip-types tools/signs-model/check_limit_decider.mts
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(s, ctx, next) {
    if (s === '../i18n') return { url: 'data:text/javascript,export const N_ = (x) => x', shortCircuit: true }
    if (s.startsWith('.') && !/\.\w+$/.test(s)) return next(s + '.ts', ctx)
    return next(s, ctx)
  },
})
const { LimitDecider, limitLooks, shownLimit, isFastRoad } = await import('../../src/lib/limitDecider.ts')
const { plausibleLimit, roadTypeOfMap } = await import('../../src/lib/trafficRules.ts')

const road = (cls, limitKmh, o = {}) => ({ cls, limitKmh, explicitKmh: limitKmh, urban: false, oneway: cls === 'motorway', ...o })
const MW = road('motorway', 130)
const DN = road('trunk', 100)
const TOWN = road('trunk', 50, { urban: true })

/** mașina: timp, metri, hartă; limita arătată se calculează ca în CameraScreen */
class Car {
  d = new LimitDecider()
  t = 0
  odo = 0
  v = 90
  map = null
  panel = null
  ctx = () => ({ nowMs: this.t, odoM: this.odo, speedKmh: this.v, country: 'RO', map: this.map, panel: this.panel })
  on(map) {
    this.map = map
    this.d.road(this.ctx())
    return this
  }
  go(m, v = this.v) {
    this.v = v
    for (let left = m; left > 0; left -= 10) {
      this.odo += 10
      this.t += 36_000 / Math.max(5, v)
      this.d.tick(this.ctx())
    }
    return this
  }
  see = (kmh) => this.d.read(kmh, this.ctx())
  get shown() {
    return shownLimit(this.d.kmh, 0, this.map?.limitKmh ?? 0, (this.map?.explicitKmh ?? 0) > 0).kmh
  }
}
const car = (map, v) => {
  const c = new Car()
  c.v = v
  return c.on(map)
}

// ---- autostrada ----
{
  // un 50 de pe bretea, apoi încă unul după 1 km, fără să încetinim
  const c = car(MW, 95)
  assert.equal(c.see(50), 'step')
  c.go(1000)
  assert.equal(c.see(50), 'step')
  assert.equal(c.shown, 130)
}
{
  // lucrări semnalizate în trepte
  const c = car(MW, 120)
  for (const k of [100, 80, 60]) {
    assert.equal(c.see(k), 'ok')
    assert.equal(c.shown, k)
    c.go(200, k)
  }
  c.go(2100)
  assert.equal(c.shown, 130)
}
{
  // lucrări fără trepte: la al doilea indicator, dacă am încetinit
  const c = car(MW, 110)
  assert.equal(c.see(60), 'step')
  c.go(300, 70)
  assert.equal(c.see(60), 'ok')
  assert.equal(c.shown, 60)
  // același indicator, văzut în continuare, nu e al doilea
  const c2 = car(MW, 70)
  assert.equal(c2.see(60 - 20), 'step')
  c2.go(30, 60)
  assert.equal(c2.see(40), 'step')
}
{
  // 30 din giratoriu nu urcă pe autostradă
  const c = car(road('trunk', 50), 40)
  assert.equal(c.see(30), 'ok')
  c.go(200, 45)
  c.on(MW)
  assert.equal(c.shown, 130)
}
{
  // ieșirea: 40 citit pe bretea înainte să afle harta că am ieșit
  const c = car(MW, 60)
  assert.equal(c.see(40), 'step')
  c.go(60, 50)
  c.on(road('motorway_link', 0, { oneway: true }))
  assert.equal(c.shown, 40)
}
// harta arată la fel: se ia direct
assert.equal(car(road('motorway', 50), 95).see(50), 'ok')
// giratoriu sau stradă cu sens unic în oraș: nu e drum rapid
assert.equal(isFastRoad(road('trunk', 50, { oneway: true, urban: true })), false)
assert.equal(isFastRoad(road('trunk', 90, { oneway: true })), true)

// ---- drum național, cu harta mai largă decât indicatoarele ----
{
  const c = car(DN, 70)
  assert.equal(c.see(50), 'ok')
  c.go(1900)
  assert.equal(c.shown, 50)
  c.go(200)
  assert.equal(c.shown, 100)
}
{
  // intrarea și ieșirea din sat încheie semnul, și pe DN
  const c = car(DN, 60)
  c.see(70)
  c.go(300)
  c.on(TOWN)
  assert.equal(c.shown, 50)
  c.see(40)
  c.go(300)
  c.on(DN)
  assert.equal(c.shown, 100)
  // semnul citit chiar la marginea satului e al drumului nou
  const c2 = car(TOWN, 50)
  c2.see(70)
  c2.go(40)
  c2.on(DN)
  assert.equal(c2.shown, 70)
}
{
  // în sat ține 1 km, iar 30 doar 300 m, și peste marginea satului
  const c = car(TOWN, 50)
  c.see(40)
  c.go(990)
  assert.equal(c.shown, 40)
  c.go(50)
  assert.equal(c.shown, 50)
  c.see(30)
  c.go(200)
  c.on(DN)
  assert.equal(c.shown, 30)
  c.go(120)
  assert.equal(c.shown, 100)
}
{
  // fără hartă: regulile vechi
  const c = new Car()
  c.v = 60
  assert.equal(c.see(50), 'ok')
  c.go(4900)
  assert.equal(c.shown, 50)
  c.go(200)
  assert.equal(c.shown, 0)
}

// ---- cifre care nu pot fi limita noastră ----
const M70 = road('secondary', 70)
assert.equal(plausibleLimit(10, 'RO', M70, null, 66), false) // „10 t”
assert.equal(plausibleLimit(10, 'RO', M70, null, 15), true)
assert.equal(plausibleLimit(20, 'RO', TOWN, null, 45), false) // „20 t” în oraș
assert.equal(plausibleLimit(20, 'RO', road('residential', 20, { urban: true }), null, 45), true)
assert.equal(plausibleLimit(130, 'RO', DN, null, 60), false) // „2,5 m” citit 130
assert.equal(plausibleLimit(110, 'RO', M70, null, 60), false) // „10 t” citit 110
assert.equal(plausibleLimit(50, 'RO', TOWN, null, 50), true)
assert.equal(roadTypeOfMap('trunk', true), 'urban')
assert.equal(roadTypeOfMap('trunk', false), 'expressway')

// ---- câte vederi ----
assert.equal(limitLooks(30, TOWN, false, true, 4), 3)
assert.equal(limitLooks(50, TOWN, false, true, 4), 2)
assert.equal(limitLooks(30, TOWN, false, true, 9), 2) // a treia nu mai încape cât se vede indicatorul
assert.equal(limitLooks(30, TOWN, true, true, 14), 1)
assert.equal(limitLooks(30, null, false, true, 4), 2)

// ---- un drum adevărat: giratoriu, autostradă, capătul ei (secunde de la început, km/h, limite) ----
{
  const speeds = [[0, 45], [30, 50], [60, 100], [150, 90], [215, 100], [255, 85], [275, 35], [280, 45]]
  const maps = [
    [0, road('trunk', 50)], [11, road('trunk', 30)], [24, MW], [253, road('motorway', 100)], [256, road('motorway', 70)],
    [263, road('motorway', 50)], [273, road('motorway', 30)], [278, road('trunk', 30)], [283, road('trunk', 90)],
  ]
  const reads = [[4, 50], [8, 30], [156, 50], [194, 50], [238, 80], [239, 50], [250, 100], [255, 70], [261, 50], [269, 30]]
  const c = new Car()
  let wrong = 0
  const refused = []
  for (let t = 0; t < 283; t++) {
    const i = speeds.findLastIndex((x) => x[0] <= t)
    const [a, b] = [speeds[i], speeds[i + 1] ?? speeds[i]]
    c.v = a[1] + ((b[1] - a[1]) * (t - a[0])) / Math.max(1, b[0] - a[0])
    c.t = t * 1000
    c.odo += c.v / 3.6
    const m = maps.find((x) => x[0] === t)
    if (m) c.on(m[1])
    for (const r of reads) if (r[0] === t && c.see(r[1]) !== 'ok') refused.push(r)
    c.d.tick(c.ctx())
    if (t >= 24 && t < 250 && c.shown !== 130) wrong++
  }
  assert.equal(wrong, 0)
  assert.deepEqual(refused.map((r) => r[1]), [50, 50, 80, 50])
}
console.log('limita de viteză: ok')
