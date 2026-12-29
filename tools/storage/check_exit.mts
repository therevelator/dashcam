// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-strip-types tools/storage/check_exit.mts
import assert from 'node:assert/strict'
import { exitCause } from '../../src/lib/exitCause.ts'

const at = new Date(2026, 11, 28, 14, 0, 0).getTime()
const min = (m: number) => at + m * 60_000
const line = (m: number, why: string) => {
  const d = new Date(min(m))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${why} status=0 importance=100 pss=300MB x`
}
assert.equal(exitCause([line(0.3, 'LOW_MEMORY')], at, null), 'memory')
assert.equal(exitCause([line(0.3, 'CRASH_NATIVE')], at, null), 'crash')
assert.equal(exitCause([line(0.3, 'ANR')], at, null), 'crash')
assert.equal(exitCause([line(0.3, 'SIGNALED')], at, null), 'killed')
assert.equal(exitCause([line(0.3, 'reason 13')], at, null), 'killed')
assert.equal(exitCause([line(0.3, 'USER_REQUESTED')], at, null), 'user')
assert.equal(exitCause([line(0.3, 'reason 8')], at, null), 'permission')
assert.equal(exitCause([line(0.3, 'reason 16')], at, null), 'update')
assert.equal(exitCause([line(-60, 'CRASH')], at, null), 'unknown', 'o închidere mai veche nu e motivul')
assert.equal(exitCause([line(50, 'CRASH'), line(0.3, 'LOW_MEMORY')], at, null), 'memory', 'contează prima de după ultimul semn')
assert.equal(exitCause([], at, min(20)), 'reboot', 'telefonul a repornit între timp')
assert.equal(exitCause([line(30, 'CRASH')], at, min(20)), 'reboot', 'eroarea de după repornire e alta')
assert.equal(exitCause([line(0.3, 'CRASH')], at, min(20)), 'crash', 'întâi a crăpat, apoi a repornit telefonul')
assert.equal(exitCause([], at, min(-500)), 'unknown', 'fără dovezi nu ghicim')
assert.equal(exitCause(['gunoi', line(0.3, 'reason 99')], at, null), 'unknown')
console.log('motivele închiderii: OK')
