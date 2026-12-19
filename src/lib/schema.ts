/**
 * Versioned local data contract & serializers (v1).
 * Pure TypeScript (no React Native dependencies) so it can be verified in Node.
 */

export const SCHEMA_VERSION = 1

export const TELEMETRY_CSV_HEADER =
  'schema_v,ms,at_ms,mono_ns,lon_g,lat_g,vert_g,horiz_g,speed_ms,lat,lon,alt_m,head_deg,acc_m,speed_src'

export const OBD_CSV_HEADER = 'schema_v,ms,mono_ns,pid,raw_hex,value,unit,quality,rtt_ms'

export type SignalKind = 'raw' | 'derived'
export type SpeedSource = 'gps' | 'obd' | 'none'
export type ObdSampleQuality = 'ok' | 'stale' | 'hold'

export interface TelemetrySample {
  /** Segment-relative time (ms) */
  ms: number
  /** Wall-clock epoch time (ms) */
  atMs: number | null
  /** Monotonic clock (ns) for IMU/GPS/OBD fusion */
  monoNs: number | null
  /** Longitudinal G (+accel, -brake), derived via VehicleFrame */
  lonG: number | null
  /** Lateral G (+right), derived via VehicleFrame */
  latG: number | null
  /** Vertical G (+up), derived via VehicleFrame */
  vertG: number | null
  /** Total horizontal G magnitude */
  horizG: number | null
  /** Speed in m/s (raw GPS or OBD) */
  speedMs: number | null
  /** Latitude (deg) */
  lat: number | null
  /** Longitude (deg) */
  lon: number | null
  /** Altitude (m) */
  altM: number | null
  /** Heading (deg 0..360) */
  headDeg: number | null
  /** Horizontal GPS accuracy (m) */
  accM: number | null
  /** Speed source */
  speedSrc: SpeedSource
}

export interface ObdSample {
  ms: number
  monoNs: number | null
  pid: string
  rawHex: string
  value: number | null
  unit: string
  quality: ObdSampleQuality
  rttMs: number | null
}

export interface EvidenceManifestFile {
  name: string
  sha256: string
  bytes: number
}

export interface EvidenceManifest {
  schemaVersion: number
  createdAt: string
  verified: boolean
  files: EvidenceManifestFile[]
}

/** Filters out null, undefined, NaN, and Infinity before writing CSV. */
export function sanitizeCsvNumber(v: number | null | undefined, decimals?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return ''
  return decimals !== undefined ? v.toFixed(decimals) : String(v)
}

function csvEscape(s: string): string {
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export function serializeTelemetryCsvRow(row: TelemetrySample): string {
  return [
    String(SCHEMA_VERSION),
    sanitizeCsvNumber(row.ms, 0),
    sanitizeCsvNumber(row.atMs, 0),
    sanitizeCsvNumber(row.monoNs, 0),
    sanitizeCsvNumber(row.lonG, 3),
    sanitizeCsvNumber(row.latG, 3),
    sanitizeCsvNumber(row.vertG, 3),
    sanitizeCsvNumber(row.horizG, 3),
    sanitizeCsvNumber(row.speedMs, 2),
    sanitizeCsvNumber(row.lat, 6),
    sanitizeCsvNumber(row.lon, 6),
    sanitizeCsvNumber(row.altM, 1),
    sanitizeCsvNumber(row.headDeg, 1),
    sanitizeCsvNumber(row.accM, 1),
    row.speedSrc,
  ].join(',')
}

export function serializeObdCsvRow(row: ObdSample): string {
  return [
    String(SCHEMA_VERSION),
    sanitizeCsvNumber(row.ms, 0),
    sanitizeCsvNumber(row.monoNs, 0),
    csvEscape(row.pid),
    csvEscape(row.rawHex),
    sanitizeCsvNumber(row.value, 3),
    csvEscape(row.unit),
    row.quality,
    sanitizeCsvNumber(row.rttMs, 0),
  ].join(',')
}

export function parseCsvNumber(cell: string): number | null {
  const t = cell.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export function parseTelemetryCsvRow(line: string): TelemetrySample | null {
  const cols = line.split(',')
  if (cols.length < 15) return null
  const ms = parseCsvNumber(cols[1])
  if (ms === null) return null
  const src = cols[14]?.trim()
  const speedSrc: SpeedSource = src === 'gps' || src === 'obd' ? src : 'none'
  return {
    ms,
    atMs: parseCsvNumber(cols[2]),
    monoNs: parseCsvNumber(cols[3]),
    lonG: parseCsvNumber(cols[4]),
    latG: parseCsvNumber(cols[5]),
    vertG: parseCsvNumber(cols[6]),
    horizG: parseCsvNumber(cols[7]),
    speedMs: parseCsvNumber(cols[8]),
    lat: parseCsvNumber(cols[9]),
    lon: parseCsvNumber(cols[10]),
    altM: parseCsvNumber(cols[11]),
    headDeg: parseCsvNumber(cols[12]),
    accM: parseCsvNumber(cols[13]),
    speedSrc,
  }
}
