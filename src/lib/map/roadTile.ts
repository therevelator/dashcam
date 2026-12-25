import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import type { TileRoad } from './roadMatch'

/** Drumurile dintr-o placă din romania.pmtiles (tools/offroad-map/schema.yml). */
export function tileRoads(data: ArrayBuffer): TileRoad[] {
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.road
  const out: TileRoad[] = []
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer.feature(i)
    if (f.type !== 2) continue
    const p = f.properties
    out.push({
      kind: String(p.kind ?? ''),
      grade: typeof p.grade === 'number' ? p.grade : null,
      unpaved: p.unpaved === 1,
      lines: f.loadGeometry().map((l) => l.map((q) => ({ x: q.x / f.extent, y: q.y / f.extent }))),
    })
  }
  return out
}
