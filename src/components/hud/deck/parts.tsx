import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps, ReactNode } from 'react'
import { Pressable, Text, type TextProps, View } from 'react-native'
import type { Skin } from './skins'

export type Icon = ComponentProps<typeof Ionicons>['name']

/**
 * Textul panourilor: mărimea o dă unitatea ecranului, nu fontul mărit din sistem (altfel panourile
 * s-ar micșora la loc ca să încapă). Un singur rând, niciodată tăiat: FitBox micșorează panoul.
 */
export function T({ size, color, weight = '600', style, ...p }: TextProps & { size: number; color: string; weight?: '500' | '600' | '700' | '800' }) {
  return <Text allowFontScaling={false} {...p} style={[{ fontSize: size, color, fontWeight: weight, fontVariant: ['tabular-nums'] }, style]} />
}

export function Pill({
  skin,
  u,
  onPress,
  onLongPress,
  bg,
  border,
  label,
  children,
}: {
  skin: Skin
  u: number
  onPress?: () => void
  onLongPress?: () => void
  bg?: string
  border?: string
  /** pentru cititorul de ecran */
  label?: string
  children: ReactNode
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress}
      hitSlop={5}
      accessibilityLabel={label}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6 * u,
        height: 34 * u,
        paddingHorizontal: 12 * u,
        borderRadius: 17 * u,
        backgroundColor: bg ?? skin.pillBg,
        borderWidth: skin.pillBorderW,
        borderColor: border ?? skin.pillBorder,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {children}
    </Pressable>
  )
}

export function Dot({ size, color }: { size: number; color: string }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
}
