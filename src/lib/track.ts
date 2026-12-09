import { File } from 'expo-file-system'
import { SIGNS } from './signs'
import { toUri } from './storage-paths'

/**
 * Traseul GPS: o probă pe secundă, ținută în memorie pentru ultimele ore. La închiderea
 * unui segment scriem lângă clip un fișier `NUME.json` cu probele din intervalul lui.
 * Din el desenăm traseul pe hartă și ardem ștampila (viteză + coordonate) în clip.
 */
export interface TrackSample {
  /** timpul absolut, ms */
  t: number
  lat: number
  lon: number
  /** m/s, -1 = necunoscută */
  spd: number
  /** altitudine m, NaN = necunoscută */
  alt: number
  /** direcție grade, -1 = necunoscută */
  hdg: number
}

export interface ClipTrack {
  v: 1
  /** începutul și sfârșitul clipului, ms */
  start: number
  end: number
  /** [ms de la start, lat, lon, viteză m/s sau -1, altitudine m (opțional), direcție grade sau -1 (opțional)] */
  samples: TrackTuple[]
  /** forța g (abaterea de la 1g, maximul pe ~250 ms): [ms de la start, g]; lipsește la clipurile vechi */
  g?: [number, number][]
  /** semnele de circulație recunoscute: [ms de la start, text] (opțional) */
  signs?: [number, string][]
  /** numerele de înmatriculare găsite în clip: [ms de la start, număr] (doar local, opțional) */
  plates?: [number, string][]
  /** overlay-ul e deja arș în clipul ăsta (ștampila la salvare) */
  stamped?: boolean
}

export type TrackTuple = [number, number, number, number, number?, number?]

const MAX_SAMPLES = 6 * 3600
const buffer: TrackSample[] = []

export function pushSample(
  lat: number,
  lon: number,
  speed: number | null,
  altitude: number | null = null,
  heading: number | null = null,
) {
  const t = Date.now()
  const last = buffer[buffer.length - 1]
  // GPS-ul poate raporta mai des de 1/s; păstrăm cel mult o probă la 900 ms
  if (last && t - last.t < 900) return
  buffer.push({
    t,
    lat,
    lon,
    spd: speed != null && speed >= 0 ? speed : -1,
    alt: altitude ?? NaN,
    hdg: heading != null && heading >= 0 ? heading : -1,
  })
  if (buffer.length > MAX_SAMPLES) buffer.splice(0, buffer.length - MAX_SAMPLES)
}

const MAX_G = 4 * 6 * 3600
const gBuffer: { t: number; g: number }[] = []

/** O probă de forță g (maximul pe fereastra ei); o scrie useGLog cât timp înregistrăm. */
export function pushG(g: number) {
  gBuffer.push({ t: Date.now(), g })
  if (gBuffer.length > MAX_G) gBuffer.splice(0, gBuffer.length - MAX_G)
}

function gBetween(start: number, end: number): [number, number][] {
  const out: [number, number][] = []
  for (const s of gBuffer) {
    if (s.t < start) continue
    if (s.t > end) break
    out.push([s.t - start, +s.g.toFixed(2)])
  }
  return out
}

// ---- semne de circulație: evenimente cu timp, pentru ștampilă ----
const signBuffer: { t: number; label: string }[] = []

/** Un semn recunoscut acum (se cheamă o dată pe semn nou, nu pe fiecare cadru). */
export function pushSign(label: string) {
  signBuffer.push({ t: Date.now(), label })
  if (signBuffer.length > 2000) signBuffer.splice(0, signBuffer.length - 2000)
}

function signsBetween(start: number, end: number): [number, string][] {
  const out: [number, string][] = []
  // semnele rămân valabile până apare altul: luăm ultima limită și ultimul alt semn de dinaintea
  // clipului (cel mult 30 de minute, ca să nu tragem semne dintr-un drum vechi)
  const isLimit = (l: string) => SIGNS.some((s) => s.label === l && !!s.limit)
  let lastLimit: { t: number; label: string } | undefined
  let lastOther: { t: number; label: string } | undefined
  for (const s of signBuffer) {
    if (s.t < start) {
      if (start - s.t > 30 * 60_000) continue
      if (isLimit(s.label)) lastLimit = s
      else lastOther = s
    } else if (s.t <= end) out.push([s.t - start, s.label])
  }
  const before = [lastLimit, lastOther].filter((x): x is { t: number; label: string } => !!x).sort((a, b) => a.t - b.t)
  out.unshift(...before.map((s) => [s.t - start, s.label] as [number, string]))
  return out
}

