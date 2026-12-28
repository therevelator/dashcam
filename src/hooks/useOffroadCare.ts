import * as Battery from 'expo-battery'
import { useEffect, useRef } from 'react'
import { isPlugged } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { currentTrail, restingSince, trailPaused, warn } from '../lib/offroad'
import { softBeep } from './useSpeedAlert'

/** atât stă mașina până se oprește filmarea */
const STILL_FILM_MS = 10 * 60_000
/** pleacă din nou: viteza asta (m/s), atâtea secunde la rând */
const GO_MS = 2.5
const GO_TICKS = 3
/** pragurile la care spunem de baterie, fără încărcător */
const BATTERY = [0.3, 0.15]

/**
 * Ce uită omul în Offroad: camera care filmează o noapte întreagă un copac și bateria care se termină înainte de
 * drumul înapoi. Filmarea oprită aici repornește singură la plecare; pauza de tabără o oprește de tot.
 */
export function useOffroadCare(o: {
  on: boolean
  /** se înregistrează un traseu */
  tracking: boolean
  recording: boolean
  speed: number | null
  start: () => void
  stop: () => void
  /** camera e pornită și telefonul e în suport */
  filmable: boolean
}) {
  const ref = useRef(o)
  ref.current = o
  /** oprită de noi, nu de tine */
  const stopped = useRef(false)
  const recSince = useRef(0)
  useEffect(() => {
    recSince.current = o.recording ? Date.now() : 0
    if (o.recording) stopped.current = false
  }, [o.recording])

  useEffect(() => {
    if (!o.on) {
      stopped.current = false
      return
    }
    let going = 0
    const id = setInterval(() => {
      const n = ref.current
      const since = restingSince()
      going = (n.speed ?? 0) >= GO_MS ? going + 1 : 0
      if (n.recording && since != null && Date.now() - Math.max(since, recSince.current) >= STILL_FILM_MS) {
        stopped.current = true
        const text = t('Mașina stă de {0} min: filmarea s-a oprit. Repornește când pleci, traseul continuă.', { 0: Math.round(STILL_FILM_MS / 60_000) })
        journalEvent('mode', text)
        notify(text)
        n.stop()
      } else if (stopped.current && !n.recording && going >= GO_TICKS) {
        stopped.current = false
        if (!n.filmable || trailPaused()) return
        notify(t('Mașina merge: filmarea a repornit'))
        n.start()
      }
    }, 1000)
    return () => clearInterval(id)
  }, [o.on])

  // pauza de tabără oprește și filmarea, continuarea o pornește la loc
  const was = useRef(false)
  const paused = o.on && !!trailPaused()
  useEffect(() => {
    if (was.current === paused) return
    was.current = paused
    const n = ref.current
    if (!n.on) return
    stopped.current = false
    if (paused) n.stop()
    else if (currentTrail() && n.filmable) n.start()
  }, [paused])

  useEffect(() => {
    if (!o.tracking) return
    let told = 1
    const look = async () => {
      try {
        const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
        const powered = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL || isPlugged() === true
        if (powered || level < 0) {
          told = 1
          return
        }
        const step = BATTERY.filter((x) => level <= x).pop()
        if (step == null || step >= told) return
        told = step
        warn(t('Baterie {0}%: pune telefonul la încărcat. Dacă rămâi aici, Pauză păstrează traseul și drumul înapoi.', { 0: Math.round(level * 100) }), 'warn', softBeep)
      } catch {}
    }
    void look()
    const id = setInterval(() => void look(), 60_000)
    return () => clearInterval(id)
  }, [o.tracking])
}
