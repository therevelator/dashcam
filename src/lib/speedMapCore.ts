import { N_, t as tr } from '../i18n'
/**
 * Citirea și potrivirea pe hartă a fișierului cu limite de viteză (tools/speed-map/build_speed_map.py).
 * Fără nimic din React Native, ca să se poată testa și în Node.
 */

export const ROAD_CLASSES = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'motorway_link',
  'trunk_link',
  'primary_link',
  'secondary_link',
  'tertiary_link',
  'road',
  'service',
] as const

/** denumirile pe românește, pentru Setări / diagnostic */
export const ROAD_CLASS_RO: Record<string, string> = {
  motorway: N_('autostradă'),
  trunk: N_('drum expres'),
  primary: N_('drum național'),
  secondary: N_('drum județean'),
  tertiary: N_('drum local'),
  unclassified: N_('drum comunal'),
  residential: N_('stradă'),
  living_street: N_('zonă rezidențială'),
  motorway_link: N_('bretea autostradă'),
  trunk_link: N_('bretea'),
  primary_link: N_('bretea'),
  secondary_link: N_('bretea'),
  tertiary_link: N_('bretea'),
  road: N_('drum'),
  service: N_('drum de serviciu'),
}

const HEADER = 32
const SCALE = 100_000
const M_PER_UNIT = 1.1132 // 1e-5° de latitudine, în metri

export const FLAG_ONEWAY = 1
export const FLAG_EXPLICIT = 2
export const FLAG_URBAN = 4
export const FLAG_EUROPEAN = 8

export interface MapHeader {
  version: number
  cellDeg: number
  cells: number
  built: number
  ways: number
  /** index: cy, cx, offset, lungime (câte 4 valori pe celulă) */
  index: Int32Array
}

export function parseHeader(bytes: Uint8Array): MapHeader {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  if (magic !== 'DCSL') throw new Error(tr('Fișierul hărții nu e valid'))
  const version = dv.getUint16(4, true)
  if (version !== 1) throw new Error(tr('Versiune de hartă necunoscută ({version})', { version }))
  const cellDeg = dv.getUint16(6, true) / 1000
  const cells = dv.getUint32(8, true)
  return { version, cellDeg, cells, built: dv.getUint32(12, true), ways: dv.getUint32(16, true), index: new Int32Array(0) }
}

export const headerSize = () => HEADER
export const indexSize = (cells: number) => cells * 12

export function parseIndex(h: MapHeader, bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const idx = new Int32Array(h.cells * 4)
  for (let i = 0; i < h.cells; i++) {
    const o = i * 12
    idx[i * 4] = dv.getInt16(o, true)
    idx[i * 4 + 1] = dv.getInt16(o + 2, true)
    idx[i * 4 + 2] = dv.getUint32(o + 4, true)
    idx[i * 4 + 3] = dv.getUint32(o + 8, true)
  }
  h.index = idx
}

