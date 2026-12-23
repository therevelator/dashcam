import { distM, isGap, trailStats, type TrailPoint } from './offroadCore'
import { topSpeed } from './speedCore'

/**
 * Rezumatul unui drum offroad: profilul de altitudine pe distanță, pantele, urcările, înclinarea mașinii.
 * Fără dependențe de React Native: se verifică în Node (tools/offroad/check_offroad.mts).
 */

export interface SummaryPoint extends TrailPoint {
  /** m/s; negativ = necunoscută */
  spd: number
}
/** înclinarea mașinii: [ms epoch, tangaj, ruliu], cam una pe secundă */
export type TiltSample = readonly [number, number, number]

/** un loc de pe drum, la pas egal de distanță */
export interface ProfilePoint {
  /** m de la plecare */
  d: number
  t: number
  lat: number
  lon: number
  alt: number | null
  /** panta în lungul drumului, %; + urcare */
  grade: number | null
  /** m/s */
  spd: number
  /** cea mai mare înclinare laterală pe bucata asta, grade; + dreapta */
  roll: number | null
  /** aici s-a pierdut semnalul: linia nu se leagă de punctul de dinainte */
  gap: boolean
}

export interface Moment {
  value: number
  t: number
  lat: number
  lon: number
}
export interface Climb {
  /** m de la plecare */
  from: number
  to: number
  t: number
  /** m urcați */
  gain: number
  lat: number
  lon: number
}
export interface TiltSummary {
  left: Moment | null
  right: Moment | null
  up: Moment | null
  down: Moment | null
  /** ms cu înclinare laterală pe trepte: sub 5°, 5–10°, 10–20°, 20–30°, peste 30° */
  rollMs: number[]
}
export interface OffroadSummary {
  start: number
  end: number
  meters: number
  climb: number
  descent: number
  movingMs: number
  stoppedMs: number
  /** m/s */
  maxSpeed: number
  high: Moment | null
  low: Moment | null
  profile: ProfilePoint[]
  /** m de drum pe fiecare treaptă de pantă, în ordinea GRADE_STEPS */
  gradeM: number[]
  steepUp: Moment | null
  steepDown: Moment | null
  climbs: Climb[]
  tilt: TiltSummary | null
}

/** sub atât între două puncte e tremurul GPS-ului */
const MIN_STEP_M = 5
/** pasul profilului: cel puțin 10 m, iar la drumuri lungi atât cât să rămână cel mult atâtea puncte */
const STEP_M = 10
const MAX_PROFILE = 2000
/** panta se măsoară pe atâția metri; pe mai puțin ar fi doar zgomotul altitudinii */
const GRADE_M = 60
/** altitudinea se netezește pe jumătate de fereastră în fiecare parte */
const SMOOTH_M = 30
/** peste atât nu e drum, e altitudinea care a sărit */
const MAX_GRADE = 100
const MOVING = 0.6
/** o urcare se încheie când cobori atât; sub MIN_GAIN nu merită trecută */
const CLIMB_DROP_M = 8
const MIN_GAIN_M = 15
const MAX_CLIMBS = 5

/** Treptele de pantă, de la coborâre la urcare: limita de sus a fiecăreia, %. */
export const GRADE_STEPS = [-25, -15, -5, 5, 15, 25, Infinity]
export const gradeStep = (g: number) => GRADE_STEPS.findIndex((x) => g < x)
export const ROLL_STEPS = [5, 10, 20, 30, Infinity]

const byTime = <T>(xs: readonly T[], time: (x: T) => number, t: number) => {
  let lo = 0
  let hi = xs.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (time(xs[m]) < t) lo = m + 1
    else hi = m
  }
  return lo
}

