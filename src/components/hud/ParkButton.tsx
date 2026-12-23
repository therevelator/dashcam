import { Ionicons } from '@expo/vector-icons'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { t } from '../../i18n'
import type { HudProps } from './types'

/**
 * Butonul Parcare, sub Record, la fel în toate temele: oprește filmarea de drum și pornește supravegherea.
 * În Parcare același buton reia condusul. În Offroad lipsește: de acolo nu se intră în Parcare.
 */
export function ParkButton({ p, w, h }: { p: HudProps; w: number; h: number }) {
  const d = p.deck
  const go = d?.parking ? d.onResume : d?.onPark
  if (!d || !go) return null
  return (
    <Pressable
      onPress={go}
      hitSlop={5}
      accessibilityRole="button"
      accessibilityLabel={d.parking ? t('Reia condusul') : t('Parcare')}
      style={({ pressed }) => ({
        width: w,
        height: h,
        borderRadius: h * 0.32,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.85)',
        backgroundColor: d.parking ? '#1e8c50' : '#1e5ac8',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {d.parking ? (
        <Ionicons name="car-sport" size={h * 0.72} color="#fff" />
      ) : (
        <Text allowFontScaling={false} style={{ color: '#fff', fontSize: h * 0.68, lineHeight: h * 0.84, fontWeight: '800', includeFontPadding: false }}>
          P
        </Text>
      )}
    </Pressable>
  )
}

/** Record cu Parcare dedesubt. În barele orizontale, `scale` face loc: Record se micșorează cât să încapă amândouă. */
export function RecordPark({ p, size, scale = 1, w, h, children }: { p: HudProps; /** mărimea butonului Record */ size: number; scale?: number; w: number; h: number; children: ReactNode }) {
  const d = p.deck
  if (!d || !(d.parking || d.onPark)) return children
  return (
    <View style={{ alignItems: 'center', gap: Math.max(3, h * 0.16) }}>
      <View style={{ width: size * scale, height: size * scale, alignItems: 'center', justifyContent: 'center' }}>
        <View style={scale === 1 ? null : { transform: [{ scale }] }}>{children}</View>
      </View>
      <ParkButton p={p} w={w} h={h} />
    </View>
  )
}
