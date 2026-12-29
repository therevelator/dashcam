import type { MapTheme } from '../lib/map/style'
import { useSettings } from '../lib/settings'
import { useSunDark } from './useAutoNight'

/** culorile hărții: alese în setări sau după soare */
export function useMapTheme(gpsRef: { current: { latitude: number; longitude: number } | null }): MapTheme {
  const s = useSettings()
  const dark = useSunDark(gpsRef)
  if (s.map.theme !== 'auto') return s.map.theme
  // tema cu fundal negru are și harta neagră noaptea
  return !dark ? 'day' : s.uiTheme === 'neon' ? 'hud' : 'night'
}
