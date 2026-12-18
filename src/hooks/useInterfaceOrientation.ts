import { useEffect, useState } from 'react'
import { Dimensions, Platform } from 'react-native'
import * as ScreenOrientation from 'expo-screen-orientation'
import type { CameraOrientation } from 'react-native-vision-camera'

/**
 * iOS: orientarea interfeței pentru output-urile camerei.
 *
 * VisionCamera ('interface') citește windowScene.interfaceOrientation chiar în notificarea de rotire
 * a TELEFONULUI. Atunci interfața încă nu s-a rotit (UIKit o rotește după), deci citea orientarea
 * veche și nu mai afla de cea nouă: imaginea / clipul rămâneau culcate după ce întorceai telefonul
 * în portret. Iar când orientarea se schimbă din Setări (lockAsync), telefonul nu se mișcă deloc,
 * deci nu venea nicio notificare. expo-screen-orientation anunță abia la finalul rotirii interfeței;
 * în plus reverificăm la fiecare schimbare de dimensiuni a ferestrei.
 *
 * Maparea e a VisionCamera: UIInterfaceOrientation.landscapeLeft -> 'right', landscapeRight -> 'left'.
 */
const toCamera = (o: ScreenOrientation.Orientation): CameraOrientation | undefined => {
  switch (o) {
    case ScreenOrientation.Orientation.PORTRAIT_UP:
      return 'up'
    case ScreenOrientation.Orientation.PORTRAIT_DOWN:
      return 'down'
    case ScreenOrientation.Orientation.LANDSCAPE_LEFT:
      return 'right'
    case ScreenOrientation.Orientation.LANDSCAPE_RIGHT:
      return 'left'
    default:
      return undefined
  }
}

const fromWindow = (): CameraOrientation => {
  const { width, height } = Dimensions.get('window')
  return width > height ? 'right' : 'up'
}

export function useIosInterfaceOrientation(enabled = Platform.OS === 'ios'): CameraOrientation | undefined {
  const [orientation, setOrientation] = useState<CameraOrientation | undefined>(() => (enabled ? fromWindow() : undefined))
  useEffect(() => {
    if (!enabled) return
    let stop = false
    const refresh = () => {
      ScreenOrientation.getOrientationAsync()
        .then((o) => {
          if (stop) return
          // necunoscută: păstrăm valoarea veche dacă se potrivește cu forma ferestrei, altfel o ghicim
          setOrientation((prev) => {
            const known = toCamera(o)
            if (known) return known
            const win = fromWindow()
            const sameShape = prev != null && (prev === 'up' || prev === 'down') === (win === 'up')
            return sameShape ? prev : win
          })
        })
        .catch(() => {})
    }
    refresh()
    const sub = ScreenOrientation.addOrientationChangeListener((e) => {
      const o = toCamera(e.orientationInfo.orientation)
      if (o) setOrientation(o)
      else refresh()
    })
    // schimbarea de dimensiuni vine după ce interfața s-a rotit: atunci orientarea citită e cea nouă
    const dim = Dimensions.addEventListener('change', () => {
      refresh()
      // încă o dată după animația de rotire (iOS actualizează scena la finalul ei)
      setTimeout(refresh, 600)
    })
    return () => {
      stop = true
      ScreenOrientation.removeOrientationChangeListener(sub)
      dim.remove()
    }
  }, [enabled])
  return orientation
}
