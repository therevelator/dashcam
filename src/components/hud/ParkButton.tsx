import { Ionicons } from '@expo/vector-icons'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { t } from '../../i18n'
import type { HudProps } from './types'

interface Look {
  /** mărimea butonului, cât celelalte pictograme din bară */
  size: number
  /** culoarea pictogramelor temei */
  color: string
  /** fundalul și marginea butoanelor din temă; fără el, doar semnul P ca pictogramă */
  box?: StyleProp<ViewStyle>
  /** ornamentul casetei */
  deco?: ReactNode
}

/**
 * Butonul Parcare, lângă Record, desenat ca celelalte butoane ale temei: oprește filmarea de drum și
 * pornește supravegherea. În Parcare același buton, verde, reia condusul. În Offroad lipsește: de
 * acolo nu se intră în Parcare.
 */
function ParkButton({ p, size, color, box, deco }: Look & { p: HudProps }) {
  const d = p.deck
  const go = d?.parking ? d.onResume : d?.onPark
  if (!d || !go) return null
  const sign = Math.round(size * (box ? 0.54 : 0.6))
  return (
    <Pressable
      onPress={go}
      hitSlop={5}
      accessibilityRole="button"
      accessibilityLabel={d.parking ? t('Reia condusul') : t('Parcare')}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' },
        box,
        d.parking && { backgroundColor: '#1e8c50', borderColor: '#1e8c50' },
        pressed && { opacity: 0.6 },
      ]}
    >
      {deco}
      {d.parking ? (
        <Ionicons name="car-sport" size={size * 0.56} color="#fff" />
      ) : (
        <View style={{ width: sign, height: sign, borderRadius: sign * 0.24, borderWidth: Math.max(1.5, sign * 0.085), borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
          <Text allowFontScaling={false} style={[s.p, { color, fontSize: sign * 0.62, lineHeight: sign * 0.74 }]}>
            P
          </Text>
        </View>
      )}
    </Pressable>
  )
}

/** Record și Parcare: în bara orizontală unul lângă altul, ca restul butoanelor; în cea verticală Parcare e dedesubt. */
export function RecordPark({ p, row, gap = 6, children, ...look }: Look & { p: HudProps; row: boolean; gap?: number; children: ReactNode }) {
  const d = p.deck
  if (!d || !(d.parking || d.onPark)) return children
  const park = <ParkButton p={p} {...look} />
  if (row)
    return (
      <>
        {children}
        {park}
      </>
    )
  return (
    <View style={{ alignItems: 'center', gap }}>
      {children}
      {park}
    </View>
  )
}

const s = StyleSheet.create({
  p: { fontWeight: '800', includeFontPadding: false, textAlign: 'center' },
})
