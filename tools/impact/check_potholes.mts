// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică detecția gropilor pe drumuri simulate (20 Hz) și pragurile față de drumul din 27.12.2026.
// node --experimental-strip-types tools/impact/check_potholes.mts
import { PotholeDetector, POTHOLE_MIN_G, POTHOLE_THRESHOLDS } from '../../src/lib/potholeDetector.ts'

let bad = 0
const ok = (c, what, extra = '') => {
  if (!c) bad++
  console.log(c ? 'ok ' : 'RĂU', what, extra)
}
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd())

/** vibrația drumului, RMS dat, cu ce adaugă `shock(ms de la secunda 6)` peste ea; întoarce gropile */
function drive({ secs = 12, rms = 0.08, kmh = 50, sens = 3, shock = () => 0, side = 0 }) {
  const d = new PotholeDetector(POTHOLE_THRESHOLDS[sens])
  const out = []
  let prev = gauss()
  for (let t = 0; t < secs * 1000; t += 50) {
    const n = gauss()
    const road = ((n - prev) / Math.SQRT2) * rms
    prev = n
    const s = shock(t - 6000)
    const g = d.push(t + 1, s || road, s ? side : 0.05, kmh / 3.6)
    if (g != null) out.push(g)
  }
  return out
}
const hit = (g, at = 0) => (t) => (t === at ? g : t === at + 50 ? -g * 0.45 : t === at + 100 ? g * 0.2 : 0)

ok(drive({ shock: hit(1) }).length === 1, 'groapă de 1 g pe drum bun')
ok(drive({ shock: hit(-1) }).length === 1, 'groapă care lovește în jos')
ok(drive({ shock: hit(1.8), rms: 0.3 }).length === 1, 'groapă de 1,8 g pe macadam')
ok(drive({ shock: hit(0.68) }).length === 0, 'vibrație de 0,68 g: nu')
ok(drive({ shock: hit(1), kmh: 18 }).length === 0, 'la 18 km/h: nu')
ok(drive({ shock: hit(1), rms: 0.3 }).length === 0, '1 g pe drum care vibrează de 0,3 g: nu iese în evidență')
ok(drive({ shock: (t) => (t >= 0 && t < 1500 ? Math.sin((2 * Math.PI * 1.4 * t) / 1000) * Math.exp(-t / 800) : 0) }).length === 0, 'limitator de viteză, legănat lung de 1 g: nu')
ok(drive({ shock: hit(3), side: 4 }).length === 0, 'lovitură de 3 g mai mult orizontală: e impact, nu groapă')
ok(drive({ shock: (t) => hit(1.2)(t) || hit(1.2, 800)(t) }).length === 1, 'roata din față și cea din spate: o singură groapă')
ok(drive({ shock: (t) => hit(1.2)(t) || hit(1, 2600)(t) }).length === 2, 'două gropi la 2,6 s')
ok(drive({ shock: hit(1), sens: 1 }).length === 0 && drive({ shock: hit(1), sens: 2 }).length === 1, '1 g: nu la Mică, da la Medie')

for (const [rms, max] of [[0.12, 0], [0.2, 25], [0.3, 60]]) {
  const n = drive({ secs: 6400, rms }).length
  ok(n <= max, `107 min de drum fără gropi, vibrație ${rms} g`, `${n} alarme false, cel mult ${max}`)
}

// vârfurile numărate drept gropi pe drumul nou din 27.12.2026 (79,7 km), cu pragul vechi de 0,4 g
const old = [
  0.59, 0.44, 0.62, 0.54, 0.4, 0.45, 0.46, 0.68, 0.42, 0.62, 0.52, 0.59, 0.48, 0.56, 0.44, 0.4, 0.4, 0.52, 0.47, 0.42, 0.41, 0.56,
  0.44, 0.52, 0.51, 0.48, 0.43, 0.46, 0.56, 0.83, 0.44, 0.43, 0.4, 0.43, 0.47, 0.4, 0.42, 0.41, 0.43, 0.61, 0.42, 0.41, 0.41, 0.45,
  0.51, 0.51, 0.4, 0.45, 0.42, 0.43, 0.61, 0.41, 0.46, 0.44, 0.54, 0.45, 0.95, 0.47, 0.9, 0.49, 0.46, 0.64, 0.6, 0.41,
]
ok(old.length === 64 && old.filter((g) => g >= POTHOLE_MIN_G).length === 3, 'din cele 64 rămân cel mult 3')

if (bad) {
  console.log(`${bad} greșite`)
  process.exit(1)
}
