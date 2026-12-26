// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// node --experimental-strip-types tools/parking/check_parking.mts
import assert from 'node:assert/strict'
import { LeaveWatch, StillClock } from '../../src/lib/parkingAutoCore.ts'

const run = (speeds: (number | null)[]) => {
  const c = new StillClock()
  let r: number | null = null
  speeds.forEach((v, i) => (r = c.feed(v, i * 1000)))
  return r
}
const rep = (v: number | null, n: number) => Array<number | null>(n).fill(v)

assert.equal(run(rep(0, 300)), 0, 'pe loc de la început')
assert.equal(run([...rep(50, 10), ...rep(0, 300)]), 10_000, 'de când s-a oprit')
assert.equal(run([...rep(0, 100), 4, ...rep(0, 100)]), 0, 'o tresărire GPS nu e mers')
assert.equal(run([...rep(0, 100), ...rep(4, 5), ...rep(0, 100)]), 105_000, 'târât în coloană = mers')
assert.equal(run([...rep(0, 100), 20, ...rep(0, 100)]), 101_000, 'mers sigur')
assert.equal(run([...rep(50, 10), ...rep(null, 400)]), null, 'tunel: nu intră în Parcare')
assert.equal(run([...rep(50, 10), ...rep(0, 5), ...rep(null, 400)]), 10_000, 'oprită, apoi fără semnal')
assert.equal(run(rep(null, 400)), null, 'niciodată semnal')

const leave = (xs: [number | null, number][]) => {
  const w = new LeaveWatch()
  return xs.findIndex(([v, acc], i) => w.feed(v, acc, i * 1000))
}
assert.equal(leave([[0, 5], ...Array(10).fill([12, 5])]), 4, 'pleacă după 3 s')
assert.equal(leave([[40, 5], [40, 5], [40, 5], [30, 5], [20, 5], ...Array(20).fill([0, 5])]), -1, 'Parcare apăsat când oprești, cu GPS-ul în urmă')
assert.equal(leave(Array(20).fill([40, 5])), 10, 'Parcare apăsat din mers: revine după 10 s')
assert.equal(leave([[null, 5], ...Array(10).fill([12, 5])]), 4, 'fără semnal la început, apoi pleacă')
assert.equal(leave(Array(60).fill([6, 5])), -1, 'plimbat prin curte')
assert.equal(leave(Array(60).fill([25, 80])), -1, 'GPS imprecis')
assert.equal(leave([[12, 5], [12, 5], [0, 5], [12, 5], [12, 5], [0, 5]]), -1, 'salturi scurte')
console.log('OK parcare automată')
