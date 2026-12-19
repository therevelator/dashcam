import { monoAtWall, type ClockAnchor } from './clockCore'

/**
 * Contractul de date `dashcam.data` v1 (docs/schema.md): fișiere versionate pentru telemetrie,
 * OBD, GPS și evenimente, cu `null` (JSON) / câmp gol (CSV) pentru valorile lipsă.
 *
 * Reguli:
 * - fiecare fișier are versiunea schemei (`schema` în JSON, comentariu `# schema=` pe primul rând în
 *   CSV); MINOR = câmpuri noi opționale (cititorii ignoră ce nu cunosc), MAJOR = sens schimbat;
 * - NaN / Infinity / undefined nu ajung NICIODATĂ în fișiere: devin `null` sau câmp gol;
 * - lipsă ≠ zero: 0 se scrie doar când chiar e 0;
 * - unități SI în fișierele de date (m/s, m/s², °C, V); km/h și g doar în exporturile „pentru oameni”;
 * - prima coloană e mereu `t_mono_ns` (ceasul monoton, clock.ts); datele vechi, scrise doar cu
 *   Date.now(), au `t_mono_ns` gol și păstrează `t_wall_ms`.
 *
 * Pur (fără React Native): testat în tools/foundation/check_foundation.mts.
 */

export const SCHEMA = {
  manifest: 'dashcam.manifest/1.0',
  event: 'dashcam.event/1.0',
  gnss: 'dashcam.gnss/1.0',
  vehicle: 'dashcam.vehicle/1.0',
} as const

export const G = 9.80665

export type Quality = 'ok' | 'stale' | 'invalid' | 'interp' | 'dr' | 'nodata' | 'timeout'

/** număr valid sau null (NaN, Infinity, undefined, null -> null) */
export function num(v: unknown, decimals?: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  if (decimals == null) return v
  const f = 10 ** decimals
  return Math.round(v * f) / f
}

/** copie adâncă în care orice număr invalid devine null (JSON.stringify ar scrie null oricum pentru NaN,
 * dar cheile cu undefined ar dispărea: le păstrăm explicit ca null) */
export function jsonSafe<T>(v: T): T {
  if (typeof v === 'number') return (Number.isFinite(v) ? v : null) as T
  if (v === undefined) return null as T
  if (Array.isArray(v)) return v.map(jsonSafe) as T
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = jsonSafe(x)
    return out as T
  }
  return v
}

/** un câmp CSV: lipsă -> gol, boolean -> 0/1, text cu virgulă / ghilimele -> între ghilimele */
export function csvField(v: unknown, decimals?: number): string {
  if (v == null) return ''
  if (typeof v === 'boolean') return v ? '1' : '0'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return ''
    return decimals == null ? String(v) : v.toFixed(decimals)
  }
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export interface CsvColumn {
  name: string
  /** zecimale fixe (docs/schema.md §5); lipsă = cum vine */
  dec?: number
}

/** CSV-ul contractului: `# schema=…` pe primul rând, antet, separator `,`, zecimale cu `.` */
export function csvDoc(schema: string, cols: readonly CsvColumn[], rows: readonly (readonly unknown[])[]): string {
  const out = [`# schema=${schema}`, cols.map((c) => c.name).join(',')]
  for (const r of rows) out.push(cols.map((c, i) => csvField(r[i], c.dec)).join(','))
  return out.join('\n') + '\n'
}

/** JSON Lines: un obiect pe rând, fără NaN */
export const jsonl = (records: readonly unknown[]) => records.map((r) => JSON.stringify(jsonSafe(r))).join('\n') + (records.length ? '\n' : '')

/** `t_mono_ns` întreg pentru o oră de perete, din ancore; null = date vechi, fără ancore */
export function monoOf(anchors: readonly ClockAnchor[] | undefined, wallMs: number): number | null {
  if (!anchors?.length) return null
  const m = monoAtWall(anchors, wallMs)
  return m == null ? null : Math.round(m)
}

// ---- GPS ----

/** [ms de la start, lat, lon, viteză m/s sau -1, altitudine m sau -9999, direcție grade sau -1] (ClipTrack) */
export type GnssTuple = readonly [number, number, number, number, number?, number?]

const GNSS_COLS: CsvColumn[] = [
  { name: 't_mono_ns' },
  { name: 't_wall_ms' },
  { name: 'lat', dec: 6 },
  { name: 'lon', dec: 6 },
  { name: 'alt_m', dec: 1 },
  { name: 'speed_mps', dec: 2 },
  { name: 'course_deg', dec: 1 },
  { name: 'q' },
]

export function gnssCsv(start: number, samples: readonly GnssTuple[], anchors?: readonly ClockAnchor[]): string {
  const rows = samples.map(([ms, lat, lon, spd, alt, hdg]) => {
    const wall = start + ms
    return [
      monoOf(anchors, wall),
      wall,
      num(lat),
      num(lon),
      alt == null || alt === -9999 ? null : num(alt),
      spd == null || spd < 0 ? null : num(spd),
      hdg == null || hdg < 0 ? null : num(hdg),
      null,
    ]
  })
  return csvDoc(SCHEMA.gnss, GNSS_COLS, rows)
}

