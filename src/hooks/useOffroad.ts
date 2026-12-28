import { useEffect, useReducer } from 'react'
import { currentTrail, loadOffroad, offroadGps, onOffroad, trailPaused, watchTilt, wayGps } from '../lib/offroad'
import { offroadTilt, offroadTiltAlert, useSettings } from '../lib/settings'
import type { GpsFix } from './useLocation'

/** Re-randează componenta la fiecare schimbare din Offroad (poziție, traseu, obstacole). */
export function useOffroadState() {
  const [, bump] = useReducer((x: number) => x + 1, 0)
  useEffect(() => onOffroad(bump), [])
}

/**
 * Partea de fundal a modului Offroad, în CameraScreen (mereu montat): traseul, întoarcerea,
 * obstacolele și avertizarea de răsturnare merg pe orice ecran al aplicației. Oprit = nu face nimic.
 * Întoarce true cât se înregistrează un traseu; în pauza de tabără, nu.
 */
export function useOffroad(gps: GpsFix | null, altitude: { current: { altitude: number | null } }, parking: boolean) {
  const o = useSettings().offroad
  const [tracking, setTracking] = useReducer((_: boolean, v: boolean) => v, false)
  useEffect(() => {
    if (!o.enabled) {
      setTracking(false)
      return
    }
    loadOffroad()
    const sync = () => setTracking(!!currentTrail() && !trailPaused())
    sync()
    return onOffroad(sync)
  }, [o.enabled])
  useEffect(() => {
    if (!gps) return
    if (o.enabled) offroadGps(gps, altitude.current.altitude)
    else wayGps(gps)
  }, [gps, o.enabled, altitude])
  // senzorii de înclinare merg doar cât înregistrezi un traseu (ecranul Offroad îi pornește și el)
  const tilt = o.enabled && (offroadTiltAlert(o) || (o.fourByFour && offroadTilt(o))) && !!o.zero && tracking && !parking
  useEffect(() => (tilt ? watchTilt() : undefined), [tilt])
  return tracking && o.enabled
}
