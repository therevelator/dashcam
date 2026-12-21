// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică tangajul și ruliul: semnele în fiecare poziție a telefonului și filtrul la mișcare,
// frânare, viraj și cu giroscop decalat.
// node --experimental-strip-types tools/attitude/check_attitude.mts
import { AttitudeFilter, tilt } from '../../src/lib/attitudeCore.ts'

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
if (bad) {
  console.log(`${bad} probleme`)
  process.exit(1)
}
console.log('Tangaj și ruliu: în regulă')
