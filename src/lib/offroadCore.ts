import type { Vec } from './vehicleFrame'

/**
 * Calculele modului Offroad: traseul înregistrat, întoarcerea pe același drum, obstacolele din față,
 * înclinarea mașinii și avertizarea de răsturnare. Fără dependențe de React Native: se poate testa în
 * Node (node --experimental-strip-types tools/offroad/check_offroad.mts).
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

/** Metri spre est / nord față de `o` (exact pentru distanțele unui drum offroad). */
export const toXY = (p: LatLon, o: LatLon): [number, number] => [
  angDiff(o.lon, p.lon) * RAD * R * Math.cos(o.lat * RAD),
  (p.lat - o.lat) * RAD * R,
]
export const distM = (a: LatLon, b: LatLon) => Math.hypot(...toXY(a, b))
/** direcția de la a la b, grade față de nord */
export const bearing = (a: LatLon, b: LatLon) => {
  const [x, y] = toXY(b, a)
  return wrap360(Math.atan2(x, y) / RAD)
}

// ---------------------------------------------------------------- traseul

/** sub atât între două puncte e tremurul GPS-ului, nu drum */
const MIN_STEP_M = 5
const MAX_ACC_M = 30
/** peste atât traseul se rărește la jumătate (~100 km cu un punct la 5 m) */
export const MAX_POINTS = 20_000
/** gol de GPS (aplicația închisă): în GPX începe altă bucată, distanța nu se adună */
const GAP_MS = 120_000
const GAP_M = 200
export const isGap = (a: TrailPoint, b: TrailPoint) => b.t - a.t > GAP_MS && distM(a, b) > GAP_M

/** pe loc: atât timp fără să iasă din cercul ăsta */
const REST_MS = 120_000
const REST_M = 25
/** pleacă: atâtea probe la rând în afara cercului lărgit, sau viteză clară */
const LEAVE_M = 40
const LEAVE_FIXES = 3
const LEAVE_SPEED = 1.5

/**
 * Mașina stă? GPS-ul se plimbă câțiva metri pe loc, iar un telefon care nu spune viteza ar aduna noaptea
 * kilometri de drum care nu există. Cât stă, traseul nu primește puncte.
 */
export class RestWatch {
  private at: LatLon | null = null
  private t0 = 0
  private out = 0
  /** de când stă; null = merge */
  since: number | null = null

  feed(p: LatLon, t: number, accuracy: number | null, speed: number | null): boolean {
    // o poziție proastă nu spune nici că stă, nici că a plecat
    if (accuracy != null && accuracy > MAX_ACC_M) return this.since != null
    if (!this.at) this.move(p, t)
    const d = distM(this.at!, p)
    if (this.since != null) {
      const away = d > Math.max(LEAVE_M, 2 * (accuracy ?? 0)) || (speed != null && speed >= LEAVE_SPEED && d > 10)
      this.out = away ? this.out + 1 : 0
      if (this.out >= LEAVE_FIXES) this.move(p, t)
    } else if (d > REST_M) this.move(p, t)
    else if (t - this.t0 >= REST_MS) this.since = this.t0
    return this.since != null
  }
  reset() {
    this.at = null
    this.since = null
    this.out = 0
  }
  private move(p: LatLon, t: number) {
    this.at = p
    this.t0 = t
    this.since = null
    this.out = 0
  }
}

/** Intră proba în traseu? (precizie bună și mișcare adevărată) */
export function acceptPoint(last: TrailPoint | undefined, p: TrailPoint, accuracy: number | null, speed: number | null): boolean {
  if (accuracy != null && accuracy > MAX_ACC_M) return false
  if (!last) return true
  if (speed != null && speed < 0.2) return false
  return distM(last, p) >= Math.max(MIN_STEP_M, (accuracy ?? 0) / 2)
}

export interface TrailStats {
  meters: number
  climb: number
  descent: number
}
/** urcarea se numără din 3 în 3 m, altfel zgomotul altitudinii ar aduna munți */
const CLIMB_STEP = 3

