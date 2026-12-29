/**
 * Analize pe traseul salvat (probe GPS ~1/s): porțiunile de aglomerație și accelerarea pe parcurs.
 * Pur, fără React / Expo: se poate testa în Node.
 *
 * Punctul de traseu e cel din jurnal / fișierul clipului: [ms de la start, lat, lon, viteză m/s sau -1, ...].
 */
export type RoutePoint = readonly (number | undefined)[]

/** o porțiune de mers bară la bară */
export interface Jam {
  /** ms de la startul traseului */
  from: number
  to: number
  /** metri parcurși în porțiune */
  distance: number
  /** m/s, distanța / durata porțiunii (cu opririle din ea) */
  avg: number
  /** ms stați pe loc în porțiune */
  stoppedMs: number
  lat: number
  lon: number
  endLat: number
  endLon: number
}

/** sub atât (media pe un minut) considerăm aglomerație */
export const JAM_KMH = 15
const STILL = 0.8 // m/s, ~3 km/h: sub atât e pe loc
const WIN_MS = 30_000 // ±30 s în jurul fiecărui punct
const MIN_JAM_MS = 2 * 60_000
const MIN_JAM_M = 150
const MERGE_GAP_MS = 60_000
const GAP_MS = 60_000 // gaură în GPS: rupe porțiunea

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const r = Math.PI / 180
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)))
}

const T = (p: RoutePoint) => p[0] as number
const LAT = (p: RoutePoint) => p[1] as number
const LON = (p: RoutePoint) => p[2] as number

/** viteza fiecărui punct: din GPS, altfel din distanța față de punctul anterior */
export function pointSpeeds(r: readonly RoutePoint[]): number[] {
  return r.map((p, i) => {
    const v = p[3] as number
    if (v != null && v >= 0) return v
    const q = r[i - 1]
    if (!q) return 0
    const dt = (T(p) - T(q)) / 1000
    return dt > 0 ? hav(LAT(q), LON(q), LAT(p), LON(p)) / dt : 0
  })
}

/**
 * Porțiunile aglomerate: media pe ±30 s sub JAM_KMH, cel puțin 2 minute și 150 m parcurși.
 * Opririle lungi „curate” (parcat, benzinărie) nu intră: capetele stătute se taie și trebuie
 * să fi fost mers efectiv (stop-and-go), nu doar stat. `pauses` (ms de la start) = parcat între două
 * porțiuni de mers: rupe aglomerația, altfel pauza de la magazin se aduna la ea.
 */
export function findJams(r: readonly RoutePoint[], pauses: readonly { from: number; to: number }[] = []): Jam[] {
  const n = r.length
  if (n < 3) return []
  const v = pointSpeeds(r)
  // distanța cumulată, doar din mers (zgomotul GPS-ului pe loc nu adună metri)
  const cd = new Array<number>(n).fill(0)
  for (let i = 1; i < n; i++) {
    const dt = (T(r[i]) - T(r[i - 1])) / 1000
    const d = hav(LAT(r[i - 1]), LON(r[i - 1]), LAT(r[i]), LON(r[i]))
    const ok = dt > 0 && dt * 1000 <= GAP_MS && d / dt < 70 && v[i] >= STILL
    cd[i] = cd[i - 1] + (ok ? d : 0)
  }
  // media pe fereastră în jurul fiecărui punct
  const slow = new Array<boolean>(n).fill(false)
  const paused = r.map((p) => pauses.some((x) => T(p) >= x.from && T(p) <= x.to))
  let lo = 0
  let hi = 0
  for (let i = 0; i < n; i++) {
    while (T(r[i]) - T(r[lo]) > WIN_MS) lo++
    if (hi < i) hi = i
    while (hi + 1 < n && T(r[hi + 1]) - T(r[i]) <= WIN_MS) hi++
    const span = (T(r[hi]) - T(r[lo])) / 1000
    if (span < 20 || paused[i]) continue
    slow[i] = (cd[hi] - cd[lo]) / span < JAM_KMH / 3.6
  }
  // rulări de puncte lente, rupte la găuri de GPS
  const runs: [number, number][] = []
  let a = -1
  for (let i = 0; i < n; i++) {
    const gap = i > 0 && T(r[i]) - T(r[i - 1]) > GAP_MS
    if (a >= 0 && (gap || !slow[i])) {
      runs.push([a, i - 1])
      a = -1
    }
    if (slow[i] && a < 0) a = i
  }
  if (a >= 0) runs.push([a, n - 1])
  // lipim rulările apropiate (un semafor verde scurt nu „termină” aglomerația)
  const merged: [number, number][] = []
  for (const run of runs) {
    const last = merged[merged.length - 1]
    const noGap = last && !r.slice(last[1] + 1, run[0] + 1).some((p, k, arr) => k > 0 && T(p) - T(arr[k - 1]) > GAP_MS)
    const parked = last && pauses.some((x) => x.from < T(r[run[0]]) && x.to > T(r[last[1]]))
    if (last && noGap && !parked && T(r[run[0]]) - T(r[last[1]]) <= MERGE_GAP_MS) last[1] = run[1]
    else merged.push([...run])
  }
  const out: Jam[] = []
  for (let [i0, i1] of merged) {
    // capetele stătute (parcat la plecare / sosire) nu sunt aglomerație
    while (i0 < i1 && v[i0] < STILL) i0++
    while (i1 > i0 && v[i1] < STILL) i1--
    const ms = T(r[i1]) - T(r[i0])
    const dist = cd[i1] - cd[i0]
    if (ms < MIN_JAM_MS || dist < MIN_JAM_M) continue
    let stoppedMs = 0
    for (let i = i0 + 1; i <= i1; i++) if (v[i] < STILL) stoppedMs += Math.min(GAP_MS, T(r[i]) - T(r[i - 1]))
    out.push({
      from: T(r[i0]),
      to: T(r[i1]),
      distance: dist,
      avg: dist / (ms / 1000),
      stoppedMs,
      lat: LAT(r[i0]),
      lon: LON(r[i0]),
      endLat: LAT(r[i1]),
      endLon: LON(r[i1]),
    })
  }
  return out
}