/** Drumul la pas egal de distanță, cu altitudinea netezită. */
function resample(pts: readonly SummaryPoint[], total: number, cum: readonly number[]): ProfilePoint[] {
  const step = Math.max(STEP_M, total / MAX_PROFILE)
  const out: ProfilePoint[] = []
  let i = 1
  const n = Math.max(1, Math.round(total / step))
  for (let k = 0; k <= n; k++) {
    const d = (total * k) / n
    while (i < pts.length - 1 && cum[i] < d) i++
    const a = pts[i - 1]
    const b = pts[i]
    const f = cum[i] > cum[i - 1] ? Math.max(0, Math.min(1, (d - cum[i - 1]) / (cum[i] - cum[i - 1]))) : 1
    const mix = (x: number, y: number) => x + (y - x) * f
    out.push({
      d,
      t: mix(a.t, b.t),
      lat: mix(a.lat, b.lat),
      lon: mix(a.lon, b.lon),
      alt: a.alt != null && b.alt != null ? mix(a.alt, b.alt) : null,
      grade: null,
      spd: Math.max(a.spd, b.spd),
      roll: null,
      gap: false,
    })
  }
  // golurile de semnal nu au lungime, deci cad între două puncte ale profilului
  for (let j = 1; j < pts.length; j++) {
    if (!isGap(pts[j - 1], pts[j])) continue
    const p = out[byTime(out, (x) => x.t, pts[j].t)]
    if (p) p.gap = true
  }
  return out
}

/** Media altitudinii în jurul fiecărui punct; nu trece peste un gol de semnal. */
function smooth(p: ProfilePoint[]) {
  const raw = p.map((x) => x.alt)
  p.forEach((x, i) => {
    if (raw[i] == null) return
    let sum = 0
    let n = 0
    for (const dir of [-1, 1])
      for (let k = dir < 0 ? i : i + 1; k >= 0 && k < p.length && Math.abs(p[k].d - x.d) <= SMOOTH_M; k += dir) {
        if (dir > 0 && p[k].gap) break
        const v = raw[k]
        if (v != null) {
          sum += v
          n++
        }
        if (dir < 0 && p[k].gap) break
      }
    x.alt = sum / n
  })
}

function setGrades(p: ProfilePoint[]) {
  for (let i = 0; i < p.length; i++) {
    let a = i
    let b = i
    while (a > 0 && !p[a].gap && p[i].d - p[a].d < GRADE_M / 2) a--
    while (b < p.length - 1 && !p[b + 1].gap && p[b].d - p[i].d < GRADE_M / 2) b++
    const run = p[b].d - p[a].d
    const [from, to] = [p[a].alt, p[b].alt]
    if (from == null || to == null || run < GRADE_M / 2) continue
    const g = ((to - from) / run) * 100
    if (Math.abs(g) <= MAX_GRADE) p[i].grade = g
  }
}

/** Cele mai mari urcări, în ordinea de pe drum. O coborâre mică în mijloc nu le rupe. */
function findClimbs(p: readonly ProfilePoint[]): Climb[] {
  const out: Climb[] = []
  let lo: ProfilePoint | null = null
  let hi: ProfilePoint | null = null
  const close = () => {
    if (lo && hi) {
      const gain = hi.alt! - lo.alt!
      if (gain >= MIN_GAIN_M) out.push({ from: lo.d, to: hi.d, t: lo.t, gain, lat: lo.lat, lon: lo.lon })
    }
    lo = hi = null
  }
  for (const x of p) {
    if (x.alt == null || x.gap) close()
    if (x.alt == null) continue
    if (!lo || !hi || x.alt <= lo.alt!) {
      close()
      lo = hi = x
    } else if (x.alt >= hi.alt!) hi = x
    else if (hi.alt! - x.alt >= CLIMB_DROP_M) {
      close()
      lo = hi = x
    }
  }
  close()
  return out
    .sort((a, b) => b.gain - a.gain)
    .slice(0, MAX_CLIMBS)
    .sort((a, b) => a.from - b.from)
}

function tiltSummary(tilt: readonly TiltSample[], at: (t: number) => { lat: number; lon: number }): TiltSummary | null {
  if (!tilt.length) return null
  const s: TiltSummary = { left: null, right: null, up: null, down: null, rollMs: ROLL_STEPS.map(() => 0) }
  const best = (old: Moment | null, value: number, t: number): Moment | null => (value > (old?.value ?? 0.5) ? { value, t, ...at(t) } : old)
  tilt.forEach(([t, pitch, roll], i) => {
    s.right = best(s.right, roll, t)
    s.left = best(s.left, -roll, t)
    s.up = best(s.up, pitch, t)
    s.down = best(s.down, -pitch, t)
    const dt = i ? t - tilt[i - 1][0] : 0
    if (dt > 0 && dt < 5000) s.rollMs[ROLL_STEPS.findIndex((x) => Math.abs(roll) < x)] += dt
  })
  return s
}