/** Lungimea și diferența de nivel, adunate punct cu punct. */
export class TrailMeter implements TrailStats {
  meters = 0
  climb = 0
  descent = 0
  private last: TrailPoint | null = null
  private ref: number | null = null
  add(p: TrailPoint) {
    if (this.last && !isGap(this.last, p)) this.meters += distM(this.last, p)
    this.last = p
    if (p.alt == null) return
    if (this.ref == null) this.ref = p.alt
    else if (Math.abs(p.alt - this.ref) >= CLIMB_STEP) {
      if (p.alt > this.ref) this.climb += p.alt - this.ref
      else this.descent += this.ref - p.alt
      this.ref = p.alt
    }
  }
}

export const trailStats = (pts: readonly TrailPoint[]): TrailStats => {
  const m = new TrailMeter()
  for (const p of pts) m.add(p)
  return m
}

// ---------------------------------------------------------------- întoarcerea

const DENSE_M = 5
const LOOP_JOIN_M = 8
const LOOP_MIN_M = 60
const LOOP_ALT_M = 5

/**
 * Traseul fără ocolișuri: unde ai trecut a doua oară prin același loc (fundătură din care te-ai
 * întors, buclă), bucla dintre treceri iese. Rămâne un drum pe care ai mers deja. Două serpentine
 * apropiate pe hartă, dar la altă înălțime, nu se leagă.
 */
export function withoutLoops(pts: readonly TrailPoint[]): TrailPoint[] {
  if (pts.length < 2) return [...pts]
  const o = pts[0]
  const out: { p: TrailPoint; x: number; y: number; d: number }[] = []
  const grid = new Map<string, number[]>()
  const cell = (v: number) => Math.floor(v / LOOP_JOIN_M)
  const push = (p: TrailPoint) => {
    const [x, y] = toXY(p, o)
    const last = out[out.length - 1]
    const d = last ? last.d + Math.hypot(x - last.x, y - last.y) : 0
    let join = -1
    for (let i = cell(x) - 1; i <= cell(x) + 1; i++)
      for (let j = cell(y) - 1; j <= cell(y) + 1; j++)
        for (const k of grid.get(`${i},${j}`) ?? []) {
          // intrările buclelor tăiate rămân în grilă: le recunoaștem după poziție
          const q = out[k]
          if (!q || cell(q.x) !== i || cell(q.y) !== j) continue
          if (d - q.d < LOOP_MIN_M || Math.hypot(q.x - x, q.y - y) > LOOP_JOIN_M) continue
          if (q.p.alt != null && p.alt != null && Math.abs(q.p.alt - p.alt) > LOOP_ALT_M) continue
          if (join < 0 || k < join) join = k
        }
    if (join >= 0) {
      out.length = join + 1
      return
    }
    const key = `${cell(x)},${cell(y)}`
    const g = grid.get(key)
    if (g) g.push(out.length)
    else grid.set(key, [out.length])
    out.push({ p, x, y, d })
  }
  push(pts[0])
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    // la viteză punctele sunt rare: fără cele intermediare, două treceri prin același loc nu s-ar atinge
    const n = isGap(a, b) ? 1 : Math.max(1, Math.ceil(distM(a, b) / DENSE_M))
    for (let k = 1; k <= n; k++) {
      const f = k / n
      push(
        k === n
          ? b
          : {
              lat: a.lat + (b.lat - a.lat) * f,
              lon: a.lon + (b.lon - a.lon) * f,
              alt: a.alt != null && b.alt != null ? a.alt + (b.alt - a.alt) * f : null,
              t: a.t + (b.t - a.t) * f,
            },
      )
    }
  }
  return out.map((q) => q.p)
}

/** nici atât nu e drum înapoi, m */
const MIN_BACK_M = 80
const pathLength = (p: readonly LatLon[]) => p.reduce((a, x, i) => (i ? a + distM(p[i - 1], x) : 0), 0)

