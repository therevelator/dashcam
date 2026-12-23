import { gradesOf } from './overlay'
import { SIGNS } from './signs'
import { topSpeed } from './speedCore'
import type { ClipTrack } from './track'

/** Statisticile unui clip, din fișierul de traseu salvat lângă el (fără să atingem video-ul). */
export interface ClipStats {
  durationSec: number
  /** metri */
  distance: number
  /** m/s */
  maxSpeed: number
  avgSpeed: number
  /** secunde în mișcare (peste ~3 km/h) */
  movingSec: number
  altMin: number | null
  altMax: number | null
  /** urcare / coborâre totală, m */
  climb: number
  descent: number
  /** panta maximă la urcare / coborâre, % */
  gradeUp: number | null
  gradeDown: number | null
  gMax: number | null
  /** secunde peste limita recunoscută și depășirea maximă (km/h) */
  overLimitSec: number
  maxOverKmh: number
  signs: { ms: number; label: string }[]
  plates: { ms: number; text: string }[]
}

const NO_ALT = -9999

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function clipStats(t: ClipTrack): ClipStats {
  const s = t.samples
  let distance = 0
  const maxSpeed = topSpeed(s.map((p) => ({ t: p[0], lat: p[1], lon: p[2], spd: p[3] })))?.v ?? 0
  let moving = 0
  for (let i = 0; i < s.length; i++) {
    if (i > 0) {
      const d = hav(s[i - 1][1], s[i - 1][2], s[i][1], s[i][2])
      const dt = (s[i][0] - s[i - 1][0]) / 1000
      if (dt > 0 && dt < 30 && d / dt < 70) {
        distance += d
        if (d / dt > 0.8) moving += dt
      }
    }
  }

  // altitudinea: netezită pe ±3 s, ca să nu adunăm zgomotul GPS-ului la urcare
  const alts = s.map((x) => (x[4] != null && x[4] !== NO_ALT ? x[4] : null))
  const smooth = alts.map((_, i) => {
    const w = alts.slice(Math.max(0, i - 3), i + 4).filter((a): a is number => a != null)
    return w.length >= 3 ? w.reduce((a, b) => a + b, 0) / w.length : null
  })
  const valid = smooth.filter((a): a is number => a != null)
  let climb = 0
  let descent = 0
  let ref: number | null = null
  for (const a of smooth) {
    if (a == null) continue
    if (ref == null) ref = a
    // pragul de 3 m taie oscilațiile
    else if (a - ref >= 3) {
      climb += a - ref
      ref = a
    } else if (ref - a >= 3) {
      descent += ref - a
      ref = a
    }
  }
  const grades = gradesOf(s).filter((g): g is number => g != null)

  // limita: ultima limită văzută până la fiecare probă
  const signs = (t.signs ?? []).map(([ms, label]) => ({ ms, label }))
  let overLimitSec = 0
  let maxOverKmh = 0
  let limit = 0
  let k = 0
  for (const x of s) {
    while (k < signs.length && signs[k].ms <= x[0]) {
      const info = SIGNS.find((i) => i.label === signs[k].label)
      if (info?.limit) limit = info.limit
      else if (info?.endsLimit) limit = 0
      k++
    }
    // clipurile noi: limita aplicată e chiar în probă (semn sau hartă, ca pe ecran)
    const lim = x[6] ?? limit
    if (lim > 0 && x[3] >= 0) {
      const over = x[3] * 3.6 - lim
      if (over > 0) {
        overLimitSec++
        maxOverKmh = Math.max(maxOverKmh, over)
      }
    }
  }

  const g = t.g ?? []
  return {
    durationSec: Math.round((t.end - t.start) / 1000),
    distance,
    maxSpeed,
    // ca la călătorii: distanța / toată durata clipului (opririle intră în medie)
    avgSpeed: t.end > t.start ? distance / ((t.end - t.start) / 1000) : 0,
    movingSec: Math.round(moving),
    altMin: valid.length ? Math.min(...valid) : null,
    altMax: valid.length ? Math.max(...valid) : null,
    climb,
    descent,
    gradeUp: grades.length ? Math.max(0, ...grades) : null,
    gradeDown: grades.length ? Math.min(0, ...grades) : null,
    gMax: g.length ? Math.max(...g.map((x) => x[1])) : null,
    overLimitSec,
    maxOverKmh,
    signs: signs.filter((x) => x.ms >= 0),
    plates: (t.plates ?? []).map(([ms, text]) => ({ ms, text })),
  }
}
