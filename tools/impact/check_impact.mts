// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică detecția de impact pe șocuri simulate (20 Hz, telefon vertical în suport).
// node --experimental-strip-types tools/impact/check_impact.mts
import { ImpactDetector, IMPACT_THRESHOLDS, impactSeverity } from '../../src/lib/impactDetector.ts'

type Shock = (t: number) => [number, number, number]
function run(sens: number, shock: Shock): number | null {
  const d = new ImpactDetector(IMPACT_THRESHOLDS[sens])
  let hit: number | null = null
  for (let t = 0; t < 8000; t += 50) {
    const s = t >= 5000 ? shock(t - 5000) : [0, 0, 0]
    // gravitația pe -y; x = lateral, z = față/spate
    const r = d.push(t, s[0], -1 + s[1], s[2])
    if (r != null && hit == null) hit = r
  }
  return hit
}
// [nume, șoc, se declanșează la sensibilitatea mică / medie / mare]
const cases: [string, Shock, [boolean, boolean, boolean]][] = [
  ['groapă 2,5g vertical, o probă', (t) => (t === 0 ? [0.1, 2.5, 0.6] : t === 50 ? [0, -1, -0.3] : [0, 0, 0]), [false, false, false]],
  ['groapă dură 3,5g + recul', (t) => (t === 0 ? [0.2, 3.5, 1.2] : t === 50 ? [0, -1.5, -0.8] : t === 100 ? [0, 0.8, 0.4] : [0, 0, 0]), [false, false, false]],
  ['bordură 4g vertical, 1,8g orizontal', (t) => (t === 0 ? [0.3, 4, 1.8] : t === 50 ? [0, -2, -0.9] : [0, 0, 0]), [false, false, false]],
  ['groapă foarte tare 6g vertical, 1,5g orizontal', (t) => (t === 0 ? [0.3, 6, 1.5] : t === 50 ? [0.2, -3, -1.2] : [0, 0, 0]), [false, false, false]],
  ['groapă 5g vertical, 3,4g orizontal, 100 ms', (t) => (t < 100 ? [0.5, 5, 3.4] : [0, 0, 0]), [false, false, false]],
  ['groapă 1,6g vertical, telefonul se leagănă 2,3g în suport', (t) => (t === 0 ? [0.2, 1.6, 2.3] : t === 50 ? [0, -1.2, -1.9] : t === 100 ? [0, 0.6, 1.4] : t === 150 ? [0, -0.4, -1] : [0, 0, 0]), [false, false, false]],
  ['frontal 2,6g cu recul în suport', (t) => (t < 150 ? [0.3, 1.4, -2.6] : t < 300 ? [0, -0.4, 0.8] : [0, 0, 0]), [true, true, true]],
  ['aterizare 4g în jos, 150 ms', (t) => (t < 150 ? [0.2, -4, 0.3] : [0, 0, 0]), [false, false, false]],
  ['lovitură laterală 3g pe drum denivelat (1,5g vertical)', (t) => (t < 100 ? [3, 1.5, 0.3] : [0, 0, 0]), [true, true, true]],
  ['tamponare față 2g, 150 ms', (t) => (t < 150 ? [0.2, 0.4, -2] : [0, 0, 0]), [false, true, true]],
  ['lovit din spate în parcare 1,3g, 100 ms', (t) => (t < 100 ? [0, 0.2, 1.3] : [0, 0, 0]), [false, false, true]],
  ['lovitură laterală 1,8g', (t) => (t < 100 ? [1.8, 0.3, 0] : [0, 0, 0]), [false, true, true]],
  ['frontal 2,6g', (t) => (t < 150 ? [0.3, 0.6, -2.6] : [0, 0, 0]), [true, true, true]],
  ['accident 6g', (t) => (t < 100 ? [1, 3, -5] : [0, 0, 0]), [true, true, true]],
]
let bad = 0
for (const [name, shock, exp] of cases)
  for (const sens of [1, 2, 3]) {
    const r = run(sens, shock)
    const ok = (r != null) === exp[sens - 1]
    if (!ok) bad++
    console.log(ok ? 'ok ' : 'RĂU', `sens ${sens}`, name, r?.toFixed(2) ?? '-')
  }
// severitatea (doar pentru impacturi detectate), din vârful orizontal
const sev: [string, { h: number; total: number }, string][] = [
  ['atingere 1,6g', { h: 1.6, total: 1.7 }, 'low'],
  ['tamponare 2,8g', { h: 2.8, total: 3 }, 'medium'],
  ['coliziune 4,2g', { h: 4.2, total: 4.5 }, 'high'],
  ['șoc total 5,5g', { h: 2, total: 5.5 }, 'high'],
]
for (const [name, shape, exp] of sev) {
  const r = impactSeverity(shape)
  if (r !== exp) bad++
  console.log(r === exp ? 'ok ' : 'RĂU', 'severitate', name, r)
}
// detectorul ține forma ultimului impact
{
  const d = new ImpactDetector(IMPACT_THRESHOLDS[2])
  for (let t = 0; t < 8000; t += 50) d.push(t, t >= 5000 && t < 5150 ? 0.3 : 0, -1 + (t >= 5000 && t < 5150 ? 0.6 : 0), t >= 5000 && t < 5150 ? -2.6 : 0)
  const ok = d.lastEvent?.severity === 'medium'
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', 'lastEvent frontal 2,6g', d.lastEvent?.severity)
}
process.exit(bad ? 1 : 0)
