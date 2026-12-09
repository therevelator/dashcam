import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { getBluetoothAudioDevices, onBluetoothAudioChanged } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import type { AutoRecordSettings } from '../lib/settings'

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
    Battery.getBatteryStateAsync()
      .then((s) => alive && setCharging(isPowered(s)))
      .catch(() => {})
    const sub = Battery.addBatteryStateListener(({ batteryState }) => setCharging(isPowered(batteryState)))
    setBtDevices(getBluetoothAudioDevices())
    const off = onBluetoothAudioChanged(setBtDevices)
    // pe iOS evenimentul de rută vine doar cu sesiunea audio activă: verificăm și periodic
    const poll = setInterval(() => setBtDevices(getBluetoothAudioDevices()), 10_000)
    return () => {
      alive = false
      sub.remove()
      off()
      clearInterval(poll)
    }
  }, [enabled])

  return { charging, btDevices }
}

/**
 * Pornire / oprire automată: când se pune încărcătorul sau se conectează mașina pe Bluetooth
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
  const prev = useRef<boolean | null>(null)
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
      journalEvent('power', 'Alimentarea a picat', 1)
    } else if (lostAt.current) {
      const ms = Date.now() - lostAt.current
      lostAt.current = 0
      journalEvent('power', `Alimentarea a revenit după ${(ms / 1000).toFixed(1)} s${ms < graceMs ? ' (întrerupere scurtă, ignorată)' : ''}`)
    } else journalEvent('power', 'Alimentare conectată')
  }, [charging, graceMs])

  useEffect(() => {
    if (!enabled || charging == null) return
    const was = prev.current
    prev.current = trigger
    if (trigger) {
      if (stopTimer.current) {
        // a revenit în intervalul de grație: înregistrarea nu s-a oprit deloc
        clearTimeout(stopTimer.current)
        notify('Alimentarea a revenit, înregistrarea continuă')
      }
      stopTimer.current = null
      // la prima citire pornim doar dacă nu înregistrează deja (pornirea automată la deschidere o face oricum)
      if (was !== true && ref.current.ready && !ref.current.isRecording && !ref.current.parking) ref.current.start()
    } else if (was === true && settings.stopOnDisconnect) {
      if (stopTimer.current) clearTimeout(stopTimer.current)
      const o0 = ref.current
      if (o0.isRecording && !o0.parking)
        notify(`${settings.onBluetooth ? 'Mașina s-a deconectat' : 'Alimentarea a picat'}: mai înregistrez ${graceMs / 1000} s`)
      stopTimer.current = setTimeout(() => {
        stopTimer.current = null
        const o = ref.current
        if (!o.parking && o.isRecording) {
          const why = settings.onBluetooth ? 'Mașina s-a deconectat' : 'Încărcătorul a fost scos'
          journalEvent('power', `${why}: oprire grațioasă după ${graceMs / 1000} s`, 1)
          o.stop(why)
        }
      }, graceMs)
    }
  }, [trigger, enabled, charging, settings.stopOnDisconnect, settings.onBluetooth, graceMs])

  // dacă trigger-ul a venit înainte să fie camera gata, pornim când devine gata
  useEffect(() => {
    if (opts.ready && trigger && !opts.isRecording && !opts.parking && prev.current === true) {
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