export interface AccelProfile {
  /** pe coloane: [cea mai mare accelerare, cea mai mare frânare (negativă)], în g */
  cols: [number, number][]
  maxAccel: { g: number; t: number; lat: number; lon: number } | null
  maxBrake: { g: number; t: number; lat: number; lon: number } | null
  /** secunde cu accelerare / frânare peste 0,25 g */
  hardAccelS: number
  hardBrakeS: number
}

const G = 9.81
/** peste atât (≈0,9 g) e zgomot de GPS, nu mașină */
const MAX_A = 9

/**
 * Accelerarea / frânarea din viteza GPS (Δv pe ~2 s), pe `ncols` coloane. Merge pe orice drum
 * cu GPS, fără senzori calibrați; telemetria din accelerometru (Forța g) rămâne mai fină.
 */
export function accelProfile(r: readonly RoutePoint[], ncols = 80): AccelProfile {
  const cols: [number, number][] = Array.from({ length: ncols }, () => [0, 0] as [number, number])
  const res: AccelProfile = { cols, maxAccel: null, maxBrake: null, hardAccelS: 0, hardBrakeS: 0 }
  if (r.length < 3) return res
  const t0 = T(r[0])
  const span = Math.max(1, T(r[r.length - 1]) - t0)
  for (let i = 2; i < r.length; i++) {
    const p = r[i]
    const q = r[i - 2]
    const v1 = p[3] as number
    const v0 = q[3] as number
    if (v1 == null || v0 == null || v1 < 0 || v0 < 0) continue
    const dt = (T(p) - T(q)) / 1000
    if (dt < 1 || dt > 4) continue
    const acc = (v1 - v0) / dt
    if (Math.abs(acc) > MAX_A) continue
    const g = acc / G
    const c = Math.min(ncols - 1, Math.floor(((T(p) - t0) / span) * ncols))
    if (g > cols[c][0]) cols[c][0] = g
    if (g < cols[c][1]) cols[c][1] = g
    const at = { g: Math.abs(g), t: T(p), lat: LAT(p), lon: LON(p) }
    if (g > 0 && (!res.maxAccel || at.g > res.maxAccel.g)) res.maxAccel = at
    if (g < 0 && (!res.maxBrake || at.g > res.maxBrake.g)) res.maxBrake = at
    const step = (T(p) - T(r[i - 1])) / 1000
    if (step > 0 && step <= 3) {
      if (g >= 0.25) res.hardAccelS += step
      else if (g <= -0.25) res.hardBrakeS += step
    }
  }
  res.hardAccelS = Math.round(res.hardAccelS)
  res.hardBrakeS = Math.round(res.hardBrakeS)
  return res
}

/** peste atât (m/s, ~330 km/h) între două puncte e un salt de GPS, nu mers */
const JUMP_MS = 92
/** sub atât nu e salt, oricât de scurt e timpul (GPS care se recalează) */
const JUMP_M = 500
/** câte bucăți recente comparăm cu un punct nou */
const MAX_CHAINS = 8

/**
 * Traseul fără punctele stricate: coordonate lipsă / NaN / 0,0 și salturile de GPS. Un singur salt
 * făcea harta să încadreze o zonă goală, cu drumul cât un punct.
 *
 * Punctele se leagă în bucăți în care s-a putut ajunge din aproape în aproape; rămâne cea mai lungă.
 * Așa nu contează unde e greșeala: și o poziție veche raportată minute în șir la pornire cade.
 */
export function cleanRoute<T extends RoutePoint>(r: readonly T[]): T[] {
  // ultima folosită e prima
  const chains: T[][] = []
  let best: T[] = []
  for (const p of r) {
    const t = p[0]
    const lat = p[1]
    const lon = p[2]
    if (t == null || lat == null || lon == null) continue
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue
    if (Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6) continue
    const i = chains.findIndex((c) => {
      const q = c[c.length - 1]
      const d = hav(LAT(q), LON(q), lat, lon)
      return d <= JUMP_M || d / Math.max(1, (t - T(q)) / 1000) <= JUMP_MS
    })
    const chain = i >= 0 ? chains[i] : []
    chain.push(p)
    if (i !== 0) {
      if (i > 0) chains.splice(i, 1)
      chains.unshift(chain)
      if (chains.length > MAX_CHAINS) chains.pop()
    }
    if (chain.length > best.length) best = chain
  }
  return best
}
