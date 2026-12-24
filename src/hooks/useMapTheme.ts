import type { MapTheme } from '../lib/map/style'
import { useSettings } from '../lib/settings'
import { useSunDark } from './useAutoNight'

/** temele cu fundal negru au și harta neagră noaptea */
const BLACK_THEMES: readonly string[] = ['neon', 'hud', 'cluster']

/** culorile hărții offroad: alese în setări sau după soare */
export function useMapTheme(gpsRef: { current: { latitude: number; longitude: number } | null }): MapTheme {
  const s = useSettings()
  const dark = useSunDark(gpsRef)
  if (s.offroad.mapTheme !== 'auto') return s.offroad.mapTheme
  return !dark ? 'day' : BLACK_THEMES.includes(s.uiTheme) ? 'hud' : 'night'
}
