import * as Battery from 'expo-battery'
import { useEffect, useRef, useState } from 'react'
import { getBluetoothAudioDevices, onBluetoothAudioChanged } from '../../modules/dashcam-storage/src'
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

const STOP_DELAY_MS = 20_000

/**
 * Pornire / oprire automată: când se pune încărcătorul sau se conectează mașina pe Bluetooth
 * pornim înregistrarea; când dispar (după 20 s, să nu taie la o sughițare de cablu) o oprim,
 * dar niciodată în modul parcare. Camera merge doar cu aplicația deschisă pe ecran.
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
  const { charging, btDevices } = usePowerAndBluetooth(enabled)
  const car = settings.onBluetooth && matchesCar(btDevices, settings.btDevice)
  const power = settings.onCharger && charging === true
  const trigger = enabled && (car || power)

  const ref = useRef(opts)
  ref.current = opts
  const prev = useRef<boolean | null>(null)
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!enabled || charging == null) return
    const was = prev.current
    prev.current = trigger
    if (trigger) {
      if (stopTimer.current) clearTimeout(stopTimer.current)
      stopTimer.current = null
      // la prima citire pornim doar dacă nu înregistrează deja (pornirea automată la deschidere o face oricum)
      if (was !== true && ref.current.ready && !ref.current.isRecording && !ref.current.parking) ref.current.start()
    } else if (was === true && settings.stopOnDisconnect) {
      if (stopTimer.current) clearTimeout(stopTimer.current)
      stopTimer.current = setTimeout(() => {
        stopTimer.current = null
        const o = ref.current
        if (!o.parking && o.isRecording) o.stop(settings.onBluetooth ? 'Mașina s-a deconectat' : 'Încărcătorul a fost scos')
      }, STOP_DELAY_MS)
    }
  }, [trigger, enabled, charging, settings.stopOnDisconnect, settings.onBluetooth])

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