/** poziția celulei în index (căutare binară) sau -1 */
export function findCell(h: MapHeader, cy: number, cx: number): number {
  let lo = 0
  let hi = h.cells - 1
  const idx = h.index
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const y = idx[mid * 4]
    const x = idx[mid * 4 + 1]
    if (y === cy && x === cx) return mid
    if (y < cy || (y === cy && x < cx)) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

/** o celulă citită: bucățile de drum cu cutia fiecăreia, ca să nu parcurgem tot la fiecare fix */
export interface Cell {
  cy: number
  cx: number
  dv: DataView
  /** pe bucată: offset-ul antetului bucății */
  off: Int32Array
  /** pe bucată: minY, minX, maxY, maxX (1e-5° față de colț) */
  box: Int32Array
  count: number
}

export function parseCell(cy: number, cx: number, bytes: Uint8Array): Cell {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = dv.getUint32(0, true)
  const off = new Int32Array(count)
  const box = new Int32Array(count * 4)
  let p = 4
  for (let i = 0; i < count; i++) {
    off[i] = p
    const n = dv.getUint16(p + 8, true)
    let minY = 1e9
    let minX = 1e9
    let maxY = -1e9
    let maxX = -1e9
    let q = p + 10
    for (let k = 0; k < n; k++, q += 4) {
      const y = dv.getInt16(q, true)
      const x = dv.getInt16(q + 2, true)
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
    }
    box[i * 4] = minY
    box[i * 4 + 1] = minX
    box[i * 4 + 2] = maxY
    box[i * 4 + 3] = maxX
    p = q
  }
  return { cy, cx, dv, off, box, count }
}

export interface RoadHit {
  wayId: number
  cls: string
  /** limita pe sensul de mers, km/h (0 = necunoscută) */
  limit: number
  /** limita e pusă în hartă (altfel e cea legală, dedusă din tipul drumului) */
  explicit: boolean
  urban: boolean
  oneway: boolean
  /** distanța de la poziție la drum, m */
  dist: number
  /** scorul folosit la alegere (distanță + penalizarea de direcție), m */
  score: number
}

const angleDiff = (a: number, b: number) => {
  const d = Math.abs(((a - b) % 360) + 360) % 360
  return d > 180 ? 360 - d : d
}

/**
 * Cel mai potrivit drum din celulele date pentru poziție + direcție.
 * `heading` null (pe loc / necunoscută): doar distanța, iar limita e maximul celor două sensuri.
 * `skipService`: mergem prea repede pentru o curte / parcare, deci drumurile de serviciu nu se iau.
 * `preferWay`: drumul de la fixul trecut primește un mic avantaj (nu sărim pe o paralelă).
 */
export function matchRoad(
  cells: Cell[],
  cellDeg: number,
  lat: number,
  lon: number,
  heading: number | null,
  maxDist: number,
  preferWay = 0,
  skipService = false,
): RoadHit | null {
  const k = Math.cos((lat * Math.PI) / 180)
  const radU = maxDist / M_PER_UNIT
  let best: RoadHit | null = null
  for (const c of cells) {
    const qy = (lat - c.cy * cellDeg) * SCALE
    const qx = (lon - c.cx * cellDeg) * SCALE
    const { dv, off, box } = c
    for (let i = 0; i < c.count; i++) {
      const b = i * 4
      if (qy < box[b] - radU || qy > box[b + 2] + radU) continue
      if (qx < box[b + 1] - radU / k || qx > box[b + 3] + radU / k) continue
      const p = off[i]
      const n = dv.getUint16(p + 8, true)
      if (skipService && ROAD_CLASSES[dv.getUint8(p + 6)] === 'service') continue
      const flags = dv.getUint8(p + 7)
      const oneway = (flags & FLAG_ONEWAY) !== 0
      let q = p + 10
      let py = dv.getInt16(q, true)
      let px = dv.getInt16(q + 2, true) * k
      q += 4
      for (let s = 1; s < n; s++, q += 4) {
        const ny = dv.getInt16(q, true)
        const nx = dv.getInt16(q + 2, true) * k
        const dy = ny - py
        const dx = nx - px
        const L2 = dx * dx + dy * dy
        let t = L2 > 0 ? ((qx * k - px) * dx + (qy - py) * dy) / L2 : 0
        if (t < 0) t = 0
        else if (t > 1) t = 1
        const ey = py + t * dy - qy
        const ex = px + t * dx - qx * k
        const dist = Math.sqrt(ex * ex + ey * ey) * M_PER_UNIT
        if (dist <= maxDist) {
          // direcția segmentului (în sensul punctelor = „înainte”)
          const bearing = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
          let forward = true
          let penalty = 0
          if (heading != null) {
            const d = angleDiff(heading, bearing)
            forward = d <= 90
            const off90 = forward ? d : 180 - d
            if (oneway && !forward) penalty = 1e6 // contrasens pe sens unic: nu e drumul nostru
            else penalty = off90 > 50 ? 60 + off90 * 0.5 : off90 * 0.35
          }
          const wayId = dv.getUint32(p, true)
          const score = dist + penalty - (wayId === preferWay ? 6 : 0)
          if (!best || score < best.score) {
            const fwd = dv.getUint8(p + 4)
            const bwd = dv.getUint8(p + 5)
            const limit = heading == null ? Math.max(fwd, bwd) : forward ? fwd : bwd || (oneway ? 0 : fwd)
            best = {
              wayId,
              cls: ROAD_CLASSES[dv.getUint8(p + 6)] ?? 'road',
              limit,
              explicit: (flags & FLAG_EXPLICIT) !== 0,
              urban: (flags & FLAG_URBAN) !== 0,
              oneway,
              dist,
              score,
            }
          }
        }
        py = ny
        px = nx
      }
    }
  }
  return best && best.score < 1e5 ? best : null
}

/** celulele de citit pentru o poziție: a ei și vecinele, dacă suntem aproape de margine */
export function cellsAround(lat: number, lon: number, cellDeg: number, marginM: number): [number, number][] {
  const cy = Math.floor(lat / cellDeg)
  const cx = Math.floor(lon / cellDeg)
  const my = marginM / 111_320
  const mx = marginM / (111_320 * Math.cos((lat * Math.PI) / 180))
  const ys = new Set([cy, Math.floor((lat - my) / cellDeg), Math.floor((lat + my) / cellDeg)])
  const xs = new Set([cx, Math.floor((lon - mx) / cellDeg), Math.floor((lon + mx) / cellDeg)])
  const out: [number, number][] = []
  for (const y of ys) for (const x of xs) out.push([y, x])
  return out
}
