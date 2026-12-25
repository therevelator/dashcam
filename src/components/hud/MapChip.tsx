import { Ionicons } from '@expo/vector-icons'
import { Pressable, type StyleProp, type ViewStyle } from 'react-native'
import { buttonLabel } from './labels'
import type { HudProps } from './types'

/** Butonul hărții mici, printre pastilele de sus ale temelor vechi. */
export function MapChip({ p, style, color = '#fff', on = '#4aa8ff' }: { p: HudProps; style?: StyleProp<ViewStyle>; color?: string; /** culoarea cât harta e pe ecran */ on?: string }) {
  const m = p.map
  if (!m) return null
  return (
    <Pressable onPress={m.onToggle} hitSlop={6} accessibilityRole="button" accessibilityLabel={buttonLabel('map')} accessibilityState={{ selected: m.on }} style={style}>
      <Ionicons name={m.on ? 'map' : 'map-outline'} size={17} color={m.on ? on : color} />
    </Pressable>
  )
}
