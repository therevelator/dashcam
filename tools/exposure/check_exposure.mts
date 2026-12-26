// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică expunerea Auto pe scene simulate, cu tot cu expunerea automată a telefonului: cerul și luminile
// din față nu rămân arse cât drumul se vede, expunerea se așază (nu pulsează), urcă și coboară la timp.
// node --experimental-strip-types tools/exposure/check_exposure.mts
import { AutoExposure, autoRange, GLARE_FLOOR, GLARE_IDLE, GLARE_ON, glareStep, measureSky, withGlare } from '../../src/lib/exposureCore.ts'

let bad = 0
const check = (ok, what, extra = '') => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what, extra)
}

const lum = (lin) => Math.round(255 * Math.min(1, lin) ** (1 / 2.2))
const W = 64
const H = 48
/**
 * Scena, în trepte față de drumul zilei. Imagine RGBA: cer cu degrade de 1 treaptă (cu `trees` din lățime
 * acoperit), drum jos, o lumină de `lamp` din lățime la nivelul mașinilor, benzi negre.
 */
function frame(gain, { sky = 3, road = 0, trees = 0.2, lamp = 0, barY = 0, barX = 0, peak = 255, contrast = 1 }) {
  const buf = new Uint8Array(W * H * 4)
  for (let y = barY; y < H - barY; y++)
    for (let x = barX; x < W - barX; x++) {
      const fy = (y - barY) / (H - 2 * barY)
      const fx = (x - barX) / (W - 2 * barX)
      const lit = lamp > 0 && fy > 0.4 && fy < 0.6 && Math.abs(fx - 0.5) < lamp / 2
      const stops = lit ? 9 : fy < 0.4 ? (fx < trees ? road - 1 : sky - fy) : road + (x % 4) * 0.2 - 0.3
      const v = Math.min(peak, Math.max(4, lum(0.18 * 2 ** ((stops + gain) * contrast))))
      buf.fill(v, (y * W + x) * 4, (y * W + x) * 4 + 3)
    }
  return measureSky(buf, W, H, W * 4, 4, [0, 1, 2])
}
/**
 * Camera, simulată din 20 în 20 ms: expunerea ei automată ține drumul la gri mediu + EV-ul cerut și ajunge acolo
 * în `tau` ms, iar imaginea ajunge la noi cu `delay` ms mai târziu. Noaptea nu poate urca oricât (`gainMax`).
 * `ae: false` = o cameră care ține expunerea pe loc. O imagine măsurată la 100 ms.
 */
function run(scene, sec, range, { from = range.start, ae = true, gainMax = 20, delay = 120, tau = 200, night = false, noise = 0.02, contrast = 1 } = {}) {
  const auto = new AutoExposure(from)
  const at = typeof scene === 'function' ? scene : () => scene
  const aim = (sc) => (ae ? Math.min(gainMax, -(sc.road ?? 0) - 0.2) : 0) + auto.ev
  let gain = aim(at(0))
  const past = []
  const evs = []
  let m
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  for (let ms = 0; ms < sec * 1000; ms += 20) {
    const sc = at(ms / 1000)
    gain += (aim(sc) - gain) * (1 - Math.exp(-20 / tau))
    past.push({ gain, sc })
    if (ms % 100) continue
    const p = past[Math.max(0, past.length - 1 - Math.round(delay / 20))]
    m = frame(p.gain + rnd() * noise * 2, { ...p.sc, contrast })
    evs.push(auto.step(m, range, 1000 + ms, night))
  }
  const tail = evs.slice(-30)
  return { ev: auto.ev, evs, last: m, wobble: Math.max(...tail) - Math.min(...tail) }
}
const show = (evs, n = 14) => evs.slice(0, n).map((v) => v.toFixed(1)).join(' ')
/** după câte ms de la `from` e valoarea la cel mult 0,25 EV de cea finală */
const settled = (evs, from = 0) => {
  let i = evs.length
  while (i > 0 && Math.abs(evs[i - 1] - evs.at(-1)) <= 0.25) i--
  return i * 100 - from
}

const DAY = autoRange(false)
const NIGHT = autoRange(true)
// telefoane rapide și lente: delay și tau ale camerei, necunoscute aplicației
const CAMERAS = [[60, 100], [120, 250], [250, 500], [400, 900], [700, 1200]]

/**
 * Un drum, nu o poză: umbre, copaci, nori și mașini care se schimbă la 0,5–3 s. Pe scene care stau pe loc
 * totul părea în regulă, iar pe drum build-ul 144 sărea între −2 și +2 EV.
 */
