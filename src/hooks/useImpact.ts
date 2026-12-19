import { sensorHub } from '../lib/sensorHub'
import { useEffect, useRef } from 'react'

import { IMPACT_THRESHOLDS, ImpactDetector } from '../lib/impactDetector'

export { IMPACT_THRESHOLDS }

/**
 * Detecție de impact din accelerometru, la fel pe Android și iOS (vezi lib/impactDetector.ts):
 * pragul e pe forța orizontală, șocurile scurte și verticale (gropi) nu mai salvează clipul.
 */
export function useImpact(sensitivity: number, enabled: boolean, onImpact: (g: number) => void) {
  const cb = useRef(onImpact)
  cb.current = onImpact

  useEffect(() => {
    const threshold = IMPACT_THRESHOLDS[sensitivity] ?? 0
    if (!enabled || threshold <= 0) return
    const det = new ImpactDetector(threshold)
    const sub = sensorHub.accelerometer.addListener(50, ({ x, y, z, t_mono_ns }) => {
      // timpul probei din senzor (nu ora la care ajunge în JS): ferestrele nu mai depind de jitter
      const g = det.push(t_mono_ns / 1e6, x, y, z)
      if (g != null) cb.current(g)
    })
    return () => sub.remove()
  }, [sensitivity, enabled])
}
