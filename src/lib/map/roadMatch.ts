/**
 * Drumurile dintr-o placă a hărții. Fără dependențe de React Native: se poate testa în Node.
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

export interface TileRoad {
  kind: string
  /** tracktype din OSM: 1 = tare, 5 = moale; null = nu l-a pus nimeni */
  grade: number | null
  unpaved: boolean
  /** liniile drumului, în fracțiuni din placă */
  lines: { x: number; y: number }[][]
}
