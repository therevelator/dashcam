type Listener = (msg: string, kind: 'info' | 'save' | 'error') => void
const listeners = new Set<Listener>()

/** Mesaje scurte afișate ca toast pe ecranul principal. */
export function notify(msg: string, kind: 'info' | 'save' | 'error' = 'info') {
  listeners.forEach((l) => l(msg, kind))
}

export function onNotify(l: Listener) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
