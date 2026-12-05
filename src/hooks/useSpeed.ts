import * as Location from 'expo-location'
import { useEffect, useState } from 'react'

/** Viteza din GPS, în m/s, sau null dacă nu avem fix / permisiune. */
export function useSpeed(enabled: boolean) {
  const [speed, setSpeed] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled) {
      setSpeed(null)
      return
    }
    let sub: Location.LocationSubscription | null = null
    let cancelled = false
    let staleTimer: ReturnType<typeof setTimeout> | null = null
    ;(async () => {
      const perm = await Location.requestForegroundPermissionsAsync()
      if (cancelled || perm.status !== 'granted') return
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
        (loc) => {
          const s = loc.coords.speed
          setSpeed(s != null && s >= 0 ? s : null)
          if (staleTimer) clearTimeout(staleTimer)
          staleTimer = setTimeout(() => setSpeed(null), 5000)
        },
      )
      if (cancelled) sub.remove()
    })().catch(() => {})
    return () => {
      cancelled = true
      sub?.remove()
      if (staleTimer) clearTimeout(staleTimer)
    }
  }, [enabled])

  return speed
}
