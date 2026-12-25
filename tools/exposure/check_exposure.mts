// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică expunerea Auto pe scene simulate, cu tot cu expunerea automată a telefonului: cerul și luminile
// din față nu rămân arse cât drumul se vede, expunerea se așază (nu pulsează), urcă și coboară la timp.
// node --experimental-strip-types tools/exposure/check_exposure.mts
import { autoIdle, autoRange, autoStep, GLARE_FLOOR, GLARE_IDLE, GLARE_ON, glareStep, measureSky, withGlare } from '../../src/lib/exposureCore.ts'

let bad = 0
const check = (ok, what, extra = '') => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what, extra)
}

const lum = (lin) => Math.round(255 * Math.min(1, lin) ** (1 / 2.2))
const W = 80
const H = 60
/**
 * Scena, în trepte față de drumul zilei. Imagine RGBA: cer cu degrade de 1 treaptă (cu `trees` din lățime
 * acoperit), drum jos, o lumină de `lamp` din lățime la nivelul mașinilor, benzi negre.
 */
function frame(gain, { sky = 3, road = 0, trees = 0.2, lamp = 0, barY = 0, barX = 0, peak = 255 }) {
  const buf = new Uint8Array(W * H * 4)
  for (let y = barY; y < H - barY; y++)
    for (let x = barX; x < W - barX; x++) {
      const fy = (y - barY) / (H - 2 * barY)
      const fx = (x - barX) / (W - 2 * barX)
      const lit = lamp > 0 && fy > 0.4 && fy < 0.6 && Math.abs(fx - 0.5) < lamp / 2
      const stops = lit ? 6 : fy < 0.4 ? (fx < trees ? road - 1 : sky - fy) : road + (x % 4) * 0.2 - 0.3
      const v = Math.min(peak, Math.max(4, lum(0.18 * 2 ** (stops + gain))))
      buf.fill(v, (y * W + x) * 4, (y * W + x) * 4 + 3)
    }
  return measureSky(buf, W, H, W * 4, 4, [0, 1, 2])
}
/**
 * Camera cu expunerea ei automată: se duce în câteva sute de ms spre drum la gri mediu + EV-ul cerut, dar
 * noaptea nu poate urca oricât (`gainMax`). `ae: false` = o cameră care ține expunerea pe loc.
 */
function run(scene, sec, range, { from, ae = true, gainMax = 20 } = {}) {
  let s = from ?? autoIdle(range)
  let wait = 0
  const at = typeof scene === 'function' ? scene : () => scene
  const aim = (sc) => (ae ? Math.min(gainMax, -(sc.road ?? 0) - 0.2) : 0) + s.ev
  let gain = aim(at(0))
  const evs = []
  let m
  for (let i = 0; i < sec * 5; i++) {
    const sc = at(i / 5)
    gain += (aim(sc) - gain) * 0.55
    m = frame(gain, sc)
    if (i >= wait) {
      const next = autoStep(s, m, range)
      if (next.ev !== s.ev) wait = i + 3
      s = next
    }
    evs.push(s.ev)
  }
  const tail = evs.slice(-25)
  return { s, evs, last: m, stable: tail.every((v) => v === tail[0]) }
}
const show = (evs) => evs.filter((v, i) => !i || v !== evs[i - 1]).map((v) => v.toFixed(1)).join(' ')

const DAY = autoRange(false)
const NIGHT = autoRange(true)
for (const ae of [true, false])
  for (const sky of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5])
    for (const trees of [0, 0.3, 0.6, 0.85]) {
      const r = run({ sky, trees }, 16, DAY, { ae })
      const name = `zi${ae ? '' : ' (fără AE)'}, cer +${sky}, copaci ${trees}`
      check(r.stable, `${name}: se așază`, show(r.evs))
      check(r.last.road >= 50, '  drumul se vede', r.last.road.toFixed(0))
      if (sky <= 3) check(r.last.skyClipped <= DAY.skyMax || r.last.road < DAY.roadMin * 1.12, '  cerul nu mai e ars', r.last.skyClipped.toFixed(2))
    }
