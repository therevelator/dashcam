import * as Location from 'expo-location'
import { useEffect, useState } from 'react'
import { monoNs, noteGpsTime } from '../lib/clock'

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
  /** momentul primirii fixului pe ceasul monoton, ns (baza de timp unică, vezi clock.ts) */
  t_mono_ns: number
  /** ora fixului dată de GPS (`Location.timestamp`), ms; separată de ceasul telefonului */
  t_gps_ms: number | null
}

/** Poziția și viteza din GPS, sau null dacă nu avem fix / permisiune. */
export function useLocation(enabled: boolean): GpsFix | null {
  const [fix, setFix] = useState<GpsFix | null>(null)

  useEffect(() => {
    if (!enabled) {
      setFix(null)
      return
    }
    let sub: Location.LocationSubscription | null = null
    let cancelled = false
    let staleTimer: ReturnType<typeof setTimeout> | null = null
    ;(async () => {
      // permisiunea s-a cerut la prima pornire; aici doar verificăm, fără dialog
      const perm = await Location.getForegroundPermissionsAsync()
      if (cancelled || perm.status !== 'granted') return
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
        (loc) => {
          const s = loc.coords.speed
          const tMono = monoNs()
          const tGps = Number.isFinite(loc.timestamp) && loc.timestamp > 0 ? loc.timestamp : null
          if (tGps != null) noteGpsTime(tGps, tMono)
          setFix({
            t_mono_ns: tMono,
            t_gps_ms: tGps,
            speed: s != null && s >= 0 ? s : null,
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            accuracy: loc.coords.accuracy ?? null,
            altitude: loc.coords.altitude ?? null,
            heading: loc.coords.heading != null && loc.coords.heading >= 0 ? loc.coords.heading : null,
          })
          if (staleTimer) clearTimeout(staleTimer)
          staleTimer = setTimeout(() => setFix(null), 5000)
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

  return fix
}
