import * as Location from 'expo-location'
import { useEffect, useRef, useState } from 'react'
import { FixClock } from '../lib/speedCore'

export interface GpsFix {
  /** m/s, sau null dacă GPS-ul nu raportează viteză */
  speed: number | null
  latitude: number
  longitude: number
  /** precizia orizontală în metri */
  accuracy: number | null
  /** altitudinea GPS, m (null = necunoscută) */
  altitude: number | null
  /** direcția de mers, grade față de nord (null = necunoscută / pe loc) */
  heading: number | null
}

const RETRY_MS = 3000

/**
 * Poziția și viteza din GPS, sau null dacă nu avem fix / permisiune.
 *
 * `onFix` primește fiecare probă, cu ora ei. Starea întoarsă e doar pentru ecran: când telefonul e
 * ocupat, React sare peste valori, iar drumul pierdea tocmai vitezele mari.
 */
export function useLocation(enabled: boolean, onFix?: (fix: GpsFix, t: number) => void): GpsFix | null {
  const [fix, setFix] = useState<GpsFix | null>(null)
  const each = useRef(onFix)
  each.current = onFix

  useEffect(() => {
    if (!enabled) {
      setFix(null)
      return
    }
    let sub: Location.LocationSubscription | null = null
    let cancelled = false
    const clock = new FixClock()
    let staleTimer: ReturnType<typeof setTimeout> | null = null
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    // La prima instalare ecranul camerei pornește înaintea răspunsului la permisiune, iar locația poate fi
    // oprită din sistem: mai încercăm până merge, altfel n-am avea GPS până la următoarea pornire.
    const retry = () => {
      if (!cancelled) retryTimer = setTimeout(() => void watch(false).catch(retry), RETRY_MS)
    }
    /** `ask`: Android poate propune o singură dată pornirea locației din sistem */
    const watch = async (ask: boolean) => {
      // permisiunea s-a cerut la prima pornire; aici doar verificăm, fără dialog
      const perm = await Location.getForegroundPermissionsAsync()
      if (cancelled) return
      if (perm.status !== 'granted') return retry()
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0, mayShowUserSettingsDialog: ask },
        (loc) => {
          const speed = loc.coords.speed
          const next: GpsFix = {
            speed: speed != null && speed >= 0 ? speed : null,
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            accuracy: loc.coords.accuracy ?? null,
            altitude: loc.coords.altitude ?? null,
            heading: loc.coords.heading != null && loc.coords.heading >= 0 ? loc.coords.heading : null,
          }
          each.current?.(next, clock.time(loc.timestamp, Date.now()))
          setFix(next)
          if (staleTimer) clearTimeout(staleTimer)
          staleTimer = setTimeout(() => setFix(null), 5000)
        },
      )
      if (cancelled) s.remove()
      else sub = s
    }
    watch(true).catch(retry)
    return () => {
      cancelled = true
      sub?.remove()
      if (staleTimer) clearTimeout(staleTimer)
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [enabled])

  return fix
}
