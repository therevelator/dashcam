import { nativeClock } from '../../modules/dashcam-storage/src'
import { ANCHOR_EVERY_MS, clockJumpMs, gpsAt, monoAtWall, NS_PER_MS, wallAt, type ClockAnchor } from './clockCore'

/**
 * Baza de timp unică pentru toate semnalele (vezi clockCore.ts pentru cele trei ceasuri).
 *
 * `monoNs()` e ieftin (fără apel nativ la fiecare probă): `performance.now()` din JS + un offset față
 * de ceasul nativ, resincronizat la 10 s. Pe Android `performance.now()` se oprește în somnul adânc
 * iar elapsedRealtime nu; resincronizarea prinde diferența, iar valoarea returnată nu scade niciodată.
 * Fără modulul nativ (build vechi): `performance.now()` simplu, sursa „js”.
 */

const SYNC_EVERY_NS = 10_000_000_000
/** ancore ținute în memorie: ~1 zi la una pe minut, plus salturile */
const MAX_ANCHORS = 1500
/** cât extrapolăm ora GPS de la ultimul fix */
const GPS_HOLD_NS = 120_000_000_000

const perfNs = (): number => {
  const p = (globalThis as { performance?: { now?: () => number } }).performance
  return (p?.now ? p.now() : Date.now()) * NS_PER_MS
}

let offsetNs = 0
let lastSyncPerf = Number.NEGATIVE_INFINITY
let lastOut = 0
let source: 'native' | 'js' = 'js'
const anchors: ClockAnchor[] = []
let lastGps: { gpsMs: number; mono: number } | null = null
const jumpListeners = new Set<(jumpMs: number, anchor: ClockAnchor) => void>()

let tzName = 'UTC'
try {
  tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
} catch {}

function sync(p: number) {
  lastSyncPerf = p
  const n = nativeClock()
  if (n) {
    offsetNs = n.monoNs - p
    source = 'native'
  }
}

function makeAnchor(mono: number): ClockAnchor {
  const gps = lastGps && mono - lastGps.mono <= GPS_HOLD_NS ? lastGps.gpsMs + (mono - lastGps.mono) / NS_PER_MS : null
  return { t_mono_ns: mono, t_wall_ms: Date.now(), t_gps_ms: gps != null ? Math.round(gps) : null, tz: tzName }
}

function pushAnchor(a: ClockAnchor) {
  const prev = anchors[anchors.length - 1]
  anchors.push(a)
  if (anchors.length > MAX_ANCHORS) anchors.splice(0, anchors.length - MAX_ANCHORS)
  const jump = prev ? clockJumpMs(prev, a) : 0
  if (jump) jumpListeners.forEach((l) => l(jump, a))
}

/** Momentul curent pe ceasul monoton, ns (număr JS: exact la ns până la ~104 zile de la pornirea telefonului). */
export function monoNs(): number {
  const p = perfNs()
  const resync = p - lastSyncPerf > SYNC_EVERY_NS
  if (resync) sync(p)
  // întreg: în CSV t_mono_ns e număr întreg (docs/schema.md)
  let t = Math.round(p + offsetNs)
  if (t < lastOut) t = lastOut
  lastOut = t
  if (resync) {
    // la fiecare resincronizare verificăm și saltul ceasului telefonului; ancoră nouă la 60 s sau la salt
    const prev = anchors[anchors.length - 1]
    const a = makeAnchor(t)
    if (!prev || clockJumpMs(prev, a) || t - prev.t_mono_ns >= ANCHOR_EVERY_MS * NS_PER_MS) pushAnchor(a)
  }
  return t
}

/** Sursa ceasului monoton: „native” (elapsedRealtime / systemUptime) sau „js” (build fără modulul nativ). */
export const clockSource = () => source

/** Ancorele mono ↔ wall ↔ gps de la pornirea aplicației (copie). */
export function clockAnchors(): ClockAnchor[] {
  monoNs()
  return anchors.slice()
}

/** Ancorele dintr-un interval mono (pentru manifestul unei călătorii), plus ultima dinainte. */
export function anchorsBetween(fromNs: number, toNs: number): ClockAnchor[] {
  monoNs()
  const out: ClockAnchor[] = []
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]
    const next = anchors[i + 1]
    if (a.t_mono_ns > toNs) break
    if (a.t_mono_ns >= fromNs || !next || next.t_mono_ns > fromNs) out.push(a)
  }
  return out
}

/** Ancorele care acoperă un interval de oră de perete (traseul unui clip), plus ultima dinainte. */
export function anchorsForWall(startMs: number, endMs: number): ClockAnchor[] {
  monoNs()
  const out: ClockAnchor[] = []
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]
    const next = anchors[i + 1]
    if (a.t_wall_ms > endMs + ANCHOR_EVERY_MS) break
    if (a.t_wall_ms >= startMs || !next || next.t_wall_ms > startMs) out.push(a)
  }
  return out
}

/** Momentul monoton pentru o oră de perete din sesiunea curentă (null = înainte de pornirea aplicației). */
export function monoOfWall(wallMs: number): number | null {
  if (!anchors.length || wallMs < anchors[0].t_wall_ms - ANCHOR_EVERY_MS) return null
  return monoAtWall(anchors, wallMs)
}

/** Ancoră nouă acum (început de călătorie, export). */
export function markAnchor(): ClockAnchor {
  const a = makeAnchor(monoNs())
  pushAnchor(a)
  return a
}

/** Ora de perete (ms) pentru un moment monoton, din ancore (nu din Date.now() de acum). */
export function wallOfMono(mono: number): number {
  return wallAt(anchors, mono) ?? Date.now() - (monoNs() - mono) / NS_PER_MS
}

/** Ora GPS (ms) pentru un moment monoton, null = fără fix GPS încă. */
export function gpsOfMono(mono: number): number | null {
  if (lastGps && Math.abs(mono - lastGps.mono) <= GPS_HOLD_NS) return Math.round(lastGps.gpsMs + (mono - lastGps.mono) / NS_PER_MS)
  return gpsAt(anchors, mono)
}

/** Fix GPS primit: ora GPS (`Location.timestamp`) la momentul mono de primire. */
export function noteGpsTime(gpsMs: number, mono: number) {
  if (!Number.isFinite(gpsMs) || gpsMs <= 0) return
  const first = !lastGps
  lastGps = { gpsMs, mono }
  if (first) markAnchor()
}

/** Ceasul telefonului a sărit (NTP, fus orar, schimbat de mână): `jumpMs` > 0 = înainte. */
export function onClockJump(l: (jumpMs: number, anchor: ClockAnchor) => void): () => void {
  jumpListeners.add(l)
  return () => {
    jumpListeners.delete(l)
  }
}

// prima ancoră la pornire
monoNs()
