import * as Location from 'expo-location'
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_COUNTRY } from '../lib/trafficRules'
import type { GpsFix } from './useLocation'

/** cât de des întrebăm din nou țara: la 20 km sau la 10 minute */
const RECHECK_M = 20_000
const RECHECK_MS = 10 * 60_000

/**
 * Țara în care ești (cod ISO, ex. „RO”), din geocodarea inversă a sistemului. Fără răspuns
 * (fără internet) rămâne ultima țară știută; la pornire, România.
 */
export function useCountry(fix: GpsFix | null): string {
  const [code, setCode] = useState(DEFAULT_COUNTRY)
  const last = useRef<{ lat: number; lon: number; t: number } | null>(null)
  const busy = useRef(false)
  useEffect(() => {
    if (!fix || busy.current) return
    const p = last.current
    const now = Date.now()
    if (p) {
      const k = Math.cos((fix.latitude * Math.PI) / 180)
      const d = Math.hypot((fix.latitude - p.lat) * 111_320, (fix.longitude - p.lon) * 111_320 * k)
      if (d < RECHECK_M && now - p.t < RECHECK_MS) return
    }
    busy.current = true
    last.current = { lat: fix.latitude, lon: fix.longitude, t: now }
    Location.reverseGeocodeAsync({ latitude: fix.latitude, longitude: fix.longitude })
      .then((r) => {
        const iso = r[0]?.isoCountryCode
        if (iso) setCode(iso.toUpperCase())
      })
      .catch(() => {})
      .finally(() => {
        busy.current = false
      })
  }, [fix])
  return code
}
