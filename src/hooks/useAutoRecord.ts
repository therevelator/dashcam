import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { getBluetoothAudioDevices, isPlugged, onBluetoothAudioChanged } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import type { AutoRecordSettings } from '../lib/settings'
import { t as tr } from '../i18n'

/** peste viteza asta mașina „merge” */
const MOVING_KMH = 8
/** fără alimentare, oprim doar după ce mașina a stat pe loc atât (semafor, ambuteiaj = nu) */
const STILL_MS = 3 * 60_000

const isPowered = (s: Battery.BatteryState) => s === Battery.BatteryState.CHARGING || s === Battery.BatteryState.FULL

export const matchesCar = (devices: string[], wanted: string) =>
  wanted ? devices.some((d) => d.toLowerCase().includes(wanted.toLowerCase())) : devices.length > 0

/** Încărcătorul și dispozitivele audio Bluetooth conectate acum. */
export function usePowerAndBluetooth(enabled: boolean) {
  const [charging, setCharging] = useState<boolean | null>(null)
  const [btDevices, setBtDevices] = useState<string[]>([])

  useEffect(() => {
    if (!enabled) return
    let alive = true
    // „alimentat” = în priză, nu „încarcă acum”: încălzit, telefonul pune încărcarea pe pauză cu
    // cablul în el, iar asta nu e un motiv să oprim înregistrarea
    const powered = (s: Battery.BatteryState) => isPowered(s) || isPlugged() === true
    const refresh = () =>
      Battery.getBatteryStateAsync()
        .then((s) => alive && setCharging(powered(s)))
        .catch(() => {})
    void refresh()
    const sub = Battery.addBatteryStateListener(({ batteryState }) => setCharging(powered(batteryState)))
    const plugPoll = setInterval(refresh, 5_000)
    setBtDevices(getBluetoothAudioDevices())
    const off = onBluetoothAudioChanged(setBtDevices)
    // pe iOS evenimentul de rută vine doar cu sesiunea audio activă: verificăm și periodic
    const poll = setInterval(() => setBtDevices(getBluetoothAudioDevices()), 10_000)
    return () => {
      alive = false
      sub.remove()
      off()
      clearInterval(poll)
      clearInterval(plugPoll)
    }
  }, [enabled])

  return { charging, btDevices }
}

/**
 * Pornire / oprire automată: când se pune încărcătorul (nu când era deja pus la deschiderea aplicației) sau se conectează mașina pe Bluetooth
 * pornim înregistrarea; când dispar o oprim, dar niciodată în modul parcare. Camera merge doar
 * cu aplicația deschisă pe ecran.
 *
 * Oprire grațioasă: la pierderea alimentării nu oprim instant, mai înregistrăm `graceSec`
 * (implicit 10 s), apoi oprim curat, ca segmentul să se închidă și să se scrie corect. Dacă
 * alimentarea revine în interval (cablu care se mișcă, pornirea motorului), nu oprim deloc și
 * trecem în jurnal întreruperea ignorată, cu durata ei.
 */
export function useAutoRecord(opts: {
  settings: AutoRecordSettings
  /** camera e gata (altfel nu are sens să pornim) */
  ready: boolean
  parking: boolean
  isRecording: boolean
  start: () => void
  stop: (reason: string) => void
  /** viteza GPS curentă, km/h (null = necunoscută) */
  speedKmh?: number | null
}) {
  const { settings } = opts
  const enabled = settings.onCharger || settings.onBluetooth
  const { charging, btDevices } = usePowerAndBluetooth(true)
  const graceMs = Math.max(3, settings.graceSec ?? 10) * 1000
  const car = settings.onBluetooth && matchesCar(btDevices, settings.btDevice)
  const power = settings.onCharger && charging === true
  const trigger = enabled && (car || power)

  const ref = useRef(opts)
  ref.current = opts
  // ultima dată când mașina chiar mergea: la semafor / în trafic (start-stop care taie priza,
  // Bluetooth care se reconectează) nu oprim, doar după ce stăm pe loc STILL_MS
  const movingAt = useRef(0)
  if (opts.speedKmh != null && opts.speedKmh >= MOVING_KMH) movingAt.current = Date.now()
  const prev = useRef<boolean | null>(null)
  /** semnalul a venit înainte să fie camera gata */
  const waiting = useRef(false)
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lostAt = useRef(0)

  // jurnal: alimentarea, independent de pornirea automată
  const prevCharging = useRef<boolean | null>(null)
  useEffect(() => {
    if (charging == null) return
    const was = prevCharging.current
    prevCharging.current = charging
    if (was == null || was === charging) return
    if (!charging) {
      lostAt.current = Date.now()
      journalEvent('power', tr('Alimentarea s-a întrerupt'), 1)
    } else if (lostAt.current) {
      const ms = Date.now() - lostAt.current
      lostAt.current = 0
      journalEvent('power', tr('Alimentarea a revenit după {0} s{1}', { 0: (ms / 1000).toFixed(1), 1: ms < graceMs ? tr(' (întrerupere scurtă, ignorată)') : '' }))
    } else journalEvent('power', tr('Alimentare conectată'))
  }, [charging, graceMs])

  useEffect(() => {
    if (!enabled || charging == null) return
    const was = prev.current
    prev.current = trigger
    if (trigger) {
      if (stopTimer.current) {
        // a revenit în intervalul de grație: înregistrarea nu s-a oprit deloc
        clearTimeout(stopTimer.current)
        notify(tr('Alimentarea a revenit, înregistrarea continuă'))
      }
      stopTimer.current = null
      // prima citire e starea de la deschidere: aplicația nu pornește singură să filmeze
      if (was !== false || ref.current.isRecording || ref.current.parking) return
      if (ref.current.ready) ref.current.start()
      else waiting.current = true
    } else if (was === true && settings.stopOnDisconnect) {
      if (stopTimer.current) clearTimeout(stopTimer.current)
      const o0 = ref.current
      if (o0.isRecording && !o0.parking)
        notify(tr('{0}: înregistrarea continuă încă {1} s', { 0: settings.onBluetooth ? tr('Mașina s-a deconectat') : tr('Alimentarea s-a întrerupt'), 1: graceMs / 1000 }))
      const check = () => {
        stopTimer.current = null
        const o = ref.current
        if (o.parking || !o.isRecording) return
        const still = Date.now() - movingAt.current
        if (still < STILL_MS) {
          // am mers de curând: probabil semafor / trafic; mai verificăm până pornim sau stăm de-a binelea
          stopTimer.current = setTimeout(check, 15_000)
          return
        }
        const why = settings.onBluetooth ? tr('Mașina s-a deconectat') : tr('Încărcătorul a fost scos')
        journalEvent('power', tr('{why}: oprire grațioasă după {0} s', { why, 0: graceMs / 1000 }), 1)
        o.stop(why)
      }
      stopTimer.current = setTimeout(check, graceMs)
    }
  }, [trigger, enabled, charging, settings.stopOnDisconnect, settings.onBluetooth, graceMs])

  // dacă trigger-ul a venit înainte să fie camera gata, pornim când devine gata
  useEffect(() => {
    if (opts.ready && trigger && waiting.current) {
      waiting.current = false
      const t = setTimeout(() => {
        const o = ref.current
        if (o.ready && !o.isRecording && !o.parking) o.start()
      }, 1500)
      return () => clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.ready])

  useEffect(() => () => {
    if (stopTimer.current) clearTimeout(stopTimer.current)
  }, [])

  return { charging, btDevices, car, power }
}
