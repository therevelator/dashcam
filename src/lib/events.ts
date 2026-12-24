import { debugLog } from './debugLog'
import { devError } from './devMetrics'
type Listener = (msg: string, kind: 'info' | 'save' | 'error') => void
const listeners = new Set<Listener>()

/** Mesaje scurte afișate ca toast pe ecranul principal. */
export function notify(msg: string, kind: 'info' | 'save' | 'error' = 'info') {
  if (kind === 'error') devError(msg)
  debugLog(kind === 'error' ? 'E' : 'I', 'mesaj', msg)
  listeners.forEach((l) => l(msg, kind))
}

export function onNotify(l: Listener) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
