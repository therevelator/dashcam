/**
 * Baza de timp unică (partea pură, fără React Native; testată în tools/foundation).
 *
 * Trei ceasuri, ținute separat (docs/sensors-obd-audit.md §3, docs/schema.md):
 * - `t_mono_ns`: monoton, nu sare niciodată înapoi. Android `SystemClock.elapsedRealtimeNanos()`
 *   (aceeași bază ca `SensorEvent.timestamp`), iPhone `ProcessInfo.systemUptime` (aceeași bază ca
 *   CoreMotion). Folosit pentru ordine, diferențe, jerk, alinierea semnalelor.
 * - `t_wall_ms`: ceasul telefonului (`Date.now()`), doar pentru afișare și nume de fișiere. Poate sări
 *   (NTP, fus orar, schimbat de mână).
 * - `t_gps_ms`: ora din fixul GPS, când ceasul telefonului e greșit.
 *
 * Legătura dintre ele: înregistrări `clock_anchor` (mono ↔ wall ↔ gps), scrise la pornire, la fiecare
 * 60 s și la orice salt al ceasului telefonului. Ora reală a unui moment mono se reconstituie prin
 * interpolare între ancore.
 */

export interface ClockAnchor {
  t_mono_ns: number
  t_wall_ms: number
  /** ora GPS la același moment (null = fără fix GPS recent) */
  t_gps_ms: number | null
  tz: string
}

export const NS_PER_MS = 1_000_000
/** salt al ceasului telefonului față de cel monoton peste care scriem `clock_jump` */
export const CLOCK_JUMP_MS = 1000
/** cât de des scriem o ancoră nouă */
export const ANCHOR_EVERY_MS = 60_000

/** diferența wall − mono (ms): constantă cât timp ceasul telefonului nu sare */
export const wallOffsetMs = (a: { t_mono_ns: number; t_wall_ms: number }) => a.t_wall_ms - a.t_mono_ns / NS_PER_MS

/** salt (ms) între două ancore; 0 dacă ceasul telefonului a mers la fel cu cel monoton */
export function clockJumpMs(prev: ClockAnchor, next: ClockAnchor): number {
  const d = wallOffsetMs(next) - wallOffsetMs(prev)
  return Math.abs(d) >= CLOCK_JUMP_MS ? d : 0
}

/** indicele ultimei ancore cu t_mono_ns ≤ mono (ancorele sunt în ordine), sau -1 */
function anchorBefore(anchors: readonly ClockAnchor[], mono: number): number {
  let lo = 0
  let hi = anchors.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (anchors[mid].t_mono_ns <= mono) {
      best = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return best
}

/**
 * Ora de perete pentru un moment monoton: offset-ul ultimei ancore dinainte (după un salt de ceas,
 * momentele de după folosesc noul offset, cele de dinainte pe cel vechi). null = fără ancore.
 */
export function wallAt(anchors: readonly ClockAnchor[], mono: number): number | null {
  if (!anchors.length) return null
  const i = anchorBefore(anchors, mono)
  const a = anchors[i < 0 ? 0 : i]
  return mono / NS_PER_MS + wallOffsetMs(a)
}

/**
 * Ora GPS pentru un moment monoton: offset-ul celei mai apropiate ancore cu GPS (ora GPS nu sare,
 * deci și o ancoră mai veche e bună). null = nicio ancoră cu GPS.
 */
export function gpsAt(anchors: readonly ClockAnchor[], mono: number): number | null {
  let best: ClockAnchor | null = null
  for (const a of anchors) {
    if (a.t_gps_ms == null) continue
    if (!best || Math.abs(a.t_mono_ns - mono) < Math.abs(best.t_mono_ns - mono)) best = a
  }
  return best ? mono / NS_PER_MS + (best.t_gps_ms! - best.t_mono_ns / NS_PER_MS) : null
}

/** Momentul monoton pentru o oră de perete (pentru datele vechi, scrise doar cu Date.now()). */
export function monoAtWall(anchors: readonly ClockAnchor[], wall: number): number | null {
  if (!anchors.length) return null
  // ancora a cărei oră de perete e cea mai apropiată, înainte
  let a = anchors[0]
  for (const x of anchors) if (x.t_wall_ms <= wall) a = x
  return Math.round((wall - wallOffsetMs(a)) * NS_PER_MS)
}

/**
 * Aliniază timestamp-urile native ale unui senzor la ceasul monoton. expo-sensors dă `timestamp` în
 * secunde, din baza senzorului: pe Android de obicei elapsedRealtime (ca monoNs), dar pe unele
 * telefoane uptimeMillis sau altceva. Prima probă decide: dacă e la mai mult de 1 s de monoNs, se
 * învață offset-ul; se reînvață dacă deriva depășește iar 1 s (de ex. după somnul telefonului).
 */
export class SensorAligner {
  private offsetNs = 0
  private known = false
  private last = 0
  /** offset-ul curent (ns): 0 = baza senzorului e chiar ceasul monoton */
  get offset() {
    return this.offsetNs
  }
  /** `tsSec` = timestamp-ul nativ (s); `nowNs` = monoNs() la primire */
  align(tsSec: number | undefined, nowNs: number): number {
    let t: number
    if (tsSec == null || !Number.isFinite(tsSec) || tsSec <= 0) t = nowNs
    else {
      const raw = tsSec * 1e9
      if (!this.known || Math.abs(raw + this.offsetNs - nowNs) > 1e9) {
        this.offsetNs = Math.abs(raw - nowNs) > 1e9 ? nowNs - raw : 0
        this.known = true
      }
      t = raw + this.offsetNs
      // proba nu poate fi din viitor (doar întârziată de bridge)
      if (t > nowNs) t = nowNs
    }
    if (t < this.last) t = this.last
    this.last = t
    return t
  }
}
