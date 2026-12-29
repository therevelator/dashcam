/**
 * Calculele hărții și ale navigației: punctele drumului și urmărirea unei rute. Fără dependențe de React Native:
 * se poate testa în Node (node --experimental-strip-types tools/map/check_guide.mts).
 */

export interface TrailPoint {
  lat: number
  lon: number
  /** m; null = necunoscută */
  alt: number | null
  /** ms epoch */
  t: number
}
export interface LatLon {
  lat: number
  lon: number
}

const R = 6371000
const RAD = Math.PI / 180
export const wrap360 = (d: number) => ((d % 360) + 360) % 360
/** diferența b − a, în (−180, 180] */
export const angDiff = (a: number, b: number) => {
  const d = wrap360(b - a)
  return d > 180 ? d - 360 : d
}

/** Metri spre est / nord față de `o` (exact pentru distanțele unui drum). */
export const toXY = (p: LatLon, o: LatLon): [number, number] => [
  angDiff(o.lon, p.lon) * RAD * R * Math.cos(o.lat * RAD),
  (p.lat - o.lat) * RAD * R,
]
export const distM = (a: LatLon, b: LatLon) => Math.hypot(...toXY(a, b))

// ---------------------------------------------------------------- traseul

/** sub atât între două puncte e tremurul GPS-ului, nu drum */
const MIN_STEP_M = 5
const MAX_ACC_M = 30
/** gol de GPS (aplicația închisă): linia de pe hartă se rupe acolo */
const GAP_MS = 120_000
const GAP_M = 200
export const isGap = (a: TrailPoint, b: TrailPoint) => b.t - a.t > GAP_MS && distM(a, b) > GAP_M

/** Intră proba în traseu? (precizie bună și mișcare adevărată) */
export function acceptPoint(last: TrailPoint | undefined, p: TrailPoint, accuracy: number | null, speed: number | null): boolean {
  if (accuracy != null && accuracy > MAX_ACC_M) return false
  if (!last) return true
  if (speed != null && speed < 0.2) return false
  return distM(last, p) >= Math.max(MIN_STEP_M, (accuracy ?? 0) / 2)
}

// ---------------------------------------------------------------- ruta

export interface Guidance {
  /** încotro mergi acum, grade față de nord */
  bearing: number
  /** metri până la capăt, pe rută */
  remaining: number
  /** cât de departe ești de rută, m */
  off: number
  /** ești în afara rutei: săgeata arată spre el, nu de-a lungul lui */
  offRoute: boolean
  arrived: boolean
}

/** un loc de pe drumul din față */
export interface WayStep {
  /** metri de mers până acolo */
  d: number
  e: number
  n: number
  /** direcția drumului acolo, grade față de nord */
  dir: number
}
export interface NextTurn {
  m: number
  /** cât se întoarce drumul: plus = dreapta */
  deg: number
}
const TURN_DEG = 40
const TURN_ARM_M = 25

const LOOKAHEAD_M = 25
const OFF_M = 30
/** căutăm locul pe rută în jurul celui de dinainte, ca la întretăieri să nu sară pe altă bucată */
const BACK_M = 60
const FWD_M = 200
/** departe de bucata așteptată, dar chiar pe una mai din față: ai scurtat drumul */
const REJOIN_M = 20
const ARRIVE_M = 20

/** Ghidarea pe un șir de puncte, de la primul la ultimul. */
export class RouteGuide {
  readonly pts: LatLon[]
  private xy: [number, number][]
  private cum: number[] = [0]
  private at = 0
  readonly total: number

  constructor(pts: readonly LatLon[]) {
    this.pts = pts.map(({ lat, lon }) => ({ lat, lon }))
    this.xy = this.pts.map((p) => toXY(p, this.pts[0]))
    for (let i = 1; i < this.xy.length; i++)
      this.cum.push(this.cum[i - 1] + Math.hypot(this.xy[i][0] - this.xy[i - 1][0], this.xy[i][1] - this.xy[i - 1][1]))
    this.total = this.cum[this.cum.length - 1]
  }

  /** m de la început până la punctul `i` */
  dist(i: number) {
    return this.cum[Math.max(0, Math.min(this.cum.length - 1, i))]
  }

