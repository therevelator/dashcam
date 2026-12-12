// @ts-nocheck (rulat doar cu Node în CI, nu face parte din aplicație)
// Verifică harta construită: câteva puncte cunoscute + cât durează potrivirea în celula cea mai plină.
// node --experimental-strip-types tools/speed-map/check_speed_map.mts out/ro-speed.bin
import { readFileSync } from 'node:fs'
import * as M from '../../src/lib/speedMapCore.ts'

const b = new Uint8Array(readFileSync(process.argv[2]))
const h = M.parseHeader(b)
M.parseIndex(h, b.subarray(M.headerSize(), M.headerSize() + M.indexSize(h.cells)))
console.log(`celule ${h.cells}, drumuri ${h.ways}, date ${h.built}`)

const cellAt = (i: number) => {
  const o = h.index[i * 4 + 2]
  return M.parseCell(h.index[i * 4], h.index[i * 4 + 1], b.subarray(o, o + h.index[i * 4 + 3]))
}
const lookup = (lat: number, lon: number, hd: number | null, maxDist = 30) => {
  const cells = M.cellsAround(lat, lon, h.cellDeg, maxDist + 10)
    .map(([y, x]) => M.findCell(h, y, x))
    .filter((i) => i >= 0)
    .map(cellAt)
  return M.matchRoad(cells, h.cellDeg, lat, lon, hd, maxDist)
}

// celula cea mai mare: timpul de citire + 100 de potriviri (pe telefon e de câteva ori mai lent)
let big = 0
for (let i = 1; i < h.cells; i++) if (h.index[i * 4 + 3] > h.index[big * 4 + 3]) big = i
let t = performance.now()
const c = cellAt(big)
const parseMs = performance.now() - t
const lat0 = c.cy * h.cellDeg + h.cellDeg / 2
const lon0 = c.cx * h.cellDeg + h.cellDeg / 2
t = performance.now()
let found = 0
for (let k = 0; k < 100; k++) if (M.matchRoad([c], h.cellDeg, lat0 + k * 1e-4 - 0.005, lon0, 90, 40)) found++
console.log(
  `celula maximă ${(h.index[big * 4 + 3] / 1024).toFixed(0)} KB, ${c.count} bucăți: citire ${parseMs.toFixed(1)} ms, ` +
    `potrivire ${((performance.now() - t) / 100).toFixed(2)} ms (${found}/100 găsite)`,
)

// puncte de control: doar se afișează (coordonatele sunt aproximative); eșuează doar dacă nu e nimic
const points: [string, number, number][] = [
  ['București, Bd. Magheru', 44.4425, 26.0977],
  ['București, Piața Unirii', 44.4268, 26.1025],
  ['A1 lângă Bolintin', 44.4361, 25.7969],
  ['A2 lângă Fundulea', 44.4489, 26.5226],
  ['Cluj, centru', 46.7700, 23.5899],
  ['DN1 Băneasa–Otopeni', 44.5300, 26.0790],
]
let hits = 0
for (const [name, lat, lon] of points) {
  const r = lookup(lat, lon, null, 60)
  if (r) hits++
  console.log(
    `${name}: ${r ? `${M.ROAD_CLASS_RO[r.cls]} ${r.limit} km/h ${r.explicit ? 'din hartă' : 'estimat'}${r.urban ? ', localitate' : ''}, ${r.dist.toFixed(0)} m` : '—'}`,
  )
}
if (hits < 3) {
  console.error('Prea puține drumuri găsite: harta pare greșită')
  process.exit(1)
}
