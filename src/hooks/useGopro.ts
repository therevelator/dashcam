import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { goproWant } from '../lib/gopro/gopro'

/**
 * Leagă GoPro de ecranul camerei: activ la condus, filmează cât filmează telefonul. În Parcare și
 * cu aplicația în fundal (când nici telefonul nu filmează) camera se oprește și se deconectează.
 */
export function useGopro({ enabled, parking, recording }: { enabled: boolean; parking: boolean; recording: boolean }) {
  // `inactive` pe iPhone (Centrul de control, un apel) nu e fundal
  const [front, setFront] = useState(AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFront(s !== 'background'))
    return () => sub.remove()
  }, [])
  const active = enabled && !parking && front
  useEffect(() => goproWant(active, active && recording), [active, recording])
  useEffect(() => () => goproWant(false, false), [])
}
