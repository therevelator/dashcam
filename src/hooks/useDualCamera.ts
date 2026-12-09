import { useEffect, useState } from 'react'
import { type CameraDevice, VisionCamera } from 'react-native-vision-camera'

export interface DualPair {
  back: CameraDevice
  front: CameraDevice
}

/**
 * Perechea spate + față pe care telefonul o poate folosi simultan.
 * undefined = încă verificăm, null = telefonul nu suportă multi-cam față + spate.
 */
export function useDualPair(): DualPair | null | undefined {
  const [pair, setPair] = useState<DualPair | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!VisionCamera.supportsMultiCamSessions) return null
      const factory = await VisionCamera.createDeviceFactory()
      const combos = factory.supportedMultiCamDeviceCombinations
      const score = (d: CameraDevice) => (d.type === 'wide-angle' ? 0 : 1)
      let best: DualPair | null = null
      for (const combo of combos) {
        const backs = combo.filter((d) => d.position === 'back').sort((a, b) => score(a) - score(b))
        const front = combo.find((d) => d.position === 'front')
        if (!backs.length || !front) continue
        const candidate = { back: backs[0], front }
        if (!best || score(candidate.back) < score(best.back)) best = candidate
      }
      return best
    })()
      .then((p) => !cancelled && setPair(p))
      .catch(() => !cancelled && setPair(null))
    return () => {
      cancelled = true
    }
  }, [])
  return pair
}
