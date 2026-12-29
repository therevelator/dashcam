import { useEffect, useRef } from 'react'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { LeaveWatch, SpeedGuess, StillClock } from '../lib/parkingAutoCore'
import { getSettings, updateSettings } from '../lib/settings'
import { alertAsync } from '../lib/telegramQueue'
import { pauseTrip, resumeTrip, tripActive, tripPausedAt } from '../lib/trip'
import { DAY_MODE_ID, NIGHT_MODE_ID, sunNow } from './useAutoNight'
import type { GpsFix } from './useLocation'
import { t } from '../i18n'

const kmhOf = (g: GpsFix | null) => (g?.speed != null && g.speed >= 0 ? g.speed * 3.6 : null)

/** pe loc de atât: călătoria intră în pauză (filmarea continuă) */
const BREAK_MS = 5 * 60_000

/**
 * Mașina oprită cu filmarea pornită și plecarea din Parcare. Cât nu e Parcare, filmarea continuă:
 * călătoria intră în pauză după 5 min, iar după `parking.resumeMin` se încheie. După `parking.autoMin` pe loc
 * se trece pe Parcare (dacă `canPark`); la plecare se trece singur pe condus.
 */
export function useParkingAuto(o: {
  gps: GpsFix | null
  parking: boolean
  /** se înregistrează un drum (nu Offroad, nu Parcare) */
  driving: boolean
  /** mașina stă de la `since` și nu mai pleacă: călătoria se încheie; false = a plecat din nou */
  onLongStop: (since: number | false) => void
  /** telefonul e în suport (pe ecran sau în priză), nu în buzunarul cuiva */
  canPark: () => boolean
  /** mașina stă de la `since` destul cât să trecem pe Parcare */
  onPark: (since: number) => void
  /** modul din care s-a intrat în Parcare */
  driveModeRef: { current: string }
}) {
  const ref = useRef(o)
  ref.current = o
  const { gps, parking, driving } = o

  useEffect(() => {
    if (!driving) return
    const clock = new StillClock()
    const guess = new SpeedGuess()
    let last: GpsFix | null = null
    let kmh: number | null = null
    let long = false
    let asked = false
    const id = setInterval(() => {
      const now = Date.now()
      const g = ref.current.gps
      if (g !== last) kmh = g ? guess.feed(kmhOf(g), { lat: g.latitude, lon: g.longitude }, g.accuracy) : null
      last = g
      const since = clock.feed(kmh, now)
      if (since == null) {
        if (kmh != null && tripPausedAt() != null) {
          resumeTrip()
          journalEvent('halt', t('Mașina a plecat; călătoria continuă'))
        }
        if (long) ref.current.onLongStop(false)
        long = asked = false
        return
      }
      const auto = getSettings().parking.autoMin
      if (auto && !asked && now - since >= auto * 60_000 && ref.current.canPark()) {
        asked = true
        journalEvent('halt', t('Mașina stă de {0} min: trecere pe Parcare', { 0: auto }))
        notify(t('Mașina stă de {0} min: trecere pe Parcare', { 0: auto }))
        ref.current.onPark(since)
        return
      }
      if (long) return
      if (now - since >= Math.max(BREAK_MS, getSettings().parking.resumeMin * 60_000)) {
        long = true
        ref.current.onLongStop(since)
      } else if (now - since >= BREAK_MS && tripActive() && tripPausedAt() == null) {
        pauseTrip(since)
        journalEvent('halt', t('Mașina stă de {min} min: călătoria e în pauză, filmarea continuă', { min: Math.round(BREAK_MS / 60_000) }))
      }
    }, 1000)
    return () => {
      clearInterval(id)
      // oprirea filmării nu lasă un drum în pauză fără nimeni care să-l reia
      if (long) ref.current.onLongStop(false)
    }
  }, [driving])

  const leave = useRef(new LeaveWatch())
  useEffect(() => leave.current.reset(), [parking])
  useEffect(() => {
    if (!parking || !leave.current.feed(kmhOf(gps), gps?.accuracy, Date.now(), gps ? { lat: gps.latitude, lon: gps.longitude } : undefined)) return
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
