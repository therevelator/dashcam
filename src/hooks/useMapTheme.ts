import type { MapTheme } from '../lib/map/style'
import { useSettings } from '../lib/settings'
import { useSunDark } from './useAutoNight'

/** culorile hărții offroad: alese în setări sau după soare */
export function useMapTheme(gpsRef: { current: { latitude: number; longitude: number } | null }): MapTheme {
  const s = useSettings()
  const dark = useSunDark(gpsRef)
  if (s.offroad.mapTheme !== 'auto') return s.offroad.mapTheme
  // tema cu fundal negru are și harta neagră noaptea
  return !dark ? 'day' : s.uiTheme === 'neon' ? 'hud' : 'night'
}
