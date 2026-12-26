import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import type { TileRoad } from './roadMatch'

/** în OpenMapTiles același strat ține și șine, feriboturi, telecabine */
const NOT_ROAD = /rail|transit|ferry|aerialway|pier|construction/

/** Drumurile dintr-o placă: din romania.pmtiles (tools/offroad-map/schema.yml) sau din harta de pe internet (OpenMapTiles). */
export function tileRoads(data: ArrayBuffer): TileRoad[] {
  const { road, transportation } = new VectorTile(new PbfReader(new Uint8Array(data))).layers
  const layer = road ?? transportation
  const out: TileRoad[] = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer.feature(i)
    if (f.type !== 2) continue
    const p = f.properties
    const kind = String(p.kind ?? p.class ?? '')
    if (NOT_ROAD.test(kind)) continue
    out.push({
      kind,
      grade: typeof p.grade === 'number' ? p.grade : null,
      unpaved: p.unpaved === 1 || p.surface === 'unpaved',
      lines: f.loadGeometry().map((l) => l.map((q) => ({ x: q.x / f.extent, y: q.y / f.extent }))),
    })
  }
  return out
}
