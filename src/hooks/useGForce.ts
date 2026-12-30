import { Accelerometer } from 'expo-sensors'
import { useEffect, useState } from 'react'
import { horizontalG, watchAttitude } from '../lib/attitude'
import { HorizontalMeter } from '../lib/vehicleFrame'

export interface GForce {
  /** forța orizontală (accelerare, frână, viraj), netezită ușor, în g */
  g: number
  /** maximul ei din ultimele PEAK_WINDOW_MS */
  peak: number
}

const UI_INTERVAL_MS = 200
const PEAK_WINDOW_MS = 5_000

/**
 * Forța g pentru ecran: cea orizontală. Abaterea mărimii totale de la 1g, dinainte, arăta 0,12 la o frână de 0,5 g. Citim la 50 ms (același interval ca detecția de impact,
 * intervalul e global în expo-sensors) și actualizăm UI-ul de 5 ori pe secundă.
 */
export function useGForce(enabled: boolean): GForce | null {
  const [value, setValue] = useState<GForce | null>(null)

  useEffect(() => {
    if (!enabled) {
      setValue(null)
      return
    }
    const meter = new HorizontalMeter()
    let has = false
    const unwatch = watchAttitude()
    const peaks: { t: number; g: number }[] = []
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener((m) => {
      const h = horizontalG(m)
      if (!h) return
      meter.feed(h, Date.now())
      has = true
    })
    const t = setInterval(() => {
      if (!has) return
      const now = Date.now()
      peaks.push({ t: now, g: meter.takePeak() })
      while (peaks.length && now - peaks[0].t > PEAK_WINDOW_MS) peaks.shift()
      setValue({ g: meter.g, peak: peaks.reduce((m, p) => Math.max(m, p.g), 0) })
    }, UI_INTERVAL_MS)
    return () => {
      sub.remove()
      unwatch()
      clearInterval(t)
    }
  }, [enabled])

  return value
}
