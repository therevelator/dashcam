import { useBatteryLevel } from 'expo-battery'
import { useEffect, useState } from 'react'
import { satellites, satellitesSupported, satellitesWatch } from '../../../../modules/dashcam-storage/src'
import { currentTilt, watchAttitude } from '../../../lib/attitude'
import { type ObdHudItem, obdLevel, obdValue, useObd, useObdHudItems } from '../../../lib/obd/obd'
import type { ObdKey } from '../../../lib/obd/pids'
import { useSettings } from '../../../lib/settings'
import { liveTrip } from '../../../lib/trip'

/** Se redesenează la fiecare `ms` (panourile citesc singure valorile lente). */
function useTick(ms: number) {
  const [n, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms)
    return () => clearInterval(t)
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
  const t = currentTilt()
  return t && { pitch: Math.round(t.pitch), roll: t.roll == null ? null : Math.round(t.roll) }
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

/** ce completează zona de jos după valorile alese pe ecranul OBD, dacă mașina le are */
const FILL: ObdKey[] = ['rpm', 'coolant', 'adapterVoltage', 'load', 'fuelRate', 'throttle', 'fuelLevel', 'intake', 'oilTemp', 'boost', 'map', 'ambient', 'moduleVoltage']
const NONE: readonly ObdKey[] = []

/** Valorile OBD pentru zona de jos: întâi cele alese, apoi cele uzuale care chiar au date. null = nu vin date. `min` = câte încap oricum (tabletă). */
export function useDeckObd(enabled: boolean, min = 0): ObdHudItem[] | null {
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
    const t = setTimeout(() => setSeenAt(0), 8000)
    return () => clearTimeout(t)
  }, [live])
  if (!enabled || (!live && !seenAt)) return null
  const all = items ?? []
  return [...all.filter((i) => chosen.includes(i.key)), ...all.filter((i) => !chosen.includes(i.key) && i.value != null)].slice(0, Math.max(deckCount, min))
}
