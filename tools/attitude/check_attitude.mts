// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică tangajul și ruliul: semnele în fiecare poziție a telefonului și filtrul la mișcare,
// frânare, viraj și cu giroscop decalat.
// node --experimental-strip-types tools/attitude/check_attitude.mts
import { AttitudeFilter, tilt } from '../../src/lib/attitudeCore.ts'
import { horizontal, HorizontalMeter, VehicleFrame } from '../../src/lib/vehicleFrame.ts'

let bad = 0
const near = (v, want, tol, what) => {
  const ok = v != null && Math.abs(v - want) <= tol
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what, v?.toFixed(2), 'așteptat', want)
}
const R = Math.PI / 180
// telefonul: întâi rotit în jurul axei camerei (rol, + spre dreapta văzut dinspre ecran), camera ridicată cu pitch
const upFor = (pitch, roll) => [-Math.sin(roll * R) * Math.cos(pitch * R), Math.cos(roll * R) * Math.cos(pitch * R), -Math.sin(pitch * R)]

for (const [base, name] of [[0, 'portret'], [90, 'landscape dreapta'], [-90, 'landscape stânga'], [180, 'invers']])
  for (const [p, r] of [[0, 0], [10, 0], [-15, 5], [7, -8]]) {
    const t = tilt(upFor(p, base + r))
    near(t.pitch, p, 0.01, `${name}: tangaj`)
    near(t.roll, r, 0.01, `${name}: ruliu`)
  }
near(tilt(upFor(0, 50), 0).roll, 50, 0.01, 'ruliul nu sare la 45°')
near(tilt(upFor(0, 70), 0).roll, -20, 0.01, 'peste 60° trece pe landscape')
if (tilt([0, 0.05, 1]).roll !== null) bad++, console.log('RĂU telefon culcat are ruliu')

// simulare la 20 Hz; force(t) = accelerația mașinii [dreapta, sus, spre șofer] în g, telefon vertical spre drum
const HZ = 20
function run(sec, { pose = () => [0, 0], force = () => [0, 0, 0], yaw = () => 0, speed = () => 0, bias = [0, 0, 0], gyro = true, noise = 0.02 }) {
  let seed = 1
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise
  const f = new AttitudeFilter()
  let maxErr = 0
  let u0 = null
  for (let i = 0; i <= sec * HZ; i++) {
    const t = 100 + i / HZ
    const s = i / HZ
    const [p, r] = pose(s)
    const u = upFor(p, r)
    if (gyro) {
      // du/dt = −ω×u, deci (fără rotirea în jurul verticalei) ω = du/dt × u; plus girația mașinii
      const w = [0, 1, 2].map((k) => bias[k] + yaw(s) * u[k])
      if (u0) {
        const d = u.map((v, k) => (v - u0[k]) * HZ)
        w[0] += d[1] * u[2] - d[2] * u[1]
        w[1] += d[2] * u[0] - d[0] * u[2]
        w[2] += d[0] * u[1] - d[1] * u[0]
      }
      f.gyro(w, t)
    }
    u0 = u
    const a = force(s)
    f.accel(u.map((v, k) => v + a[k] + rnd()), t)
    if (i % HZ === 0) f.gps(speed(s), t)
    const e = Math.acos(Math.min(1, u.reduce((x, v, k) => x + v * f.up[k], 0))) / R
    if (s > 5) maxErr = Math.max(maxErr, e)
  }
  return { f, maxErr }
}
near(run(20, { pose: (s) => (s < 8 ? [0, 0] : s < 9 ? [(s - 8) * 20, (s - 8) * -10] : [20, -10]) }).maxErr, 0, 1.5, 'mutat cu 20° într-o secundă: eroare maximă')
const brake = { force: (s) => [0, 0, s > 30 && s < 36 ? -0.35 : 0], speed: (s) => (s < 30 ? 21 : s < 36 ? 21 - (s - 30) * 3.43 : 0.4) }
near(run(50, brake).maxErr, 0, 2, 'frână 0,35 g, 6 s: eroare maximă')
near(run(60, { force: (s) => [s > 30 && s < 40 ? 0.3 : 0, 0, 0], yaw: (s) => (s > 30 && s < 40 ? 0.2 : 0), speed: () => 14.7 }).maxErr, 0, 2, 'viraj 0,3 g, 10 s: eroare maximă')
const b = run(300, { bias: [0.015, -0.01, 0.01] }).f
near(tilt(b.up).pitch, 0, 0.5, 'giroscop decalat ~1°/s: tangaj după 5 min')
near(tilt(b.up).roll, 0, 0.5, 'giroscop decalat: ruliu după 5 min')
near(tilt(run(20, { gyro: false, pose: (s) => (s < 8 ? [0, 0] : [-12, 6]) }).f.up).pitch, -12, 0.5, 'fără giroscop: tangaj')

