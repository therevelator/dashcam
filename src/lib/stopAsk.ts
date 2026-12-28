/**
 * Oprirea filmării cu degetul se poate anula: câteva secunde se filmează mai departe, iar pe orice
 * ecran al aplicației apare „Filmarea se oprește”. O atingere din greșeală nu mai lasă drumul nefilmat.
 */
export const STOP_ASK_MS = 5_000

let asked: { until: number; stop: () => void } | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()
const set = (a: typeof asked) => {
  if (timer) clearTimeout(timer)
  timer = null
  asked = a
  listeners.forEach((l) => l())
}

export const stopAsked = () => asked
export const onStopAsk = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function askStop(stop: () => void) {
  set({ until: Date.now() + STOP_ASK_MS, stop })
  timer = setTimeout(stopNow, STOP_ASK_MS)
}

export function stopNow() {
  const a = asked
  set(null)
  a?.stop()
}

export function cancelStop() {
  if (asked) set(null)
}
