import { useBatteryLevel } from 'expo-battery'
import { useEffect, useState } from 'react'
import { getThermal, satellites, satellitesSupported, satellitesWatch } from '../../../../modules/dashcam-storage/src'
import { t } from '../../../i18n'
import { currentTilt, watchAttitude } from '../../../lib/attitude'
import { type ObdHudItem, obdLevel, obdValue, useObd, useObdHudItems } from '../../../lib/obd/obd'
import type { ObdKey } from '../../../lib/obd/pids'
import { useSettings } from '../../../lib/settings'
import { storageStatus } from '../../../lib/storage'
import { liveTrip } from '../../../lib/trip'
import type { CAR_ICONS, Gauge } from '../dials/film'

/** Se redesenează la fiecare `ms` (panourile citesc singure valorile lente). */
function useTick(ms: number) {
  const [n, set] = useState(0)
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms)
    return () => clearInterval(id)
  }, [ms])
  return n
}

/** Sateliții folosiți / văzuți; `supported` = false pe iPhone (iOS nu dă numărul). */
export function useSatellites() {
  const supported = satellitesSupported()
  const [v, setV] = useState<{ used: number; inView: number } | null>(null)
  useEffect(() => {
    if (!supported) return
    satellitesWatch(true)
    const id = setInterval(() => {
      const s = satellites()
      setV((o) => (o?.used === s?.used && o?.inView === s?.inView ? o : s))
    }, 2000)
    return () => {
      clearInterval(id)
      satellitesWatch(false)
    }
  }, [supported])
  return { supported, value: v }
}

export const useLiveTrip = () => {
  useTick(2000)
  return liveTrip()
}

/** Tangajul (+ în sus) și ruliul (+ spre dreapta) telefonului, grade; null până pornește accelerometrul. */
export function useTilt() {
  useEffect(watchAttitude, [])
  useTick(500)
  const a = currentTilt()
  return a && { pitch: Math.round(a.pitch), roll: a.roll == null ? null : Math.round(a.roll) }
}

const HISTORY = 60
const STEP_MS = 3000
// în afara componentei: istoricul rămâne la rotire și la schimbarea temei
const history: number[] = []
let historyAt = 0

/** Viteza din ultimele ~3 minute (o probă la 3 s). */
export function useSpeedHistory(speed: number | null): readonly number[] {
  useTick(STEP_MS)
  const now = Date.now()
  if (speed != null && now - historyAt >= STEP_MS - 100) {
    // după o pauză lungă (aplicația închisă în fundal) graficul o ia de la capăt
    if (now - historyAt > 60_000) history.length = 0
    history.push(speed)
    if (history.length > HISTORY) history.shift()
    historyAt = now
  }
  return history
}

/** Temperatura de afară și tensiunea (OBD), bateria telefonului. */
export function useCarExtras() {
  useTick(5000)
  const level = useBatteryLevel()
  const ambient = obdValue('ambient', 120_000)
  const key: ObdKey = obdValue('adapterVoltage', 60_000) != null ? 'adapterVoltage' : 'moduleVoltage'
  const volt = obdValue(key, 60_000)
  return { ambient, volt, voltLevel: obdLevel(key, volt), phone: level >= 0 ? Math.round(level * 100) : null }
}

export interface SmallGauge extends Gauge {
  /** pictograma mașinii; fără ea valoarea e a telefonului, cu pictograma `phone` */
  car?: keyof typeof CAR_ICONS
  phone: 'battery-half' | 'thermometer-outline' | 'save-outline' | 'navigate-outline'
  /** pentru cititorul de ecran */
  label: string
}

/**
 * Cele patru indicatoare mici din Classic: bateria, temperatura, rezervorul și uleiul, cât le dă mașina prin OBD.
 * Fiecare valoare care lipsește e înlocuită cu perechea ei din telefon: bateria, temperatura, spațiul liber
 * (scală până la 64 GB) și semnalul GPS.
 */
export function useSmallGauges(accuracy: number | null): SmallGauge[] {
  useTick(3000)
  const level = useBatteryLevel()
  const sat = useSatellites()
  const volt = obdValue('adapterVoltage', 60_000) ?? obdValue('moduleVoltage', 60_000)
  const water = obdValue('coolant', 60_000)
  const fuel = obdValue('fuelLevel', 120_000)
  const oil = obdValue('oilTemp', 60_000)
  const heat = water == null ? (getThermal().batteryTempC) : null
  const free = fuel == null ? storageStatus().freeBytes / 1e9 : 0
  const part = (v: number, from: number, to: number) => (v - from) / (to - from)
  const used = sat.supported ? (sat.value ? sat.value.used / 24 : null) : accuracy == null ? null : 1 - Math.min(1, accuracy / 50)
  return [
    volt != null
      ? { v: part(volt, 10, 16), low: 0.3, high: 0.85, car: 'battery', phone: 'battery-half', label: `${t('Baterie')} ${volt.toFixed(1)} V` }
      : { v: level >= 0 ? level : null, low: 0.15, phone: 'battery-half', label: t('Baterie telefon') },
    water != null
      ? { v: part(water, 40, 125), high: 0.77, car: 'coolant', phone: 'thermometer-outline', label: `${t('Lichid răcire')} ${Math.round(water)} °C` }
      : { v: heat == null ? null : part(heat, 15, 55), high: 0.75, phone: 'thermometer-outline', label: t('Temperatura telefonului') },
    fuel != null
      ? { v: fuel / 100, low: 0.12, car: 'fuel', phone: 'save-outline', label: `${t('Nivel combustibil')} ${Math.round(fuel)}%` }
      : { v: free / 64, low: 0.08, phone: 'save-outline', label: t('Spațiu liber') },
    oil != null
      ? { v: part(oil, 40, 150), high: 0.77, car: 'oil', phone: 'navigate-outline', label: `${t('Ulei')} ${Math.round(oil)} °C` }
      : { v: used, low: 0.2, phone: 'navigate-outline', label: t('Semnal GPS') },
  ]
}

/** ce completează zona de jos după valorile alese pe ecranul OBD, dacă mașina le are */
const FILL: ObdKey[] = ['rpm', 'coolant', 'adapterVoltage', 'load', 'fuelRate', 'throttle', 'fuelLevel', 'intake', 'oilTemp', 'boost', 'map', 'ambient', 'moduleVoltage']
const NONE: readonly ObdKey[] = []

/** Valorile OBD pentru zona de jos: întâi cele alese, apoi cele uzuale care chiar au date. null = nu vin date. */
export function useDeckObd(enabled: boolean): ObdHudItem[] | null {
  const { hudKeys, deckCount } = useSettings().obd
  const ready = useObd().status === 'ready'
  const chosen = hudKeys ?? NONE
  const keys = [...chosen, ...FILL.filter((k) => !chosen.includes(k))]
  const items = useObdHudItems(enabled ? keys : null)
  const [seenAt, setSeenAt] = useState(0)
  const live = enabled && ready && !!items?.some((i) => i.value != null && !i.stale)
  // o întrerupere scurtă nu schimbă panourile dintr-odată: încă 8 s pe OBD, cu valorile estompate
  useEffect(() => {
    if (live) {
      setSeenAt(Date.now())
      return
    }
    const id = setTimeout(() => setSeenAt(0), 8000)
    return () => clearTimeout(id)
  }, [live])
  if (!enabled || (!live && !seenAt)) return null
  const all = items ?? []
  return [...all.filter((i) => chosen.includes(i.key)), ...all.filter((i) => !chosen.includes(i.key) && i.value != null)].slice(0, deckCount)
}
