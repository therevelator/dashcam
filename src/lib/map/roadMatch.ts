import type { RoadInfo } from '../offroad4x4'

/**
 * Drumul de sub mașină dintr-o placă a hărții. Fără dependențe de React Native: se poate testa în Node.
 */

export const TILE_Z = 14
/** poziția în plăci, cu zecimale */
export function tilePos(lat: number, lon: number): { x: number; y: number } {
  const n = 2 ** TILE_Z
  const r = (lat * Math.PI) / 180
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n }
}
/** latura unei plăci pe teren, m */
export const tileM = (lat: number) => (40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / 2 ** TILE_Z

export interface TileRoad extends RoadInfo {
  /** liniile drumului, în fracțiuni din placă */
  lines: { x: number; y: number }[][]
}

/** cât poate fi drumul de poziția GPS, m */
const NEAR_M = 20
/** două drumuri la distanțe atât de apropiate nu se pot deosebi */
const SAME_M = 8
/** drumul merge cam încotro merge mașina, grade */
const ALONG = 35

/** Drumurile pe care ar putea fi mașina: de obicei unul, mai multe când GPS-ul nu le poate deosebi. */
export function roadsUnder(roads: readonly TileRoad[], lat: number, lon: number, heading: number | null): RoadInfo[] {
  const p = tilePos(lat, lon)
  const [px, py] = [p.x % 1, p.y % 1]
  const m = tileM(lat)
  const hits: { r: TileRoad; d: number }[] = []
  for (const r of roads) {
    let best = Infinity
    for (const l of r.lines)
      for (let i = 1; i < l.length; i++) {
        const [a, b] = [l[i - 1], l[i]]
        const [dx, dy] = [b.x - a.x, b.y - a.y]
        const q = dx * dx + dy * dy
        if (!q) continue
        const k = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / q))
        const d = Math.hypot(a.x + k * dx - px, a.y + k * dy - py) * m
        if (d >= best || d > NEAR_M) continue
        if (heading != null) {
          const off = Math.abs(((((Math.atan2(dx, -dy) * 180) / Math.PI - heading) % 180) + 180) % 180)
          if (Math.min(off, 180 - off) > ALONG) continue
        }
        best = d
      }
    if (best < Infinity) hits.push({ r, d: best })
  }
  const min = Math.min(...hits.map((h) => h.d))
  return hits.filter((h) => h.d <= min + SAME_M).map(({ r }) => ({ kind: r.kind, grade: r.grade, unpaved: r.unpaved }))
}
