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
  // în capsula comună pastila nu are fundal al ei; doar cele care atrag atenția și-l păstrează
  const bare = skin.joined && !bg && !border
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
        paddingHorizontal: (bare ? 8 : (skin.padH ?? 12)) * u,
        borderRadius: (skin.radius ?? 17) * u,
        backgroundColor: bare ? undefined : (bg ?? skin.pillBg),
        borderWidth: bare ? 0 : skin.pillBorderW,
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

/** Patru colțare în jurul părintelui (Neon). */
export function Brackets({ color, u, out = 3 }: { color: string; u: number; out?: number }) {
  const o = -out * u
  const base = { position: 'absolute', width: 9 * u, height: 9 * u, borderColor: color } as const
  const b = 1.8 * u
  const r = 4 * u
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: o, right: o, top: o, bottom: o }}>
      <View style={[base, { left: 0, top: 0, borderLeftWidth: b, borderTopWidth: b, borderTopLeftRadius: r }]} />
      <View style={[base, { right: 0, top: 0, borderRightWidth: b, borderTopWidth: b, borderTopRightRadius: r }]} />
      <View style={[base, { left: 0, bottom: 0, borderLeftWidth: b, borderBottomWidth: b, borderBottomLeftRadius: r }]} />
      <View style={[base, { right: 0, bottom: 0, borderRightWidth: b, borderBottomWidth: b, borderBottomRightRadius: r }]} />
    </View>
  )
}
