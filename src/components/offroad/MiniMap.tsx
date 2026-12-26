import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t as tr, useLang } from '../../i18n'
import type { LatLon } from '../../lib/map/geo'
import type { MapSource } from '../../lib/map/source'
import { type MapTheme, PALETTES } from '../../lib/map/style'
import type { TrailPoint } from '../../lib/offroadCore'
import { colors } from '../ui'
import { type MapObstacle, OffroadMap } from './OffroadMap'

/** Harta mică peste imaginea camerei: 250 m în jurul mașinii. Apăsată, se deschide pe tot ecranul; ținută apăsat, se mută (MiniFloat). */
export function MiniMap({
  width,
  height,
  source,
  theme,
  pos,
  heading,
  trail,
  route,
  obstacles,
  feet,
  onPress,
  onHold,
  wasDragged,
}: {
  width: number
  height: number
  source: MapSource | null
  theme: MapTheme
  pos: LatLon | null
  heading: number | null
  trail: readonly TrailPoint[]
  route: readonly LatLon[] | null
  obstacles?: readonly MapObstacle[]
  feet: boolean
  onPress: () => void
  /** ținută apăsat: începe mutarea */
  onHold?: () => void
  /** atingerea a mutat harta: la ridicare nu mai e și apăsare */
  wasDragged?: () => boolean
}) {
  useLang()
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [source])
  const onError = useCallback(() => setBroken(true), [])
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('Harta pe tot ecranul')} accessibilityHint={onHold && tr('Ține apăsat ca să o muți')} delayLongPress={320} onLongPress={onHold} onPress={() => (wasDragged?.() ? undefined : onPress())} style={[st.map, { width, height, backgroundColor: PALETTES[theme].land }]}>
      {source && pos && !broken ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <OffroadMap compact source={source} theme={theme} pos={pos} heading={heading} meters={250} trail={trail} route={route} obstacles={obstacles} feet={feet} onError={onError} />
        </View>
      ) : (
        <Text style={st.muted}>{!pos ? tr('aștept semnalul GPS') : tr('Fără hartă aici')}</Text>
      )}
    </Pressable>
  )
}

const st = StyleSheet.create({
  map: { borderRadius: 16, borderWidth: 2, borderColor: colors.border, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  muted: { color: colors.muted, fontSize: 13, fontWeight: '600', textAlign: 'center', padding: 6 },
})
