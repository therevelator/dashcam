import { Accelerometer } from 'expo-sensors'
import { useEffect, useState } from 'react'

export interface GForce {
  /** abaterea de la 1g, netezită ușor, în g */
  g: number
  /** maximul din ultimele PEAK_WINDOW_MS */
  peak: number
}

const UI_INTERVAL_MS = 200
const PEAK_WINDOW_MS = 5_000

/**
 * Forța g pentru overlay. Citim la 50 ms (același interval ca detecția de impact,
 * intervalul e global în expo-sensors) și actualizăm UI-ul de 5 ori pe secundă.
 */
export function useGForce(enabled: boolean): GForce | null {
  const [value, setValue] = useState<GForce | null>(null)

  useEffect(() => {
    if (!enabled) {
      setValue(null)
      return
    }
    let smooth = 0
    let windowMax = 0
    const peaks: { t: number; g: number }[] = []
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const g = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1)
      smooth = smooth * 0.6 + g * 0.4
      windowMax = Math.max(windowMax, g)
    })
    const t = setInterval(() => {
      const now = Date.now()
      peaks.push({ t: now, g: windowMax })
      windowMax = 0
      while (peaks.length && now - peaks[0].t > PEAK_WINDOW_MS) peaks.shift()
      setValue({ g: smooth, peak: peaks.reduce((m, p) => Math.max(m, p.g), 0) })
    }, UI_INTERVAL_MS)
    return () => {
      sub.remove()
      clearInterval(t)
    }
  }, [enabled])

  return value
}
