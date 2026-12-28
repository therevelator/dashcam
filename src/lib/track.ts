import { File } from 'expo-file-system'
import { SIGNS } from './signs'
import { getSettings } from './settings'
import { type TeleTuple, teleBetween } from './telemetry'
import { toUri } from './storage-paths'
import { trackData } from './obd/history'
import { chainSegment } from './integrity'
import type { ObdKey } from './obd/pids'
import { t as tr } from '../i18n'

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
  /** precizia poziției, m */
  acc?: number
  /** limita de viteză aplicată în momentul ăsta (semn sau hartă, ca pe ecran), km/h; 0 = necunoscută */
  lim: number
}

export interface ClipTrack {
  v: 1
  /** începutul și sfârșitul clipului, ms */
  start: number
  end: number
  /**
   * [ms de la start, lat, lon, viteză m/s sau -1, altitudine m (opțional), direcție grade sau -1 (opțional),
   * limita aplicată km/h, 0 = necunoscută (opțional; lipsește la clipurile vechi)]
   */
  samples: TrackTuple[]
  /** forța g (abaterea de la 1g, maximul pe ~250 ms): [ms de la start, g]; lipsește la clipurile vechi */
  g?: [number, number][]
  /** telemetria (forța g pe axele mașinii, 5/s): [ms de la start, față/spate, stânga/dreapta, sus/jos, orizontal] */
  tele?: TeleTuple[]
  /** semnele de circulație recunoscute: [ms de la start, text] (opțional) */
  signs?: [number, string][]
  /** valorile OBD-II (cele de pe ecranul principal), câte un rând pe secundă de la start */
  obd?: { keys: ObdKey[]; rows: (number | null)[][] }
  /** numerele de înmatriculare găsite în clip: [ms de la start, număr] (doar local, opțional) */
  plates?: [number, string][]
  /** overlay-ul e deja arș în clipul ăsta (ștampila la salvare) */
  stamped?: boolean
  /**
   * fișier creat după, fără date GPS/senzori (ex. doar pentru numerele găsite într-un clip
   * care nu avea traseul salvat): start = ora din numele clipului, end = start
   */
  bare?: boolean
}

export type TrackTuple = [number, number, number, number, number?, number?, number?]

// 10 h la 1/s: jurnalul unui drum de 8 h are tot traseul (ținta: 8 h continuu)
const MAX_SAMPLES = 10 * 3600
const buffer: TrackSample[] = []

export function pushSample(
  lat: number,
  lon: number,
  speed: number | null,
  altitude: number | null = null,
  heading: number | null = null,
  /** limita de viteză aplicată acum (cea de pe ecran), km/h; 0 = necunoscută */
  limitKmh = 0,
  /** ora probei (nu a sosirii) și precizia ei */
  at: { t?: number; accuracy?: number | null } = {},
) {
  const t = at.t ?? Date.now()
  const last = buffer[buffer.length - 1]
  // GPS-ul poate raporta mai des de 1/s; păstrăm cel mult o probă la 800 ms
  if (last && t - last.t < 800) return
  buffer.push({
    t,
    lat,
    lon,
    spd: speed != null && speed >= 0 ? speed : -1,
    alt: altitude ?? NaN,
    hdg: heading != null && heading >= 0 ? heading : -1,
    lim: limitKmh > 0 ? Math.round(limitKmh) : 0,
    ...(at.accuracy != null && { acc: at.accuracy }),
  })
  if (buffer.length > MAX_SAMPLES) buffer.splice(0, buffer.length - MAX_SAMPLES)
}

/** probele de după `t`, pentru copia de siguranță a drumului */
export function samplesSince(t: number): TrackSample[] {
  let i = buffer.length
  while (i > 0 && buffer[i - 1].t > t) i--
  return buffer.slice(i)
}
/** probele unui drum neîncheiat, puse la loc la pornire (înaintea celor noi) */
export function restoreSamples(s: TrackSample[]) {
  // două drumuri neîncheiate se pun pe rând: cel normal, apoi traseul Offroad de după el
  if (s.length && (!buffer.length || s[0].t > buffer[buffer.length - 1].t)) for (const x of s.slice(-MAX_SAMPLES)) buffer.push(x)
}

const MAX_G = 4 * 10 * 3600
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

/**
 * Scriem întâi într-un .tmp și apoi mutăm peste: dacă aplicația e omorâtă în timpul scrierii
 * (oprire, fundal), nu rămâne un JSON tăiat pe jumătate care face clipul „fără date”.
 */
