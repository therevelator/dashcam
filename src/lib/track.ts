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
}

export interface ClipTrack {
  v: 1
  /** începutul și sfârșitul clipului, ms */
  start: number
  end: number
  /** [ms de la start, lat, lon, viteză m/s sau -1] */
  samples: [number, number, number, number][]
  /** forța g (abaterea de la 1g, maximul pe ~250 ms): [ms de la start, g]; lipsește la clipurile vechi */
  g?: [number, number][]
  /** semnele de circulație recunoscute: [ms de la start, text] (opțional) */
  signs?: [number, string][]
}

const MAX_SAMPLES = 6 * 3600
const buffer: TrackSample[] = []

export function pushSample(lat: number, lon: number, speed: number | null) {
  const t = Date.now()
  const last = buffer[buffer.length - 1]
  // GPS-ul poate raporta mai des de 1/s; păstrăm cel mult o probă la 900 ms
  if (last && t - last.t < 900) return
  buffer.push({ t, lat, lon, spd: speed != null && speed >= 0 ? speed : -1 })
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
  let before: { t: number; label: string } | undefined
  for (const s of signBuffer) {
    if (s.t < start) before = s
    else if (s.t <= end) out.push([s.t - start, s.label])
  }
  // semnul văzut chiar înainte de clip rămâne valabil la începutul lui
  if (before && start - before.t < 20_000) out.unshift([before.t - start, before.label])
  // limita de viteză e valabilă mai mult: luăm ultima de dinaintea clipului (cel mult 10 minute)
  const isLimit = (l: string) => SIGNS.some((s) => s.label === l && (s.limit || s.endsLimit))
  let lastLimit: { t: number; label: string } | undefined
  for (const s of signBuffer) {
    if (s.t >= start) break
    if (isLimit(s.label)) lastLimit = s
  }
  if (lastLimit && lastLimit !== before && start - lastLimit.t < 10 * 60_000) {
    out.unshift([lastLimit.t - start, lastLimit.label])
    out.sort((a, b) => a[0] - b[0])
  }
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
        [s.t - start, +s.lat.toFixed(6), +s.lon.toFixed(6), +s.spd.toFixed(2)] as [number, number, number, number],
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
