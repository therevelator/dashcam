import { Accelerometer } from 'expo-sensors'
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { attitudeUp, currentTilt, watchAttitude } from '../lib/attitude'
import { emitLive, pushTele, vehicleFrame } from '../lib/telemetry'
import { pushG } from '../lib/track'

const WINDOW_MS = 250
const TELE_MS = 200

/**
 * Forța g pentru traseul clipului (pachetul de probă): maximul abaterii de la 1g pe ferestre
 * de 250 ms, cât timp înregistrăm. Tot de aici vine telemetria (g pe axele mașinii, 5/s) și
 * învățarea axei „înainte” (vezi vehicleFrame.ts). Intervalul de citire e global în expo-sensors (50 ms).
 *
 * `live`: g-metrul de pe ecran merge și fără înregistrare (ecranul camerei vizibil); în traseul
 * clipului și în bufferul de telemetrie intră doar cât înregistrăm.
 */
export function useGLog(recording: boolean, telemetry = true, live = false) {
  const enabled = recording || (telemetry && live)
  useEffect(() => {
    if (!enabled) return
    // iOS raportează accelerația cu semn opus față de Android
    const sign = Platform.OS === 'ios' ? -1 : 1
    let windowMax = 0
    let has = false
    // vârful cu semn pe fereastra de telemetrie
    let pk = { lon: 0, lat: 0, vert: 0, horiz: 0 }
    let pkN = 0
    const unwatch = telemetry ? watchAttitude() : null
    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      windowMax = Math.max(windowMax, Math.abs(Math.sqrt(x * x + y * y + z * z) - 1))
      has = true
      if (!telemetry) return
      const g = vehicleFrame.feed([x * sign, y * sign, z * sign], Date.now(), attitudeUp())
      // media pe fereastră (netezește vibrațiile), cu vârful vertical păstrat pentru gropi
      pk = {
        lon: pk.lon + g.lon,
        lat: pk.lat + g.lat,
        vert: Math.abs(g.vert) > Math.abs(pk.vert) ? g.vert : pk.vert,
        horiz: pk.horiz + g.horiz,
      }
      pkN++
    })
    const t = setInterval(() => {
      if (has && recording) pushG(windowMax)
      windowMax = 0
      has = false
    }, WINDOW_MS)
    const tt = telemetry
      ? setInterval(() => {
          if (!pkN) return
          const v = { lon: pk.lon / pkN, lat: pk.lat / pkN, vert: pk.vert, horiz: pk.horiz / pkN }
          // cu axele știute: forța mediei, nu media vibrațiilor
          if (vehicleFrame.forward) v.horiz = Math.hypot(v.lon, v.lat)
          pk = { lon: 0, lat: 0, vert: 0, horiz: 0 }
          pkN = 0
          const now = Date.now()
          if (recording) pushTele(now, v, currentTilt())
          emitLive({ ...v, learned: !!vehicleFrame.forward })
        }, TELE_MS)
      : null
    return () => {
      sub.remove()
      unwatch?.()
      clearInterval(t)
      if (tt) clearInterval(tt)
    }
  }, [enabled, recording, telemetry])
}