/** null = prea puține puncte ca să fie un drum. */
export function summarize(all: readonly SummaryPoint[], tilt: readonly TiltSample[] = []): OffroadSummary | null {
  // tremurul GPS-ului de pe loc nu e drum
  const pts: SummaryPoint[] = []
  for (const p of all) if (!pts.length || distM(pts[pts.length - 1], p) >= MIN_STEP_M) pts.push(p)
  if (pts.length < 2) return null
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + (isGap(pts[i - 1], pts[i]) ? 0 : distM(pts[i - 1], pts[i])))
  const total = cum[cum.length - 1]
  if (total < STEP_M) return null
  // traseele salvate nu au viteza GPS-ului: vine din distanță și timp
  pts.forEach((p, i) => {
    const a = pts[i - 1]
    if (p.spd < 0 && a && !isGap(a, p) && p.t > a.t) pts[i] = { ...p, spd: distM(a, p) / ((p.t - a.t) / 1000) }
  })

  const profile = resample(pts, total, cum)
  smooth(profile)
  setGrades(profile)
  const near = (t: number) => profile[Math.min(profile.length - 1, byTime(profile, (x) => x.t, t))]
  for (const [t, , roll] of tilt) {
    const p = near(t)
    if (p.roll == null || Math.abs(roll) > Math.abs(p.roll)) p.roll = roll
  }

  const gradeM = GRADE_STEPS.map(() => 0)
  const s: OffroadSummary = {
    start: all[0].t,
    end: all[all.length - 1].t,
    ...plain(trailStats(pts)),
    movingMs: 0,
    stoppedMs: 0,
    // doar viteza măsurată: un salt de poziție nu devine viteză maximă
    maxSpeed: topSpeed(all)?.v ?? 0,
    high: null,
    low: null,
    profile,
    gradeM,
    steepUp: null,
    steepDown: null,
    climbs: findClimbs(profile),
    tilt: tiltSummary(tilt, near),
  }
  for (let i = 1; i < all.length; i++) {
    const dt = all[i].t - all[i - 1].t
    if (dt <= 0 || isGap(all[i - 1], all[i])) continue
    const v = all[i].spd >= 0 ? all[i].spd : distM(all[i - 1], all[i]) / (dt / 1000)
    if (v >= MOVING) s.movingMs += dt
    else s.stoppedMs += dt
  }
  const moment = (value: number, p: ProfilePoint): Moment => ({ value, t: p.t, lat: p.lat, lon: p.lon })
  profile.forEach((p, i) => {
    if (p.alt != null) {
      if (!s.high || p.alt > s.high.value) s.high = moment(p.alt, p)
      if (!s.low || p.alt < s.low.value) s.low = moment(p.alt, p)
    }
    if (p.grade == null) return
    if (i && !p.gap) gradeM[gradeStep(p.grade)] += p.d - profile[i - 1].d
    if (p.grade > (s.steepUp?.value ?? 1)) s.steepUp = moment(p.grade, p)
    if (p.grade < (s.steepDown?.value ?? -1)) s.steepDown = moment(p.grade, p)
  })
  return s
}

const plain = ({ meters, climb, descent }: { meters: number; climb: number; descent: number }) => ({ meters, climb, descent })

// ---------------------------------------------------------------- culorile traseului

export type PaintBy = 'grade' | 'speed' | 'alt' | 'roll'
/** coborâre albastră, urcare portocalie, drept gri */
const DOWN_UP = ['#1c5cab', '#3987e5', '#86b6ef', '#9aa0a8', '#f0a64b', '#e5672e', '#b3261e']
const ROLL_COLORS = ['#9aa0a8', '#f0c04b', '#f0a64b', '#e5672e', '#b3261e']
const LEVELS = ['#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#0d366b']
const NO_DATA = '#6b7078'
export const gradeColor = (g: number | null) => (g == null ? NO_DATA : DOWN_UP[gradeStep(g)])
export const rollColor = (r: number | null) => (r == null ? NO_DATA : ROLL_COLORS[ROLL_STEPS.findIndex((x) => Math.abs(r) < x)])

