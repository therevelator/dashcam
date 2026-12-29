import { memo } from 'react'
import { Image, type ImageSourcePropType, View } from 'react-native'
import type { Rect } from '../dials/shapes'

/** Piesele tăiate din pozele proprietarului (tools/hud/avionics_sprites.py). Fără scris pe ele: textele și acele sunt vii. */
export const PIECES = {
  metal: require('../../../../assets/avionics/metal.jpg'),
  caseP: require('../../../../assets/avionics/housing-p.png'),
  caseL: require('../../../../assets/avionics/housing-l.png'),
  key: require('../../../../assets/avionics/key.png'),
  keyOn: require('../../../../assets/avionics/key-on.png'),
  keyPale: require('../../../../assets/avionics/key-pale.png'),
  rec: require('../../../../assets/avionics/rec.png'),
  recOn: require('../../../../assets/avionics/rec-on.png'),
  recHinge: require('../../../../assets/avionics/rec-hinge.png'),
  recHingeOn: require('../../../../assets/avionics/rec-hinge-on.png'),
  bracket: require('../../../../assets/avionics/bracket.png'),
  up: require('../../../../assets/avionics/toggle-up.png'),
  down: require('../../../../assets/avionics/toggle-down.png'),
  on: require('../../../../assets/avionics/switch-on.png'),
  off: require('../../../../assets/avionics/switch-off.png'),
  screws: [
    require('../../../../assets/avionics/screw-a.png'),
    require('../../../../assets/avionics/screw-b.png'),
    require('../../../../assets/avionics/screw-c.png'),
    require('../../../../assets/avionics/screw-d.png'),
  ],
  hub: require('../../../../assets/avionics/hub.png'),
  jet: require('../../../../assets/avionics/jet.png'),
} as Record<string, ImageSourcePropType> & { screws: ImageSourcePropType[] }

/** O piesă pusă la locul ei, întinsă exact cât dreptunghiul. */
export const Piece = memo(function Piece({ src, x, y, w, h }: Rect & { src: ImageSourcePropType }) {
  return <Image source={src} fadeDuration={0} resizeMode="stretch" style={{ position: 'absolute', left: x, top: y, width: w, height: h }} />
})

/** Tablă: aceeași foaie, altă bucată și altă parte în sus pentru fiecare placă. */
export const Metal = memo(function Metal({ x, y, w, h, turn = 0, shade = 0 }: Rect & { turn?: number; /** cât de umbrită e */ shade?: number }) {
  // foaia are 1500 × 640; acoperă placa fără să se întindă
  const k = Math.max(w / 1500, h / 640, 0.42)
  const [W, H] = [1500 * k, 640 * k]
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: x, top: y, width: w, height: h, overflow: 'hidden', backgroundColor: '#585d50' }}>
      <Image source={PIECES.metal} fadeDuration={0} resizeMode="stretch" style={{ position: 'absolute', left: -(W - w) * ((turn * 0.37) % 1), top: -(H - h) * ((turn * 0.61) % 1), width: W, height: H, transform: [{ scaleX: turn % 2 ? -1 : 1 }] }} />
      {shade > 0 && <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: '#000000', opacity: shade }} />}
    </View>
  )
})
