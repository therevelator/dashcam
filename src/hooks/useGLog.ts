import { Accelerometer } from 'expo-sensors'
import { useEffect } from 'react'
import { pushG } from '../lib/track'

const WINDOW_MS = 250

/**
 * Forța g pentru traseul clipului (pachetul de probă): maximul abaterii de la 1g pe ferestre
 * de 250 ms, cât timp înregistrăm. Intervalul de citire e global în expo-sensors (50 ms).
 */
export function useGLog(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let windowMax = 0
    let has = false
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      windowMax = Math.max(windowMax, Math.abs(Math.sqrt(x * x + y * y + z * z) - 1))
      has = true
    })
    const t = setInterval(() => {
      if (has) pushG(windowMax)
      windowMax = 0
      has = false
    }, WINDOW_MS)
    return () => {
      sub.remove()
      clearInterval(t)
    }
  }, [enabled])
}
