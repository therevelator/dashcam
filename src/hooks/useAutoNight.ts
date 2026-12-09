import { LightSensor } from 'expo-sensors'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { notify } from '../lib/events'
import { getSettings, updateSettings } from '../lib/settings'

export const DAY_MODE_ID = 'zi'
export const NIGHT_MODE_ID = 'noapte'

/** sub DARK_LUX e noapte, peste LIGHT_LUX e zi; între ele nu schimbăm nimic (histerezis) */
const DARK_LUX = 8
const LIGHT_LUX = 40
/** lumina trebuie să rămână așa cel puțin atât (tuneluri, faruri din față, umbre) */
const HOLD_MS = 45_000
/** fără senzor: soarele sub -3° = întuneric, peste 0° = lumină */
const SUN_DARK_DEG = -3
const SUN_LIGHT_DEG = 0

/** Elevația soarelui în grade (formula NOAA simplificată, precizie de ~1°, suficientă aici). */
export function sunElevation(lat: number, lon: number, date = new Date()): number {
  const r = Math.PI / 180
  const start = Date.UTC(date.getUTCFullYear(), 0, 0)
  const day = (date.getTime() - start) / 86_400_000
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60
  const g = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24)
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)
  const eqTime =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const trueSolarMin = hour * 60 + eqTime + 4 * lon
  const ha = (trueSolarMin / 4 - 180) * r
  const cosZen = Math.sin(lat * r) * Math.sin(decl) + Math.cos(lat * r) * Math.cos(decl) * Math.cos(ha)
  return 90 - Math.acos(Math.max(-1, Math.min(1, cosZen))) / r
}

/**
 * Mod noapte automat: comută între modurile „Zi” și „Noapte” (cu expunerea, low light boost
 * și luminozitatea lor) după lumina de afară.
 * - Android: senzorul de lumină al telefonului (un număr la ~1 s, nimic greu).
 * - iOS sau fără senzor: poziția soarelui calculată din GPS și oră.
 * Comută doar la schimbarea luminii: dacă alegi tu alt mod, rămâne așa până la următoarea
 * trecere zi/noapte. Modurile personalizate și parcarea nu sunt atinse.
 */
export function useAutoNight(enabled: boolean, gpsRef: { current: { latitude: number; longitude: number } | null }) {
  const lastDark = useRef<boolean | null>(null)

  useEffect(() => {
    if (!enabled) {
      lastDark.current = null
      return
    }
    let cancelled = false
    let sub: { remove: () => void } | null = null
    let timer: ReturnType<typeof setInterval> | null = null

    const apply = (dark: boolean) => {
      if (lastDark.current === dark) return
      lastDark.current = dark
      const s = getSettings()
      const target = dark ? NIGHT_MODE_ID : DAY_MODE_ID
      const from = dark ? DAY_MODE_ID : NIGHT_MODE_ID
      if (s.activeModeId !== from || !s.modes.some((m) => m.id === target)) return
      updateSettings((x) => ({ ...x, activeModeId: target }))
      notify(dark ? 'S-a întunecat: trec pe modul Noapte' : 'S-a luminat: trec pe modul Zi')
    }

    const startSun = () => {
      const check = () => {
        const g = gpsRef.current
        if (!g) return
        const el = sunElevation(g.latitude, g.longitude)
        if (el < SUN_DARK_DEG) apply(true)
        else if (el > SUN_LIGHT_DEG) apply(false)
      }
      check()
      timer = setInterval(check, 60_000)
    }

    ;(async () => {
      const hasLight = Platform.OS === 'android' && (await LightSensor.isAvailableAsync().catch(() => false))
      if (cancelled) return
      if (!hasLight) {
        startSun()
        return
      }
      let state: 'dark' | 'light' | null = null
      let since = 0
      LightSensor.setUpdateInterval(1000)
      sub = LightSensor.addListener(({ illuminance }) => {
        const now = Date.now()
        const s = illuminance < DARK_LUX ? 'dark' : illuminance > LIGHT_LUX ? 'light' : null
        if (s !== state) {
          state = s
          since = now
          // prima citire de la pornire decide imediat, fără așteptare
          if (s && lastDark.current === null) apply(s === 'dark')
          return
        }
        if (s && now - since >= HOLD_MS) apply(s === 'dark')
      })
    })()

    return () => {
      cancelled = true
      sub?.remove()
      if (timer) clearInterval(timer)
    }
  }, [enabled, gpsRef])
}
