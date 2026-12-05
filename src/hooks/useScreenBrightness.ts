import * as Brightness from 'expo-brightness'
import { useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'

/**
 * Setează luminozitatea ecranului cât timp aplicația e în față.
 * Android: luminozitate doar pentru fereastra aplicației, revine singură la ieșire.
 * iOS: luminozitatea e globală, așa că o memorăm și o punem la loc când ieșim.
 */
export function useScreenBrightness(target: number | null) {
  const original = useRef<number | null>(null)

  useEffect(() => {
    if (Platform.OS === 'ios' && original.current == null) {
      Brightness.getBrightnessAsync()
        .then((b) => {
          if (original.current == null) original.current = b
        })
        .catch(() => {})
    }
  }, [])

  useEffect(() => {
    const apply = async () => {
      try {
        if (target == null) {
          if (Platform.OS === 'android') await Brightness.restoreSystemBrightnessAsync()
          else if (original.current != null) await Brightness.setBrightnessAsync(original.current)
        } else {
          await Brightness.setBrightnessAsync(Math.max(0.01, Math.min(1, target)))
        }
      } catch {}
    }
    void apply()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void apply()
      else if (Platform.OS === 'ios' && original.current != null)
        Brightness.setBrightnessAsync(original.current).catch(() => {})
    })
    return () => sub.remove()
  }, [target])

  useEffect(
    () => () => {
      if (Platform.OS === 'ios' && original.current != null)
        Brightness.setBrightnessAsync(original.current).catch(() => {})
    },
    [],
  )
}
