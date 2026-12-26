import { angDiff, type LatLon } from '../offroadCore'
import { TILE_Z, tileM, tilePos, type TileRoad } from './roadMatch'

/**
 * Traseul desenat pe drumul din hartă, nu lângă el: GPS-ul telefonului greșește câțiva metri, iar harta desenează
 * mijlocul drumului, nu banda ta. Schimbă doar desenul; traseul salvat, distanțele și GPX-ul rămân cele măsurate.
 * Fără dependențe de React Native: se verifică în Node (tools/offroad/check_offroad.mts).
 */

/** mai departe de atât de un drum nu ești pe el: linia rămâne unde a măsurat GPS-ul, m */
const NEAR_M = 12
/** o potecă trage linia doar de foarte aproape: de obicei merge pe lângă drum */
const PATH_M = 5
/** drumul merge cam încotro mergi tu, grade */
const ALONG = 50
/** direcția se ia din ultimii atâția metri; pe mai puțin ar fi tremurul GPS-ului */
const BACK_M = 15
/** drumul pe care erai are întâietate, m: altfel linia ar sări pe unul alăturat */
const STAY_M = 4
/** capetele a două drumuri care se ating, m */
const JOIN_M = 1.5

export interface Snapped extends LatLon {
  /** colțurile drumului dintre punctul de dinainte și ăsta */
  via: LatLon[]
}
type P = { x: number; y: number }
interface Hit {
  line: P[]
  /** placa */
  tx: number
  ty: number
  /** a câta bucată din linie și locul de pe ea */
  i: number
  at: P
}

/** unghiul dintre un drum și direcția de mers, 0–90, oricare ar fi sensul drumului */
const across = (road: number, course: number) => {
  const off = Math.abs(angDiff(road, course))
  return Math.min(off, 180 - off)
}

const toGeo = (h: { tx: number; ty: number }, p: P): LatLon => {
  const n = 2 ** TILE_Z
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (h.ty + p.y)) / n))) * 180) / Math.PI, lon: ((h.tx + p.x) / n) * 360 - 180 }
}

/** cel mai apropiat loc de pe o linie */
function nearest(line: P[], p: P, ok?: (a: P, b: P) => number | null): { i: number; at: P; d: number; cost: number } | null {
  let best: { i: number; at: P; d: number; cost: number } | null = null
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const q = dx * dx + dy * dy
    if (!q) continue
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / q))
    const at = { x: a.x + k * dx, y: a.y + k * dy }
    const d = Math.hypot(at.x - p.x, at.y - p.y)
    if (best && d >= best.cost) continue
    const extra = ok ? ok(a, b) : 0
    if (extra == null) continue
    if (!best || d + extra < best.cost) best = { i, at, d, cost: d + extra }
  }
  return best
}

interface Near {
  line: P[]
  path: boolean
  /** marginile liniei, ca punctul să nu fie măsurat față de tot ce e în placă */
  box: [number, number, number, number]
}
const flat = new WeakMap<readonly TileRoad[], Near[]>()
function linesOf(roads: readonly TileRoad[]): Near[] {
  let out = flat.get(roads)
  if (!out) {
    out = roads.flatMap((r) =>
      r.lines.map((line): Near => {
        const box: Near['box'] = [Infinity, Infinity, -Infinity, -Infinity]
        for (const { x, y } of line) {
          if (x < box[0]) box[0] = x
          if (y < box[1]) box[1] = y
          if (x > box[2]) box[2] = x
          if (y > box[3]) box[3] = y
        }
        return { line, path: r.kind === 'path', box }
      }),
    )
    flat.set(roads, out)
  }
  return out
}

/** drumurile unei plăci; undefined = se citește acum */
export type ReadTile = (x: number, y: number) => readonly TileRoad[] | undefined

export class RoadSnap {
  private back: { p: P; m: number }[] = []
  private last: Hit | null = null
  private raw: P | null = null
  /** direcția ultimei bucăți, dacă e destul de lungă */
  private turn: number | null = null
  private roads: ReadTile
  constructor(roads: ReadTile) {
    this.roads = roads
  }

