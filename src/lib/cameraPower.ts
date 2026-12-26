import { debugLog } from './debugLog'
import { getSettings, updateSettings, useSettings } from './settings'

/**
 * Butonul „Camera off” de pe ecranul principal. Se ține minte: după redeschiderea aplicației camera
 * rămâne cum ai lăsat-o (cerut de proprietar, pentru telefonul din care nu se vede drumul).
 */
export const cameraIsOff = () => getSettings().cameraOff.off

export function setCameraOff(v: boolean) {
  if (cameraIsOff() === v) return
  debugLog('I', 'cameră', v ? 'oprită din buton' : 'pornită din buton')
  updateSettings((s) => ({ ...s, cameraOff: { ...s.cameraOff, off: v } }))
}

export const useCameraOff = () => useSettings().cameraOff.off
