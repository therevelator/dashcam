// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică HUD-ul temei Avionics: semnele tangajului și ale ruliului, orizontul peste imagine, benzile, așezarea.
// node --experimental-strip-types tools/hud/check_avionics.mts
import { attitudeOk, bankAngle, carTilt, ease, focalOf, ladderY, noseOf, onGlass, pathOf, rungs, tape } from '../../src/components/hud/avionics/core.ts'
import { cockpit, HEAD_H, hudOf } from '../../src/components/hud/avionics/plan.ts'
import { iphoneHole, wingsOf } from '../../src/components/hud/dials/wings.ts'
import { tilt } from '../../src/lib/attitudeCore.ts'

const RAD = Math.PI / 180

// de la direcție și înălțime la punctul de pe ecran, socotit altfel decât în temă: `up` = verticala în axele telefonului
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
function projector(up, heading, w, h, fov) {
  const f = [0, 0, -1]
  const k = dot(f, up)
  const flat = Math.hypot(f[0] - k * up[0], f[1] - k * up[1], f[2] - k * up[2])
  // telefon culcat: nu se știe încotro e „înainte”
  if (flat < 0.35) return null
  const n = [(f[0] - k * up[0]) / flat, (f[1] - k * up[1]) / flat, (f[2] - k * up[2]) / flat]
  const e = [n[1] * up[2] - n[2] * up[1], n[2] * up[0] - n[0] * up[2], n[0] * up[1] - n[1] * up[0]]
  const focal = Math.max(w, h) / 2 / Math.tan((fov * RAD) / 2)
  // ecranul s-a rotit după gravitație: în landscape sus e spre una din laturile lungi
  const side = w > h ? (up[0] > 0 ? 1 : -1) : up[1] >= 0 ? 0 : 2
  return (bearing, elev) => {
    const a = (bearing - heading) * RAD
    const [ca, sa, ce, se] = [Math.cos(a), Math.sin(a), Math.cos(elev * RAD), Math.sin(elev * RAD)]
    const v = [0, 1, 2].map((i) => ce * (ca * n[i] + sa * e[i]) + se * up[i])
    if (v[2] > -0.15) return null
    const [px, py] = [v[0] / -v[2], v[1] / -v[2]]
    const [x, y] = side === 0 ? [px, py] : side === 2 ? [-px, -py] : side === 1 ? [-py, px] : [py, -px]
    return { x: w / 2 + x * focal, y: h / 2 - y * focal }
  }
}

let bad = 0
const check = (ok, what) => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what)
}
const near = (a, b, e = 0.5) => Math.abs(a - b) <= e

/** verticala văzută de telefon: în `base` (0 portret, ±90 landscape), camera la `pitch`, telefonul rotit cu `roll` spre dreapta */
const upOf = (base, pitch, roll) => {
  const a = (base + roll) * RAD
  const c = Math.cos(pitch * RAD)
  return [-Math.sin(a) * c, Math.cos(a) * c, -Math.sin(pitch * RAD)]
}
/** punctul de pe scară, mutat și rotit ca pe ecran */
const drawn = (focal, elev, t) => {
  const y = ladderY(focal, elev, t.pitch)
  const r = -t.roll * RAD
  return { x: -y * Math.sin(r), y: y * Math.cos(r) }
}

