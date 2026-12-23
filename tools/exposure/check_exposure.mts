// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică expunerea Auto pe scene simulate: cerul nu rămâne ars cât drumul se vede, expunerea se
// așază (nu pulsează), revine în tunel, iar benzile negre din preview nu strică măsurătoarea.
// node --experimental-strip-types tools/exposure/check_exposure.mts
import { DAY_RANGE, NIGHT_RANGE, measureSky, SKY_IDLE, skyGuardStep } from '../../src/lib/exposureCore.ts'

let bad = 0
const check = (ok, what, extra = '') => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what, extra)
}

// drumul e măsurat de cameră la gri mediu (0,18 liniar); cerul e cu `sky` trepte peste drum
const lum = (lin) => Math.round(255 * Math.min(1, lin) ** (1 / 2.2))
/** imagine RGBA: cer cu degrade de 1 treaptă sus (cu `trees` din lățime acoperit), drum jos, benzi negre */
function frame(ev, { sky = 3, road = 0, trees = 0.2, barY = 0, barX = 0, peak = 255 }) {
  const w = 160
  const h = 120
  const buf = new Uint8Array(w * h * 4)
  for (let y = barY; y < h - barY; y++)
    for (let x = barX; x < w - barX; x++) {
      const fy = (y - barY) / (h - 2 * barY)
      const fx = (x - barX) / (w - 2 * barX)
      const stops = fy < 0.4 ? (fx < trees ? -1 : sky - fy) : road
      const v = Math.min(peak, Math.max(4, lum(0.18 * 2 ** (stops + ev))))
      buf.fill(v, (y * w + x) * 4, (y * w + x) * 4 + 3)
    }
  return measureSky(buf, w, h, w * 4, 4, [0, 1, 2])
}
function run(scene, n, range, from = { ...SKY_IDLE, ev: range.base }) {
  let s = from
  const evs = []
  for (let i = 0; i < n; i++) {
    s = skyGuardStep(s, frame(s.ev, scene), range)
    evs.push(s.ev)
  }
  const tail = evs.slice(-15)
  return { s, evs, last: frame(s.ev, scene), stable: tail.every((v) => v === tail[0]) }
}

for (const sky of [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5])
  for (const trees of [0, 0.3, 0.6, 0.85]) {
    const r = run({ sky, trees }, 60, DAY_RANGE)
    check(r.stable, `zi, cer +${sky}, copaci ${trees}: se așază`, r.s.ev.toFixed(2))
    check(r.last.road >= 40, `  drumul se vede`, r.last.road.toFixed(0))
    if (sky <= 3.5) check(r.last.skyClipped < DAY_RANGE.skyClip, '  cerul nu mai e ars', r.last.skyClipped.toFixed(2))
  }
const quick = run({ sky: 4, trees: 0 }, 6, DAY_RANGE)
check(quick.s.ev <= -1.3, 'cer foarte ars: jos cu peste 1,3 EV în 12 s', quick.evs.map((v) => v.toFixed(1)).join(' '))
check(run({ sky: 3.5, peak: 245 }, 30, DAY_RANGE).s.ev < -0.9, 'alb la 245 (telefon care nu ajunge la 255): tot coboară')
for (const [barX, barY, n] of [[0, 25, 'sus și jos (Fold)'], [20, 0, 'stânga și dreapta']]) {
  const a = frame(0, { barX, barY, trees: 0 })
  const b = frame(0, { trees: 0 })
  check(Math.abs(a.skyClipped - b.skyClipped) < 0.06 && Math.abs(a.road - b.road) < 6, `benzi negre ${n}: aceeași măsurătoare`, `${a.skyClipped.toFixed(2)} / ${b.skyClipped.toFixed(2)}`)
}
// intrare în tunel, cu expunerea coborâtă pentru cer
const inTunnel = run({ sky: -1, road: -2 }, 8, DAY_RANGE, { ...SKY_IDLE, ev: -2 })
check(inTunnel.s.ev >= -0.4, 'tunel: urcă de la −2 în 16 s', inTunnel.evs.map((v) => v.toFixed(1)).join(' '))
// noaptea: drumul între praguri, oricât de luminat
for (const road of [-3, -2, -1, 0, 0.5]) {
  const r = run({ sky: -4, road }, 40, NIGHT_RANGE)
  check(r.stable, `noapte, drum ${road}: se așază`, `${r.s.ev.toFixed(2)} luma ${r.last.road.toFixed(0)}`)
  check(r.last.road < NIGHT_RANGE.hot, '  nu e supraexpus')
}
console.log(bad ? `${bad} probleme` : 'totul e în regulă')
process.exit(bad ? 1 : 0)
