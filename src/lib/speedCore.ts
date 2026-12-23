/**
 * Viteza drumului, numai din ce s-a măsurat (pur, fără expo: tools/trip/check_trip.mts).
 *
 * Două măsurători independente:
 *  - viteza raportată de GPS (Doppler). Un vârf pe care probele vecine nu-l pot susține e eroare;
 *  - distanța dintre poziții împărțită la timp, din care scădem eroarea pozițiilor: mașina a mers
 *    cel puțin atât. Contează doar la mers uniform, ca un salt de poziție să nu devină viteză.
 * Ce nu se poate măsura rămâne -1 (necunoscut), nu 0 și nu o presupunere.
 */
export interface SpeedFix {
  /** ms */
  t: number
  lat: number
  lon: number
  /** m/s, -1 = GPS-ul nu a dat viteza */
  spd: number
  /** precizia poziției, m */
  acc?: number | null
}

/** 300 km/h */
export const MAX_MS = 83.4
/** cât se poate schimba viteza unei mașini, m/s pe secundă */
const MAX_CHANGE = 8
/** vecinii mai departe de atât nu mai spun nimic */
const NEAR_MS = 5000
const HALF_WINDOW_MS = 5000
const MIN_WINDOW_MS = 6000
/** precizia presupusă când proba nu o are (jurnale vechi), m */
const DEFAULT_ACC = 15

const hav = (a: SpeedFix, b: SpeedFix) => {
  const r = Math.PI / 180
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

const plausible = (v: number) => v >= 0 && v <= MAX_MS
const agree = (a: SpeedFix, b: SpeedFix) => Math.abs(a.spd - b.spd) <= MAX_CHANGE * (Math.abs(b.t - a.t) / 1000) + 1

/** Viteza GPS a probei i, sau -1 dacă lipsește ori vecinii o contrazic. */
function gpsSpeed(xs: readonly SpeedFix[], i: number): number {
  const x = xs[i]
  if (!plausible(x.spd)) return -1
  let neighbours = 0
  for (const k of [i - 1, i + 1]) {
    const o = xs[k]
    if (!o || !plausible(o.spd) || Math.abs(o.t - x.t) > NEAR_MS) continue
    if (agree(x, o)) return x.spd
    neighbours++
  }
  return neighbours ? -1 : x.spd
}

/** Cât a mers sigur mașina în jurul probei i, din poziții; -1 = nu se poate spune. */
function positionSpeed(xs: readonly SpeedFix[], i: number): number {
  let a = i
  let b = i
  while (a > 0 && xs[i].t - xs[a - 1].t <= HALF_WINDOW_MS) a--
  while (b < xs.length - 1 && xs[b + 1].t - xs[i].t <= HALF_WINDOW_MS) b++
  const span = xs[b].t - xs[a].t
  if (b - a < 3 || span < MIN_WINDOW_MS) return -1
  const steps: number[] = []
  for (let k = a + 1; k <= b; k++) {
    const dt = (xs[k].t - xs[k - 1].t) / 1000
    if (dt <= 0) return -1
    steps.push(hav(xs[k - 1], xs[k]) / dt)
  }
  const mean = steps.reduce((x, y) => x + y, 0) / steps.length
  if (steps.some((v) => v < mean * 0.6 || v > mean * 1.4)) return -1
  const v = (hav(xs[a], xs[b]) - (xs[a].acc ?? DEFAULT_ACC) - (xs[b].acc ?? DEFAULT_ACC)) / (span / 1000)
  return plausible(v) ? v : -1
}

/** Viteza măsurată la fiecare probă, m/s; -1 = necunoscută. */
export function measuredSpeeds(xs: readonly SpeedFix[]): number[] {
  return xs.map((_, i) => {
    const gps = gpsSpeed(xs, i)
    const pos = positionSpeed(xs, i)
    // pozițiile dau un minim: corectează GPS-ul doar când a rămas clar în urmă
    return pos > (gps < 0 ? 0 : gps * 1.15 + 1) ? pos : gps
  })
}

/** Proba cu viteza cea mai mare, sau null dacă nu s-a măsurat niciuna. */
export function topSpeed(xs: readonly SpeedFix[]): { v: number; i: number } | null {
  let best: { v: number; i: number } | null = null
  measuredSpeeds(xs).forEach((v, i) => {
    if (v >= 0 && (!best || v > best.v)) best = { v, i }
  })
  return best
}

/**
 * Ora adevărată a unei probe GPS. Când telefonul e ocupat, probele ajung în JavaScript târziu și
 * grămadă; cu ora sosirii se pierdeau sau păreau lipite. Folosim ora probei, mutată pe ceasul
 * telefonului cu cea mai mică întârziere văzută.
 */
export class FixClock {
  private offset: number | null = null
  time(stamp: number | null | undefined, now: number): number {
    if (stamp == null || !Number.isFinite(stamp)) return now
    const d = now - stamp
    // ceas potrivit între timp (sau prima probă, uneori una veche din memorie)
    if (this.offset == null || d < this.offset || d - this.offset > 60_000) this.offset = d
    return Math.min(now, stamp + this.offset)
  }
}
