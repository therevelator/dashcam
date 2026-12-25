import { File, FileMode } from 'expo-file-system'
import { PMTiles, type RangeResponse, type Source } from 'pmtiles'
import type { RoadInfo } from '../offroad4x4'
import { savedMapUrl } from './offline'
import { roadsUnder, TILE_Z, tilePos, type TileRoad } from './roadMatch'
import { tileRoads } from './roadTile'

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
let tile: { key: string; roads: TileRoad[] | null } | null = null

function close() {
  try {
    open?.file.close()
  } catch {}
  open = null
}

/**
 * Drumurile de sub mașină din harta României descărcată. null = nu avem hartă sau nu e niciun drum aici;
 * undefined = placa se citește acum, întreabă din nou.
 */
export function roadAt(lat: number, lon: number, heading: number | null): RoadInfo[] | null | undefined {
  const uri = savedMapUrl()?.replace(/^pmtiles:\/\//, '')
  if (!uri) {
    close()
    tile = null
    return null
  }
  const p = tilePos(lat, lon)
  const key = `${uri} ${Math.floor(p.x)} ${Math.floor(p.y)}`
  if (tile?.key !== key) {
    const mine: { key: string; roads: TileRoad[] | null } = { key, roads: null }
    tile = mine
    void (async () => {
      try {
        if (open?.uri !== uri) {
          close()
          const file = new PhoneFile(uri)
          open = { uri, file, tiles: new PMTiles(file) }
        }
        const t = await open!.tiles.getZxy(TILE_Z, Math.floor(p.x), Math.floor(p.y))
        mine.roads = t ? tileRoads(t.data) : []
      } catch (e) {
        console.warn('Drumul din hartă nu a putut fi citit', e)
        mine.roads = []
      }
    })()
  }
  if (!tile?.roads) return undefined
  const r = roadsUnder(tile.roads, lat, lon, heading)
  return r.length ? r : null
}
