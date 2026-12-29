// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-strip-types tools/parking/check_parking.mts
import assert from 'node:assert/strict'
import { AutoDrive, batteryTooLow, LeaveWatch, RESUME_MS, SpeedGuess, StillClock } from '../../src/lib/parkingAutoCore.ts'

const run = (speeds: (number | null)[]) => {
  const c = new StillClock()
  let r: number | null = null
  speeds.forEach((v, i) => (r = c.feed(v, i * 1000)))
  return r
}
const rep = (v: number | null, n: number) => Array<number | null>(n).fill(v)

assert.equal(run(rep(0, 300)), 0, 'pe loc de la început')
assert.equal(run([...rep(50, 10), ...rep(0, 300)]), 10_000, 'de când s-a oprit')
assert.equal(run([...rep(0, 100), 4, ...rep(0, 100)]), 0, 'o tresărire GPS nu e mers')
assert.equal(run([...rep(0, 100), ...rep(4, 5), ...rep(0, 100)]), 105_000, 'târât în coloană = mers')
assert.equal(run([...rep(0, 100), 20, ...rep(0, 100)]), 101_000, 'mers sigur')
assert.equal(run([...rep(50, 10), ...rep(null, 400)]), null, 'tunel: nu intră în Parcare')
assert.equal(run([...rep(50, 10), ...rep(0, 5), ...rep(null, 400)]), 10_000, 'oprită, apoi fără semnal')
assert.equal(run(rep(null, 400)), null, 'niciodată semnal')

const leave = (xs: [number | null, number][]) => {
  const w = new LeaveWatch()
  return xs.findIndex(([v, acc], i) => w.feed(v, acc, i * 1000))
}
assert.equal(leave([[0, 5], ...Array(10).fill([12, 5])]), 4, 'pleacă după 3 s')
assert.equal(leave([[40, 5], [40, 5], [40, 5], [30, 5], [20, 5], ...Array(20).fill([0, 5])]), -1, 'Parcare apăsat când oprești, cu GPS-ul în urmă')
assert.equal(leave(Array(20).fill([40, 5])), 10, 'Parcare apăsat din mers: revine după 10 s')
assert.equal(leave([[null, 5], ...Array(10).fill([12, 5])]), 4, 'fără semnal la început, apoi pleacă')
assert.equal(leave(Array(60).fill([6, 5])), -1, 'plimbat prin curte')
assert.equal(leave(Array(60).fill([25, 80])), -1, 'GPS imprecis')
assert.equal(leave([[12, 5], [12, 5], [0, 5], [12, 5], [12, 5], [0, 5]]), -1, 'salturi scurte')

// fără viteză sau cu GPS slab, plecarea se vede din poziție
const far = (xs: [number, number][]) => {
  const w = new LeaveWatch()
  return xs.findIndex(([m, acc], i) => w.feed(null, acc, i * 1000, { lat: 45 + m / 111_320, lon: 25 }))
}
assert.equal(far([[0, 20], [0, 20], ...Array(30).fill([200, 60])]), 12, 'la 200 m de loc: a plecat')
assert.equal(far([[0, 20], ...Array(30).fill([200, 120])]), -1, 'la 200 m, dar GPS-ul greșește cu 120')
assert.equal(far([[0, 20], ...Array(5).fill([300, 20]), ...Array(30).fill([0, 20])]), -1, 'un salt GPS nu e plecare')

const g = new SpeedGuess()
const at = (m: number) => ({ lat: 45 + m / 111_320, lon: 25 })
assert.deepEqual([g.feed(null, at(0), 10), g.feed(null, at(5), 10), g.feed(null, at(60), 10), g.feed(33, at(90), 10)], [null, 0, 10, 33], 'viteza din poziție')

