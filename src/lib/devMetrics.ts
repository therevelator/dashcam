import { useSyncExternalStore } from 'react'
import { DEV_TOOLS } from './device'

/**
 * Valori afișate în Setări → Sistem → Developer mode (doar build-ul de test). Oricine poate împinge:
 * devSet('Semne: inferență', '23 ms'). În APK-ul public e no-op.
 */
const values = new Map<string, { value: string; at: number }>()
let version = 0
const listeners = new Set<() => void>()

export function devSet(key: string, value: string | number) {
  if (!DEV_TOOLS) return
  values.set(key, { value: String(value), at: Date.now() })
  version++
  listeners.forEach((l) => l())
}

export function useDevMetrics(): [string, { value: string; at: number }][] {
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => version,
  )
  return [...values.entries()].sort(([a], [b]) => a.localeCompare(b))
}

// ---- ultimele erori (console.warn / console.error / notificările de eroare) ----
const errors: { t: number; text: string }[] = []
let errVersion = 0
const errListeners = new Set<() => void>()

export function devError(text: string) {
  if (!DEV_TOOLS) return
  errors.unshift({ t: Date.now(), text: text.slice(0, 400) })
  if (errors.length > 30) errors.length = 30
  errVersion++
  errListeners.forEach((l) => l())
}

export function useDevErrors() {
  useSyncExternalStore(
    (l) => {
      errListeners.add(l)
      return () => errListeners.delete(l)
    },
    () => errVersion,
  )
  return errors
}

let consoleHooked = false
/** Prinde console.warn / console.error în lista de erori (o singură dată, doar în build-ul de test). */
export function hookConsole() {
  if (!DEV_TOOLS || consoleHooked) return
  consoleHooked = true
  const fmt = (a: unknown[]) =>
    a.map((x) => (x instanceof Error ? `${x.name}: ${x.message}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')
  for (const k of ['warn', 'error'] as const) {
    const orig = console[k].bind(console)
    console[k] = (...a: unknown[]) => {
      try {
        devError(`${k === 'error' ? '✖' : '⚠'} ${fmt(a)}`)
      } catch {}
      orig(...a)
    }
  }
}

// ---- segmentele buclei: cadrele reale din fișier și pauza dintre clipuri ----
let lastSegEnd = 0

/** Un segment s-a închis: numără cadrele din fișier (nativ, în fundal) și pauza față de cel dinainte. */
export function devSegmentClosed(path: string, startedAt: number, frameStats: (p: string) => Promise<FrameInfo | null>) {
  if (!DEV_TOOLS) return
  const now = Date.now()
  if (lastSegEnd && startedAt >= lastSegEnd - 5000 && startedAt - lastSegEnd < 60_000)
    devSet('Segmente: pauză între clipuri', `${Math.max(0, startedAt - lastSegEnd)} ms (ceas JS)`)
  lastSegEnd = now
  void frameStats(path).then((f) => {
    if (!f || !f.frames) return
    devSet('Segment: cadre / fps', `${f.frames} / ${(f.fps ?? 0).toFixed(1)} fps`)
    devSet('Segment: cadre pierdute', `${f.lostFrames ?? 0} (${f.gaps ?? 0} goluri, max ${(f.maxGapMs ?? 0).toFixed(0)} ms)`)
    if ((f.lostFrames ?? 0) > 0) devError(`Cadre pierdute: ${f.lostFrames} în ${path.split('/').pop()}`)
  })
}

export interface FrameInfo {
  frames: number
  fps?: number
  maxGapMs?: number
  gaps?: number
  lostFrames?: number
}