// ---- drum drept, cu vibrația suportului (raport din 30 dec 2026: 35° ruliu pe drum drept) ----
// unghiul tremură puțin și revine; giroscopul merge la 200 Hz, iar aplicația primește fie media (Android, patch-ul
// nativ), fie 100 de probe pe secundă (iOS). `v` și `yaw` = cum merge mașina, biasul e al unui giroscop obișnuit
function road(sec, mode, { v = () => 28, yaw = () => 0, lon = () => 0, deg = 0.4 } = {}) {
  let seed = 3
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const f = new AttitudeFilter()
  const osc = [0, 1, 2].map(() => [11, 17, 26, 38].map((hz) => ({ hz, ph: rnd() * 6.28, w: 0 })))
  const sum = [0, 0, 0]
  let max = 0
  for (let i = 0; i < sec * 200; i++) {
    const s = i / 200
    const t = 100 + s
    const w = [0.005, 0.0035 + yaw(s), 0.005]
    const a = [(-yaw(s) * v(s)) / 9.81, 1, -lon(s)]
    if (v(s) > 0.5)
      osc.forEach((list, k) => {
        for (const o of list) {
          o.w = (o.w + (rnd() - 0.5) * 0.4) * 0.999
          const om = 2 * Math.PI * (o.hz + o.w)
          o.ph += om / 200
          w[k] += ((deg * R) / 2) * om * Math.cos(o.ph)
          a[k] += 0.06 * Math.sin(o.ph * 1.03 + k)
        }
      })
    w.forEach((x, k) => (sum[k] += x))
    if (mode === 'fast' && i % 2 === 0) f.gyro(w, t)
    if (i % 10 === 9) {
      if (mode === 'mean') f.gyro(sum.map((x) => x / 10), t)
      sum.fill(0)
      f.accel(a, t)
    }
    if (i % 200 === 0) f.gps(v(s), t)
    if (s > 30 && i % 10 === 9) max = Math.max(max, Math.abs(tilt(f.up, 0).roll ?? 90), Math.abs(tilt(f.up, 0).pitch))
  }
  return max
}
const go = (top) => (s) => (s < 10 ? 0 : Math.min(top, (s - 10) * 2))
const pull = (top) => (s) => (s >= 10 && s < 10 + top / 2 ? 0.2 : 0)
for (const mode of ['mean', 'fast']) {
  near(road(400, mode, { v: go(28), lon: pull(28) }), 0, 4, `autostradă dreaptă, suport care vibrează (${mode}): eroare maximă`)
  near(road(400, mode, { v: go(14), lon: pull(14), yaw: (s) => (s > 20 ? 0.2 * Math.sin(s / 3) : 0) }), 0, 6, `serpentine 7 minute (${mode}): eroare maximă`)
}
// viteza din GPS lipsește (tunel): giroscopul decalat nu are voie să ducă unghiul
near(run(300, { bias: [0.015, 0.02, 0.01], speed: () => null }).maxErr, 0, 4, 'fără GPS, giroscop decalat: eroare maximă')

// ---- g-metrul ----
const level = [0, 1, 0]
const meter = (a, up, ms = 1500) => {
  const m = new HorizontalMeter()
  for (let t = 0; t <= ms; t += 50) m.feed(horizontal(a(t), up), 1000 + t)
  return m
}
near(meter(() => [0, 1, 0.5], level).g, 0.5, 0.01, 'g-metru: frână 0,5 g')
near(meter(() => [0, 1, -0.3], level).g, 0.3, 0.01, 'g-metru: accelerare 0,3 g')
near(meter(() => [0, 1, 0.5], level).takePeak(), 0.5, 0.01, 'g-metru: vârful')
near(meter((t) => [0, 1, t >= 1100 ? 0.5 : 0], level).g, 0.43, 0.06, 'g-metru: frâna se vede în 0,4 s')
const slope = upFor(20, 0)
near(meter(() => slope, slope).g, 0, 0.01, 'g-metru: pe loc, pe o pantă de 20°')
near(meter((t) => [0, 1, (t / 50) % 2 ? 0.3 : -0.3], level).g, 0, 0.06, 'g-metru: vibrația nu se adună')
// axele mașinii: „înainte” învățat = −z (camera spre drum), frână de 8 s
const frame = () => new VehicleFrame({ level: null, fwdSum: [0, 0, -40], fwdWeight: 40, fwdN: 20, learnedUp: level })
const vf = frame()
let g
for (let i = 0; i < 20 * 8; i++) g = vf.feed([0, 1, 0.4], 1000 + i * 50, level)
near(g.lon, -0.4, 0.01, 'telemetrie: frâna de 0,4 g rămâne întreagă după 8 s')
const ramp = upFor(15, 0)
for (let i = 0; i < 20 * 20; i++) g = vf.feed(ramp, 10_000 + i * 50, ramp)
near(g.lon, 0, 0.01, 'telemetrie: o rampă de 15° nu e accelerare')
if (!vf.forward) bad++, console.log('RĂU rampa de 15° a șters axa „înainte”')
const moved = upFor(25, 0)
for (let i = 0; i < 20 * 10; i++) vf.feed(moved, 40_000 + i * 50, moved)
if (vf.forward) bad++, console.log('RĂU telefonul mutat cu 25° nu a pornit reînvățarea')
if (bad) {
  console.log(`${bad} probleme`)
  process.exit(1)
}
console.log('Tangaj și ruliu: în regulă')