for (const [name, w, h, base] of [['portret', 390, 844, 0], ['landscape', 844, 390, 90], ['landscape invers', 844, 390, -90]]) {
  const focal = focalOf(w, h, 16 / 9, 1)
  const iw = w > h ? 390 * (16 / 9) : 390
  const ih = w > h ? 390 : 390 * (16 / 9)
  for (const [pitch, roll] of [[0, 0], [8, 0], [-12, 0], [-5, 14], [6, -20]]) {
    const up = upOf(base, pitch, roll)
    const t = tilt(up)
    check(near(t.pitch, pitch) && near(t.roll, roll) && t.base === base, `${name}: senzorul dă tangaj ${pitch}, ruliu ${roll}`)
    // aceeași proiecție ca la vârfurile de peste cameră: scara cade exact peste imagine
    const pr = projector(up, 90, iw, ih, 66)
    for (const e of [0, 5, -10]) {
      const want = pr(90, e)
      const got = drawn(focal, e, t)
      check(near(got.x, want.x - iw / 2, 0.6) && near(got.y, want.y - ih / 2, 0.6), `${name} ${pitch}/${roll}: treapta ${e}° stă pe lume (${got.x.toFixed(1)}, ${got.y.toFixed(1)})`)
    }
  }
}
const F = focalOf(844, 390, 16 / 9, 1)
check(ladderY(F, 0, 10) > 0, 'camera în sus: orizontul coboară')
check(ladderY(F, 0, -10) < 0, 'camera în jos: orizontul urcă')
check(near(ladderY(F, 10, 10), 0), 'la tangaj +10 centrul stă pe treapta +10')
check(rungs(F, 0, 200).filter((r) => r.elev > 0).every((r) => r.y < 0), 'treptele pozitive sunt deasupra orizontului')
check(bankAngle(20) === -20 && bankAngle(-30) === 30, 'rotit spre dreapta: semnul spre cer trece în stânga')
check(near(focalOf(844, 390, 16 / 9, 2) / F, 2, 0.001), 'zoom 2x: scara de două ori mai mare')
check(focalOf(844, 390, 16 / 9, 0.6) < F * 0.61, 'ultra wide: scara mai strânsă')
check(!attitudeOk(tilt([0, 0, 1])) && !attitudeOk(null), 'telefon culcat sau fără senzor: fără orizont')

// botul mașinii și vectorul de drum
for (const base of [0, 90, -90]) {
  const level = upOf(base, -9, 3)
  const nose = noseOf(level, null, base, F)
  const flat = drawn(F, 0, { pitch: -9, roll: 3 })
  check(near(nose.x, flat.x, 1) && near(nose.y, flat.y, 1), `baza ${base}: pe loc drept botul mașinii stă pe orizont`)
  const zero = carTilt(level, level, null)
  check(near(zero.pitch, 0, 0.01) && near(zero.roll, 0, 0.01), `baza ${base}: la nivelul salvat mașina e dreaptă`)
  const climb = carTilt(upOf(base, -4, 3), level, null)
  check(near(climb.pitch, 5, 0.2) && near(climb.roll, 0, 0.5), `baza ${base}: urcare de 5° (${climb.pitch.toFixed(2)})`)
  const lean = carTilt(upOf(base, -9, 10), level, null)
  check(near(lean.roll, 7, 0.4), `baza ${base}: înclinare de 7° spre dreapta (${lean.roll.toFixed(2)})`)
  // mașina merge cu 6° în dreapta axei camerei
  const right = [Math.cos(base * RAD), Math.sin(base * RAD), 0]
  const fwd = [right[0] * Math.sin(6 * RAD), right[1] * Math.sin(6 * RAD), -Math.cos(6 * RAD)]
  const go = { speed: 20, forward: fwd, up: upOf(base, 0, 0), grade: 0, climb: null, base, focal: F }
  const p = pathOf(go)
  check(near(p.x, F * Math.tan(6 * RAD), 1) && near(p.y, 0, 1), `baza ${base}: vectorul de drum la 6° dreapta`)
  check(pathOf({ ...go, grade: 10 }).y < -50, `baza ${base}: la urcare vectorul stă deasupra orizontului`)
  check(!pathOf({ ...go, speed: 0 }) && !pathOf({ ...go, speed: null }) && !pathOf({ ...go, forward: null }) && !pathOf({ ...go, grade: null }), `baza ${base}: fără viteză, axă sau pantă nu se arată`)
}
check(onGlass([0, 0, 1], 0, F) === null, 'ce e în spatele camerei nu se desenează')

// benzile
const sp = tape(7, 60, 2, 5, 2, 0)
check(sp.every((k) => k.v >= 0) && sp.some((k) => k.v === 20), 'viteza nu are gradații negative')
check(tape(50, 60, 2, 5, 2).find((k) => k.v === 60).at === 20, 'viteza mai mare e mai sus')
check(tape(617, 60, 0.6, 10, 5).filter((k) => k.big).every((k) => k.v % 50 === 0), 'altitudinea: cifre din 50 în 50 m')
check(near(ease(350, 10, 0.5, true), 0), 'direcția trece prin nord pe drumul scurt')
check(ease(5, null, 0.5) === null, 'valoarea care lipsește nu rămâne pe ecran')

