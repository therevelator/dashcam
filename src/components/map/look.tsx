import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps, ReactNode } from 'react'
import { Pressable, type StyleProp, Text, View, type ViewStyle } from 'react-native'
import { useSettings } from '../../lib/settings'
import { Brackets, LedText } from '../hud/deck/parts'
import { type Skin, SKINS } from '../hud/deck/skins'

/** Culorile și formele temei alese, pentru tot ce stă peste hartă: aceleași ca la pastilele de peste imagine. */
export interface MapLook {
  skin: Skin
  bg: string
  fg: string
  muted: string
  accent: string
  border: string
  borderW: number
  /** colțurile panourilor; butoanele au `round` */
  radius: number
}

/** harta e mai deschisă decât imaginea camerei: sub atât, scrisul temelor străvezii nu s-ar mai citi */
const SOLID = 0.88
const solid = (c: string) => c.replace(/^rgba\((.+),\s*([\d.]+)\)$/, (_, rgb, a) => `rgba(${rgb},${Math.max(SOLID, +a)})`)

export function useMapLook(): MapLook {
  const skin = SKINS[useSettings().uiTheme]
  const tone = skin.tones?.map
  return {
    skin,
    bg: solid(tone?.bg ?? skin.pillBg),
    fg: tone?.fg ?? skin.text,
    muted: skin.muted,
    accent: skin.accent,
    border: tone?.border ?? skin.pillBorder,
    borderW: skin.pillBorderW,
    radius: skin.radius == null ? 18 : skin.radius + 3,
  }
}

/** Un panou peste hartă, cu rama temei. */
export function MapPanel({ look, style, children }: { look: MapLook; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={[{ backgroundColor: look.bg, borderColor: look.border, borderWidth: look.borderW, borderRadius: look.radius }, style]}>
      {children}
      {look.skin.brackets && <Brackets color={look.skin.brackets} u={1} />}
    </View>
  )
}

/** Un buton peste hartă: rotund la temele cu pastile rotunde, cu colțurile temei la celelalte. */
export function MapButton({ look, icon, text, label, color, on = false, size = 54, onPress }: { look: MapLook; icon?: ComponentProps<typeof Ionicons>['name']; /** în locul pictogramei */ text?: string; label: string; color?: string; /** plin, în culoarea temei */ on?: boolean; size?: number; onPress: () => void }) {
  const fg = on ? INK : (color ?? look.fg)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: look.skin.radius == null ? size / 2 : look.radius,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: on ? look.accent : look.bg,
        borderWidth: look.borderW,
        borderColor: on ? look.accent : look.border,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {icon ? <Ionicons name={icon} size={size * 0.48} color={fg} /> : look.skin.led ? <LedText text={text ?? ''} size={size * 0.36} color={fg} /> : <Text maxFontSizeMultiplier={1} style={{ color: fg, fontSize: size * 0.34, fontWeight: '800' }}>{text}</Text>}
    </Pressable>
  )
}
/** scrisul de pe culoarea temei */
export const INK = '#14161a'
