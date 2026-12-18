// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică partea de OBD fără adaptor: cereri cu mai multe PID-uri, programul pe niveluri,
// bugetul, calitatea valorilor, gateway-ul, comenzile permise și CSV-ul brut.
// node --experimental-strip-types tools/obd/check_obd.mts
import { mode01Multi, mode01Data, parseReply } from '../../src/lib/obd/elm.ts'
import { commandAllowed, demandOf, gatewayLimited, groupRequests, ObdBudget, pidLen, qualityOf, tierOf } from '../../src/lib/obd/budget.ts'
import { obdCsv, toStorage } from '../../src/lib/obd/obdLog.ts'

let bad = 0
const eq = (name: string, got: unknown, exp: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(exp)
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'BAD'} ${name}${ok ? '' : `: ${JSON.stringify(got)} != ${JSON.stringify(exp)}`}`)
}
const len = (n: number) => pidLen(n.toString(16).toUpperCase().padStart(2, '0'))
const obj = (m: Map<number, number[]>) => Object.fromEntries([...m].map(([k, v]) => [k.toString(16), v]))

// --- cereri grupate ---
let r = parseReply('410C1AF80D2E1140', '010C0D11')
eq('multi: un cadru', obj(mode01Multi(r.lines, [0x0c, 0x0d, 0x11], len)), { c: [0x1a, 0xf8], d: [0x2e], '11': [0x40] })
r = parseReply('00A\r0:410C1AF80D2E\r1:11400504000000', '010C0D110504')
eq('multi: ISO-TP în două cadre (cu umplutură)', obj(mode01Multi(r.lines, [0x0c, 0x0d, 0x11, 0x05, 0x04], len)), { c: [0x1a, 0xf8], d: [0x2e], '11': [0x40], '5': [0x04] })
r = parseReply('410C1AF8\r410D2E', '010C0D')
eq('multi: două ECU-uri, câte un PID fiecare', obj(mode01Multi(r.lines, [0x0c, 0x0d], len)), { c: [0x1a, 0xf8], d: [0x2e] })
r = parseReply('410C1A', '010C0D')
eq('multi: răspuns trunchiat = nimic sigur', obj(mode01Multi(r.lines, [0x0c, 0x0d], len)), {})
r = parseReply('NO DATA', '010C0D')
eq('multi: NO DATA', r.kind, 'nodata')
eq('single neatins', mode01Data(parseReply('410C1AF8', '010C').lines, 0x0c), [0x1a, 0xf8])

// --- grupare ---
const tier = (p: string) => (['0C', '0D', '11'].includes(p) ? 'A' : p === '05' ? 'C' : 'B')
eq('grupare: A întâi, cele fără lungime sigură separat', groupRequests(['05', '0C', '67', '10', '0D', '11'], 3, tier), [['0C', '0D', '11'], ['10', '05'], ['67']])
eq('grupare: câte unul', groupRequests(['0C', '0D'], 1, tier), [['0C'], ['0D']])

// --- niveluri ---
eq('tier rpm', tierOf({ key: 'rpm', fast: true }), 'A')
eq('tier coolant', tierOf({ key: 'coolant', kind: 'temp', group: 'temp' }), 'C')
eq('tier maf (fără fast)', tierOf({ key: 'maf', kind: 'line', group: 'air' }), 'B')
eq('tier fuelLevel', tierOf({ key: 'fuelLevel', kind: 'percent', group: 'fuel' }), 'C')

// --- buget ---
const b = new ObdBudget()
for (let i = 0; i < 20; i++) b.sample(200) // clonă BLE lentă: 5 cereri/s
const periods = [
  { ms: 300, stretchable: false },
  { ms: 300, stretchable: false },
  ...Array.from({ length: 10 }, () => ({ ms: 2000, stretchable: true })),
  ...Array.from({ length: 10 }, () => ({ ms: 10_000, stretchable: true })),
]
eq('cerere la ×1 ≈ 12.7/s', Math.round(demandOf(periods, 1) * 10) / 10, 12.7)
let t = 0
const steps: number[] = []
for (let i = 0; i < 10; i++) {
  t += 6000
  const st = b.update((f) => demandOf(periods, f), t)
  if (st != null) steps.push(st)
}
eq('rărire când nu ține pasul (A rămâne, deci se oprește la 8)', steps, [2, 4, 8])
const fast = new ObdBudget()
for (let i = 0; i < 20; i++) fast.sample(40) // 25 cereri/s
eq('adaptor rapid: fără rărire', fast.update((f) => demandOf(periods, f), 10_000), null)
// revine când se liniștește
for (let i = 0; i < 40; i++) b.sample(30)
const back: number[] = []
for (let i = 0; i < 10; i++) {
  t += 21_000
  const st = b.update((f) => demandOf(periods, f), t)
  if (st != null) back.push(st)
}
eq('revenire la ritm normal', back, [4, 2, 1])
const e = new ObdBudget()
for (let i = 0; i < 20; i++) e.sample(40)
for (let i = 0; i < 7; i++) e.error(1000 + i)
eq('multe erori = rărire', e.update((f) => demandOf(periods, f), 7000), 2)

// --- calitate ---
eq('proaspătă', qualityOf(400, 300), 'ok')
eq('veche după 2 perioade', qualityOf(5000, 2000), 'stale')
eq('minimum 1,5 s', qualityOf(1400, 300), 'ok')

// --- gateway ---
eq('gateway: 3 din 40', gatewayLimited(40, 3), true)
eq('gateway: 20 din 40', gatewayLimited(40, 20), false)
eq('gateway: prea puține declarate', gatewayLimited(3, 0), false)

// --- comenzi permise ---
eq('permis 010C0D', commandAllowed('010C0D'), true)
eq('permis ATRV', commandAllowed('ATRV'), true)
eq('permis 04', commandAllowed('04'), true)
eq('interzis UDS 2E', commandAllowed('2EF190AA'), false)
eq('interzis reset 1101', commandAllowed('1101'), false)
eq('interzis 3101', commandAllowed('31010203'), false)

// --- CSV ---
eq('viteza în m/s', toStorage('speed', 36, 'km/h'), [10, 'm/s'])
const csv = obdCsv([
  { tReq: 1_000_000_000, tResp: 1_142_000_000, wall: 0, mode: '01', pid: '0D', raw: '2E', key: 'speed', value: 12.778, unit: 'm/s', q: '' },
  { tReq: 2_000_000_000, tResp: 0, wall: 0, mode: '01', pid: '05', raw: '', key: '', value: null, unit: '', q: 'invalid' },
])
eq('CSV: latența = jumătate din dus-întors, lipsă = gol, fără NaN', csv.split('\n').slice(1, 3), [
  '1000000000,1142000000,71,01,0D,2E,speed,12.778,m/s,',
  '2000000000,,,01,05,,,,,invalid',
])

console.log(bad ? `\n${bad} verificări greșite` : '\nToate verificările OBD sunt în regulă')
process.exit(bad ? 1 : 0)