  /** cât ai mers din rută, m */
  get progress() {
    return this.at
  }

  private nearest(x: number, y: number, from: number, to: number) {
    let best = { off: Infinity, at: this.at }
    for (let i = 1; i < this.xy.length; i++) {
      if (this.cum[i] < from) continue
      if (this.cum[i - 1] > to) break
      const [ax, ay] = this.xy[i - 1]
      const dx = this.xy[i][0] - ax
      const dy = this.xy[i][1] - ay
      const l2 = dx * dx + dy * dy
      const f = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0
      const off = Math.hypot(x - ax - dx * f, y - ay - dy * f)
      if (off < best.off) best = { off, at: this.cum[i - 1] + Math.sqrt(l2) * f }
    }
    return best
  }

  private pointAt(m: number): [number, number] {
    let lo = 0
    let hi = this.cum.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.cum[mid] <= m) lo = mid
      else hi = mid
    }
    const d = this.cum[hi] - this.cum[lo]
    const f = d > 0 ? Math.max(0, Math.min(1, (m - this.cum[lo]) / d)) : 0
    return [this.xy[lo][0] + (this.xy[hi][0] - this.xy[lo][0]) * f, this.xy[lo][1] + (this.xy[hi][1] - this.xy[lo][1]) * f]
  }

  /** Drumul de acum înainte, la fiecare din distanțele cerute: metri spre est / nord de locul de pe drum și direcția de mers. */
  sample(dists: readonly number[]): WayStep[] {
    const [ox, oy] = this.pointAt(this.at)
    const out: WayStep[] = []
    for (const d of dists) {
      if (this.at + d > this.total) break
      const [x, y] = this.pointAt(this.at + d)
      const [ax, ay] = this.pointAt(Math.max(this.at, this.at + d - 4))
      const [bx, by] = this.pointAt(Math.min(this.total, this.at + d + 4))
      out.push({ d, e: x - ox, n: y - oy, dir: wrap360(Math.atan2(bx - ax, by - ay) / RAD) })
    }
    return out
  }

  /** Primul viraj clar de pe drum, în următorii `within` metri. Curbele line nu se anunță. */
  nextTurn(within = 500): NextTurn | null {
    const dir = (a: number, b: number) => {
      const [ax, ay] = this.pointAt(a)
      const [bx, by] = this.pointAt(b)
      return Math.atan2(bx - ax, by - ay) / RAD
    }
    const end = Math.min(this.total - TURN_ARM_M, this.at + within)
    const angle = (m: number) => angDiff(dir(Math.max(0, m - TURN_ARM_M), m), dir(m, m + TURN_ARM_M))
    // la începutul drumului nu e încă nimic în spate față de care să fie viraj
    for (let m = Math.max(this.at, TURN_ARM_M / 2); m <= end; m += 5) {
      let a = angle(m)
      if (Math.abs(a) < TURN_DEG) continue
      // locul virajului e acolo unde se întoarce cel mai mult
      let at = m
      for (let k = m + 5; k <= Math.min(end, m + TURN_ARM_M * 2); k += 5) {
        const b = angle(k)
        if (Math.sign(b) !== Math.sign(a) || Math.abs(b) <= Math.abs(a)) continue
        a = b
        at = k
      }
      return { m: at - this.at, deg: a }
    }
    return null
  }

  update(p: LatLon): Guidance {
    const [x, y] = toXY(p, this.pts[0])
    let n = this.nearest(x, y, this.at - BACK_M, this.at + FWD_M)
    if (n.off > OFF_M) {
      const w = this.nearest(x, y, this.at, Infinity)
      if (w.off < REJOIN_M) n = w
    }
    this.at = n.at
    const offRoute = n.off > OFF_M
    const [tx, ty] = this.pointAt(offRoute ? n.at : Math.min(this.total, n.at + LOOKAHEAD_M))
    const [ex, ey] = this.xy[this.xy.length - 1]
    const remaining = this.total - n.at
    return {
      bearing: wrap360(Math.atan2(tx - x, ty - y) / RAD),
      remaining,
      off: n.off,
      offRoute,
      arrived: remaining < ARRIVE_M && Math.hypot(ex - x, ey - y) < ARRIVE_M,
    }
  }
}
