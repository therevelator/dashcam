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
  // gropi mari la care orizontalul (muchia gropii) întrece verticalul
  ['groapă mare: 2,2g vertical, 2,8g orizontal', (t) => (t < 100 ? [0.3, 2.2, 2.8] : t < 200 ? [0, -1.5, -0.9] : [0, 0, 0]), [false, false, false]],
  ['groapă: verticalul vine cu 150 ms înaintea orizontalului', (t) => (t < 50 ? [0, 0.7, 0.2] : t === 100 ? [0, -2.4, 0.4] : t >= 200 && t < 300 ? [0.2, 0.5, 2.5] : [0, 0, 0]), [false, false, false]],
  ['muchia gropii: o probă de 3,4g orizontal cu 1,5g vertical', (t) => (t === 0 ? [0.2, 1.5, 3.4] : [0, 0, 0]), [false, false, false]],
  ['telefonul tremură în suport 2,5g, fără vertical', (t) => (t < 300 ? [0, 0.2, (t / 50) % 2 ? 2.5 : -2.4] : [0, 0, 0]), [false, false, false]],
  // ieșirea din Parcare: urci, trântești ușa, iei telefonul în mână
  ['ușă trântită 0,6g', (t) => (t < 100 ? [0.6, 0.3, 0.1] : [0, 0, 0]), [false, false, false]],
  ['telefon scos din suport 2,4g, rămâne culcat', (t) => (t < 150 ? [0.4, 0.5, 2.4] : [0, 1, -1]), [false, false, false]],
  ['telefon întors la 90° în mână și înapoi', (t) => (t < 250 ? [0, 1, -1] : [0, 0, 0]), [false, false, false]],
  ['telefon întors cu 130° în mână', (t) => (t < 2500 ? [0, 1.64, 0.77] : [0, 0, 0]), [false, false, false]],
  ['frontal 3g, apoi frână de 0,6g', (t) => (t < 150 ? [0.2, 0.5, -3] : t < 2500 ? [0, 0, -0.6] : [0, 0, 0]), [true, true, true]],
  ['lovit din spate la semafor 2,4g', (t) => (t < 150 ? [0.1, 0.5, 2.4] : [0, 0, 0]), [true, true, true]],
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
  ['2,4g nu e slab', { h: 2.3, total: 2.4 }, 'medium'],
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
// accident: telefonul poate cădea din suport după lovitură, poziția nu se mai verifică
{
  const d = new ImpactDetector(2, false)
  let hit = null
  for (let t = 0; t < 8000; t += 50) {
    const r = t < 5000 ? d.push(t, 0, -1, 0) : t < 5150 ? d.push(t, 0.4, -0.4, -3.2) : d.push(t, 0, 0, -1)
    hit ??= r
  }
  const ok = hit != null
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', 'accident 3,2g, telefonul cade din suport', hit?.toFixed(2) ?? '-')
}
process.exit(bad ? 1 : 0)
