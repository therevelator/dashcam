import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { t as tr, useLang } from '../../i18n'
import type { LatLon } from '../../lib/map/geo'
import type { MapSource } from '../../lib/map/source'
import { type MapTheme, PALETTES } from '../../lib/map/style'
import type { TrailPoint } from '../../lib/nav/guideCore'
import { colors } from '../ui'
import type { MiniTouch } from './MiniFloat'
import { LiveMap } from './LiveMap'
import { useMapLook } from './look'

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
  feet,
  touch,
}: {
  width: number
  height: number
  source: MapSource | null
  theme: MapTheme
  pos: LatLon | null
  heading: number | null
  trail: readonly TrailPoint[]
  route: readonly LatLon[] | null
  feet: boolean
  /** apăsată = harta mare, ținută apăsat = se mută */
  touch: MiniTouch
}) {
  useLang()
  const look = useMapLook()
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [source])
  const onError = useCallback(() => setBroken(true), [])
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('Harta pe tot ecranul')} accessibilityHint={tr('Ține apăsat ca să o muți')} {...touch} style={[st.map, { width, height, borderColor: look.border, borderRadius: look.skin.radius == null ? 16 : look.radius, backgroundColor: PALETTES[theme].land }]}>
      {source && pos && !broken ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <LiveMap compact source={source} theme={theme} pos={pos} heading={heading} meters={250} trail={trail} route={route} feet={feet} onError={onError} />
        </View>
      ) : (
        <Text style={st.muted}>{!pos ? tr('aștept semnalul GPS') : tr('Fără hartă aici')}</Text>
      )}
    </Pressable>
  )
}

const st = StyleSheet.create({
  map: { borderWidth: 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  muted: { color: colors.muted, fontSize: 13, fontWeight: '600', textAlign: 'center', padding: 6 },
})
