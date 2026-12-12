import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { getThermal } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { journalEvent, journalTemp } from '../lib/journal'
import type { ThermalSettings } from '../lib/settings'

/**
 * Treptele protecției termice, luate DOAR din starea termică a sistemului (PowerManager pe
 * Android 10+, ProcessInfo.thermalState pe iOS). Temperatura bateriei se scrie doar în jurnal:
 * pe bord, la soare sau la încărcare, bateria are ușor 35–45 °C fără ca telefonul să fie în pericol,
 * iar siguranța încărcării o gestionează sistemul singur.
 *
 * 0 normal · 1 moderat · 2 sever · 3 critic · 4 urgență
 */
export type ThermalLevel = 0 | 1 | 2 | 3 | 4

export const THERMAL_LABELS = ['normal', 'moderat', 'sever', 'critic', 'urgență'] as const

/** ce face aplicația pe fiecare treaptă (pentru Setări și jurnal) */
export const THERMAL_ACTIONS = [
  'totul pornit',
  'semne mai rar, ecran 30%',
  'semne oprite, ecran la minim',
  'max 1080p (segment nou)',
  'înregistrarea se oprește, repornește după răcire',
] as const

const POLL_MS = 15_000
/** prognoza sistemului (Android 11+): ≥ 0,9 = în curând „sever”; reducem din timp */
const HEADROOM_SOON = 0.9
/** avertizarea din timp: dacă la ritmul de acum ajunge la „sever” în mai puțin de atât */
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
 * Peste câte secunde ajunge telefonul la „sever”, la ritmul de încălzire din ultimele 5 minute.
 * Android 11+: din prognoza sistemului (headroom 1,0 = sever). Sub Android 10: din temperatura
 * bateriei, spre pragul de 45 °C. null = nu se încălzește / nu știm.
 */
export function etaToSevere(
  hist: { t: number; headroom: number | null; batteryC: number | null; status: number | null }[],
): number | null {
  const last = hist[hist.length - 1]
  if (!last) return null
  if (last.headroom != null) {
    const k = slope(hist.filter((h) => h.headroom != null).map((h) => ({ t: h.t, v: h.headroom as number })))
    if (k == null || k <= 0) return null
    return Math.max(0, (1 - last.headroom) / k)
  }
  if (last.status == null && last.batteryC != null) {
    const k = slope(hist.filter((h) => h.batteryC != null).map((h) => ({ t: h.t, v: h.batteryC as number })))
    if (k == null || k <= 0) return null
    return Math.max(0, (45 - last.batteryC) / k)
  }
  return null
}

/** PowerManager: 0 none, 1 light, 2 moderate, 3 severe, 4 critical, 5 emergency, 6 shutdown */
export function levelOf(status: number | null, headroom: number | null, batteryC: number | null = null): ThermalLevel {
  let l: ThermalLevel = 0
  if (status != null) l = status >= 5 ? 4 : status >= 4 ? 3 : status >= 3 ? 2 : status >= 2 ? 1 : 0
  // Android sub 10 nu raportează starea termică: ne luăm după baterie, cu praguri largi și fără
  // oprire (sistemul închide singur camera dacă e chiar periculos)
  else if (batteryC != null) l = batteryC >= 48 ? 3 : batteryC >= 45 ? 2 : batteryC >= 42 ? 1 : 0
  if (l === 0 && headroom != null && headroom >= HEADROOM_SOON) l = 1
  return l
}

/**
 * Citește starea termică la 15 s. Nivelul urcă imediat, coboară o treaptă abia după două
 * citiri la rând mai jos (ca să nu pâlpâie rezoluția / semnele).
 * Ce face cu nivelul decide CameraScreen.
 */
export function useThermalGuard(s: ThermalSettings) {
  const [level, setLevel] = useState<ThermalLevel>(0)
  const [tempC, setTempC] = useState<number | null>(null)
  const levelRef = useRef<ThermalLevel>(0)
  const coolReads = useRef(0)
  const hist = useRef<{ t: number; headroom: number | null; batteryC: number | null; status: number | null }[]>([])
  const warnedAt = useRef(0)
  const sRef = useRef(s)
  sRef.current = s

  useEffect(() => {
    let alive = true
    const read = async () => {
      const { batteryTempC, status, headroom } = getThermal()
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
      // ---- avertizare din timp, înainte să intre protecția (semne oprite, ecran la minim) ----
      const t = Date.now()
      hist.current.push({ t, headroom, batteryC: batteryTempC, status })
      while (hist.current.length && t - hist.current[0].t > TREND_MS) hist.current.shift()
      if (sRef.current.earlyWarning && levelRef.current < 2 && t - warnedAt.current > WARN_COOLDOWN_MS) {
        const eta = etaToSevere(hist.current)
        if (eta != null && eta <= WARN_ETA_S) {
          warnedAt.current = t
          const min = Math.max(1, Math.round(eta / 60))
          const text = `Telefonul se încălzește: la ritmul ăsta, în ~${min} min ajunge la „sever” (semne oprite, ecran la minim). Dă-i aer: mută-l din soare sau pornește ventilația spre el.`
          journalEvent('thermal', text, 1)
          notify(text, 'info')
        }
      }
      const now = levelOf(status, headroom, batteryTempC)
      const prev = levelRef.current
      let next = prev
      if (now > prev) {
        next = now
        coolReads.current = 0
      } else if (now < prev) {
        coolReads.current++
        if (coolReads.current >= 2) {
          next = (prev - 1) as ThermalLevel
          coolReads.current = 0
        }
      } else coolReads.current = 0
      if (next !== prev) {
        levelRef.current = next
        setLevel(next)
        const t = batteryTempC != null ? `, baterie ${batteryTempC.toFixed(1)} °C` : ''
        const text =
          next > prev
            ? `Telefonul: ${THERMAL_LABELS[next]}${t} → ${THERMAL_ACTIONS[next]}`
            : `Telefonul s-a răcit: ${THERMAL_LABELS[next]}${t}`
        journalEvent('thermal', text, next >= 3 ? 2 : next >= 1 ? 1 : 0)
        if (next > prev && next >= 2) notify(text, 'info')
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
