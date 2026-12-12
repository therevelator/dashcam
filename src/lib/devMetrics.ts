import { useSyncExternalStore } from 'react'
import { DEV_TOOLS } from './device'

/**
 * Valori afișate în Setări → Developer mode (doar build-ul de test). Oricine poate împinge:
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
