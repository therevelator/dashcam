import { LightSensor } from 'expo-sensors'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { notify } from '../lib/events'
import { getSettings, sharedOf, updateSettings } from '../lib/settings'
import { t } from '../i18n'

export const DAY_MODE_ID = 'zi'
export const NIGHT_MODE_ID = 'noapte' // i18n-ignore: id

/** sub DARK_LUX e noapte, peste LIGHT_LUX e zi; între ele nu schimbăm nimic (histerezis) */
const DARK_LUX = 8
const LIGHT_LUX = 40
/** lumina trebuie să rămână așa cel puțin atât (tuneluri, faruri din față, umbre) */
const HOLD_MS = 45_000
/** fără senzor: soarele sub -3° = întuneric, peste 0° = lumină */
const SUN_DARK_DEG = -3
const SUN_LIGHT_DEG = 0
/**
 * Cu senzor: cât timp soarele e mai sus de atât, e zi și nu trecem pe Noapte orice ar zice senzorul.
 * Pe suport, senzorul de lângă camera frontală e des acoperit sau în umbră și citea „întuneric”
 * ziua în amiaza mare (iar modul Noapte are altă expunere).
 */
const SUN_DAY_DEG = 6

/**
 * Poziția soarelui pentru verificarea zi/noapte. Fără GPS estimăm longitudinea din fusul orar
 * (o oră = 15°) și luăm o latitudine medie europeană: eroarea e de ~1 h, suficient ca să nu
 * confundăm amiaza cu noaptea.
 */
export function sunNow(g: { latitude: number; longitude: number } | null, date = new Date()): number {
  if (g) return sunElevation(g.latitude, g.longitude, date)
  return sunElevation(45, (-date.getTimezoneOffset() / 60) * 15, date)
}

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
      // senzorul zice întuneric, dar e zi afară (senzor acoperit / umbră): nu schimbăm nimic
      if (dark && sunNow(gpsRef.current) > SUN_DAY_DEG) return
      if (lastDark.current === dark) return
      lastDark.current = dark
      const s = getSettings()
      const target = dark ? NIGHT_MODE_ID : DAY_MODE_ID
      const from = dark ? DAY_MODE_ID : NIGHT_MODE_ID
      if (s.activeModeId !== from || !s.modes.some((m) => m.id === target)) return
      // modul în care erai dă sunetul, rezoluția, camera…: Noapte schimbă doar imaginea și ecranul
      updateSettings((x) => {
        const cur = x.modes.find((m) => m.id === from)
        const shared = cur ? sharedOf(cur) : {}
        return { ...x, activeModeId: target, modes: x.modes.map((m) => (m.id === target ? { ...m, ...shared } : m)) }
      })
      notify(dark ? t('S-a întunecat: trecere pe modul Noapte') : t('S-a luminat: trecere pe modul Zi'))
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
      // ziua în plină lumină revenim pe Zi chiar dacă senzorul e acoperit (ex. a rămas pe Noapte de ieri)
      const dayCheck = () => {
        if (sunNow(gpsRef.current) > SUN_DAY_DEG) apply(false)
      }
      dayCheck()
      timer = setInterval(dayCheck, 60_000)
      let state: 'dark' | 'light' | null = null
      let since = 0
      LightSensor.setUpdateInterval(1000)
      sub = LightSensor.addListener(({ illuminance }) => {
        const now = Date.now()
        const s = illuminance < DARK_LUX ? 'dark' : illuminance > LIGHT_LUX ? 'light' : null
        if (s !== state) {
          state = s
          since = now
          // prima citire de la pornire decide imediat doar pentru „lumină”; întunericul trebuie să țină
          if (s === 'light' && lastDark.current === null) apply(false)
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

/**
 * E noapte afară după poziția soarelui (GPS, altfel fusul orar), cu histerezis: sub −3° noapte,
 * peste 0° zi; verificat la un minut. Folosit de expunerea Auto, independent de modul ales.
 */
export function useSunDark(gpsRef: { current: { latitude: number; longitude: number } | null }): boolean {
  const [dark, setDark] = useState(() => sunNow(gpsRef.current) < SUN_DARK_DEG)
  // prima poziție GPS corectează pe loc ora estimată din fusul orar, nu după un minut
  const placed = !!gpsRef.current
  useEffect(() => {
    const check = () => {
      const el = sunNow(gpsRef.current)
      setDark((d) => (el < SUN_DARK_DEG ? true : el > SUN_LIGHT_DEG ? false : d))
    }
    check()
    const timer = setInterval(check, 60_000)
    return () => clearInterval(timer)
  }, [gpsRef, placed])
  return dark
}
