/**
 * Mod Supraveghere: logica alertelor (fără React, testabilă în Node).
 * - viteză: alertă după `holdSec` peste prag; episodul se încheie după 30 s sub prag, cu maximul atins;
 * - zonă (geofence): ieșire după 2 poziții la rând în afara razei (precizie bună), revenire sub 90% din rază;
 * - evenimente bruște: cel mult o alertă pe minut, cele din pauză se adună în următoarea.
 */

export const distKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)))
}

export type SpeedOut =
  | { kind: 'over'; kmh: number; limit: number }
  | { kind: 'end'; maxKmh: number; limit: number; durSec: number }
  | null

/** cât timp sub prag încheie un episod de viteză */
const SPEED_END_MS = 30_000
/** pauza minimă între două alerte de viteză (episoade diferite) */
const SPEED_COOLDOWN_MS = 3 * 60_000

export class SpeedWatch {
  private overSince = 0
  private alertedAt = 0
  private lastAlertAt = -Infinity
  private belowSince = 0
  private max = 0

  update(kmh: number | null, limit: number, holdSec: number, now = Date.now()): SpeedOut {
    if (!(limit > 0) || kmh == null) return null
    if (kmh > limit) {
      this.belowSince = 0
      if (!this.overSince) this.overSince = now
      this.max = Math.max(this.max, kmh)
      if (!this.alertedAt && now - this.overSince >= holdSec * 1000 && now - this.lastAlertAt >= SPEED_COOLDOWN_MS) {
        this.alertedAt = now
        this.lastAlertAt = now
        return { kind: 'over', kmh: Math.round(kmh), limit }
      }
      return null
    }
    if (!this.overSince) return null
    if (!this.belowSince) this.belowSince = now
    if (now - this.belowSince < SPEED_END_MS) return null
    const out: SpeedOut = this.alertedAt
      ? { kind: 'end', maxKmh: Math.round(this.max), limit, durSec: Math.round((this.belowSince - this.overSince) / 1000) }
      : null
    this.overSince = 0
    this.alertedAt = 0
    this.belowSince = 0
    this.max = 0
    return out
  }
}

export type ZoneOut = { kind: 'exit' | 'back'; km: number } | null

export class ZoneWatch {
  private outside = false
  private outCount = 0

  update(lat: number, lon: number, accuracy: number | null, cLat: number, cLon: number, radiusKm: number): ZoneOut {
    if (!(radiusKm > 0)) return null
    // poziții imprecise (tunel, interior) nu declanșează nimic
    if (accuracy != null && accuracy > 150) return null
    const km = distKm(lat, lon, cLat, cLon)
    if (!this.outside) {
      if (km > radiusKm) {
        this.outCount++
        if (this.outCount >= 2) {
          this.outside = true
          this.outCount = 0
          return { kind: 'exit', km }
        }
      } else this.outCount = 0
      return null
    }
    if (km < radiusKm * 0.9) {
      this.outside = false
      return { kind: 'back', km }
    }
    return null
  }

  /** zona nouă / mod repornit: de la zero */
  reset() {
    this.outside = false
    this.outCount = 0
  }
}

/** Evenimentele bruște: prima pleacă imediat, următoarele se adună cel mult un minut. */
export class HarshBatch {
  private lastAt = -Infinity
  private pending: string[] = []
  private readonly everyMs: number

  constructor(everyMs = 60_000) {
    this.everyMs = everyMs
  }

  /** întoarce textele de trimis acum (sau null = așteaptă) */
  push(text: string, now = Date.now()): string[] | null {
    this.pending.push(text)
    return this.flush(now)
  }

  flush(now = Date.now()): string[] | null {
    if (!this.pending.length || now - this.lastAt < this.everyMs) return null
    this.lastAt = now
    const out = this.pending
    this.pending = []
    return out
  }
}

/**
 * Link Google Maps cu traseul (cel mult 10 puncte, plecarea, sosirea și puncte intermediare egal
 * distanțate pe traseu): se deschide pe orice telefon, fără aplicație.
 */
export function routeMapsUrl(route: readonly (readonly [number, number, number, ...number[]])[], maxPts = 10): string | null {
  if (route.length < 2) return null
  const n = Math.min(maxPts, route.length)
  const pts: string[] = []
  for (let i = 0; i < n; i++) {
    const p = route[Math.round((i * (route.length - 1)) / (n - 1))]
    const s = `${p[1].toFixed(5)},${p[2].toFixed(5)}`
    if (pts[pts.length - 1] !== s) pts.push(s)
  }
  return pts.length >= 2 ? `https://www.google.com/maps/dir/${pts.join('/')}` : null
}