// ---- așezarea pe telefoane, pliabile și tablete ----
const unit = (w, h) => {
  const min = Math.min(w, h)
  return min >= 600 ? Math.max(1.15, Math.min(1.55, min / 600)) : Math.max(0.84, Math.min(1.1, min / 390))
}
const E0 = { top: 0, bottom: 0, left: 0, right: 0 }
const screens = [
  ['iPhone 15 Pro Max portret', 430, 932, { ...E0, top: 59, bottom: 34 }],
  ['iPhone 15 Pro Max landscape', 932, 430, { ...E0, bottom: 21, left: 59, right: 59 }],
  ['iPhone 13 portret', 390, 844, { ...E0, top: 47, bottom: 34 }],
  ['iPhone SE portret', 375, 667, { ...E0, top: 20 }],
  ['iPhone SE landscape', 667, 375, E0],
  ['Android 390 portret', 390, 844, { ...E0, top: 28 }],
  ['Android 844 landscape', 844, 390, E0],
  ['Android mic portret', 360, 640, { ...E0, top: 24 }],
  ['Android mic landscape', 640, 360, E0],
  ['Fold pliat portret', 344, 882, { ...E0, top: 32, bottom: 16 }],
  ['Fold pliat landscape', 882, 344, { ...E0, left: 32, bottom: 16 }],
  ['Fold depliat portret', 760, 830, { ...E0, top: 32, bottom: 16 }],
  ['Fold depliat landscape', 830, 760, { ...E0, top: 32, bottom: 16 }],
  ['tabletă portret', 800, 1280, { ...E0, top: 24 }],
  ['tabletă landscape', 1280, 800, { ...E0, top: 24 }],
  ['iPad landscape', 1024, 768, { ...E0, top: 24, bottom: 20 }],
]
const apart = (a, b) => a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5
for (const [name, w, h, i] of screens)
  for (const park of [true, false]) {
    const u = unit(w, h)
    const wing = h > w && i.top >= 44 ? wingsOf(iphoneHole(w, i.top), w, i.top, u) : null
    const c = cockpit({ width: w, height: h }, i, u, park, wing)
    const parts = [c.cluster, c.keys, c.screen, ...Object.values(c.cells)]
    const inside = parts.every((q) => q.w > 20 && q.h > 20 && q.x >= i.left - 0.5 && q.x + q.w <= w - i.right + 0.5 && q.y >= -0.5 && q.y + q.h <= h + 0.5)
    const clear = parts.every((a, k) => parts.every((b, n) => n <= k || apart(a, b)))
    check(inside && clear, `${name}: panourile stau pe ecran, fără suprapuneri${park ? '' : ' (fără butonul P)'}`)
    check(Object.values(c.cells).every((q) => Math.min(q.w, q.h) >= 44), `${name}: butoane de cel puțin 44 dp`)
    const g = hudOf(c, { width: w, height: h }, u)
    const box = 46 * u
    const ok = g && g.cx - g.side - box - 8 * u >= c.glass.x - 0.5 && g.cx + g.side + box + 8 * u <= c.glass.x + c.glass.w + 0.5 && g.head >= c.top && g.head + HEAD_H * u <= g.cy - g.R * 1.13 + 0.5 && g.R < g.side && g.half >= 40 * u && apart({ x: g.cx - 1.3 * g.R, y: g.cy - 1.13 * g.R, w: 2.6 * g.R, h: 2.26 * g.R }, c.cluster) && apart({ x: g.cx - g.side - box, y: g.cy - g.half, w: box, h: 2 * g.half }, c.cluster)
    check(ok, `${name}: HUD-ul încape pe geam (R ${g?.R.toFixed(0)}, bandă ±${g?.half.toFixed(0)}, geam ${Math.round(c.glass.w)}×${Math.round(c.glass.h)}, r ${c.r.toFixed(0)}, afișaj ${c.screen.w.toFixed(0)})`)
  }

if (bad) {
  console.error(`${bad} verificări picate`)
  process.exit(1)
}