/** Cel mai apropiat loc de pe traseu; dacă ai trecut de mai multe ori pe acolo, ultima trecere. */
function lastPass(pts: readonly TrailPoint[], here: LatLon) {
  const at = pts.slice(1).map((b, k) => {
    const a = pts[k]
    const [dx, dy] = toXY(b, a)
    const [x, y] = toXY(here, a)
    const l2 = dx * dx + dy * dy
    const f = l2 > 0 ? Math.max(0, Math.min(1, (x * dx + y * dy) / l2)) : 0
    return { off: Math.hypot(x - dx * f, y - dy * f), f }
  })
  const min = at.reduce((m, x) => Math.min(m, x.off), Infinity)
  let k = at.length - 1
  while (k > 0 && at[k].off > min + JOIN_KEEP_M) k--
  while (k > 0 && at[k - 1].off <= at[k].off) k--
  const [a, b, f] = [pts[k], pts[k + 1], at[k].f]
  const p: TrailPoint = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, alt: f < 0.5 ? a.alt : b.alt, t: a.t + (b.t - a.t) * f }
  return { off: at[k].off, path: [...pts.slice(0, k + 1), p] }
}

/**
 * Drumul înapoi la începutul traseului, din locul în care ești. De regulă e tot traseul întors, fără bucle; dacă
 * ești chiar pe o buclă scoasă din el, pleacă de acolo pe unde ai venit. Un traseu care se închide de unde a
 * început se face invers, cu totul. Gol = prea scurt.
 */
export function wayHome(pts: readonly TrailPoint[], here: LatLon | null): TrailPoint[] {
  if (pts.length < 2) return []
  const full = withoutLoops(pts).reverse()
  const long = pathLength(full) >= MIN_BACK_M
  if (here) {
    const near = lastPass(pts, here)
    if (!long || lastPass(full, here).off > Math.max(near.off + JOIN_KEEP_M, OFF_M)) {
      const back = withoutLoops(near.path).reverse()
      // sub LOOP_MIN_M un du-te-vino rămâne în traseu: plecarea nu trece încă o dată prin locul în care ești
      let from = 0
      for (let i = 1, d = 0; i < back.length && d < 2 * LOOP_MIN_M; i++) {
        d += distM(back[i - 1], back[i])
        if (distM(back[i], back[0]) < DENSE_M) from = i
      }
      const home = back.slice(from)
      if (pathLength(home) >= MIN_BACK_M) return home
    }
  }
  if (long) return full
  return pathLength(pts) >= 4 * MIN_BACK_M ? [...pts].reverse() : []
}

export interface Guidance {
  /** încotro mergi acum, grade față de nord */
  bearing: number
  /** metri până la capăt, pe traseu */
  remaining: number
  /** cât de departe ești de traseu, m */
  off: number
  /** ești în afara traseului: săgeata arată spre el, nu de-a lungul lui */
  offRoute: boolean
  arrived: boolean
  /** m până la capătul bucății neînregistrate în care ești; drumul de acolo nu se știe */
  gap?: number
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
/** căutăm locul pe traseu în jurul celui de dinainte, ca la întretăieri să nu sară pe altă bucată */
const BACK_M = 60
const FWD_M = 200
/** departe de bucata așteptată, dar chiar pe una mai din față: ai scurtat drumul */
const REJOIN_M = 20
/** cu atât mai aproape trebuie să fie alt loc de pe drum ca să plece de acolo */
const JOIN_KEEP_M = 15
const ARRIVE_M = 20

/** Ghidarea pe un șir de puncte, de la primul la ultimul. */
export class RouteGuide {
  readonly pts: (LatLon & { t?: number })[]
  /** bucățile fără înregistrare (aplicația a fost oprită): de la ce metru la ce metru */
  readonly gaps: { from: number; to: number }[] = []
  private xy: [number, number][]
  private cum: number[] = [0]
  private at = 0
  readonly total: number