// ---- dinamica vehiculului (din telemetria g, 5/s) ----

/** [ms de la start, față/spate g, lateral g (+dreapta), vertical g, orizontal g] (TeleTuple) */
export type VehicleTuple = readonly [number, number, number, number, number?]

const VEHICLE_COLS: CsvColumn[] = [
  { name: 't_mono_ns' },
  { name: 't_wall_ms' },
  { name: 'a_long', dec: 3 },
  { name: 'a_lat', dec: 3 },
  { name: 'a_vert', dec: 3 },
  { name: 'a_horiz', dec: 3 },
  { name: 'q' },
]

/** în m/s² (SI), cadrul mașinii FRU: +față, +dreapta, +sus */
export function vehicleCsv(start: number, tele: readonly VehicleTuple[], anchors?: readonly ClockAnchor[]): string {
  const ms2 = (g: number | undefined) => (g == null || !Number.isFinite(g) ? null : g * G)
  const rows = tele.map(([ms, lon, lat, vert, horiz]) => {
    const wall = start + ms
    return [monoOf(anchors, wall), wall, ms2(lon), ms2(lat), ms2(vert), ms2(horiz), null]
  })
  return csvDoc(SCHEMA.vehicle, VEHICLE_COLS, rows)
}

// ---- OBD ----
// raw/obd.csv (un rând pe răspuns, t_req/t_resp mono) îl scrie src/lib/obd/obdLog.ts: același contract.

// ---- evenimente ----

export type EventType =
  | 'harsh_brake'
  | 'harsh_accel'
  | 'harsh_corner'
  | 'impact'
  | 'possible_accident'
  | 'pothole'
  | 'speed_bump'
  | 'overspeed_episode'
  | 'stop_violation'
  | 'fatigue_risk'
  | 'tsr_limit_change'
  | 'obd_disconnect'
  | 'obd_dtc'
  | 'degrade'
  | 'clock_jump'
  | 'mount_moved'
  | 'manual_save'
  | 'other'

export interface EventRecord {
  schema: typeof SCHEMA.event
  id: string
  type: EventType
  t_mono_ns: number | null
  t_wall_ms: number
  t_start_mono_ns: number | null
  t_end_mono_ns: number | null
  pos: { lat: number | null; lon: number | null; h_acc_m: number | null } | null
  speed_mps: number | null
  algo: string | null
  confidence: number | null
  values: Record<string, number | null>
  context: Record<string, unknown>
  clip: { file: string; offset_s: number | null } | null
}

/** Plicul comun al unui eveniment; câmpurile lipsă sunt `null`, nu dispar. */
export function eventRecord(
  type: EventType,
  f: Partial<Omit<EventRecord, 'schema' | 'type'>> & { t_wall_ms: number },
  seq = 0,
): EventRecord {
  const d = new Date(f.t_wall_ms)
  const p2 = (n: number) => String(n).padStart(2, '0')
  const id =
    f.id ??
    `ev_${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}_${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}_${String(seq).padStart(4, '0')}`
  return jsonSafe({
    schema: SCHEMA.event,
    id,
    type,
    t_mono_ns: f.t_mono_ns ?? null,
    t_wall_ms: f.t_wall_ms,
    t_start_mono_ns: f.t_start_mono_ns ?? null,
    t_end_mono_ns: f.t_end_mono_ns ?? null,
    pos: f.pos ?? null,
    speed_mps: f.speed_mps ?? null,
    algo: f.algo ?? null,
    confidence: f.confidence ?? null,
    values: f.values ?? {},
    context: f.context ?? {},
    clip: f.clip ?? null,
  })
}

// ---- manifest ----

export interface StreamInfo {
  requested_hz: number | null
  measured_hz: number | null
  present: boolean
  [k: string]: unknown
}

export interface Manifest {
  schema: typeof SCHEMA.manifest
  trip_id: string
  app: { version: string; platform: string; build: string }
  device: { model: string | null; os: string | null }
  clock: { source: string; anchors: ClockAnchor[] }
  streams: Record<string, StreamInfo>
  algorithms: Record<string, string>
  files: string[]
}

/** `trip_id` = YYYYMMDD-HHMMSS (ora locală la start) + 4 hex aleatorii */
export function tripId(startWallMs: number, rnd = Math.random()): string {
  const d = new Date(startWallMs)
  const p2 = (n: number) => String(n).padStart(2, '0')
  const hex = Math.floor(rnd * 0x10000)
    .toString(16)
    .padStart(4, '0')
  return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}-${hex}`
}

export function manifest(m: Omit<Manifest, 'schema'>): Manifest {
  return jsonSafe({ schema: SCHEMA.manifest, ...m })
}
