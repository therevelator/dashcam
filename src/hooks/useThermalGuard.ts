import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { getThermal } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { hudAlert } from '../lib/hudAlerts'
import { HUD } from '../i18n/hud'
import { journalEvent, journalTemp } from '../lib/journal'
import type { ThermalSettings } from '../lib/settings'
import { N_, t as tr } from '../i18n'

/**
 * Treptele protecției termice, după TEMPERATURA REALĂ a telefonului (bateria, singurul senzor pe care
 * Android îl dă oricărei aplicații). Starea termică raportată de sistem nu mai decide treptele: Samsung
 * raportează „moderat” / „sever” încă de la ~39 °C, când telefonul abia e călduț, iar aplicația reducea
 * totul degeaba. Din starea sistemului contează doar „urgență” (pasul dinaintea opririi
 * forțate a camerei), și numai peste pragul „fierbinte”. Pe iOS nu există temperatură, deci acolo rămâne starea sistemului.
 *
 * 0 normal · 1 cald · 2 fierbinte · 3 critic · 4 urgență
 */
export type ThermalLevel = 0 | 1 | 2 | 3 | 4

export const THERMAL_LABELS = [N_('normal'), N_('cald'), N_('fierbinte'), N_('critic'), N_('urgență')] as const

/** ce face aplicația pe fiecare treaptă (pentru Setări și jurnal) */
export const THERMAL_ACTIONS = [
  N_('totul pornit'),
  N_('max 1080p (segment nou), semne la 1/s, ecran 30%, Live 1 cadru/s'),
  N_('semne oprite, ecran la minim'),
  N_('alertă pe Telegram, sarcina rămâne redusă'),
  N_('înregistrarea se oprește, repornește după răcire'),
] as const

/** pragurile de temperatură (°C) pentru treptele 1–4, pornind de la prima treaptă din Setări */
export function thermalSteps(warmC: number): [number, number, number, number] {
  const w = Number.isFinite(warmC) && warmC >= 45 ? warmC : 45
  return [w, w + 3, w + 7, w + 10]
}

/** cât trebuie să scadă sub prag ca să coboare treapta (să nu pâlpâie rezoluția) */
const COOL_HYST_C = 2

const POLL_MS = 15_000

/**
 * Treapta pentru o temperatură. status = PowerManager (0 none … 4 critical, 5 emergency, 6 shutdown)
 * sau iOS (0 nominal, 1 fair, 3 serious, 5 critical).
 */
export function levelOf(status: number | null, batteryC: number | null, warmC = 45): ThermalLevel {
  let l: ThermalLevel = 0
  if (batteryC != null) {
    const [t1, t2, t3, t4] = thermalSteps(warmC)
    l = batteryC >= t4 ? 4 : batteryC >= t3 ? 3 : batteryC >= t2 ? 2 : batteryC >= t1 ? 1 : 0
    // sistemul contează doar la „urgență” (camera e pe cale să fie închisă forțat) și doar cu telefonul
    // deja fierbinte: Samsung urcă stările mult prea devreme (așa s-a oprit odată la 34,8 °C)
    if (status != null && status >= 5 && batteryC >= t2) l = 4
  } else if (Platform.OS === 'android') {
    // temperatura nu se poate citi: stările „moderat” / „sever” apar și pe telefon călduț, deci doar urgența
    if (status != null && status >= 5) l = 4
  } else if (status != null) {
    // iOS nu dă temperatura: doar starea sistemului
    l = status >= 5 ? 4 : status >= 4 ? 3 : status >= 3 ? 2 : status >= 2 ? 1 : 0
  }
  return l
}

/**
 * Citește starea termică la 15 s. Nivelul urcă imediat, coboară o treaptă abia după două
 * citiri la rând cu cel puțin 2 °C sub prag (ca să nu pâlpâie rezoluția / semnele).
 * Ce face cu nivelul decide CameraScreen. `above1080` = rezoluția aleasă e peste 1080p, deci căldura o coboară.
 */
export function useThermalGuard(s: ThermalSettings, above1080: { current: boolean }) {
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
      if (!sRef.current.enabled) {
        if (levelRef.current !== 0) {
          levelRef.current = 0
          setLevel(0)
        }
        return
      }
      const warmC = sRef.current.warmC
      // urcă imediat; coboară o treaptă abia după două citiri la rând cu COOL_HYST_C sub prag
      const up = levelOf(status, batteryTempC, warmC)
      const down = levelOf(status, batteryTempC != null ? batteryTempC + COOL_HYST_C : null, warmC)
      const prev = levelRef.current
      let next = prev
      if (up > prev) {
        next = up
        coolReads.current = 0
      } else if (down < prev) {
        coolReads.current++
        if (coolReads.current >= 2) {
          next = (prev - 1) as ThermalLevel
          coolReads.current = 0
        }
      } else coolReads.current = 0
      if (next !== prev) {
        levelRef.current = next
        setLevel(next)
        const tc = batteryTempC != null ? ` (${batteryTempC.toFixed(1)} °C)` : ''
        const text =
          next > prev
            ? tr('Telefonul: {0}{tc} → {1}', { 0: tr(THERMAL_LABELS[next]), tc, 1: tr(THERMAL_ACTIONS[next]) })
            : tr('Telefonul s-a răcit: {0}{tc}', { 0: tr(THERMAL_LABELS[next]), tc })
        journalEvent('thermal', text, next >= 3 ? 2 : next >= 1 ? 1 : 0)
        if (next <= prev) return
        // de aici se filmează la 1080p: omul trebuie să știe de ce s-a schimbat imaginea
        const capped = prev < 1 && next < 4 && sRef.current.lowerLoad && above1080.current
        const short = capped ? tr(HUD.thermalWarn, { tc }) : tr('Telefon {0}{tc}', { 0: tr(THERMAL_LABELS[next]), tc })
        hudAlert(next >= 4 ? 'thermal_critical' : 'thermal_warn', short, {
          detail: capped ? tr('Telefonul s-a încins{tc}. Filmarea a trecut singură la 1080p și revine la rezoluția aleasă după ce se răcește. Mută-l din soare sau îndreaptă ventilația spre el.', { tc }) : text,
          tone: 'error',
          ttlMs: next >= 4 ? 8000 : undefined,
          fallback: () => notify(capped ? short : text, 'error'),
        })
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
