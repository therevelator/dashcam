import { useEffect, useRef } from 'react'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { distM } from '../lib/offroadCore'
import { LeaveWatch, StillClock } from '../lib/parkingAutoCore'
import { getSettings, updateSettings } from '../lib/settings'
import { alertAsync } from '../lib/telegramQueue'
import { DAY_MODE_ID, NIGHT_MODE_ID, sunNow } from './useAutoNight'
import type { GpsFix } from './useLocation'
import { t } from '../i18n'

const kmhOf = (g: GpsFix | null) => (g?.speed != null && g.speed >= 0 ? g.speed * 3.6 : null)

/**
 * Condus → Parcare după câteva minute pe loc, cât se înregistrează drumul, și Parcare → Condus când
 * pleacă mașina. La deschiderea aplicației nu pornește nimic, iar în Offroad nu se intră în Parcare.
 */
export function useParkingAuto(o: {
  gps: GpsFix | null
  parking: boolean
  /** se înregistrează un drum (nu Offroad, nu Parcare) */
  driving: boolean
  /** mașina stă de la `since` */
  onStill: (since: number) => void
  /** modul din care s-a intrat în Parcare */
  driveModeRef: { current: string }
}) {
  const ref = useRef(o)
  ref.current = o
  const { gps, parking, driving } = o

  useEffect(() => {
    if (!driving) return
    const clock = new StillClock()
    let at: { lat: number; lon: number } | null = null
    // telefonul nu spune mereu viteza când stă: atunci se vede din poziție dacă s-a mișcat
    const speed = (g: GpsFix | null) => {
      const v = kmhOf(g)
      if (!g) return null
      const here = { lat: g.latitude, lon: g.longitude }
      if (v == null && at && distM(at, here) < Math.max(25, g.accuracy ?? 0)) return 0
      const moved = v == null && !!at
      at = here
      return moved ? 10 : v
    }
    const id = setInterval(() => {
      const now = Date.now()
      const since = clock.feed(speed(ref.current.gps), now)
      const min = getSettings().parking.autoMin
      if (!min || since == null || now - since < min * 60_000) return
      clock.reset()
      notify(t('Mașina stă de {min} min: trecere pe Parcare', { min }))
      journalEvent('mode', t('Mașina stă de {min} min: trecere pe Parcare', { min }))
      ref.current.onStill(since)
    }, 1000)
    return () => clearInterval(id)
  }, [driving])

  const leave = useRef(new LeaveWatch())
  useEffect(() => leave.current.reset(), [parking])
  useEffect(() => {
    if (!parking || !leave.current.feed(kmhOf(gps), gps?.accuracy, Date.now())) return
    leave.current.reset()
    const s = getSettings()
    let back = s.modes.find((m) => m.id === ref.current.driveModeRef.current && !m.isParking) ?? s.modes.find((m) => !m.isParking)
    if (!back) return
    // Zi sau Noapte după lumina de acum (nu după cum era când ai parcat)
    if (s.autoNight && (back.id === DAY_MODE_ID || back.id === NIGHT_MODE_ID)) {
      const want = sunNow(gps) < 0 ? NIGHT_MODE_ID : DAY_MODE_ID
      back = s.modes.find((m) => m.id === want && !m.isParking) ?? back
    }
    const target = back
    updateSettings((x) => ({ ...x, activeModeId: target.id }))
    const text = t('Mașina merge: trecere pe {name}', { name: t(target.name) })
    journalEvent('engine', text)
    notify(text)
    alertAsync(t('🚗 Plecare: trecere pe modul {name}', { name: t(target.name) }), undefined, { event: 'engine' })
  }, [gps, parking])
}
