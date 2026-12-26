// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Desenele mașinilor de pe înclinometre: încap în cadran, stau pe pământ, fără numere stricate.
// node --experimental-strip-types tools/offroad/check_car.mts
import assert from 'node:assert/strict'
import { CAR_COLORS, CARS, carById, carName, MAKES, rearView, shade, sideView } from '../../src/lib/offroadCar.ts'

assert.equal(new Set(CARS.map((c) => c.id)).size, CARS.length, 'id dublu')
for (const c of CARS)
  for (const [view, bits] of [['spate', rearView(c)], ['lateral', sideView(c)]] as const) {
    const at = `${c.id}, ${view}`
    // colțurile contururilor și roțile; literele mici sunt mișcări relative
    const pts = bits.flatMap((b) => [...b.d.replace(/[alhv][^A-Z]*/g, ' ').matchAll(/[MLQ ](-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]))
    assert(bits.every((b) => !/NaN|Infinity|undefined/.test(b.d)), `${at}: număr stricat`)
    const ys = pts.map((p) => p[1])
    assert(Math.max(...ys) <= 115.6, `${at}: intră în pământ ${Math.max(...ys)}`)
    // cadranul are raza 80 în jurul lui (100, 78); mașina se rotește în jurul aceluiași punct
    const far = Math.max(...pts.map(([x, y]) => Math.hypot(x - 100, y - 78)))
    assert(far <= 79, `${at}: iese din cadran, ${far.toFixed(1)}`)
    assert(Math.min(...ys) < 80, `${at}: prea mică`)
  }
assert.equal(carById('nu-exista'), null)
// numele: din listă, scris de mână, forma generală tradusă
const tr = (x: string) => `<${x}>`
assert.equal(carName({ id: 'dacia-logan-2013' }, tr), 'Dacia Logan (2013+)')
assert.equal(carName({ id: 'any-sedan', name: 'Rover 75' }, tr), 'Rover 75')
assert.equal(carName({ id: 'any-sedan' }, tr), '<Sedan>')
assert.equal(carName({ id: null, name: 'x' }, tr), null)
for (const id of ['jeep-wrangler-4', 'dacia-duster-1', 'lr-defender-90', 'vw-tiguan']) assert(carById(id), `${id}: ales deja pe telefoane`)
assert.equal(new Set(CARS.map((c) => `${c.make} ${c.name}`)).size, CARS.length, 'nume dublu')
assert.deepEqual(MAKES, [...MAKES].sort((a, b) => a.localeCompare(b, 'ro')), 'mărcile în ordine')
assert.equal(shade('#000000', 1), '#ffffff')
assert(CAR_COLORS.length > 5)
console.log(`OK: ${CARS.length} mașini`)
