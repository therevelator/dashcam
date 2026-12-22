import { Accelerometer } from 'expo-sensors'
import { useEffect, useRef } from 'react'

import { IMPACT_THRESHOLDS, ImpactDetector, type ImpactEvent } from '../lib/impactDetector'

export { IMPACT_THRESHOLDS }

/**
 * Detecție de impact din accelerometru, la fel pe Android și iOS (vezi lib/impactDetector.ts):
 * pragul e pe forța orizontală, șocurile mai mult verticale (gropi, borduri) nu salvează clipul.
 */
export function useImpact(sensitivity: number, enabled: boolean, onImpact: (g: number, ev: ImpactEvent | null) => void) {
  const cb = useRef(onImpact)
  cb.current = onImpact

  useEffect(() => {
    const threshold = IMPACT_THRESHOLDS[sensitivity] ?? 0
    if (!enabled || threshold <= 0) return
    const det = new ImpactDetector(threshold)
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const g = det.push(Date.now(), x, y, z)
      if (g != null) cb.current(g, det.lastEvent)
    })
    return () => sub.remove()
  }, [sensitivity, enabled])
}
