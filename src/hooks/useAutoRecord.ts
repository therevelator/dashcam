import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { isPlugged } from '../../modules/dashcam-storage/src'
import { journalEvent } from '../lib/journal'
import { AutoDrive, SpeedGuess } from '../lib/parkingAutoCore'
import type { AutoRecordSettings } from '../lib/settings'
import { t as tr } from '../i18n'
import type { GpsFix } from './useLocation'

/** o întrerupere mai scurtă de atât e un cablu mișcat sau pornirea motorului */
const BLIP_MS = 10_000
/** o poziție mai veche de atât nu mai spune nimic despre viteza de acum */
const FRESH_MS = 5_000

/** Telefonul e în priză (null = încă nu se știe); întreruperile intră în jurnal. */
function usePlugged() {
  const [plugged, setPlugged] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    // „alimentat” = în priză, nu „încarcă acum”: încălzit, telefonul pune încărcarea pe pauză cu cablul în el
    const powered = (s: Battery.BatteryState) => s === Battery.BatteryState.CHARGING || s === Battery.BatteryState.FULL || isPlugged() === true
    const refresh = () =>
      Battery.getBatteryStateAsync()
        .then((s) => alive && setPlugged(powered(s)))
        .catch(() => {})
    void refresh()
    const sub = Battery.addBatteryStateListener(({ batteryState }) => setPlugged(powered(batteryState)))
    const poll = setInterval(refresh, 5_000)
    return () => {
      alive = false
      sub.remove()
      clearInterval(poll)
    }
  }, [])

  const prev = useRef<boolean | null>(null)
  const lostAt = useRef(0)
  useEffect(() => {
    if (plugged == null) return
    const was = prev.current
    prev.current = plugged
    if (was == null || was === plugged) return
    if (!plugged) {
      lostAt.current = Date.now()
      journalEvent('power', tr('Alimentarea s-a întrerupt'), 1)
    } else if (lostAt.current) {
      const ms = Date.now() - lostAt.current
      lostAt.current = 0
      journalEvent('power', tr('Alimentarea a revenit după {0} s{1}', { 0: (ms / 1000).toFixed(1), 1: ms < BLIP_MS ? tr(' (întrerupere scurtă, ignorată)') : '' }))
    } else journalEvent('power', tr('Alimentare conectată'))
  }, [plugged])
  return plugged
}

/**
 * Auto-record și Auto-resume: filmarea pornește singură când mașina pleacă, nu la simpla punere la
 * încărcat (altfel ar filma și acasă, pe noptieră). Regulile sunt în parkingAutoCore.ts.
 */
export function useAutoRecord(o: {
  settings: AutoRecordSettings
  gps: GpsFix | null
  /** se filmează sau s-a cerut filmarea */
  recording: boolean
  /** acum are voie să pornească singură (nu în Parcare, în Offroad sau cu camera oprită din buton) */
  allowed: boolean
  start: (why: 'record' | 'resume') => void
}) {
  const plugged = usePlugged()
  const ref = useRef({ ...o, plugged })
  ref.current = { ...o, plugged }
  const drive = useRef(new AutoDrive())
  const seen = useRef<{ gps: GpsFix | null; at: number; kmh: number | null }>({ gps: null, at: 0, kmh: null })
  const guess = useRef(new SpeedGuess())
  if (o.gps !== seen.current.gps) {
    const g = o.gps
    const kmh = g ? guess.current.feed(g.speed != null && g.speed >= 0 ? g.speed * 3.6 : null, { lat: g.latitude, lon: g.longitude }, g.accuracy) : null
    seen.current = { gps: g, at: Date.now(), kmh }
  }
  useEffect(() => {
    const id = setInterval(() => {
      const n = ref.current
      const s = seen.current
      const now = Date.now()
      const fresh = now - s.at < FRESH_MS
      const go = drive.current.feed({
        now,
        kmh: fresh ? s.kmh : null,
        accuracy: s.gps?.accuracy,
        plugged: n.plugged,
        recording: n.recording,
        autoRecord: n.allowed && n.settings.start,
        autoResume: n.allowed && n.settings.resume,
      })
      if (go) n.start(go)
    }, 1000)
    return () => clearInterval(id)
  }, [])
  return {
    /** nu mai porni nimic singură până nu pornești tu */
    block: useRef(() => drive.current.block()).current,
    /** filmarea s-a oprit; `byUser` = cu degetul, deci nu repornește până nu stă mașina o dată */
    stopped: useRef((byUser: boolean) => drive.current.stopped(Date.now(), byUser)).current,
  }
}
