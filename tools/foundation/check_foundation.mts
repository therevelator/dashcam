// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică fundația de date: secretele separate de settings.json, baza de timp, schema v1.
// node --experimental-strip-types --import ./tools/foundation/register.mjs tools/foundation/check_foundation.mts
import { extractSecrets, injectSecrets, mergeSecrets, sameSecrets, stripSecrets } from '../../src/lib/secrets.ts'
import { clockJumpMs, gpsAt, monoAtWall, SensorAligner, wallAt } from '../../src/lib/clockCore.ts'
import { csvDoc, csvField, eventRecord, gnssCsv, jsonl, jsonSafe, num, tripId, vehicleCsv } from '../../src/lib/schema.ts'

let bad = 0
const ok = (cond: boolean, name: string, extra?: unknown) => {
  if (!cond) bad++
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${!cond && extra !== undefined ? ` -> ${JSON.stringify(extra)}` : ''}`)
}

// ---- secrete ----
const settings = {
  telegram: { enabled: true, token: '123:ABC', chatId: '42' },
  drive: { refreshToken: 'rt', clientSecret: '', clientId: 'cid' },
  live: { key: 'k1', relayUrl: 'https://x', relayId: 'id1', relaySecret: 's1' },
  other: 1,
}
const sec = extractSecrets(settings)
ok(sameSecrets(sec, { 'telegram.token': '123:ABC', 'drive.refreshToken': 'rt', 'live.key': 'k1', 'live.relaySecret': 's1' }), 'extract: doar secretele nevide', sec)
const stripped = stripSecrets(settings)
const json = JSON.stringify(stripped)
ok(!/123:ABC|"rt"|"s1"|"k1"/.test(json), 'strip: nimic secret în JSON', json)
ok(stripped.telegram.chatId === '42' && stripped.live.relayId === 'id1' && stripped.drive.clientId === 'cid', 'strip: restul câmpurilor rămâne')
ok(!('relaySecret' in stripped.live) && stripped.telegram.token === '', 'strip: opționalele dispar, obligatoriile devin ""')
ok(settings.telegram.token === '123:ABC', 'strip: originalul nu se modifică')
const back = injectSecrets(stripped, sec)
ok(JSON.stringify(back) === JSON.stringify({ ...settings, live: { ...settings.live } }) || sameSecrets(extractSecrets(back), sec), 'inject: înapoi la loc', back)
const m1 = mergeSecrets({ 'telegram.token': 'nou' }, { 'telegram.token': 'vechi', 'live.key': 'k' })
ok(m1.migrated && m1.merged['telegram.token'] === 'nou' && m1.merged['live.key'] === 'k', 'merge: valoarea din fișier câștigă (migrare)', m1)
const m2 = mergeSecrets({}, { 'telegram.token': 'x' })
ok(!m2.migrated && m2.merged['telegram.token'] === 'x', 'merge: fără nimic în fișier = SecureStore', m2)

// ---- ceas ----
const NS = 1e6
const anchors = [
  { t_mono_ns: 1000 * NS, t_wall_ms: 1_800_000_000_000, t_gps_ms: 1_800_000_000_100, tz: 'UTC' },
  { t_mono_ns: 61_000 * NS, t_wall_ms: 1_800_000_060_000, t_gps_ms: null, tz: 'UTC' },
  // ceasul telefonului sare cu +1 h (fus orar / NTP)
  { t_mono_ns: 70_000 * NS, t_wall_ms: 1_800_003_669_000, t_gps_ms: null, tz: 'UTC' },
]
ok(clockJumpMs(anchors[0], anchors[1]) === 0, 'ceas: fără salt între ancore normale')
ok(clockJumpMs(anchors[1], anchors[2]) === 3_600_000, 'ceas: saltul de +1 h e văzut', clockJumpMs(anchors[1], anchors[2]))
ok(wallAt(anchors, 31_000 * NS) === 1_800_000_030_000, 'ceas: interpolare wall din mono', wallAt(anchors, 31_000 * NS))
ok(wallAt(anchors, 80_000 * NS) === 1_800_003_679_000, 'ceas: după salt se folosește offset-ul nou', wallAt(anchors, 80_000 * NS))
ok(gpsAt(anchors, 80_000 * NS) === 1_800_000_079_100, 'ceas: ora GPS nu sare odată cu telefonul', gpsAt(anchors, 80_000 * NS))
ok(monoAtWall(anchors, 1_800_000_030_000) === 31_000 * NS, 'ceas: mono din wall (date vechi)', monoAtWall(anchors, 1_800_000_030_000))

const al = new SensorAligner()
// aceeași bază (elapsedRealtime): offset 0, iar proba e la timpul ei, nu la primire
const t1 = al.align(100.0, 100.03e9)
ok(al.offset === 0 && t1 === 100e9, 'senzor: aceeași bază, timpul nativ păstrat', [al.offset, t1])
const al2 = new SensorAligner()
// bază diferită (uptime fără somn): se învață offset-ul
const t2 = al2.align(50.0, 500e9)
const t3 = al2.align(50.05, 500.06e9)
ok(Math.abs(al2.offset - 450e9) < 1 && Math.abs(t3 - t2 - 0.05e9) < 1e3, 'senzor: bază diferită, offset învățat, Δt păstrat', [al2.offset, t3 - t2])
const t4 = al2.align(50.04, 500.07e9)
ok(t4 >= t3, 'senzor: timpul nu scade niciodată', [t3, t4])
ok(al.align(undefined, 200e9) === 200e9, 'senzor: fără timestamp = momentul primirii')

// ---- schema ----
ok(num(NaN) === null && num(Infinity) === null && num(undefined) === null && num(0) === 0, 'schema: NaN/Inf/undefined -> null, 0 rămâne 0')
ok(csvField(NaN) === '' && csvField(null) === '' && csvField(0) === '0' && csvField(true) === '1' && csvField('a,b') === '"a,b"', 'schema: câmpuri CSV')
const js = JSON.stringify(jsonSafe({ a: NaN, b: [1, Infinity], c: undefined, d: { e: -0.5 } }))
ok(js === '{"a":null,"b":[1,null],"c":null,"d":{"e":-0.5}}', 'schema: jsonSafe', js)
const doc = csvDoc('x/1.0', [{ name: 't_mono_ns' }, { name: 'v', dec: 2 }], [[1, 1.234], [2, NaN], [3, 0]])
ok(doc === '# schema=x/1.0\nt_mono_ns,v\n1,1.23\n2,\n3,0.00\n', 'schema: csvDoc cu lipsă și zero', doc)
const g = gnssCsv(1_800_000_030_000, [[0, 44.4, 26.1, 13.42, -9999, -1], [1000, 44.41, 26.11, -1, 82.4, 87.3]], anchors)
const gl = g.trim().split('\n')
ok(gl[0] === '# schema=dashcam.gnss/1.0' && gl[2].startsWith(`${31_000 * NS},1800000030000,44.400000,26.100000,,13.42,,`), 'schema: gnss.csv, -9999/-1 -> gol', gl)
ok(gl[3].includes(',,82.4,') === false && gl[3].split(',')[5] === '', 'schema: viteză necunoscută (-1) -> gol, nu -1', gl[3])
const v = vehicleCsv(1_800_000_030_000, [[0, -0.3, 0.1, 0.02, 0.32]])
ok(v.trim().split('\n')[2].startsWith(',1800000030000,-2.942,0.981,0.196,3.138'), 'schema: vehicle.csv în m/s², fără ancore t_mono gol', v)
const ev = eventRecord('impact', { t_wall_ms: Date.UTC(2026, 11, 18, 8, 17, 33), t_mono_ns: 5, values: { g: NaN } }, 7)
ok(ev.id === 'ev_20261218_081733_0007' && ev.values.g === null && ev.pos === null && ev.schema === 'dashcam.event/1.0', 'schema: plicul evenimentului', ev)
ok(jsonl([{ a: NaN }, { b: 1 }]) === '{"a":null}\n{"b":1}\n', 'schema: jsonl')
ok(/^\d{8}-\d{6}-[0-9a-f]{4}$/.test(tripId(Date.now(), 0.5)), 'schema: trip_id')

console.log(bad ? `\n${bad} verificări au picat` : '\nToate verificările au trecut')
process.exit(bad ? 1 : 0)
