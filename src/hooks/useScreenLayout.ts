import { useSyncExternalStore } from 'react'
import { Dimensions } from 'react-native'
import { type ScreenLayout, screenLayout } from '../lib/screenLayout'

// un singur ascultător pentru toată aplicația: hook-ul e folosit de fiecare text
const listeners = new Set<() => void>()
const read = () => {
  const { width, height } = Dimensions.get('window')
  return screenLayout(width, height)
}
let current = read()
const refresh = () => {
  const next = read()
  if ((Object.keys(next) as (keyof ScreenLayout)[]).every((x) => next[x] === current[x])) return false
  current = next
  return true
}
Dimensions.addEventListener('change', () => {
  if (refresh()) listeners.forEach((l) => l())
})

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
const snapshot = () => current

/** Telefon sau tabletă, portret sau landscape; componenta se redesenează singură când se schimbă. */
export const useScreenLayout = (): ScreenLayout => useSyncExternalStore(subscribe, snapshot)
