import { Image, type ImageSourcePropType, View } from 'react-native'
import type { PlateKind } from './skins'

/** ramele pastilelor din Avionics: capetele rămân cum sunt, mijlocul se întinde după text */
const PARTS: Record<PlateKind, { cap: number; img: [ImageSourcePropType, ImageSourcePropType, ImageSourcePropType] }> = {
  rec: { cap: 44, img: [require('../../../../assets/avionics/pill-rec-l.png'), require('../../../../assets/avionics/pill-rec-m.png'), require('../../../../assets/avionics/pill-rec-r.png')] },
  plate: { cap: 34, img: [require('../../../../assets/avionics/pill-plate-l.png'), require('../../../../assets/avionics/pill-plate-m.png'), require('../../../../assets/avionics/pill-plate-r.png')] },
  key: { cap: 34, img: [require('../../../../assets/avionics/pill-key-l.png'), require('../../../../assets/avionics/pill-key-m.png'), require('../../../../assets/avionics/pill-key-r.png')] },
}
/** înălțimea pozei */
const H = 110

export function Plate({ kind, h, tint, edge }: { kind: PlateKind; h: number; /** lumina dinăuntru, la stările care atrag atenția */ tint?: string; edge?: string }) {
  const { cap, img } = PARTS[kind]
  const w = Math.round((cap * h) / H)
  const inset = h * (kind === 'rec' ? 0.17 : 0.13)
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      <Image source={img[1]} fadeDuration={0} resizeMode="stretch" style={{ position: 'absolute', left: w - 0.5, right: w - 0.5, top: 0, height: h, width: undefined }} />
      <Image source={img[0]} fadeDuration={0} resizeMode="stretch" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} />
      <Image source={img[2]} fadeDuration={0} resizeMode="stretch" style={{ position: 'absolute', right: 0, top: 0, width: w, height: h }} />
      {!!(tint || edge) && <View style={{ position: 'absolute', left: inset, right: inset, top: inset, bottom: inset, borderRadius: h * (kind === 'rec' ? 0.3 : 0.1), backgroundColor: tint, borderWidth: edge ? 1.4 : 0, borderColor: edge }} />}
    </View>
  )
}
