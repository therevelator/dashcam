import { File, FileMode } from 'expo-file-system'
import { PMTiles, type RangeResponse, type Source } from 'pmtiles'
import type { RoadInfo } from '../offroad4x4'
import { savedMapUrl } from './offline'
import { roadsUnder, TILE_Z, tilePos, type TileRoad } from './roadMatch'
import { tileRoads } from './roadTile'
import { ONLINE_JSON } from './zones'

/** Harta descărcată, citită pe bucăți, fără internet. */
class PhoneFile implements Source {
  private h
  constructor(private uri: string) {
    this.h = new File(uri).open(FileMode.ReadOnly)
  }
  getKey = () => this.uri
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    // locul și citirea la rând, fără pauză între ele: altfel două cereri și-ar muta una alteia locul
    this.h.offset = offset
    return { data: this.h.readBytesSync(length).slice().buffer }
  }
  close() {
    this.h.close()
  }
}

let open: { uri: string; file: PhoneFile; tiles: PMTiles } | null = null
function close() {
  try {
    open?.file.close()
  } catch {}
  open = null
}
async function readOwn(uri: string, x: number, y: number): Promise<ArrayBuffer | undefined> {
  if (open?.uri !== uri) {
    close()
    const file = new PhoneFile(uri)
    open = { uri, file, tiles: new PMTiles(file) }
  }
  return (await open!.tiles.getZxy(TILE_Z, x, y))?.data
}

/** adresa plăcilor de pe internet; se schimbă când serverul își actualizează harta */
let template: Promise<string> | null = null
async function readOnline(x: number, y: number): Promise<ArrayBuffer | undefined> {
  template ??= fetch(ONLINE_JSON)
    .then((r) => r.json())
    .then((j: { tiles: string[] }) => j.tiles[0])
  const url = await template.catch((e) => {
    template = null
    throw e
  })
  const r = await fetch(url.replace('{z}', String(TILE_Z)).replace('{x}', String(x)).replace('{y}', String(y)))
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.arrayBuffer()
}

/** plăcile citite ultima dată; `roads` lipsește cât se citește */
interface Tile {
  roads?: TileRoad[]
  /** nu s-a putut citi; mai încercăm după ora asta */
  retry?: number
  waiting: Set<() => void>
}
const tiles = new Map<string, Tile>()
const KEEP = 48
const RETRY_MS = 60_000

/**
 * Drumurile unei plăci, din fișierul `own` (file://…) sau de pe internet (`own` null). undefined = se citește acum;
 * `then` se cheamă când e gata. Fără internet întoarce o listă goală și mai încearcă peste un minut.
 */
export function roadTile(own: string | null, x: number, y: number, then?: () => void): TileRoad[] | undefined {
  const key = `${own ?? 'net'} ${x} ${y}`
  let t = tiles.get(key)
  if (t && (t.retry == null || Date.now() < t.retry)) {
    // cea mai folosită stă la coadă
    tiles.delete(key)
    tiles.set(key, t)
    if (!t.roads && then) t.waiting.add(then)
    return t.roads
  }
  t = { waiting: new Set(then ? [then] : []) }
  tiles.set(key, t)
  while (tiles.size > KEEP) tiles.delete(tiles.keys().next().value!)
  const mine = t
  ;(own ? readOwn(own, x, y) : readOnline(x, y))
    .then((data) => {
      mine.roads = data ? tileRoads(data) : []
    })
    .catch((e) => {
      if (own) console.warn('Drumul din hartă nu a putut fi citit', e)
      mine.roads = []
      mine.retry = Date.now() + RETRY_MS
    })
    .finally(() => {
      mine.waiting.forEach((f) => f())
      mine.waiting.clear()
    })
  return undefined
}

/** harta descărcată ca fișier, din adresa dată motorului hărții */
export const ownFile = (url: string | null | undefined) => (url?.startsWith('pmtiles://file:') ? url.replace(/^pmtiles:\/\//, '') : null)

/**
 * Drumurile de sub mașină din harta României descărcată. null = nu avem hartă sau nu e niciun drum aici;
 * undefined = placa se citește acum, întreabă din nou.
 */
export function roadAt(lat: number, lon: number, heading: number | null): RoadInfo[] | null | undefined {
  const own = ownFile(savedMapUrl())
  if (!own) {
    close()
    return null
  }
  const p = tilePos(lat, lon)
  const roads = roadTile(own, Math.floor(p.x), Math.floor(p.y))
  if (!roads) return undefined
  const r = roadsUnder(roads, lat, lon, heading)
  return r.length ? r : null
}
