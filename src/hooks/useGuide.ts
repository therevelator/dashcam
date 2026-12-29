import { useEffect, useReducer } from 'react'
import { guideGps, onGuide } from '../lib/nav/guide'
import type { GpsFix } from './useLocation'

/** Re-randează componenta la fiecare schimbare a rutei urmărite. */
export function useGuideState() {
  const [, bump] = useReducer((x: number) => x + 1, 0)
  useEffect(() => onGuide(bump), [])
}

/** În CameraScreen (mereu montat): navigația primește pozițiile pe orice ecran al aplicației. */
export function useGuide(gps: GpsFix | null) {
  useEffect(() => {
    if (gps) guideGps(gps)
  }, [gps])
}
