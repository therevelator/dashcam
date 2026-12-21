// @ts-nocheck (Node-only verification script)
import assert from 'node:assert/strict'
import { aliasLimit, fitsMotion, LEFT_ROAD_DEG, TurnTracker, TURNING_DEG } from '../../src/lib/signFilter.ts'

const drive = (headings, kmh = 30) => {
  const t = new TurnTracker()
  headings.forEach((h, i) => t.push(i * 1000, h, kmh))
  return t.turn((headings.length - 1) * 1000)
}

// drum drept, cu trecere peste nord; curbă largă; slalom
assert.ok(drive([358, 359, 1, 2, 0, 359]) < 5)
assert.ok(drive([10, 14, 18, 22, 26, 30]) < TURNING_DEG)
assert.ok(drive([90, 110, 90, 110, 90]) < TURNING_DEG)
// giratoriu și viraj la dreapta
assert.ok(drive([0, 340, 310, 280, 250, 220]) >= TURNING_DEG)
assert.ok(drive([0, 5, 40, 80, 90, 90]) >= LEFT_ROAD_DEG)
// pe loc direcția nu contează
assert.equal(drive([0, 90, 180, 270], 3), 0)
// virajul se uită după câteva secunde
const old = new TurnTracker()
;[0, 45, 90].forEach((h, i) => old.push(i * 1000, h, 30))
assert.equal(old.turn(20_000), 0)

const straight = (speedKmh) => ({ speedKmh, turnDeg: 0 })
const turning = { speedKmh: 25, turnDeg: 80 }
// stop de la benzinărie, văzut de pe drum la 90 km/h; stop adevărat, la 30
assert.equal(fitsMotion(14, 'stop', straight(90)), false)
assert.equal(fitsMotion(14, 'stop', straight(30)), true)
assert.equal(fitsMotion(14, 'stop', straight(null)), true)
assert.equal(fitsMotion(13, 'stop', straight(90)), false)
assert.equal(fitsMotion(13, 'stop', straight(50)), true)
// în giratoriu: fără stop / cedează / ocolire, dar limitele și trecerile rămân
assert.equal(fitsMotion(13, 'stop', turning), false)
assert.equal(fitsMotion(73, 'minor', turning), false)
assert.equal(fitsMotion(1, 'limit', turning), true)
assert.equal(fitsMotion(50, 'other', turning), true)

assert.equal(aliasLimit('complementary--maximum-speed-limit-30'), 30)
assert.equal(aliasLimit('regulatory--maximum-speed-limit-led-100'), 100)
assert.equal(aliasLimit('complementary--maximum-speed-limit-35'), 0)
assert.equal(aliasLimit('regulatory--maximum-speed-limit-30'), 0)
assert.equal(aliasLimit(undefined), 0)

console.log('sign filter: OK')
