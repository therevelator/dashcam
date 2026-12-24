import { useSyncExternalStore } from 'react'
import { debugLog } from './debugLog'

/**
 * Butonul „Camera off” de pe ecranul principal. Nu intră în setări: la următoarea deschidere a
 * aplicației camera e pornită, ca să nu rămână oprită din greșeală.
 */
let off = false
const listeners = new Set<() => void>()

export const cameraIsOff = () => off

export function setCameraOff(v: boolean) {
  if (off === v) return
  off = v
  debugLog('I', 'cameră', v ? 'oprită din buton' : 'pornită din buton')
  listeners.forEach((l) => l())
}

export const useCameraOff = () =>
  useSyncExternalStore((l) => {
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, cameraIsOff)