function road(kind, seed) {
  let x = seed
  const r = () => (x = (x * 16807) % 2147483647) / 2147483647
  const make = {
    senin: () => ({ sky: 2.2 + r() * 0.8, road: r() < 0.25 ? -1.5 : -0.3 + r() * 0.6, trees: r() * 0.6 }),
    'cer alb': () => ({ sky: 2.8 + r() * 1.2, road: -0.4 + r() * 0.7, trees: r() * 0.5 }),
    pădure: () => ({ sky: 3 + r(), road: -2.5 + r() * 2, trees: 0.4 + r() * 0.55 }),
    'spre soare': () => ({ sky: 4 + r() * 1.5, road: -1 + r(), trees: r() * 0.5, lamp: r() < 0.5 ? 0.1 : 0 }),
    'oraș noaptea': () => ({ sky: -7, road: -4.5 + r() * 1.5, trees: 0.3, lamp: r() < 0.5 ? 0.05 + r() * 0.05 : 0 }),
  }[kind]
  const keys = []
  for (let t = 0; t < 45; t += 0.5 + r() * 2.5) keys.push({ t, ...make() })
  return (t) => {
    const i = Math.max(1, keys.findIndex((k) => k.t > t))
    const [from, to] = [keys[i - 1], keys[i]]
    const f = Math.max(0, Math.min(1, (t - to.t + 0.4) / 0.4))
    const mix = (k) => from[k] + (to[k] - from[k]) * f
    return { sky: mix('sky'), road: mix('road'), trees: mix('trees'), lamp: from.lamp ?? 0 }
  }
}
/** de câte ori se întoarce expunerea cu cel puțin 1 EV */
function swings(evs) {
  let n = 0
  let extreme = evs[0]
  let dir = 0
  for (const v of evs) {
    if (dir * (v - extreme) >= 0) extreme = v
    else if (Math.abs(v - extreme) >= 1) {
      n++
      dir = Math.sign(v - extreme)
      extreme = v
    }
    if (!dir && Math.abs(v - evs[0]) >= 0.3) dir = Math.sign(v - evs[0])
  }
  return n
}
for (const kind of ['senin', 'cer alb', 'pădure', 'spre soare', 'oraș noaptea']) {
  const night = kind.includes('noaptea')
  let most = 0
  let at = ''
  for (const [delay, tau] of CAMERAS)
    for (const contrast of [1, 1.6]) {
      const r = run(road(kind, 5), 40, night ? NIGHT : DAY, { delay, tau, contrast, night, gainMax: night ? 4 : 20 })
      const n = swings(r.evs)
      if (n >= most) [most, at] = [n, `${delay}+${tau} ms, contrast ${contrast}, ${Math.min(...r.evs).toFixed(1)}…${Math.max(...r.evs).toFixed(1)} EV`]
    }
  // build 144: până la 14 pe aceleași drumuri; 3 rămân doar la o cameră cu 2 s în urmă, când chiar se schimbă lumina
  check(most <= 3, `40 s de drum, ${kind}: nu sare dintr-o parte în alta`, `cel mult ${most} întoarceri de 1 EV (${at})`)
}

for (const [delay, tau] of CAMERAS) {
  let worst = 0
  let dark = 255
  let burnt = 0
  for (const sky of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 5])
    for (const trees of [0, 0.5]) {
      const r = run({ sky, trees }, 25, DAY, { delay, tau })
      worst = Math.max(worst, r.wobble)
      dark = Math.min(dark, r.last.road)
      if (sky <= 2.5) burnt = Math.max(burnt, r.last.skyClipped)
    }
  check(worst <= 0.3, `zi, scene care stau, cameră ${delay}+${tau} ms: liniștit`, `cel mult ${worst.toFixed(2)} EV în 3 s`)
  check(dark >= 50, '  drumul se vede', dark.toFixed(0))
  check(burnt <= 0.15, '  cerul nu mai e ars', burnt.toFixed(2))
}
const cloudy = run({ sky: 2.6, trees: 0 }, 6, DAY)
check(cloudy.evs[15] <= -0.3 && Math.max(...cloudy.evs.map((v, i) => (i ? Math.abs(v - cloudy.evs[i - 1]) : 0))) < 0.2, 'cer alb: jos în mai puțin de două secunde, fără salturi', show(cloudy.evs, 20))
check(run({ sky: 3.5, peak: 245 }, 8, DAY).ev < -0.9, 'alb la 245 (telefon care nu ajunge la 255): tot coboară')
const sun = run((t) => ({ sky: 1, lamp: t >= 3 && t < 6 ? 0.5 : 0 }), 18, DAY)
check(sun.evs[49] < sun.evs[29] - 0.4, 'ziua, lumină puternică în față: jos cu 0,4 EV în două secunde', show(sun.evs.slice(29), 22))
check(sun.ev > sun.evs[29] - 0.4, '  și revine după ea')
for (const [barX, barY, n] of [[0, 10, 'sus și jos (Fold)'], [8, 0, 'stânga și dreapta']]) {
  const a = frame(0, { barX, barY, trees: 0 })
  const b = frame(0, { trees: 0 })
  check(Math.abs(a.skyClipped - b.skyClipped) < 0.06 && Math.abs(a.road - b.road) < 6, `benzi negre ${n}: aceeași măsurătoare`, `${a.skyClipped.toFixed(2)} / ${b.skyClipped.toFixed(2)}`)
}
const tunnel = run({ sky: -1, road: -2 }, 11, DAY, { from: -1.3, ae: false })
check(tunnel.ev >= 0.25, 'tunel: din −1,3 urcă până la capăt', show(tunnel.evs.filter((_, i) => i % 5 === 0), 22))
for (const road of [-7, -5, -3])
  for (const sky of [road - 2, road + 1])
    for (const [delay, tau] of CAMERAS) {
      const r = run({ sky, road }, 25, NIGHT, { gainMax: 4, delay, tau })
      check(r.wobble <= 0.3 && r.last.road < 110, `noapte, drum ${road}, cer ${sky}, ${delay}+${tau} ms: liniștit, nu e supraexpus`, `${r.ev.toFixed(1)} EV luma ${r.last.road.toFixed(0)}`)
    }