function writeJson(clipPathOrUri: string, data: ClipTrack) {
  const dest = new File(toUri(trackPathFor(clipPathOrUri)))
  const tmp = new File(dest.uri + '.tmp')
  try {
    if (tmp.exists) tmp.delete()
    tmp.writeSync(JSON.stringify(data))
    tmp.moveSync(dest, { overwrite: true })
  } catch (e) {
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
    // a doua șansă: scriere directă
    dest.writeSync(JSON.stringify(data))
    console.warn('Traseu scris direct (mutarea .tmp a eșuat)', e)
  }
}

/** Rescrie traseul unui clip (retenția scoate din el datele vechi). */
export function rewriteTrack(clipPathOrUri: string, data: ClipTrack) {
  writeJson(clipPathOrUri, data)
}

/** Calea fișierului de traseu pentru un clip: același nume, extensia .json */
export const trackPathFor = (clipPathOrUri: string) => clipPathOrUri.replace(/\.(mp4|mov)$/i, '.json')

export function writeTrack(clipPath: string, start: number, end: number) {
  // amprenta clipului în lanțul de integritate (în fundal; salvarea clipului așteaptă după ea)
  chainSegment(clipPath, start, end)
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
          s.lim ?? 0,
        ] as TrackTuple,
    )
    const g = gBetween(start, end)
    const signs = signsBetween(start, end)
    const tele = getSettings().sensors.telemetry ? teleBetween(start, end) : []
    const ob = getSettings().obd
    const obd = ob.enabled ? trackData(ob.hudKeys ?? [], start, end) : null
    const track: ClipTrack = {
      v: 1,
      start,
      end,
      samples,
      ...(g.length ? { g } : {}),
      ...(tele.length ? { tele } : {}),
      ...(signs.length ? { signs } : {}),
      ...(obd ? { obd } : {}),
    }
    writeJson(clipPath, track)
  } catch (e) {
    console.warn('Traseul nu a putut fi salvat', e)
  }
}

export type TrackState = 'ok' | 'missing' | 'corrupt' | 'error'

export interface TrackInfo {
  track: ClipTrack | null
  state: TrackState
  /** calea fișierului .json căutat */
  path: string
  /** mărimea fișierului (dacă există) */
  size?: number
  /** mesajul erorii (JSON stricat / citire eșuată) */
  detail?: string
}

/** Citește fișierul de traseu și spune și DE CE nu merge (pentru ecranul de detalii). */
export function trackInfo(clipPathOrUri: string): TrackInfo {
  const path = toUri(trackPathFor(clipPathOrUri))
  try {
    const f = new File(path)
    if (!f.exists) return { track: null, state: 'missing', path }
    const size = f.size ?? 0
    let t: ClipTrack
    try {
      t = JSON.parse(f.textSync()) as ClipTrack
    } catch (e) {
      return { track: null, state: 'corrupt', path, size, detail: (e as Error).message }
    }
    if (t?.v !== 1 || !Array.isArray(t.samples)) {
      return { track: null, state: 'corrupt', path, size, detail: tr('format necunoscut (v={0})', { 0: String(t?.v) }) }
    }
    return { track: t, state: 'ok', path, size }
  } catch (e) {
    return { track: null, state: 'error', path, detail: (e as Error).message }
  }
}

export function readTrack(clipPathOrUri: string): ClipTrack | null {
  return trackInfo(clipPathOrUri).track
}

/** Ora de început din numele clipului (LOOP_20261209_144533.mp4 / IMPACT_… / PARCARE_…). */
export function startFromName(clipPathOrUri: string): number | null {
  const name = decodeURIComponent(clipPathOrUri.split('/').pop() ?? '')
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(name)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
  return Number.isFinite(d.getTime()) ? d.getTime() : null
}

export const hasRoute = (t: ClipTrack | null) => !!t && t.samples.length >= 2

/**
 * Completează fișierul de traseu al clipului (ex. numerele găsite, „are overlay”). Dacă clipul
 * n-are fișier (sau e stricat), îl creăm „gol” (bare), ca numerele găsite să nu se piardă.
 */
export function updateTrack(clipPathOrUri: string, patch: Partial<ClipTrack>): boolean {
  try {
    let t = readTrack(clipPathOrUri)
    if (!t) {
      // clipul a dispărut între timp (ex. bucla l-a șters): nu lăsăm un .json orfan
      if (!new File(toUri(clipPathOrUri)).exists) return false
      const start = startFromName(clipPathOrUri) ?? Date.now()
      t = { v: 1, start, end: start, samples: [], bare: true }
    }
    writeJson(clipPathOrUri, { ...t, ...patch })
    return true
  } catch (e) {
    console.warn('Traseul nu a putut fi completat', e)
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
