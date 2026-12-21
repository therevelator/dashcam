import type { TeleTuple } from './telemetry'

/** Istoricul de tangaj și ruliu al unui drum / clip: cifrele și graficul (același în aplicație și în PDF). */

export const PITCH = 5
export const ROLL = 6
type Axis = typeof PITCH | typeof ROLL

export interface AngleStats {
  avg: number
  min: number
  max: number
  /** momentele, ms de la start */
  minAt: number
  maxAt: number
}

export function angleStats(tele: readonly TeleTuple[], axis: Axis): AngleStats | null {
  let n = 0
  let sum = 0
  const s: AngleStats = { avg: 0, min: Infinity, max: -Infinity, minAt: 0, maxAt: 0 }
  for (const p of tele) {
    const v = p[axis]
    if (v == null) continue
    n++
    sum += v
    if (v < s.min) {
      s.min = v
      s.minAt = p[0]
    }
    if (v > s.max) {
      s.max = v
      s.maxAt = p[0]
    }
  }
  if (!n) return null
  s.avg = sum / n
  return s
}

export const deg = (v: number) => {
  const r = Math.round(v * 10) / 10
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}°`
}

export interface AngleChart {
  /** media pe fiecare coloană (linia) și intervalul min–max din ea (banda), ca drumuri SVG */
  line: string
  band: string
  lo: number
  hi: number
  /** înălțimea liniei de 0°, null dacă nu intră în grafic */
  zero: number | null
}

/** scara arată cel puțin atâtea grade, ca tremurul de zecimi să nu pară înclinare */
const MIN_SPAN = 6

export function angleChart(tele: readonly TeleTuple[], axis: Axis, span: number, w: number, h: number): AngleChart | null {
  const n = Math.max(1, Math.min(120, Math.ceil(tele.length / 2)))
  const cols = new Array<{ sum: number; n: number; min: number; max: number } | undefined>(n)
  let lo = Infinity
  let hi = -Infinity
  for (const p of tele) {
    const v = p[axis]
    if (v == null) continue
    const i = Math.max(0, Math.min(n - 1, Math.floor((p[0] / Math.max(1, span)) * n)))
    const c = (cols[i] ??= { sum: 0, n: 0, min: v, max: v })
    c.sum += v
    c.n++
    c.min = Math.min(c.min, v)
    c.max = Math.max(c.max, v)
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  if (cols.filter(Boolean).length < 2) return null
  const grow = Math.max(0.5, (MIN_SPAN - (hi - lo)) / 2)
  lo = Math.floor(lo - grow)
  hi = Math.ceil(hi + grow)
  const X = (i: number) => (((i + 0.5) / n) * w).toFixed(1)
  const Y = (v: number) => (h * (1 - (v - lo) / (hi - lo))).toFixed(1)
  let line = ''
  let band = ''
  for (let i = 0; i < n; i++) {
    if (!cols[i]) continue
    // o bucată fără goluri = o linie și o bandă închisă
    let e = i
    while (e + 1 < n && cols[e + 1]) e++
    const run = Array.from({ length: e - i + 1 }, (_, k) => ({ x: X(i + k), c: cols[i + k]! }))
    line += run.map(({ x, c }, k) => `${k ? 'L' : 'M'}${x},${Y(c.sum / c.n)}`).join('')
    band += `${run.map(({ x, c }, k) => `${k ? 'L' : 'M'}${x},${Y(c.max)}`).join('')}${run.reverse().map(({ x, c }) => `L${x},${Y(c.min)}`).join('')}Z`
    i = e
  }
  return { line, band, lo, hi, zero: lo <= 0 && hi >= 0 ? +Y(0) : null }
}
