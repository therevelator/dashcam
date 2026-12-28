// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-strip-types tools/storage/check_role.mts
import assert from 'node:assert/strict'
import { applyRole, currentValues, roleDiff, roleValues, undoRole } from '../../src/lib/role.ts'

const GB = 1024 ** 3
const loop = (role, gb) => roleValues(role, { freeBytes: gb * GB, android: true }).loopGb
assert.deepEqual([loop('main', 10), loop('main', 70), loop('main', 500)], [8, 16, 32], 'telefonul de zi cu zi: un sfert din loc, cel mult 32 GB')
assert.deepEqual([loop('spare', 10), loop('spare', 70), loop('spare', 500)], [8, 32, 128], 'cel din mașină: jumătate din loc')
assert.equal(roleValues('spare', { freeBytes: GB, android: false }).autoOpen, false, 'iPhone-ul nu poate deschide singur aplicația')

const mode = (id, isParking) => ({ id, isParking, videoResolution: 'max', segmentSec: 300, recordAudio: true })
const mine = { modes: [mode('zi', false), mode('noapte', false), mode('parcare', true)], loopGb4k: 64, loopGb1080: 64, minBatteryPct: 5, copyToGallery: true, keepScreenOn: true, uiTheme: 'neon' }
const v = roleValues('spare', { freeBytes: 100 * GB, android: true })
const s = applyRole(mine, 'spare', v)
assert.deepEqual([s.role, currentValues(s)], ['spare', v])
assert.deepEqual([s.modes[2], s.uiTheme], [mine.modes[2], 'neon'], 'rolul nu atinge Parcarea și nici restul setărilor')
assert.deepEqual(roleDiff(s, v), [])
assert.equal(applyRole(s, 'spare', v).roleBefore.values.loopGb, 64, 'același rol ales din nou nu pierde valorile omului')
const back = undoRole(s)
assert.deepEqual([currentValues(back), back.role, back.roleBefore], [currentValues(mine), undefined, undefined], 'înapoi exact cum era')
console.log('rolul telefonului: OK')