  constructor(pts: readonly (LatLon & { t?: number })[]) {
    this.pts = pts.map(({ lat, lon, t }) => ({ lat, lon, ...(t != null && { t }) }))
    this.xy = this.pts.map((p) => toXY(p, this.pts[0]))
    for (let i = 1; i < this.xy.length; i++)
      this.cum.push(this.cum[i - 1] + Math.hypot(this.xy[i][0] - this.xy[i - 1][0], this.xy[i][1] - this.xy[i - 1][1]))
    this.total = this.cum[this.cum.length - 1]
    for (let i = 1; i < this.pts.length; i++) {
      const [a, b] = [this.pts[i - 1].t, this.pts[i].t]
      // la întoarcere timpul merge invers
      if (a != null && b != null && Math.abs(b - a) > GAP_MS && this.cum[i] - this.cum[i - 1] > GAP_M) this.gaps.push({ from: this.cum[i - 1], to: this.cum[i] })
    }
  }

  /**
   * Prinde drumul din locul în care ești, nu de la capăt: ai înnoptat la jumătatea lui sau ai mers pe jos.
   * `at` = cât mersesei deja din el, după o repornire. Capătul rămâne ales dacă e la fel de aproape.
   */
  join(p: LatLon, at = 0) {
    this.at = Math.max(0, Math.min(this.total, at))
    const [x, y] = toXY(p, this.pts[0])
    const near = this.nearest(x, y, this.at - BACK_M, this.at + FWD_M)
    const all = this.nearest(x, y, 0, Infinity)
    this.at = near.off <= Math.max(JOIN_KEEP_M, all.off + JOIN_KEEP_M) ? near.at : all.at
  }

  /** m de la început până la punctul `i` */
  dist(i: number) {
    return this.cum[Math.max(0, Math.min(this.cum.length - 1, i))]
  }

  /** cât ai mers din drumul înapoi, m */
  get progress() {
    return this.at
  }