/** scara în 5 trepte egale, pentru viteză și altitudine */
export function levels(s: OffroadSummary, by: 'speed' | 'alt'): { lo: number; hi: number; color: (v: number) => string; colors: string[] } {
  const xs = s.profile.map((p) => (by === 'speed' ? Math.max(0, p.spd) : p.alt)).filter((v): v is number => v != null)
  const lo = by === 'speed' || !xs.length ? 0 : xs.reduce((a, b) => Math.min(a, b))
  const hi = Math.max(lo + 1, ...(xs.length ? [xs.reduce((a, b) => Math.max(a, b))] : []))
  return { lo, hi, colors: LEVELS, color: (v) => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, Math.floor(((v - lo) / (hi - lo)) * LEVELS.length)))] }
}

/** Traseul în bucăți de o culoare, pentru hartă: [culoare, puncte lon/lat]. */
export function painted(s: OffroadSummary, by: PaintBy): { color: string; line: [number, number][] }[] {
  const scale = by === 'speed' || by === 'alt' ? levels(s, by) : null
  const color = (p: ProfilePoint) =>
    by === 'grade' ? gradeColor(p.grade) : by === 'roll' ? rollColor(p.roll) : by === 'speed' ? scale!.color(p.spd) : p.alt == null ? NO_DATA : scale!.color(p.alt)
  const out: { color: string; line: [number, number][] }[] = []
  s.profile.forEach((p, i) => {
    if (!i || p.gap) return
    const c = color(p)
    const a = s.profile[i - 1]
    const last = out[out.length - 1]
    if (last?.color === c && !a.gap) last.line.push([p.lon, p.lat])
    else out.push({ color: c, line: [[a.lon, a.lat], [p.lon, p.lat]] })
  })
  return out
}

// ---------------------------------------------------------------- graficele (aceleași în aplicație și în PDF)

export interface ProfileChart {
  /** suprafețele de sub linie, câte una pe bucata de aceeași pantă */
  areas: { color: string; d: string }[]
  line: string
  lo: number
  hi: number
}

/** Profilul de altitudine pe distanță, colorat după pantă, într-un desen de w × h. */
export function profileChart(s: OffroadSummary, w: number, h: number): ProfileChart | null {
  const xs = s.profile.filter((p) => p.alt != null)
  if (xs.length < 2) return null
  let lo = s.low!.value
  let hi = s.high!.value
  // un drum drept nu trebuie să arate ca un munte
  const grow = Math.max((hi - lo) * 0.08, (20 - (hi - lo)) / 2)
  lo -= grow
  hi += grow
  const total = s.profile[s.profile.length - 1].d
  const X = (d: number) => ((d / total) * w).toFixed(1)
  const Y = (a: number) => (h * (1 - (a - lo) / (hi - lo))).toFixed(1)
  const areas: ProfileChart['areas'] = []
  let line = ''
  let run: { color: string; pts: string[]; x0: string } | null = null
  const flush = () => {
    if (run && run.pts.length > 1) areas.push({ color: run.color, d: `M${run.x0},${h}L${run.pts.join('L')}L${run.pts[run.pts.length - 1].split(',')[0]},${h}Z` })
    run = null
  }
  let prev: ProfilePoint | null = null
  for (const p of s.profile) {
    if (p.alt == null) {
      flush()
      prev = null
      continue
    }
    const at = `${X(p.d)},${Y(p.alt)}`
    if (!prev || p.gap) {
      flush()
      line += `M${at}`
    } else {
      line += `L${at}`
      const c = gradeColor(p.grade)
      if (!run || (run as { color: string }).color !== c) {
        flush()
        run = { color: c, x0: X(prev.d), pts: [`${X(prev.d)},${Y(prev.alt!)}`] }
      }
      run.pts.push(at)
    }
    prev = p
  }
  flush()
  return { areas, line, lo, hi }
}

/** Punctul profilului de la `f` (0–1) din lungimea drumului. */
export const profileAt = (s: OffroadSummary, f: number) => s.profile[Math.max(0, Math.min(s.profile.length - 1, Math.round(f * (s.profile.length - 1))))]
