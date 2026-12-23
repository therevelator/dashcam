import { useEffect, useRef } from 'react'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { getSettings, updateSettings } from '../lib/settings'
import { alertAsync } from '../lib/telegramQueue'
import { DAY_MODE_ID, NIGHT_MODE_ID, sunNow } from './useAutoNight'
import { t } from '../i18n'

/** peste viteza asta, ținută câteva secunde, mașina sigur merge */
const DRIVE_KMH = 15
const DRIVE_HOLD_MS = 5_000

/**
 * În Parcare se intră doar de mână. Singur, modul se schimbă doar invers: plecat cu Parcarea uitată
 * pornită, bucla de condus n-ar filma, așa că mersul efectiv trece înapoi pe modul de condus.
 */
export function useParkingExit(o: {
  speedKmh: number | null
  parking: boolean
  ready: boolean
  /** modul din care s-a intrat în Parcare */
  driveModeRef: { current: string }
  /** poziția, pentru alegerea Zi / Noapte la plecare */
  gpsRef: { current: { latitude: number; longitude: number } | null }
}) {
  const ref = useRef(o)
  ref.current = o
  const moving = o.parking && o.speedKmh != null && o.speedKmh >= DRIVE_KMH
  useEffect(() => {
    if (!moving) return
    let since = Date.now()
    const id = setInterval(() => {
      const r = ref.current
      if (!r.ready || Date.now() - since < DRIVE_HOLD_MS) return
      since = Date.now()
      const s = getSettings()
      let back = s.modes.find((m) => m.id === r.driveModeRef.current && !m.isParking) ?? s.modes.find((m) => !m.isParking)
      if (!back) return
      // Zi sau Noapte după lumina de acum (nu după cum era când ai parcat)
      if (s.autoNight && (back.id === DAY_MODE_ID || back.id === NIGHT_MODE_ID)) {
        const want = sunNow(r.gpsRef.current) < 0 ? NIGHT_MODE_ID : DAY_MODE_ID
        back = s.modes.find((m) => m.id === want && !m.isParking) ?? back
      }
      const target = back
      updateSettings((x) => ({ ...x, activeModeId: target.id }))
      const text = t('Mașina merge: trecere pe {name}', { name: t(target.name) })
      journalEvent('engine', text)
      notify(text)
      alertAsync(t('🚗 Plecare: trecere pe modul {name}', { name: t(target.name) }), undefined, { event: 'engine' })
    }, 1000)
    return () => clearInterval(id)
  }, [moving])
}
