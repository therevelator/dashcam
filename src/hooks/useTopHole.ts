import { useMemo } from 'react'
import { Platform } from 'react-native'
import { topCutouts } from '../../modules/dashcam-storage/src'
import { type Hole, iphoneHole, topHole } from '../components/hud/dials/wings'

/** Decupajul camerei din marginea de sus; null = fără decupaj, sau nu știm unde e. */
export function useTopHole(width: number, height: number, top: number): Hole | null {
  return useMemo(() => {
    if (height <= width || top <= 0) return null
    if (Platform.OS === 'ios') return iphoneHole(width, top)
    return Platform.OS === 'android' ? topHole(topCutouts(), width, top) : null
  }, [width, height, top])
}
