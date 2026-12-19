// @ts-nocheck (Node-only verification script)
import assert from 'node:assert/strict'
import {
  SCHEMA_VERSION,
  sanitizeCsvNumber,
  serializeTelemetryCsvRow,
  parseTelemetryCsvRow,
  serializeObdCsvRow,
} from '../../src/lib/schema.ts'
import { createTsrFusionState, fuseTsrDetection } from '../../src/lib/tsrFusion.ts'
import { buildLiveHashUrl } from '../../src/lib/liveHash.ts'

// 1. Schema & NaN/null sanitization
assert.equal(SCHEMA_VERSION, 1)
assert.equal(sanitizeCsvNumber(NaN), '')
assert.equal(sanitizeCsvNumber(Infinity), '')
assert.equal(sanitizeCsvNumber(null), '')
assert.equal(sanitizeCsvNumber(12.3456, 2), '12.35')

const csvRow = serializeTelemetryCsvRow({
  ms: 1000,
  atMs: 1766148171000,
  monoNs: 98412000000,
  lonG: -0.042,
  latG: NaN,
  vertG: 0.008,
  horizG: 0.045,
  speedMs: 13.89,
  lat: 44.426767,
  lon: 26.102538,
  altM: 85.2,
  headDeg: 182.4,
  accM: 4.5,
  speedSrc: 'gps',
})
assert.ok(!csvRow.includes('NaN'), 'NaN must never be written to CSV')
const parsed = parseTelemetryCsvRow(csvRow)
assert.ok(parsed)
assert.equal(parsed.ms, 1000)
assert.equal(parsed.latG, null)
assert.equal(parsed.speedSrc, 'gps')

const obdRow = serializeObdCsvRow({
  ms: 1050,
  monoNs: 98462000000,
  pid: '010C',
  rawHex: '410C1AF8',
  value: 1726,
  unit: 'rpm',
  quality: 'ok',
  rttMs: 42,
})
assert.equal(obdRow, '1,1050,98462000000,010C,410C1AF8,1726.000,rpm,ok,42')

// 2. TSR temporal fusion: voting, hysteresis, distance expiry, map priority
let tsr = createTsrFusionState()
let res = fuseTsrDetection(tsr, {
  raw: { limitKmh: 50, detScore: 0.42, clsScore: 0.8, atMs: 1000 },
  nowMs: 1000,
})
tsr = res.state
assert.equal(res.active.limitKmh, null, '1st medium-confidence vote should not confirm immediately')
assert.equal(res.active.signDetectedRaw?.limitKmh, 50)

res = fuseTsrDetection(tsr, {
  raw: { limitKmh: 50, detScore: 0.45, clsScore: 0.82, atMs: 2000 },
  nowMs: 2000,
})
tsr = res.state
assert.equal(res.active.limitKmh, 50, '2nd vote within 3s confirms sign')
assert.equal(res.active.source, 'sign_confirmed')

// Explicit map limit overrides sign
res = fuseTsrDetection(tsr, { nowMs: 2500, mapExplicitLimitKmh: 70 })
assert.equal(res.active.limitKmh, 70)
assert.equal(res.active.source, 'map_explicit')

// Distance expiry clears confirmed sign
res = fuseTsrDetection(tsr, { nowMs: 5000, deltaDistanceM: 1200, maxSignDistanceM: 1000 })
assert.equal(res.active.limitKmh, null)
assert.equal(res.active.source, 'none')

// 3. Static Netlify #hash URL generator
const url = buildLiveHashUrl('https://dashcam-live.netlify.app/live.html', {
  ts: 1766148171000,
  lat: 44.426767,
  lon: 26.102538,
  speedKmh: 52,
  event: 'parking',
})
assert.ok(url && url.startsWith('https://dashcam-live.netlify.app/live.html#p='))
const b64 = url.split('#p=')[1]
const decoded = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'))
assert.equal(decoded.v, 1)
assert.equal(decoded.spd, 52)
assert.equal(decoded.e, 'parking')
assert.equal(buildLiveHashUrl('http://insecure.local/live.html', { ts: 1 }), null)

console.log('ok  schema, tsrFusion, liveHash')