/** Probele dintre start și end, plus ultima de dinainte (ca ștampila să aibă poziție din prima secundă). */
export function samplesBetween(start: number, end: number): TrackSample[] {
  const out: TrackSample[] = []
  let before: TrackSample | undefined
  for (const s of buffer) {
    if (s.t < start) before = s
    else if (s.t <= end) out.push(s)
    else break
  }
  if (before && start - before.t < 10_000) out.unshift({ ...before, t: start })
  return out
}

/** Calea fișierului de traseu pentru un clip: același nume, extensia .json */
export const trackPathFor = (clipPathOrUri: string) => clipPathOrUri.replace(/\.(mp4|mov)$/i, '.json')

export function writeTrack(clipPath: string, start: number, end: number) {
  try {
    const samples = samplesBetween(start, end).map(
      (s) =>
        [
          s.t - start,
          +s.lat.toFixed(6),
          +s.lon.toFixed(6),
          +s.spd.toFixed(2),
          Number.isFinite(s.alt) ? +s.alt.toFixed(1) : -9999,
          Math.round(s.hdg),
        ] as TrackTuple,
    )
    const g = gBetween(start, end)
    const signs = signsBetween(start, end)
    const track: ClipTrack = {
      v: 1,
      start,
      end,
      samples,
      ...(g.length ? { g } : {}),
      ...(signs.length ? { signs } : {}),
    }
    new File(toUri(trackPathFor(clipPath))).write(JSON.stringify(track))
  } catch (e) {
    console.warn('Nu am putut scrie traseul', e)
  }
}

export function readTrack(clipPathOrUri: string): ClipTrack | null {
  try {
    const f = new File(toUri(trackPathFor(clipPathOrUri)))
    if (!f.exists) return null
    const t = JSON.parse(f.textSync()) as ClipTrack
    return t?.v === 1 ? t : null
  } catch {
    return null
  }
}

export const hasRoute = (t: ClipTrack | null) => !!t && t.samples.length >= 2

/** Completează fișierul de traseu al clipului (ex. numerele găsite, „are overlay”). */
export function updateTrack(clipPathOrUri: string, patch: Partial<ClipTrack>): boolean {
  try {
    const t = readTrack(clipPathOrUri)
    if (!t) return false
    new File(toUri(trackPathFor(clipPathOrUri))).write(JSON.stringify({ ...t, ...patch }))
    return true
  } catch {
    return false
  }
}

/** Ultima probă GPS (pentru locația unui eveniment din jurnal). */
export function lastSample(): TrackSample | undefined {
  return buffer[buffer.length - 1]
}

/** Vârfurile de forță g peste `min` între start și end (absolut, ms), cel mult unul pe secundă. */
export function gPeaks(start: number, end: number, min: number): [number, number][] {
  const out: [number, number][] = []
  for (const s of gBuffer) {
    if (s.t < start) continue
    if (s.t > end) break
    if (s.g < min) continue
    const last = out[out.length - 1]
    if (last && s.t - last[0] < 1000) {
      if (s.g > last[1]) last[1] = +s.g.toFixed(2)
    } else out.push([s.t, +s.g.toFixed(2)])
  }
  return out
}

/** Forța g maximă între start și end. */
export function gMax(start: number, end: number): number {
  let m = 0
  for (const s of gBuffer) {
    if (s.t < start) continue
    if (s.t > end) break
    if (s.g > m) m = s.g
  }
  return +m.toFixed(2)
}

/** Semnele recunoscute între start și end: [timp absolut, text]. */
export function signsIn(start: number, end: number): [number, string][] {
  return signBuffer.filter((s) => s.t >= start && s.t <= end).map((s) => [s.t, s.label])
}
