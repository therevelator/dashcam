/** Calcule pentru hartă. Fără importuri la rulare: se verifică în Node. */

export interface LatLon {
  lat: number
  lon: number
}
/** vest, sud, est, nord */
export type Box = [number, number, number, number]

const EARTH_M = 40_075_016.686
/** mărimea unei plăci vectoriale la zoom întreg, în puncte */
const TILE = 512
const rad = (d: number) => (d * Math.PI) / 180

/** Zoomul la care `meters` pe teren ocupă `points` pe ecran. */
export const zoomFor = (lat: number, meters: number, points: number) => Math.log2((EARTH_M * Math.cos(rad(lat)) * points) / (TILE * meters))

const tileX = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z)
const tileY = (lat: number, z: number) => Math.floor(((1 - Math.asinh(Math.tan(rad(lat))) / Math.PI) / 2) * 2 ** z)

/** Câte plăci acoperă zona, pe toate treptele de zoom. */
export function tileCount([w, s, e, n]: Box, from: number, to: number): number {
  let sum = 0
  for (let z = from; z <= to; z++) sum += (tileX(e, z) - tileX(w, z) + 1) * (tileY(s, z) - tileY(n, z) + 1)
  return sum
}

export const inBox = (p: LatLon, [w, s, e, n]: Box) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n

export function boxOf(pts: readonly LatLon[]): Box | null {
  if (!pts.length) return null
  const b: Box = [180, 90, -180, -90]
  for (const p of pts) {
    b[0] = Math.min(b[0], p.lon)
    b[1] = Math.min(b[1], p.lat)
    b[2] = Math.max(b[2], p.lon)
    b[3] = Math.max(b[3], p.lat)
  }
  return b
}

/** Conturul României, grosier și cu câțiva km în plus: spune doar dacă fișierul României are hartă aici. */
const ROMANIA: [number, number][] = [
  [20.15, 46.2], [20.7, 45.68], [21.4, 44.72], [22.3, 44.38], [22.55, 43.98], [22.85, 43.78], [23.7, 43.72], [25.3, 43.55], [26.2, 43.92], [27.1, 44.05],
  [28.0, 43.77], [28.75, 43.65], [30.0, 44.6], [29.85, 45.45], [28.75, 45.4], [28.25, 45.4], [28.35, 46.3], [28.2, 47.0], [27.35, 47.75], [26.75, 48.35],
  [25.1, 48.05], [24.6, 47.85], [23.2, 48.2], [22.8, 48.1], [21.95, 47.75], [21.4, 46.8], [21.1, 46.4],
]
export function inRomania(p: LatLon): boolean {
  let inside = false
  for (let i = 0, j = ROMANIA.length - 1; i < ROMANIA.length; j = i++) {
    const [xi, yi] = ROMANIA[i]
    const [xj, yj] = ROMANIA[j]
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
