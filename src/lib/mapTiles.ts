import { File, Paths } from 'expo-file-system'
import Constants from 'expo-constants'

/**
 * Harta de sub traseu în PDF-uri: aceleași plăci OpenStreetMap ca harta din aplicație, puse în pagină
 * ca imagini (PDF-ul nu are voie să depindă de internet când îl deschizi). Fără internet: null, iar
 * raportul desenează doar traseul.
 */

/** OpenStreetMap cere un nume de aplicație la fiecare cerere */
export const MAP_USER_AGENT = `IronGateDrive/${Constants.expoConfig?.version ?? '1.0'}`

const TILE = 256
/** ca pe harta din aplicație: un drum foarte scurt nu se mărește la nesfârșit */
const MAX_ZOOM = 17
/** tot traseul (oricâte plăci) are atât timp; peste, pleacă fără hartă */
const TIMEOUT_MS = 8000

export interface MapFrame {
  /** poziția în desen, px */
  x: (lon: number) => number
  y: (lat: number) => number
  /** plăcile care acoperă desenul */
  tiles: { z: number; x: number; y: number; left: number; top: number; size: number }[]
}

const mercX = (lon: number) => (lon + 180) / 360
const mercY = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2

/** Încadrarea traseului într-un desen de w × h, în proiecția plăcilor (Mercator). */
export function mapFrame(points: readonly { lat: number; lon: number }[], w: number, h: number, pad = 14): MapFrame {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const p of points) {
    x0 = Math.min(x0, mercX(p.lon))
    x1 = Math.max(x1, mercX(p.lon))
    y0 = Math.min(y0, mercY(p.lat))
    y1 = Math.max(y1, mercY(p.lat))
  }
  /** px pentru toată lumea la încadrarea aleasă */
  const world = Math.min((w - 2 * pad) / Math.max(1e-12, x1 - x0), (h - 2 * pad) / Math.max(1e-12, y1 - y0), TILE * 2 ** MAX_ZOOM)
  const left = ((x0 + x1) / 2) * world - w / 2
  const top = ((y0 + y1) / 2) * world - h / 2
  const z = Math.max(0, Math.min(MAX_ZOOM, Math.round(Math.log2(world / TILE))))
  const n = 2 ** z
  const size = world / n
  const tiles: MapFrame['tiles'] = []
  for (let ty = Math.max(0, Math.floor(top / size)); ty < n && ty * size < top + h; ty++)
    for (let tx = Math.max(0, Math.floor(left / size)); tx < n && tx * size < left + w; tx++)
      tiles.push({ z, x: tx, y: ty, left: tx * size - left, top: ty * size - top, size })
  return { x: (lon) => mercX(lon) * world - left, y: (lat) => mercY(lat) * world - top, tiles }
}

/** Plăcile ca data URI, pe cheia „z/x/y”. */
export type MapTiles = Record<string, string>

export async function loadMapTiles(points: readonly { lat: number; lon: number }[], w: number, h: number): Promise<MapTiles | null> {
  if (points.length < 2) return null
  const out: MapTiles = {}
  const stamp = Date.now()
  let late = false
  const one = async (t: MapFrame['tiles'][number]) => {
    const f = new File(Paths.cache, `placa_${stamp}_${t.z}_${t.x}_${t.y}.png`) // i18n-ignore: nume de fișier
    try {
      const got = await File.downloadFileAsync(`https://tile.openstreetmap.org/${t.z}/${t.x}/${t.y}.png`, f, {
        headers: { 'User-Agent': MAP_USER_AGENT },
        idempotent: true,
      })
      if (!late) out[`${t.z}/${t.x}/${t.y}`] = `data:image/png;base64,${await got.base64()}`
    } finally {
      try {
        if (f.exists) f.delete()
      } catch {}
    }
  }
  const all = Promise.allSettled(mapFrame(points, w, h).tiles.map(one))
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([all, new Promise((r) => (timer = setTimeout(r, TIMEOUT_MS)))])
  clearTimeout(timer)
  late = true
  return Object.keys(out).length ? out : null
}