const cloudy = run({ sky: 2.6, trees: 0 }, 2, DAY)
check(cloudy.s.ev <= -0.6, 'cer înnorat alb: vizibil mai jos în 2 s', show(cloudy.evs))
check(run({ sky: 3.5, peak: 245 }, 8, DAY).s.ev < -0.9, 'alb la 245 (telefon care nu ajunge la 255): tot coboară')
const sun = run((t) => ({ sky: 1, lamp: t > 3 && t < 6 ? 0.5 : 0 }), 20, DAY)
check(Math.min(...sun.evs.slice(15, 22)) <= -0.6, 'ziua, lumină puternică în față: coboară în sub 1,5 s', show(sun.evs))
check(sun.stable && sun.s.ev >= -0.4, '  și revine după ea', sun.s.ev.toFixed(1))
for (const [barX, barY, n] of [[0, 12, 'sus și jos (Fold)'], [10, 0, 'stânga și dreapta']]) {
  const a = frame(0, { barX, barY, trees: 0 })
  const b = frame(0, { trees: 0 })
  check(Math.abs(a.skyClipped - b.skyClipped) < 0.06 && Math.abs(a.road - b.road) < 6, `benzi negre ${n}: aceeași măsurătoare`, `${a.skyClipped.toFixed(2)} / ${b.skyClipped.toFixed(2)}`)
}
const inTunnel = run({ sky: -1, road: -2 }, 4, DAY, { from: { ...autoIdle(DAY), ev: -2 }, ae: false })
check(inTunnel.s.ev >= 0, 'tunel: urcă de la −2 în 4 s', show(inTunnel.evs))
for (const road of [-7, -6, -5, -4, -3])
  for (const sky of [road - 2, road + 1]) {
    const r = run({ sky, road }, 16, NIGHT, { gainMax: 4 })
    check(r.stable, `noapte, drum ${road}, cer ${sky}: se așază`, `${show(r.evs)} luma ${r.last.road.toFixed(0)}`)
    check(r.last.road < NIGHT.hot, '  nu e supraexpus')
  }

// preferința și limitele camerei
const bright = run({ sky: 0.5 }, 10, autoRange(false, 1))
const plain = run({ sky: 0.5 }, 10, DAY)
check(bright.s.ev > plain.s.ev + 0.6, 'rigla pe +1: imaginea rămâne mai luminoasă', `${plain.s.ev.toFixed(1)} / ${bright.s.ev.toFixed(1)}`)
check(run({ sky: 3 }, 10, autoRange(false, 1)).s.ev < 1, '  și Auto tot coboară la cer ars')
const small = autoRange(true, 1, -2, 2)
check(small.hi === 2 && withGlare(small.start, 1) < 2, 'cameră cu cel mult +2 EV: tăierea pentru faruri are efect de la prima treaptă')

// farurile unei mașini din față, o imagine la 200 ms; pata lor scade cu expunerea (halou)
function drive(ev, size, ms) {
  let g = GLARE_IDLE
  const cuts = []
  for (let t = 0; t < ms; t += 200) {
    g = glareStep(g, size(t) * 2 ** (-0.6 * g.cut), t)
    cuts.push(g.cut)
  }
  return { cuts, evs: cuts.map((c) => withGlare(ev, c)) }
}
const changes = (a) => a.filter((v, i) => i && v !== a[i - 1]).length
const pass = drive(1.67, (t) => (t >= 1000 && t < 4000 ? 0.03 : 0), 8000)
check(pass.cuts[5] === 3 && pass.cuts[4] === 0, 'fază lungă: jos 3 EV la prima imagine')
check(pass.cuts[19] === 3, '  ține cât trece mașina')
check(pass.cuts[23] === 0 && changes(pass.cuts) === 2, '  revine în sub o secundă după ea, o singură dată')
const near = drive(1, (t) => (t < 5000 ? GLARE_ON * 2 ** (t / 1000) : 0), 8000)
check(near.cuts.every((c, i) => !i || c >= near.cuts[i - 1] || c === 0), 'mașină care se apropie: tăierea doar crește', near.cuts.slice(0, 25).map((c) => c.toFixed(1)).join(' '))
check(Math.min(...drive(-0.5, () => 0.05, 3000).evs) >= GLARE_FLOOR, 'nu coboară sub minim')
check(drive(1, () => 0.02, 20000).cuts.at(-1) === 1, 'lumină care stă în cadru: rămâne doar tăierea mică')
const column = drive(1, (t) => (t % 1500 < 700 ? 0.02 : 0), 20000)
check(changes(column.cuts.slice(30)) <= 4, 'coloană de mașini: nu pulsează', `${changes(column.cuts.slice(30))} schimbări în 14 s`)
check(frame(0, { sky: -4, road: -2 }).glare === 0, 'noapte fără faruri: nimic ars în zona mașinilor')
console.log(bad ? `${bad} probleme` : 'totul e în regulă')
process.exit(bad ? 1 : 0)