// ---- pornirea singură: [secunde, km/h, la încărcat?] ----
const drive = (steps: [number, number | null, boolean?][], o: { stop?: 'user' | 'auto'; rec?: boolean; res?: boolean } = {}) => {
  const d = new AutoDrive()
  let now = 0
  if (o.stop) d.stopped(0, o.stop === 'user')
  for (const [n, kmh, plugged = false] of steps)
    for (let i = 0; i < n; i++, now += 1000) {
      const r = d.feed({ now, kmh, accuracy: 10, plugged, recording: false, autoRecord: o.rec ?? true, autoResume: o.res ?? true })
      if (r) return `${r} ${now / 1000}`
    }
  return null
}
assert.equal(drive([[60, 0], [10, 30]]), 'record 63', 'deschisă, apoi pleacă')
assert.equal(drive([[600, 0], [600, 6]]), null, 'la pas nu pornește')
assert.equal(drive([[600, 0, true]]), null, 'pusă la încărcat acasă nu filmează')
assert.equal(drive([[60, 0], [10, 30]], { rec: false }), null, 'Auto-record oprit')
assert.equal(drive([[600, 60]], { stop: 'user' }), null, 'oprită din mers cu degetul: rămâne oprită cât merge')
assert.equal(drive([[60, 60], [300, 0], [10, 40]], { stop: 'user' }), 'resume 363', 'benzinărie: reia la plecare')
assert.equal(drive([[60, 60], [300, 0], [10, 40]], { stop: 'user', rec: false }), 'resume 363', 'reluarea nu ține de Auto-record')
assert.equal(drive([[60, 60], [300, 0], [60, 40]], { stop: 'user', res: false }), null, 'Auto-resume oprit: rămâne oprită')
assert.equal(drive([[RESUME_MS / 1000 + 60, 0], [10, 40]], { stop: 'user' }), 'record 1863', 'după 30 min e un drum nou')
assert.equal(drive([[RESUME_MS / 1000 + 60, 0], [10, 40]], { stop: 'user', rec: false }), null, 'după 30 min, fără Auto-record')
assert.equal(drive([[20, 40]], { stop: 'auto' }), 'resume 3', 'oprită de baterie sau căldură: reia și din mers')
assert.equal(drive([[5, null, true], [5, null, false], [10, 40]], { stop: 'user' }), 'resume 13', 'scos din priză, apoi plecat, fără GPS la oprire')
const w = new AutoDrive()
w.stopped(0, true)
const tick = (now: number, recording: boolean, kmh = 50) => w.feed({ now, kmh, accuracy: 10, plugged: true, recording, autoRecord: true, autoResume: true })
tick(500, false)
assert.equal([tick(1000, true), tick(2000, false), tick(5000, false), tick(6000, false), tick(24_000, false), tick(25_500, false)].join(), ',,record,,,record', 'cere o dată, apoi abia după 20 s')
w.block()
assert.equal([tick(60_000, false), tick(64_000, false)].join(), ',', 'după Finish din Offroad nu pornește nimic')

// după Oprește, camera mai raportează o clipă că filmează, cât se închide clipul: nu e o pornire nouă
const v = new AutoDrive()
const tock = (now: number, recording: boolean, kmh = 50) => v.feed({ now, kmh, accuracy: 10, plugged: true, recording, autoRecord: true, autoResume: true })
const span = (from: number, to: number, recording: boolean, kmh?: number) => {
  for (let s = from; s < to; s++) {
    const r = tock(s * 1000, recording, kmh)
    if (r) return `${r} ${s}`
  }
  return null
}
span(0, 60, true)
v.stopped(60_000, true)
assert.equal(span(60, 62, true) ?? span(62, 600, false), null, 'oprită din mers: clipul care se închide nu o repornește')
assert.equal(span(600, 660, false, 0) ?? span(660, 670, false), 'resume 663', 'apoi stă și pleacă: reia')
span(670, 700, true)
v.block()
assert.equal(span(700, 702, true) ?? span(702, 720, false, 0) ?? span(720, 800, false), null, 'Finish din Offroad: nici clipul care se închide nu o repornește')
span(800, 810, false, 0)
span(810, 820, true)
assert.equal(span(820, 830, false), 'record 823', 'pornită de tine după Finish: regulile obișnuite')

assert.deepEqual([batteryTooLow(0.1, false, 10), batteryTooLow(0.11, false, 10), batteryTooLow(0.05, true, 10), batteryTooLow(-1, false, 10)], [true, false, false, false], 'pragul bateriei')
console.log('OK parcare și pornire automată')
