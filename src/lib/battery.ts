import * as Battery from 'expo-battery'
import { useEffect, useState } from 'react'
import { isPlugged } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { batteryTooLow } from './parkingAutoCore'
import { notify } from './events'
import { getSettings } from './settings'

/** ultima citire; -1 = încă nu se știe */
let level = -1
let plugged = false

/** Bateria e la pragul din Setări și telefonul nu e în priză: nu pornește nimic nou. */
export const batteryLow = () => batteryTooLow(level, plugged, getSettings().minBatteryPct)

/** Ca batteryLow, dar spune și de ce nu pornește. */
export function batteryRefuses(): boolean {
  if (!batteryLow()) return false
  notify(t('Baterie {0}% și telefonul nu e la încărcat: nu pornesc înregistrarea. Pune-l la încărcat sau schimbă Bateria minimă din Setări.', { 0: Math.round(level * 100) }), 'error')
  return true
}

async function read() {
  const [l, st] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
  level = l
  // „în priză”, nu „încarcă acum”: încălzit, telefonul pune încărcarea pe pauză cu cablul în el
  plugged = isPlugged() ?? (st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL)
}

/** Urmărește bateria (o singură dată, din ecranul camerei). Întoarce procentul cât e sub prag, altfel null. */
export function useBatteryLow(minPct: number): number | null {
  const [low, setLow] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    const check = () =>
      read()
        .then(() => alive && setLow(batteryTooLow(level, plugged, minPct) ? Math.round(level * 100) : null))
        .catch(() => {})
    void check()
    const id = setInterval(check, 15_000)
    const subs = [Battery.addBatteryStateListener(() => void check()), Battery.addBatteryLevelListener(() => void check())]
    return () => {
      alive = false
      clearInterval(id)
      subs.forEach((s) => s.remove())
    }
  }, [minPct])
  return low
}
