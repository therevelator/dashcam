import { Accelerometer } from 'expo-sensors'
import { useEffect, useRef } from 'react'

/** Praguri în g peste gravitație, pentru sensibilitate mică / medie / mare. */
export const IMPACT_THRESHOLDS = [0, 3.0, 2.0, 1.3]
const COOLDOWN_MS = 10_000
const WARMUP_MS = 3_000

/**
 * Detecție de impact din accelerometru. expo-sensors dă valorile în g pe ambele
 * platforme, deci |a| ≈ 1 când telefonul stă pe loc; ne uităm la abaterea de la 1g.
 */
export function useImpact(sensitivity: number, enabled: boolean, onImpact: (g: number) => void) {
  const cb = useRef(onImpact)
  cb.current = onImpact

  useEffect(() => {
    const threshold = IMPACT_THRESHOLDS[sensitivity] ?? 0
    if (!enabled || threshold <= 0) return
    const startedAt = Date.now()
    let last = 0
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const g = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1)
      const now = Date.now()
      if (g >= threshold && now - last > COOLDOWN_MS && now - startedAt > WARMUP_MS) {
        last = now
        cb.current(g)
      }
    })
    return () => sub.remove()
  }, [sensitivity, enabled])
}