  /** Același drum, cu încă un loc la început: mașina a mers mai departe înainte să întoarcă. */
  from(p: LatLon): RouteGuide {
    return new RouteGuide([p, ...this.pts])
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

  /** Restul drumului, de la locul curent. */
  ahead(): LatLon[] {
    return this.pts.filter((_, i) => this.cum[i] >= this.at)
  }

  update(p: LatLon): Guidance {
    const [x, y] = toXY(p, this.pts[0])
    let n = this.nearest(x, y, this.at - BACK_M, this.at + FWD_M)
    if (n.off > OFF_M) {
      const w = this.nearest(x, y, this.at, Infinity)
      if (w.off < REJOIN_M) n = w
    }
    this.at = n.at
    // între capetele unei bucăți lipsă linia e trasă de noi: drumul adevărat poate ocoli oricât
    const hole = this.gaps.find((g) => n.at > g.from + 1 && n.at < g.to - 1)
    const offRoute = !hole && n.off > OFF_M
    const [tx, ty] = this.pointAt(hole ? hole.to : offRoute ? n.at : Math.min(this.total, n.at + LOOKAHEAD_M))
    const [ex, ey] = this.xy[this.xy.length - 1]
    const remaining = this.total - n.at
    return {
      bearing: wrap360(Math.atan2(tx - x, ty - y) / RAD),
      remaining,
      off: n.off,
      offRoute,
      arrived: remaining < ARRIVE_M && Math.hypot(ex - x, ey - y) < ARRIVE_M,
      ...(hole && { gap: hole.to - n.at }),
    }
  }
}

// ---------------------------------------------------------------- obstacolele

export type ObstacleKind = 'rock' | 'ditch' | 'water' | 'mud' | 'tree' | 'steep' | 'other'
export interface Obstacle extends LatLon {
  id: string
  kind: ObstacleKind
  t: number
  alt: number | null
}

const AHEAD_DEG = 60
/** atât de aproape contează din orice direcție */
const CLOSE_M = 15

/** Spune o singură dată de fiecare obstacol la apropiere; se rearmează după ce te îndepărtezi. */
export class ObstacleWatch {
  private told = new Set<string>()
  /** obstacolul marcat chiar acum nu trebuie anunțat */
  skip(id: string) {
    this.told.add(id)
  }
  update(p: LatLon, heading: number | null, list: readonly Obstacle[], within: number): { o: Obstacle; d: number } | null {
    let best: { o: Obstacle; d: number } | null = null
    for (const o of list) {
      const d = distM(p, o)
      if (d > within * 1.5) this.told.delete(o.id)
      if (d > within || this.told.has(o.id)) continue
      const ahead = heading == null || d < CLOSE_M || Math.abs(angDiff(heading, bearing(p, o))) <= AHEAD_DEG
      if (ahead && (!best || d < best.d)) best = { o, d }
    }
    if (best) this.told.add(best.o.id)
    return best
  }
}

// ---------------------------------------------------------------- înclinarea mașinii

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const perp = (a: Vec, u: Vec): Vec => {
  const k = dot(a, u)
  return [a[0] - u[0] * k, a[1] - u[1] * k, a[2] - u[2] * k]
}

/** Poziția de zero: mașina pe loc drept. Axele sunt în coordonatele telefonului. */
export interface CarZero {
  up: Vec
  fwd: Vec
}

/**
 * Ține minte poziția telefonului cu mașina pe loc drept. `learned` = direcția „înainte” învățată din
 * GPS (telefonul poate sta întors spre șofer); fără ea, înainte e încotro privește camera din spate.
 */
export function carZero(up: Vec, learned: Vec | null): CarZero {
  const u = norm(up)
  // camera spre cer / pământ (telefon culcat): înainte e marginea de sus
  const f = learned ? perp(learned, u) : Math.abs(u[2]) > 0.8 ? perp([0, 1, 0], u) : perp([0, 0, -1], u)
  return { up: u, fwd: norm(f) }
}

export interface CarTilt {
  /** + botul în sus (urci), − în jos */
  pitch: number
  /** + înclinată spre dreapta, − spre stânga */
  roll: number
}

export function carTilt(up: Vec, zero: CarZero): CarTilt {
  const u = norm(up)
  const f = dot(u, zero.fwd)
  const r = dot(u, cross(zero.fwd, zero.up))
  const v = dot(u, zero.up)
  return {
    pitch: Math.asin(Math.max(-1, Math.min(1, f))) / RAD,
    roll: Math.atan2(-r, Math.hypot(f, v) * (v < 0 ? -1 : 1)) / RAD,
  }
}

/** peste atât nu mai e mașina: telefonul a fost scos sau rotit în suport */
export const PHONE_MOVED_DEG = 65
/**
 * O poziție salvată se folosește doar dacă telefonul stă aproape la fel ca atunci. Diferența intră întreagă în
 * unghiurile mașinii, deci stă sub cea mai mică limită din setări (15°).
 */
const SAME_POSE_DEG = 12
/** o mașină nu se înclină atât de repede: telefonul a fost mișcat cu mâna */
const JERK_DEG = 25
const JERK_MS = 400
/** pus la loc în timpul ăsta, în aceeași poziție: totul continuă ca înainte */
const BACK_MS = 5000
/** la viteza asta (m/s), atâta timp, nicio mașină nu merge atât de înclinată: suportul s-a mișcat */
const CRUISE_SPEED = 4
const CRUISE_MS = 20_000
const CRUISE_ROLL = 12
const CRUISE_PITCH = 20
/** două poziții salvate mai apropiate de atât sunt același suport: rămâne cea nouă */
const OTHER_POSE_DEG = 45
/** pornește avertizarea: mașina chiar merge (m/s), un timp, cu GPS bun */
const ARM_SPEED = 2.5
const ARM_HOLD_MS = 3000
const ARM_ACCURACY_M = 30

const angle = (a: Vec, b: Vec) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / RAD

/** Adaugă o poziție de zero; portretul și landscape-ul se țin minte separat. */
export const withZero = (zeros: readonly CarZero[], z: CarZero): CarZero[] => [z, ...zeros.filter((x) => angle(x.up, z.up) > OTHER_POSE_DEG)]

/**
 * Când are voie să sune avertizarea de răsturnare. Un telefon ținut în mână sau rotit nu e o mașină
 * înclinată: unghiurile se măsoară doar față de zero-ul pus în aceeași poziție a telefonului, iar
 * sunetul pornește abia după ce pui la zero sau pleacă mașina.
 */
export class TiltGuard {
  zero: CarZero | null = null
  armed = false
  private fastSince = 0
  private cruiseSince = 0
  private last: { up: Vec; at: number }[] = []
  /** poziția pierdută la o mișcare bruscă */
  private lost: { zero: CarZero; armed: boolean; at: number } | null = null
  private mean = { roll: 0, pitch: 0, n: 0 }

