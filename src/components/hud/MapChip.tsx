import { Ionicons } from '@expo/vector-icons'
import { Pressable, type StyleProp, type ViewStyle } from 'react-native'
import { t } from '../../i18n'
import type { HudProps } from './types'

/** Butonul hărții mici, în modul doar text. */
export function MapChip({ p, style }: { p: HudProps; style?: StyleProp<ViewStyle> }) {
  const m = p.map
  if (!m) return null
  return (
    <Pressable onPress={m.onToggle} hitSlop={6} accessibilityRole="button" accessibilityLabel={t('Harta mică')} accessibilityState={{ selected: m.on }} style={style}>
      <Ionicons name={m.on ? 'map' : 'map-outline'} size={17} color={m.on ? '#4aa8ff' : '#fff'} />
    </Pressable>
  )
}
