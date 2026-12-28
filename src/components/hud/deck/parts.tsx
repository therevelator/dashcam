import { Ionicons } from '@expo/vector-icons'
import type { ComponentProps, ReactNode } from 'react'
import { Pressable, StyleSheet, Text, type TextProps, View } from 'react-native'
import { Led } from '../dials/SvgArt'
import { segments } from '../dials/segments'
import type { Skin, Tone } from './skins'

export type Icon = ComponentProps<typeof Ionicons>['name']

/**
 * Textul panourilor: mărimea o dă unitatea ecranului, nu fontul mărit din sistem (altfel panourile
 * s-ar micșora la loc ca să încapă). Un singur rând, niciodată tăiat: FitBox micșorează panoul.
 */
export function T({ size, color, weight = '600', style, ...p }: TextProps & { size: number; color: string; weight?: '500' | '600' | '700' | '800' }) {
  return <Text allowFontScaling={false} {...p} style={[{ fontSize: size, color, fontWeight: weight, fontVariant: ['tabular-nums'] }, style]} />
}

/** Scris cu leduri, dacă toate semnele se pot scrie așa; altfel text obișnuit. */
export function LedText({ text, size, color, style }: { text: string; size: number; color: string; style?: TextProps['style'] }) {
  const h = size * 0.92
  const seg = segments(text, h)
  return seg ? <Led seg={seg} h={h} color={color} label={text} /> : <T size={size} color={color} weight="700" style={style}>{text.toUpperCase()}</T>
}

/** Eticheta neagră, ca banda scrisă cu aparatul de etichetat. */
export function Tape({ text, u, size = 7.6 }: { text: string; u: number; size?: number }) {
  return (
    <View pointerEvents="none" style={{ backgroundColor: '#171918', borderRadius: 1.5 * u, paddingHorizontal: 4 * u, height: (size + 3.4) * u, justifyContent: 'center' }}>
      <T size={size * u} color="#eceae2" weight="700" numberOfLines={1} style={{ textTransform: 'uppercase', letterSpacing: 0.3 * u, lineHeight: (size + 2) * u }}>
        {text}
      </T>
    </View>
  )
}

export function Pill({
  skin,
  u,
  onPress,
  onLongPress,
  bg,
  border,
  label,
  tone,
  tag,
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
  tone?: Tone
  /** eticheta de sub pastilă, doar în temele care au etichete */
  tag?: string
  children: ReactNode
}) {
  // în capsula comună pastila nu are fundal al ei; doar cele care atrag atenția și-l păstrează
  const bare = skin.joined && !bg && !border
  const pill = (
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
        height: (skin.pillH ?? 34) * u,
        paddingHorizontal: (bare ? 8 : (skin.padH ?? 12)) * u,
        borderRadius: (skin.radius ?? 17) * u,
        backgroundColor: bare ? undefined : (bg ?? tone?.bg ?? skin.pillBg),
        borderWidth: bare ? 0 : skin.pillBorderW,
        borderColor: border ?? tone?.border ?? skin.pillBorder,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {skin.screws && !skin.joined && <Screws u={u} />}
      {children}
    </Pressable>
  )
  if (!skin.tags || !tag) return pill
  return (
    <View pointerEvents="box-none" style={{ alignItems: 'center', gap: 2 * u }}>
      {pill}
      <Tape text={tag} u={u} />
    </View>
  )
}

/** Șuruburile din colțurile unei plăcuțe (Avionics). */
function Screws({ u }: { u: number }) {
  const s = 3 * u
  const o = 1.4 * u
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {[{ left: o, top: o }, { right: o, top: o }, { left: o, bottom: o }, { right: o, bottom: o }].map((at, k) => (
        <View key={k} style={[{ position: 'absolute', width: s, height: s, borderRadius: s / 2, backgroundColor: '#a7aa98', borderWidth: 0.5, borderColor: '#1c1e17' }, at]} />
      ))}
    </View>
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