  /** intrare sau ieșire din Offroad */
  reset() {
    this.zero = null
    this.armed = false
    this.fastSince = 0
    this.last = []
    this.lost = null
    this.steady()
  }

  private steady() {
    this.cruiseSince = 0
    this.mean = { roll: 0, pitch: 0, n: 0 }
  }

  /** poziția salvată nu mai e bună; `pick` caută alta */
  private drop() {
    this.zero = null
    this.armed = false
    this.fastSince = 0
    this.steady()
  }

  /**
   * De chemat la fiecare probă, înainte de `pick`: telefonul mișcat în suport nu e o mașină înclinată.
   * O mișcare bruscă sau o înclinare mare ținută tot drumul, la viteză, scot poziția de zero.
   */
  watch(up: Vec, now: number) {
    this.last = this.last.filter((x) => now - x.at <= JERK_MS && now >= x.at)
    this.last.push({ up, at: now })
    if (!this.zero) return
    if (this.last.some((x) => angle(x.up, up) > JERK_DEG)) {
      this.lost = { zero: this.zero, armed: this.armed, at: now }
      this.drop()
      return
    }
    if (!this.cruiseSince) return
    const t = carTilt(up, this.zero)
    const m = this.mean
    m.n++
    m.roll += (t.roll - m.roll) / m.n
    m.pitch += (t.pitch - m.pitch) / m.n
    if (now - this.cruiseSince < CRUISE_MS) return
    const moved = Math.abs(m.roll) > CRUISE_ROLL || Math.abs(m.pitch) > CRUISE_PITCH
    this.steady()
    this.cruiseSince = now
    if (moved) this.drop()
  }

  /** tocmai a fost pus la zero */
  set(zero: CarZero) {
    this.zero = zero
    this.armed = true
    this.lost = null
    this.steady()
  }

  /** poziția salvată potrivită pentru cum stă telefonul acum, sau null */
  pick(up: Vec, zeros: readonly CarZero[], now = Date.now()): CarZero | null {
    if (this.zero && zeros.includes(this.zero) && angle(up, this.zero.up) <= PHONE_MOVED_DEG) return this.zero
    let best: CarZero | null = null
    for (const z of zeros) if (angle(up, z.up) <= SAME_POSE_DEG && (!best || angle(up, z.up) < angle(up, best.up))) best = z
    if (best !== this.zero) {
      // telefonul a fost luat din suport: până pleacă mașina, tace
      const back = best && this.lost?.zero === best && now - this.lost.at <= BACK_MS
      this.armed = !!back && this.lost!.armed
      this.fastSince = 0
      this.steady()
      if (best) this.lost = null
    }
    this.zero = best
    return best
  }

  gps(speed: number | null, accuracy: number | null, now: number) {
    if (speed == null || speed < CRUISE_SPEED || (accuracy ?? 99) > ARM_ACCURACY_M) this.steady()
    else if (!this.cruiseSince) this.cruiseSince = now
    if (speed == null || speed < ARM_SPEED || (accuracy ?? 99) > ARM_ACCURACY_M) this.fastSince = 0
    else if (!this.fastSince) this.fastSince = now
    else if (this.zero && now - this.fastSince >= ARM_HOLD_MS) this.armed = true
  }
}
/** atenție de la 70% din limită */
export const CAUTION = 0.7
const HOLD_MS = 400
/** atenția poate aștepta mai mult: o curbă strânsă sau o groapă nu e o pantă */
const CAUTION_HOLD_MS = 1000
const HYST_DEG = 3
const REPEAT_MS = 4000
/** parcat pe o pantă mare nu sună la nesfârșit */
const MAX_SOUNDS = 5

export type TiltLevel = 0 | 1 | 2
export const tiltLevel = (deg: number, limit: number): TiltLevel => (Math.abs(deg) >= limit ? 2 : Math.abs(deg) >= limit * CAUTION ? 1 : 0)

/** Avertizarea de răsturnare: 0 = bine, 1 = atenție, 2 = pericol. */
export class TiltAlarm {
  level: TiltLevel = 0
  private upSince = 0
  private lastSound = -Infinity
  private sounds = 0

