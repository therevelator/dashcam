import type { ObdKey } from './pids'

/**
 * Istoricul scurt al valorilor OBD, în memorie: ultimele 20 de minute pentru fiecare cheie,
 * în buffere circulare de lungime fixă (fără alocări la fiecare citire). Din el se desenează
 * graficele de pe ecranul OBD și se scriu valorile în traseul clipului (pentru overlay).
 */

const KEEP_MS = 20 * 60_000
/** ~6 citiri/s pentru cele rapide, 20 de minute */
const CAP = 7200

interface Ring {
  t: Float64Array
  v: Float32Array
  /** următoarea poziție de scris */
  head: number
  size: number
}

const rings = new Map<ObdKey, Ring>()

export function pushHistory(key: ObdKey, value: number, at = Date.now()) {
  if (!Number.isFinite(value)) return
  let r = rings.get(key)
  if (!r) {
    r = { t: new Float64Array(CAP), v: new Float32Array(CAP), head: 0, size: 0 }
    rings.set(key, r)
  }
  r.t[r.head] = at
  r.v[r.head] = value
  r.head = (r.head + 1) % CAP
  if (r.size < CAP) r.size++
}

export function clearHistory() {
  rings.clear()
}

/** Iterează valorile dintre `from` și `to`, în ordine. */
function each(key: ObdKey, from: number, to: number, fn: (t: number, v: number) => void) {
  const r = rings.get(key)
  if (!r || !r.size) return
  const first = (r.head - r.size + CAP) % CAP
  for (let i = 0; i < r.size; i++) {
    const k = (first + i) % CAP
    const t = r.t[k]
    if (t < from) continue
    if (t > to) break
    fn(t, r.v[k])
  }
}

export interface Series {
  /** câte o coloană pe interval: media (null = fără date în coloană) */
  avg: (number | null)[]
  min: number | null
  max: number | null
  mean: number | null
  last: number | null
}

/**
 * Valorile din ultimele `windowMs`, comprimate în `cols` coloane (media pe coloană), plus
 * minimul, maximul și media pe toată fereastra. Ieftin: o trecere prin buffer.
 */
export function series(key: ObdKey, windowMs: number, cols: number, now = Date.now()): Series {
  const from = Math.max(now - windowMs, now - KEEP_MS)
  const span = windowMs / cols
  const sum = new Float64Array(cols)
  const cnt = new Uint16Array(cols)
  let min = Infinity
  let max = -Infinity
  let total = 0
  let n = 0
  let last: number | null = null
  each(key, from, now, (t, v) => {
    const c = Math.min(cols - 1, Math.max(0, Math.floor((t - (now - windowMs)) / span)))
    sum[c] += v
    cnt[c]++
    if (v < min) min = v
    if (v > max) max = v
    total += v
    n++
    last = v
  })
  const avg: (number | null)[] = new Array(cols)
  for (let i = 0; i < cols; i++) avg[i] = cnt[i] ? sum[i] / cnt[i] : null
  return { avg, min: n ? min : null, max: n ? max : null, mean: n ? total / n : null, last }
}

/** Valorile pe secundă (ultima din fiecare secundă) dintre `start` și `end`, pentru traseul clipului. */
export function perSecond(key: ObdKey, start: number, end: number): (number | null)[] {
  const secs = Math.max(0, Math.ceil((end - start) / 1000))
  const out: (number | null)[] = new Array(secs).fill(null)
  let any = false
  each(key, start, end, (t, v) => {
    const s = Math.floor((t - start) / 1000)
    if (s >= 0 && s < secs) {
      out[s] = v
      any = true
    }
  })
  if (!any) return []
  // golurile scurte (PID-uri lente, citite la 2 s) se umplu cu ultima valoare, cel mult 5 s
  let lastV: number | null = null
  let lastS = -99
  for (let s = 0; s < secs; s++) {
    if (out[s] != null) {
      lastV = out[s]
      lastS = s
    } else if (lastV != null && s - lastS <= 5) out[s] = lastV
  }
  return out
}

export const historyKeys = () => [...rings.keys()]

/**
 * Valorile OBD pe secundă dintr-un interval, pentru traseul clipului (deci pentru overlay):
 * cheile date (cele de pe ecranul principal, citite des). null = nimic citit în interval.
 */
export function trackData(keys: readonly ObdKey[], start: number, end: number): { keys: ObdKey[]; rows: (number | null)[][] } | null {
  const cols = keys.map((k) => perSecond(k, start, end))
  const used = keys.filter((_, i) => cols[i].length)
  const usedCols = cols.filter((c) => c.length)
  if (!used.length) return null
  const secs = Math.max(...usedCols.map((c) => c.length))
  const rows: (number | null)[][] = []
  for (let s = 0; s < secs; s++) rows.push(usedCols.map((c) => (c[s] == null ? null : Math.round((c[s] as number) * 100) / 100)))
  return { keys: used, rows }
}

// ---- jurnalul OBD al călătoriei: toate valorile citite, la 2 s, pentru raportul PDF / CSV ----

const LOG_EVERY_MS = 2000
/** 14 h la 2 s */
const LOG_MAX = 25_200
/** [timp absolut, indexul cheii, valoarea, indexul cheii, valoarea, …] (doar valorile proaspete) */
const log: number[][] = []
const logKeys: ObdKey[] = []
let lastLogAt = 0

/** Notează valorile proaspete de acum (cheamă-l des: scrie cel mult o dată la 2 s). */
export function logValues(values: Partial<Record<ObdKey, number>>, at: Partial<Record<ObdKey, number>>, now = Date.now()) {
  if (now - lastLogAt < LOG_EVERY_MS) return
  const row: number[] = [now]
  for (const k of Object.keys(values) as ObdKey[]) {
    const v = values[k]
    const t = at[k] ?? 0
    if (v == null || !Number.isFinite(v) || now - t > 12_000) continue
    let i = logKeys.indexOf(k)
    if (i < 0) i = logKeys.push(k) - 1
    row.push(i, Math.round(v * 100) / 100)
  }
  if (row.length < 3) return
  lastLogAt = now
  log.push(row)
  if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX)
}

export interface ObdTripLog {
  /** cheile care au cel puțin o valoare, în ordinea coloanelor */
  keys: ObdKey[]
  /** [ms de la start, valoare cheia 0 sau null, …] */
  rows: (number | null)[][]
}

/** Valorile OBD dintre `start` și `end` (null = n-a existat conexiune cu mașina în interval). */
export function obdLogBetween(start: number, end: number): ObdTripLog | null {
  const rows = log.filter((r) => r[0] >= start && r[0] <= end)
  if (!rows.length) return null
  const used = new Set<number>()
  for (const r of rows) for (let i = 1; i < r.length; i += 2) used.add(r[i])
  const idx = [...used].sort((a, b) => a - b)
  const col = new Map(idx.map((k, c) => [k, c]))
  return {
    keys: idx.map((i) => logKeys[i]),
    rows: rows.map((r) => {
      const out: (number | null)[] = new Array(idx.length + 1).fill(null)
      out[0] = r[0] - start
      for (let i = 1; i < r.length; i += 2) out[(col.get(r[i]) ?? 0) + 1] = r[i + 1]
      return out
    }),
  }
}