  /**
   * Următorul punct al drumului. undefined = placa hărții încă se citește, întreabă din nou cu același punct.
   * `heading` ajută doar până se știe direcția din mers; fără nicio direcție punctul rămâne cel măsurat.
   */
  next(pos: LatLon, heading: number | null = null): Snapped | undefined {
    const g = tilePos(pos.lat, pos.lon)
    const [tx, ty] = [Math.floor(g.x), Math.floor(g.y)]
    const roads = this.roads(tx, ty)
    if (!roads) return undefined
    const m = tileM(pos.lat)
    const p = { x: g.x - tx, y: g.y - ty }

    // direcția de mers
    const step = this.raw ? Math.hypot(g.x - this.raw.x, g.y - this.raw.y) * m : 0
    if (step > 200) this.reset()
    if (!this.raw || step > 1) {
      this.turn = this.raw && step > 6 ? (Math.atan2(g.x - this.raw.x, this.raw.y - g.y) * 180) / Math.PI : null
      this.back.push({ p: g, m: step })
      this.raw = g
      let sum = this.back.reduce((s, b, i) => s + (i ? b.m : 0), 0)
      while (this.back.length > 2 && sum - this.back[1].m >= BACK_M) {
        sum -= this.back[1].m
        this.back.shift()
      }
    }
    const from = this.back[0].p
    const run = Math.hypot(g.x - from.x, g.y - from.y) * m
    const course = run > 4 ? (Math.atan2(g.x - from.x, from.y - g.y) * 180) / Math.PI : heading

    // imediat după un colț, drumul nou se vede doar în ultima bucată
    const turned = this.turn

    let best: { hit: Hit; cost: number } | null = null
    const was = this.last
    if (course != null)
      for (const { line, path, box } of linesOf(roads)) {
        const limit = (path ? PATH_M : NEAR_M) / m
        if (p.x < box[0] - limit || p.y < box[1] - limit || p.x > box[2] + limit || p.y > box[3] + limit) continue
        const n = nearest(line, p, (a, b) => {
          const dir = (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI
          const o = Math.min(across(dir, course), turned == null ? 90 : across(dir, turned))
          return o > ALONG ? null : o / 10 / m
        })
        if (!n || n.d > limit) continue
        const cost = n.cost * m + (path ? 3 : 0) - (was && was.line === line ? STAY_M : 0)
        if (!best || cost < best.cost) best = { hit: { line, tx, ty, i: n.i, at: n.at }, cost }
      }
    this.last = best?.hit ?? null
    if (!best) return { lat: pos.lat, lon: pos.lon, via: [] }
    return { ...toGeo(best.hit, best.hit.at), via: was ? this.between(was, best.hit, m) : [] }
  }

  reset() {
    this.back = []
    this.last = null
    this.raw = null
    this.turn = null
  }

  /** Colțurile drumului între două locuri, ca linia să urmeze curba, nu să o taie. Goală dacă nu e limpede pe unde. */
  private between(a: Hit, b: Hit, m: number): LatLon[] {
    if (a.tx !== b.tx || a.ty !== b.ty) return []
    const straight = Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y)
    const walk = (h: Hit, to: { i: number }): P[] => (to.i > h.i ? h.line.slice(h.i + 1, to.i + 1) : h.line.slice(to.i + 1, h.i + 1).reverse())
    let mid: P[] | null = null
    if (a.line === b.line) mid = walk(a, b)
    else {
      // două drumuri legate printr-un capăt
      for (const [x, y] of [[a, b], [b, a]] as const)
        for (const e of [0, x.line.length - 1]) {
          if (mid) break
          const n = nearest(y.line, x.line[e])
          if (!n || n.d * m > JOIN_M) continue
          const all = [...walk(x, { i: e ? x.line.length - 1 : -1 }), ...walk({ ...y, i: n.i }, y)]
          mid = x === a ? all : all.reverse()
        }
    }
    if (!mid) return []
    let len = 0
    let q = a.at
    for (const c of [...mid, b.at]) {
      len += Math.hypot(c.x - q.x, c.y - q.y)
      q = c
    }
    // un ocol mare nu e drumul mers
    return len <= straight * 1.6 + 6 / m ? mid.map((c) => toGeo(a, c)) : []
  }
}

/** Un șir de puncte pus pe drum bucată cu bucată: are și 20 000 de puncte și crește în timpul mersului. */
export class SnapLine {
  /** pentru fiecare punct gata: colțurile dinaintea lui și locul lui, [lon, lat] */
  readonly at: [number, number][][] = []
  private snap: RoadSnap
  readonly pts: readonly LatLon[]
  constructor(pts: readonly LatLon[], roads: ReadTile) {
    this.pts = pts
    this.snap = new RoadSnap(roads)
  }
  /** cel mult `max` puncte. false = se oprește la o placă necitită sau mai sunt puncte. */
  run(max: number): boolean {
    for (const to = this.at.length + max; this.at.length < this.pts.length && this.at.length < to; ) {
      const s = this.snap.next(this.pts[this.at.length])
      if (!s) return false
      this.at.push([...s.via, s].map((p) => [p.lon, p.lat]))
    }
    return this.at.length >= this.pts.length
  }
}
