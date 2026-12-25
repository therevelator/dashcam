import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useBackgroundOn } from '../lib/background'
import { goproWant } from '../lib/gopro/gopro'

/**
 * Leagă GoPro de ecranul camerei: activ la condus, filmează cât filmează telefonul. În Parcare și
 * cu aplicația în fundal fără nimic de înregistrat, camera se oprește și se deconectează.
 */
export function useGopro({ enabled, parking, recording }: { enabled: boolean; parking: boolean; recording: boolean }) {
  // `inactive` pe iPhone (Centrul de control, un apel) nu e fundal
  const [front, setFront] = useState(AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFront(s !== 'background'))
    return () => sub.remove()
  }, [])
  const bg = useBackgroundOn()
  const active = enabled && !parking && (front || bg)
  useEffect(() => goproWant(active, active && recording), [active, recording])
  useEffect(() => () => goproWant(false, false), [])
}
