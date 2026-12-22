import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { onVibe, startVibe, vibeThreshold } from '../lib/engineVibe'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { obdEngineRunning } from '../lib/obd/obd'
import { getSettings, updateSettings } from '../lib/settings'
import { DAY_MODE_ID, NIGHT_MODE_ID, sunNow } from './useAutoNight'
import { alertAsync } from '../lib/telegramQueue'
import { t } from '../i18n'

/** peste viteza asta, ținută câteva secunde, mașina sigur merge */
const DRIVE_KMH = 15
const DRIVE_HOLD_MS = 5_000
/** sub viteza asta stăm pe loc (GPS-ul „plutește” 1–4 km/h și cu mașina oprită) */
const STILL_KMH = 5
/** cu un semn clar de oprire (Bluetooth plecat, OBD: contact luat) ajunge un minut pe loc */
const QUICK_PARK_MS = 60_000
/** vibrațiile peste prag atâta timp = motor pornit */
const VIBE_HOLD_MS = 20_000

export type EngineState = 'running' | 'off' | 'unknown'

export interface EngineInfo {
  state: EngineState
  /** de ce credem asta, pe scurt */
  why: string
  /** nivelul vibrațiilor (mili-g), dacă se măsoară */
  vibe: number | null
}

let shared: EngineInfo = { state: 'unknown', why: '', vibe: null }
const sharedListeners = new Set<() => void>()
/** Starea curentă a motorului, pentru Setări (o calculează ecranul camerei). */
export function useEngineInfo(): EngineInfo {
  return useSyncExternalStore(
    (l) => {
      sharedListeners.add(l)
      return () => sharedListeners.delete(l)
    },
    () => shared,
  )
}

/**
 * Motorul pornit / oprit fără încărcare (telefonul e alimentat permanent de modulul de parcare,
 * deci priza nu spune nimic). Semnale, de la cel mai sigur:
 * 1. OBD-II, dacă e conectat: turație, tensiunea bateriei (≥ 13,2 V = alternator / DC-DC), ECU tăcut;
 * 2. Bluetooth-ul mașinii (radioul se stinge cu contactul);
 * 3. mișcarea din GPS (peste 15 km/h câteva secunde);
 * 4. vibrațiile motorului din accelerometru, după calibrare (nu merge la electrice);
 * 5. fără niciunul: „pe loc de N minute” = parcat.
 *
 * Cu „Parcare automată”, la motor oprit trece pe modul Parcare, iar la plecare înapoi pe modul de
 * condus de dinainte. Dacă alegi tu Parcare de mână, revine pe condus doar când mașina chiar merge.
 */