  /** Întoarce nivelul care trebuie anunțat acum (pericolul se repetă, de cel mult 5 ori), sau 0. */
  feed(t: CarTilt, rollLimit: number, pitchLimit: number, now: number): TiltLevel {
    const at = (slack: number) =>
      Math.max(tiltLevel(Math.abs(t.roll) + slack, rollLimit), tiltLevel(Math.abs(t.pitch) + slack, pitchLimit)) as TiltLevel
    const raw = at(0)
    if (raw > this.level) {
      // o hopă scurtă nu e înclinare
      if (!this.upSince) this.upSince = now
      if (now - this.upSince < (raw === 2 ? HOLD_MS : CAUTION_HOLD_MS)) return 0
      this.level = raw
      this.upSince = 0
      this.lastSound = now
      this.sounds = 1
      return raw
    }
    this.upSince = 0
    this.level = Math.min(this.level, at(HYST_DEG)) as TiltLevel
    if (this.level === 2 && this.sounds < MAX_SOUNDS && now - this.lastSound >= REPEAT_MS) {
      this.sounds++
      this.lastSound = now
      return 2
    }
    return 0
  }
  reset() {
    this.level = 0
    this.upSince = 0
  }
}

// ---------------------------------------------------------------- GPX

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function trailGpx(name: string, pts: readonly TrailPoint[], marks: readonly (LatLon & { t: number; alt: number | null; name: string })[]): string {
  const ele = (a: number | null) => (a != null ? `<ele>${a.toFixed(1)}</ele>` : '')
  const time = (t: number) => `<time>${new Date(t).toISOString()}</time>`
  let seg = ''
  pts.forEach((p, i) => {
    if (i && isGap(pts[i - 1], p)) seg += '</trkseg><trkseg>\n'
    seg += `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${ele(p.alt)}${time(p.t)}</trkpt>\n`
  })
  const wpt = marks.map((m) => `<wpt lat="${m.lat.toFixed(6)}" lon="${m.lon.toFixed(6)}">${ele(m.alt)}${time(m.t)}<name>${esc(m.name)}</name></wpt>\n`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="IronGate Drive" xmlns="http://www.topografix.com/GPX/1/1">
${wpt}<trk><name>${esc(name)}</name><trkseg>
${seg}</trkseg></trk>
</gpx>
`
}

// ---------------------------------------------------------------- valori în timp

/** Ultimele `cap` valori cu momentul lor, pentru grafice. */
export class TimeRing {
  private t: Float64Array
  private v: Float32Array
  private head = 0
  private size = 0
  private cap: number
  private minGapMs: number
  constructor(cap: number, minGapMs = 0) {
    this.cap = cap
    this.minGapMs = minGapMs
    this.t = new Float64Array(cap)
    this.v = new Float32Array(cap)
  }
  push(v: number | null, at: number) {
    if (v == null || !Number.isFinite(v)) return
    if (this.size && at - this.t[(this.head - 1 + this.cap) % this.cap] < this.minGapMs) return
    this.t[this.head] = at
    this.v[this.head] = v
    this.head = (this.head + 1) % this.cap
    if (this.size < this.cap) this.size++
  }
  clear() {
    this.head = this.size = 0
  }
  /** media pe fiecare din cele `cols` coloane ale ultimelor `windowMs`; null = nicio valoare */
  columns(windowMs: number, cols: number, now: number): (number | null)[] {
    const sum = new Float64Array(cols)
    const n = new Uint32Array(cols)
    const from = now - windowMs
    for (let i = 1; i <= this.size; i++) {
      const k = (this.head - i + this.cap) % this.cap
      if (this.t[k] < from) break
      const c = Math.min(cols - 1, Math.floor(((this.t[k] - from) / windowMs) * cols))
      sum[c] += this.v[k]
      n[c]++
    }
    return Array.from(sum, (x, i) => (n[i] ? x / n[i] : null))
  }
}

/** Golurile scurte dintre valorile citite rar se leagă drept; cele lungi (legătură pierdută) rămân goluri. */
export function bridge(cols: readonly (number | null)[], maxGap: number): (number | null)[] {
  const out = [...cols]
  let last = -1
  for (let i = 0; i < out.length; i++) {
    const v = cols[i]
    if (v == null) continue
    if (last >= 0 && i - last > 1 && i - last - 1 <= maxGap) {
      const a = cols[last] as number
      for (let k = last + 1; k < i; k++) out[k] = a + ((v - a) * (k - last)) / (i - last)
    }
    last = i
  }
  return out
}

/** Maximul unui unghi cu semn. O groapă scurtă nu contează: valoarea trebuie ținută `hold` citiri la rând. */
export class SteadyPeak {
  value = 0
  private last: number[] = []
  private hold: number
  constructor(hold = 4) {
    this.hold = hold
  }
  feed(v: number) {
    this.last.push(v)
    if (this.last.length > this.hold) this.last.shift()
    if (this.last.length < this.hold) return
    const s = Math.sign(v)
    const m = Math.min(...this.last.map((x) => x * s))
    if (m > Math.abs(this.value)) this.value = m * s
  }
  /** fără citiri un timp: seria se rupe, maximul rămâne */
  pause() {
    this.last = []
  }
}

/** Punctele dintr-un GPX: trasee (trk) sau rute (rte). Bucățile separate rămân separate. */
export function parseGpx(xml: string): { name: string | null; segs: { lat: number; lon: number; alt: number | null }[][] } {
  const plain = (x: string | undefined) => x?.replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim() || null
  const body = xml.replace(/<!--[\s\S]*?-->/g, '')
  const read = (part: string, tag: string) => {
    const out: { lat: number; lon: number; alt: number | null }[] = []
    for (const m of part.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${tag}>)`, 'g'))) {
      const at = (k: string) => {
        const v = m[1].match(new RegExp(`\\b${k}\\s*=\\s*["']([^"']+)["']`))?.[1]
        return v == null ? NaN : Number(v)
      }
      const [lat, lon] = [at('lat'), at('lon')]
      const ele = m[2]?.match(/<(?:\w+:)?ele>\s*([-\d.]+)/)?.[1]
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.push({ lat, lon, alt: ele != null && Number.isFinite(Number(ele)) ? Number(ele) : null })
    }
    return out
  }
  const parts = (tag: string) => [...body.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g'))].map((m) => m[1])
  let segs = parts('trkseg').map((x) => read(x, 'trkpt'))
  if (!segs.some((x) => x.length > 1)) segs = parts('rte').map((x) => read(x, 'rtept'))
  const head = body.match(/<(?:\w+:)?(?:trk|rte)\b[^>]*>\s*(?:<(?:\w+:)?name>([\s\S]*?)<\/(?:\w+:)?name>)?/)
  return { name: plain(head?.[1]), segs: segs.filter((x) => x.length > 1) }
}

/** Bucata din drumul tău dintre două locuri, în sensul de mers; null = drumul nu trece pe lângă amândouă. */
export function between(pts: readonly TrailPoint[], from: LatLon, to: LatLon, fromM: number, toM: number): TrailPoint[] | null {
  const best = (p: LatLon) => {
    let k = -1
    let d = Infinity
    pts.forEach((q, i) => {
      const x = distM(p, q)
      if (x < d) [k, d] = [i, x]
    })
    return { k, d }
  }
  const [a, b] = [best(from), best(to)]
  if (a.k < 0 || a.d > fromM || b.d > toM || a.k === b.k) return null
  const part = pts.slice(Math.min(a.k, b.k), Math.max(a.k, b.k) + 1)
  const out = withoutLoops(a.k < b.k ? part : part.reverse())
  return out.length > 1 ? out : null
}