// preferința și limitele camerei
const bright = run({ sky: 0.5 }, 12, autoRange(false, 1))
const plain = run({ sky: 0.5 }, 12, DAY)
check(bright.ev > plain.ev + 0.6, 'mod setat cu +1 EV: imaginea rămâne mai luminoasă', `${plain.ev.toFixed(1)} / ${bright.ev.toFixed(1)}`)
check(run({ sky: 3 }, 8, autoRange(false, 1)).ev < 0.6, '  și Auto tot coboară la cer ars')
const small = autoRange(true, 1, -2, 2)
check(small.hi <= 2 && withGlare(small.start, 1) < 2, 'cameră cu cel mult +2 EV: tăierea pentru faruri are efect de la prima treaptă')
const beam = run((t) => ({ sky: -6, road: -5, lamp: t >= 3 && t < 5 ? 0.3 : 0 }), 9, NIGHT, { gainMax: 4, night: true })
check(beam.evs[32] <= beam.evs[28] - 0.8, 'noaptea, fază lungă: jos până la minim în 0,3 s', show(beam.evs.slice(28), 12))
check(settled(beam.evs, 5000) < 4000, '  revine lin după ea', show(beam.evs.slice(50), 20))

// oraș: lumini care stau în cadru, drumul se întunecă la 14 s, o fază lungă la 34 s
const city = run((t) => ({ sky: -6, road: t < 14 ? -2 : -4.5, lamp: t >= 34 && t < 36 ? 0.3 : 0.07 }), 40, NIGHT, { gainMax: 3, night: true })
check(city.evs[299] > city.evs[135] + 0.3, 'oraș, lumini care stau în cadru: Auto nu rămâne blocat', `${city.evs[135].toFixed(1)} -> ${city.evs[299].toFixed(1)} EV`)
check(Math.max(...city.evs.slice(290, 335)) - Math.min(...city.evs.slice(290, 335)) < 0.2, '  și nu pulsează')
check(city.evs[343] <= NIGHT.lo + 0.01, '  faza lungă se vede și peste ele', show(city.evs.slice(336), 12))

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
check(pass.cuts[5] === 1.7 && pass.cuts[4] === 0, 'fază lungă: jos 1,7 EV la prima imagine')
check(pass.cuts[19] === 1.7, '  ține cât trece mașina')
check(pass.cuts[24] === 0 && changes(pass.cuts) === 2, '  revine în sub o secundă după ea, o singură dată')
const near = drive(1, (t) => (t < 5000 ? GLARE_ON * 2 ** (t / 1000) : 0), 8000)
check(near.cuts.every((c, i) => !i || c >= near.cuts[i - 1] || c === 0), 'mașină care se apropie: tăierea doar crește', near.cuts.slice(0, 25).map((c) => c.toFixed(1)).join(' '))
check(Math.min(...drive(-0.5, () => 0.05, 3000).evs) >= GLARE_FLOOR, 'nu coboară sub minim')
check(drive(1, () => 0.02, 20000).cuts.at(-1) === 0.5, 'lumină care stă în cadru: rămâne doar tăierea mică')
const column = drive(1, (t) => (t % 1500 < 700 ? 0.02 : 0), 20000)
check(changes(column.cuts.slice(30)) <= 4, 'coloană de mașini: nu pulsează', `${changes(column.cuts.slice(30))} schimbări în 14 s`)
check(frame(0, { sky: -4, road: -2 }).glare === 0, 'noapte fără faruri: nimic ars în zona mașinilor')
console.log(bad ? `${bad} probleme` : 'totul e în regulă')
process.exit(bad ? 1 : 0)
