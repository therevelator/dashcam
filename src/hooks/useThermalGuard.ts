import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { getThermal } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { journalEvent, journalTemp } from '../lib/journal'
import type { ThermalSettings } from '../lib/settings'

/** 0 normal, 1 cald, 2 fierbinte, 3 critic */
export type ThermalLevel = 0 | 1 | 2 | 3

export const THERMAL_LABELS = ['normal', 'cald', 'fierbinte', 'critic'] as const

const POLL_MS = 15_000
/** la coborâre vrem 2 citiri la rând sub prag, cu 2 °C margine, ca să nu pâlpâie */
const COOL_MARGIN = 2

function levelOf(temp: number | null, status: number | null, s: ThermalSettings, margin = 0): ThermalLevel {
  // starea sistemului (Android 10+ / iOS): 2 moderată, 3 severă, 4+ critică
  const bySys: ThermalLevel = status == null ? 0 : status >= 4 ? 3 : status >= 3 ? 2 : status >= 2 ? 1 : 0
  const byTemp: ThermalLevel =
    temp == null ? 0 : temp >= s.criticalC - margin ? 3 : temp >= s.hotC - margin ? 2 : temp >= s.warmC - margin ? 1 : 0
  return Math.max(bySys, byTemp) as ThermalLevel
}

/**
 * Protecția termică: citește temperatura bateriei și starea termică a telefonului la 15 s.
 * Nivelul crește imediat, dar scade doar după ce s-a răcit clar (două citiri, 2 °C sub prag).
 * Ce face cu nivelul decide CameraScreen (pauză semne, rezoluție, oprire).
 */
export function useThermalGuard(s: ThermalSettings) {
  const [level, setLevel] = useState<ThermalLevel>(0)
  const [tempC, setTempC] = useState<number | null>(null)
  const levelRef = useRef<ThermalLevel>(0)
  const coolReads = useRef(0)
  const sRef = useRef(s)
  sRef.current = s

  useEffect(() => {
    let alive = true
    const read = async () => {
      const { batteryTempC, status } = getThermal()
      let battery: number | null = null
      let charging = false
      try {
        battery = await Battery.getBatteryLevelAsync()
        const st = await Battery.getBatteryStateAsync()
        charging = st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL
      } catch {}
      if (!alive) return
      setTempC(batteryTempC)
      journalTemp(batteryTempC, status, battery != null && battery >= 0 ? battery : null, charging)
      const cfg = sRef.current
      if (!cfg.enabled) {
        if (levelRef.current !== 0) {
          levelRef.current = 0
          setLevel(0)
        }
        return
      }
      const now = levelOf(batteryTempC, status, cfg)
      const prev = levelRef.current
      let next = prev
      if (now > prev) {
        next = now
        coolReads.current = 0
      } else if (now < prev) {
        // răcire: nivelul calculat cu marginea trebuie să fie și el mai mic, de două ori la rând
        const withMargin = levelOf(batteryTempC, status, cfg, COOL_MARGIN)
        if (withMargin < prev) coolReads.current++
        else coolReads.current = 0
        if (coolReads.current >= 2) {
          next = withMargin
          coolReads.current = 0
        }
      } else coolReads.current = 0
      if (next !== prev) {
        levelRef.current = next
        setLevel(next)
        const t = batteryTempC != null ? ` (${batteryTempC.toFixed(1)} °C)` : ''
        const text =
          next > prev
            ? `Telefonul e ${THERMAL_LABELS[next]}${t}`
            : `Telefonul s-a răcit: ${THERMAL_LABELS[next]}${t}`
        journalEvent('thermal', text, next >= 2 ? 2 : next === 1 ? 1 : 0)
        if (next > prev && next >= 1) notify(text, 'info')
      }
    }
    void read()
    const id = setInterval(read, POLL_MS)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  return { level, tempC }
}
