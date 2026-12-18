/**
 * Jurnalul brut al răspunsurilor OBD: un rând pe valoare primită, cu timpul cererii și al
 * răspunsului pe ceasul monoton (nu sare la schimbarea orei / NTP) și latența. Contractul de
 * date e în docs/schema.md (`raw/obd.csv`): virgulă, punct zecimal, câmp gol = lipsă, coloana
 * `q` pentru calitate. Ținut în memorie (ultimele ~40 000 de rânduri, ≈ 30–60 min la ritmul
 * obișnuit), din el se scrie obd.csv în pachetul de probă al clipului.
 */

const perf: { now?: () => number } | undefined = (globalThis as { performance?: { now?: () => number } }).performance

/** Ceasul monoton, în nanosecunde (de la pornirea aplicației). Nu se dă înapoi și nu sare. */
export function monoNs(): number {
  return Math.round((perf?.now ? perf.now() : Date.now()) * 1e6)
}

export type ObdRowQ = '' | 'invalid' | 'stale'

export interface ObdRow {
  tReq: number
  /** 0 = fără răspuns (timeout) */
  tResp: number
  /** ora de perete la răspuns (pentru căutarea pe intervalul unui clip) */
  wall: number
  mode: string
  pid: string
  raw: string
  key: string
  /** null = lipsă (nu NaN: în fișiere nu ajunge niciodată NaN) */
  value: number | null
  unit: string
  q: ObdRowQ
}

const MAX = 40_000
const rows: ObdRow[] = []

export function logObdRow(r: ObdRow) {
  rows.push(r)
  if (rows.length > MAX + 2000) rows.splice(0, rows.length - MAX)
}

export function clearObdRows() {
  rows.length = 0
}

export function obdRowsBetween(fromWall: number, toWall: number): ObdRow[] {
  return rows.filter((r) => r.wall >= fromWall && r.wall <= toWall)
}

/** Unitatea de stocare (SI unde contează): viteza în m/s; restul ca în tabelul PID-urilor. */
export function toStorage(key: string, value: number, unit: string): [number, string] {
  if (unit === 'km/h') return [Math.round((value / 3.6) * 1000) / 1000, 'm/s']
  if (unit === '°C') return [value, 'degC']
  return [value, unit]
}

const num = (v: number | null) => (v == null || !Number.isFinite(v) ? '' : String(Math.round(v * 1000) / 1000))

/** CSV-ul din docs/schema.md: un rând pe valoare; răspunsurile cu mai multe PID-uri au același t_req/t_resp. */
export function obdCsv(list: ObdRow[]): string {
  const head = 't_req_mono_ns,t_resp_mono_ns,latency_ms,mode,pid,raw_hex,key,value,unit,q'
  const out = [head]
  for (const r of list) {
    const lat = r.tResp ? Math.round((r.tResp - r.tReq) / 2e6) : null
    out.push([r.tReq, r.tResp || '', num(lat), r.mode, r.pid, r.raw, r.key, num(r.value), r.unit, r.q].join(','))
  }
  return out.join('\n') + '\n'
}
