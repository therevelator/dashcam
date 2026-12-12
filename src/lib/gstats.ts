import type { TeleTuple } from './telemetry'

/** Cifrele de forță g ale unui drum, din telemetrie. */
export interface GStats {
  /** axa „înainte” era învățată (avem față/spate și stânga/dreapta) */
  axes: boolean
  maxBrake: number
  maxAccel: number
  maxLeft: number
  maxRight: number
  maxVert: number
  maxHoriz: number
  /** momentele (ms de la start) */
  brakeAt: number
  accelAt: number
  /** secunde peste 0,3 g frânare / accelerare / lateral */
  hardBrakeS: number
  hardAccelS: number
  hardTurnS: number
  /** „netețea” condusului: media forței orizontale la mers, g */
  smooth: number
}

export function gStats(tele: TeleTuple[]): GStats {
  let axes = false
  const s: GStats = {
    axes: false,
    maxBrake: 0,
    maxAccel: 0,
    maxLeft: 0,
    maxRight: 0,
    maxVert: 0,
    maxHoriz: 0,
    brakeAt: 0,
    accelAt: 0,
    hardBrakeS: 0,
    hardAccelS: 0,
    hardTurnS: 0,
    smooth: 0,
  }
  let sum = 0
  for (const [t, lon, lat, vert, hor] of tele) {
    if (lon || lat) axes = true
    if (-lon > s.maxBrake) {
      s.maxBrake = -lon
      s.brakeAt = t
    }
    if (lon > s.maxAccel) {
      s.maxAccel = lon
      s.accelAt = t
    }
    if (-lat > s.maxLeft) s.maxLeft = -lat
    if (lat > s.maxRight) s.maxRight = lat
    s.maxVert = Math.max(s.maxVert, Math.abs(vert))
    const h = hor ?? Math.hypot(lon, lat)
    s.maxHoriz = Math.max(s.maxHoriz, h)
    if (-lon >= 0.3) s.hardBrakeS++
    if (lon >= 0.3) s.hardAccelS++
    if (Math.abs(lat) >= 0.3) s.hardTurnS++
    sum += h
  }
  s.axes = axes
  s.smooth = tele.length ? sum / tele.length : 0
  return s
}

/** Coloane pentru grafice: valoarea cu semn cea mai mare în modul din fiecare coloană. */
export function gColumns(tele: TeleTuple[], idx: 1 | 2 | 3 | 4, cols = 80): number[] {
  if (tele.length < 2) return []
  const span = Math.max(1, tele[tele.length - 1][0] - tele[0][0])
  const out = new Array<number>(cols).fill(0)
  for (const p of tele) {
    const c = Math.min(cols - 1, Math.floor(((p[0] - tele[0][0]) / span) * cols))
    const v = p[idx] ?? 0
    if (Math.abs(v) > Math.abs(out[c])) out[c] = v
  }
  return out
}
