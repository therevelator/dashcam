import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { getThermal } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { hudAlert } from '../lib/hudAlerts'
import { HUD, num } from '../i18n/hud'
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
  const w = Number.isFinite(warmC) && warmC >= 40 ? warmC : 45
  return [w, w + 3, w + 7, w + 10]
}

/** cât trebuie să scadă sub prag ca să coboare treapta (să nu pâlpâie rezoluția) */
const COOL_HYST_C = 2

const POLL_MS = 15_000
/** avertizarea din timp: dacă la ritmul de acum ajunge la prima treaptă în mai puțin de atât */
const WARN_ETA_S = 10 * 60
const WARN_COOLDOWN_MS = 20 * 60_000
const TREND_MS = 5 * 60_000

/** panta (unități pe secundă) prin regresie liniară; null dacă sunt prea puține puncte */
function slope(pts: { t: number; v: number }[]): number | null {
  if (pts.length < 4 || pts[pts.length - 1].t - pts[0].t < 60_000) return null
  const t0 = pts[0].t
  const n = pts.length
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  for (const p of pts) {
    const x = (p.t - t0) / 1000
    sx += x
    sy += p.v
    sxx += x * x
    sxy += x * p.v
  }
  const d = n * sxx - sx * sx
  return d > 0 ? (n * sxy - sx * sy) / d : null
}

/**
 * Peste câte secunde ajunge bateria la `targetC`, la ritmul de încălzire din ultimele 5 minute.
 * null = nu se încălzește / nu știm (iOS, fără temperatură).
 */
export function etaToTemp(hist: { t: number; batteryC: number | null }[], targetC: number): number | null {
  const last = hist[hist.length - 1]
  if (!last || last.batteryC == null || last.batteryC >= targetC) return null
  const k = slope(hist.filter((h) => h.batteryC != null).map((h) => ({ t: h.t, v: h.batteryC as number })))
  if (k == null || k <= 0) return null
  return Math.max(0, (targetC - last.batteryC) / k)
}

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
  } else if (status != null) {
    // fără temperatură (iOS): doar starea sistemului
    l = status >= 5 ? 4 : status >= 4 ? 3 : status >= 3 ? 2 : status >= 2 ? 1 : 0
  }
  return l
}

/**
 * Citește starea termică la 15 s. Nivelul urcă imediat, coboară o treaptă abia după două
 * citiri la rând cu cel puțin 2 °C sub prag (ca să nu pâlpâie rezoluția / semnele).
 * Ce face cu nivelul decide CameraScreen.
 */
export function useThermalGuard(s: ThermalSettings) {
  const [level, setLevel] = useState<ThermalLevel>(0)
  const [tempC, setTempC] = useState<number | null>(null)
  const levelRef = useRef<ThermalLevel>(0)
  const coolReads = useRef(0)
  const hist = useRef<{ t: number; batteryC: number | null }[]>([])
  const warnedAt = useRef(0)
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
      // ---- avertizare din timp, înainte de prima treaptă (1080p, semne mai rar) ----
      const warmC = sRef.current.warmC
      const [t1] = thermalSteps(warmC)
      const t = Date.now()
      hist.current.push({ t, batteryC: batteryTempC })
      while (hist.current.length && t - hist.current[0].t > TREND_MS) hist.current.shift()
      if (sRef.current.earlyWarning && levelRef.current < 1 && t - warnedAt.current > WARN_COOLDOWN_MS) {
        const eta = etaToTemp(hist.current, t1)
        if (eta != null && eta <= WARN_ETA_S) {
          warnedAt.current = t
          const min = Math.max(1, Math.round(eta / 60))
          const text = tr('Telefonul se încălzește ({0} °C): în acest ritm, în ~{min} min ajunge la {t1} °C, unde trece pe 1080p și citește semnele mai rar. Mută-l din soare sau îndreaptă ventilația spre el.', { 0: batteryTempC?.toFixed(1), min, t1 })
          journalEvent('thermal', text, 1)
          // pe ecran varianta scurtă (textul lung rămâne în jurnal și la tap)
          hudAlert('thermal_warn', tr(HUD.thermalWarn, { t: num(batteryTempC ?? t1, 0), min }), {
            detail: text,
            fallback: () => notify(text, 'info'),
          })
        }
      }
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
        const short = tr('Telefon {0}{tc}', { 0: tr(THERMAL_LABELS[next]), tc })
        if (next > prev) hudAlert(next >= 4 ? 'thermal_critical' : 'thermal_warn', short, { detail: text, ttlMs: next >= 4 ? 8000 : undefined, fallback: () => notify(text, 'info') })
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