export function useEngineDetect(o: {
  speedKmh: number | null
  /** Bluetooth-ul mașinii e conectat acum (null = nu folosim semnalul) */
  carBt: boolean | null
  parking: boolean
  activeModeId: string
  ready: boolean
  /** poziția, pentru alegerea Zi / Noapte la plecarea din Parcare */
  gpsRef?: { current: { latitude: number; longitude: number } | null }
}): EngineInfo {
  const ref = useRef(o)
  ref.current = o
  const [info, setInfo] = useState<EngineInfo>({ state: 'unknown', why: '', vibe: null })
  const settings = getSettings().engine
  const vibeOn = settings.vibration && vibeThreshold(settings.vibOn, settings.vibOff) != null

  // ---- vibrațiile (doar cu calibrare) ----
  const vibe = useRef<number | null>(null)
  const vibeAboveSince = useRef(0)
  useEffect(() => {
    if (!vibeOn) {
      vibe.current = null
      return
    }
    const stop = startVibe()
    const off = onVibe((v) => {
      vibe.current = v
    })
    return () => {
      off()
      stop()
    }
  }, [vibeOn])

  // ---- mișcarea ----
  const fastSince = useRef(0)
  const stillSince = useRef(Date.now())
  const lastKnownKmh = useRef<number | null>(null)
  // viteză negativă = GPS fără viteză validă: tot „nu știm”
  const sp = o.speedKmh != null && o.speedKmh >= 0 ? o.speedKmh : null
  if (sp != null && sp >= DRIVE_KMH) {
    if (!fastSince.current) fastSince.current = Date.now()
  } else fastSince.current = 0
  if (sp != null) lastKnownKmh.current = sp
  // Fără GPS (tunel, parcare subterană, semnal pierdut) nu știm că stăm pe loc. Înainte, lipsa
  // vitezei număra ca „pe loc”: după 10 min fără semnal în mers aplicația trecea singură pe Parcare,
  // iar zdruncinăturile drumului trimiteau apoi alerte de parcare pe Telegram. Acum, dacă semnalul
  // s-a pierdut în mers, ceasul de „pe loc” stă pe zero până revine o poziție.
  if (sp != null ? sp >= STILL_KMH : (lastKnownKmh.current ?? 0) >= STILL_KMH) stillSince.current = Date.now()

  // ---- Bluetooth: front de cădere / urcare ----
  const btPrev = useRef<boolean | null>(null)
  const btLostAt = useRef(0)
  const btJoinedAt = useRef(0)
  useEffect(() => {
    if (o.carBt == null) return
    if (btPrev.current === true && !o.carBt) btLostAt.current = Date.now()
    if (btPrev.current === false && o.carBt) btJoinedAt.current = Date.now()
    btPrev.current = o.carBt
  }, [o.carBt])

  // ---- modul ales de mână: nu ne luptăm cu utilizatorul ----
  const ourSwitch = useRef(false)
  const manualPark = useRef(false)
  const prevMode = useRef(o.activeModeId)
  useEffect(() => {
    if (prevMode.current === o.activeModeId) return
    prevMode.current = o.activeModeId
    if (ourSwitch.current) {
      ourSwitch.current = false
      return
    }
    // ales de mână: pe Parcare revenim doar la mers; pe condus mai așteptăm o perioadă întreagă
    manualPark.current = o.parking
    stillSince.current = Date.now()
    btLostAt.current = 0
    btJoinedAt.current = 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.activeModeId])

  useEffect(() => {
    const tick = () => {
      const r = ref.current
      const s = getSettings()
      const e = s.engine
      const now = Date.now()
      // GPS pierdut în mers: și între randări (fără poziții nouă ecranul poate să nu se mai redeseneze)
      const spNow = r.speedKmh != null && r.speedKmh >= 0 ? r.speedKmh : null
      if (spNow == null && (lastKnownKmh.current ?? 0) >= STILL_KMH) stillSince.current = now
      // semnalele de „pornit”
      const obd = e.useObd ? obdEngineRunning() : null
      const moving = fastSince.current > 0 && now - fastSince.current >= DRIVE_HOLD_MS
      const bt = e.useBluetooth ? r.carBt : null
      const thr = e.vibration ? vibeThreshold(e.vibOn, e.vibOff) : null
      const v = vibe.current
      if (thr != null && v != null && v >= thr) {
        if (!vibeAboveSince.current) vibeAboveSince.current = now
      } else vibeAboveSince.current = 0
      const vib = thr != null && v != null ? vibeAboveSince.current > 0 && now - vibeAboveSince.current >= VIBE_HOLD_MS : null
      const stillMs = now - stillSince.current

      let state: EngineState = 'unknown'
      let why = ''
      if (obd === true) [state, why] = ['running', t('OBD: motor / contact pornit')]
      else if (moving) [state, why] = ['running', t('mers {0} km/h', { 0: Math.round(r.speedKmh ?? 0) })]
      else if (bt === true) [state, why] = ['running', t('Bluetooth-ul mașinii e conectat')]
      else if (vib === true) [state, why] = ['running', t('vibrații de motor')]
      else if (obd === false && stillMs > QUICK_PARK_MS) [state, why] = ['off', t('OBD: contact oprit')]
      else if (bt === false && btLostAt.current && now - btLostAt.current > QUICK_PARK_MS && stillMs > QUICK_PARK_MS)
        [state, why] = ['off', t('Bluetooth-ul mașinii s-a deconectat')]
      // aici niciun semnal nu zice „pornit”: doar timpul pe loc
      else if (stillMs > e.parkAfterMin * 60_000)
        [state, why] = ['off', t('pe loc de {0} min', { 0: Math.round(stillMs / 60_000) })]
      if (shared.state !== state || shared.why !== why || shared.vibe !== v) {
        shared = { state, why, vibe: v }
        setInfo(shared)
        sharedListeners.forEach((l) => l())
      }

      if (!r.ready) return
      // mersul efectiv scoate din Parcare mereu (și fără „Parcare automată”): altfel, plecat de pe loc
      // cu modul Parcare uitat pornit, bucla de condus nu filmează
      if (!e.autoParking && !(r.parking && moving)) return
      const parkingMode = s.modes.find((m) => m.isParking)
      if (!parkingMode) return
      const tg = (text: string) => alertAsync(text, undefined, { event: 'engine' })
      if (!r.parking && state === 'off') {
        ourSwitch.current = true
        manualPark.current = false
        updateSettings((x) => ({ ...x, activeModeId: parkingMode.id, engine: { ...x.engine, driveModeId: x.activeModeId } }))
        journalEvent('engine', t('Motor oprit ({why}): trecere pe Parcare', { why }))
        notify(t('Motor oprit ({why}): trecere pe Parcare', { why }))
        tg(t('🅿️ Parcat: trecere pe modul Parcare\nMotor oprit: {why}.', { why }))
      } else if (r.parking && state === 'running') {
        // după Parcare aleasă de mână, doar mersul efectiv ne scoate din ea (altfel ai sta în mașină cu
        // motorul pornit și n-ai putea alege Parcare)
        if (manualPark.current && !moving) return
        // un Bluetooth / OBD / vibrații prezente de dinainte nu sunt „plecare”: vrem o schimbare
        const fresh =
          moving ||
          (obd === true) ||
          (bt === true && btJoinedAt.current > 0 && now - btJoinedAt.current < 60_000) ||
          vib === true
        if (!fresh) return
        let back = s.modes.find((m) => m.id === e.driveModeId && !m.isParking) ?? s.modes.find((m) => !m.isParking)
        if (!back) return
        // Zi sau Noapte după lumina de acum (nu după cum era când ai parcat)
        if (s.autoNight && (back.id === DAY_MODE_ID || back.id === NIGHT_MODE_ID)) {
          const want = sunNow(r.gpsRef?.current ?? null) < 0 ? NIGHT_MODE_ID : DAY_MODE_ID
          back = s.modes.find((m) => m.id === want && !m.isParking) ?? back
        }
        const target = back
        ourSwitch.current = true
        manualPark.current = false
        stillSince.current = now
        updateSettings((x) => ({ ...x, activeModeId: target.id }))
        journalEvent('engine', t('Motor pornit ({why}): trecere pe {name}', { why, name: t(target.name) }))
        notify(t('Motor pornit ({why}): trecere pe {name}', { why, name: t(target.name) }))
        tg(t('🚗 Plecare: trecere pe modul {name}\nMotor pornit: {why}.', { name: t(target.name), why }))
      }
    }
    const id = setInterval(tick, 5000)
    return () => clearInterval(id)
  }, [])

  return info
}
