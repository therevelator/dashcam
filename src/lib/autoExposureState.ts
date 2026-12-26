import { useSyncExternalStore } from 'react'

/**
 * Valoarea pusă acum de Auto, pentru pastila de pe ecran. Se schimbă de mai multe ori pe secundă: aici, nu în
 * starea ecranului camerei, ca să se redeseneze doar pastila.
 */
let shown = 0
const listeners = new Set<() => void>()

/** rotunjită la 0,1 EV, cum se și afișează */
export function showAutoEv(ev: number) {
  const v = Math.round(ev * 10) / 10 || 0
  if (v === shown) return
  shown = v
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const useAutoEv = () => useSyncExternalStore(subscribe, () => shown)
