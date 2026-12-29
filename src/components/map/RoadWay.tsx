import { Ionicons } from '@expo/vector-icons'
import { memo, useEffect, useMemo, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { GpsFix } from '../../hooks/useLocation'
import { useMapTheme } from '../../hooks/useMapTheme'
import { useGuideState } from '../../hooks/useGuide'
import { t as tr, useLang } from '../../i18n'
import { currentGuide, fmtDist, stopRoute, wayGoal, wayLeft, wayText } from '../../lib/nav/guide'
import { useSteadySource } from '../../lib/map/source'
import { useSettings } from '../../lib/settings'
import { tripTrack } from '../../lib/tripTrack'
import { NavSheet } from '../nav/NavSheet'
import { colors } from '../ui'
import { MapPanel, useMapLook } from './look'
import { WayIcon } from './MapDock'
import { MapScreen } from './MapScreen'
import type { MiniTouch } from './MiniFloat'
import { MiniMap } from './MiniMap'
import { WayArrows } from './WayArrows'

/**
 * Navigația și harta mare, pe ecranul camerei (Zi, Noapte): săgețile de peste imagine, rândul cu ce urmează,
 * căutarea și harta pe tot ecranul. Nu pornește nimic singur.
 */
export function RoadWay({ gps, heading, altitude, arrows, mapOpen, onMap, navOpen, onNav }: { /** căutarea și alegerea drumului */ navOpen: boolean; onNav: (open: boolean) => void; /** null = fără semnal */ gps: GpsFix | null; heading: number | null; altitude: number | null; /** imaginea camerei se vede */ arrows: boolean; mapOpen: boolean; onMap: (open: boolean) => void }) {
  useLang()
  useGuideState()
  const look = useMapLook()
  const win = useWindowDimensions()
  const portrait = win.height > win.width
  const g = currentGuide()
  const guidance = gps ? g?.guidance ?? null : null
  const insets = useSafeAreaInsets()
  const lat = gps?.latitude
  const lon = gps?.longitude
  const pos = useMemo(() => (lat != null && lon != null ? { lat, lon } : null), [lat, lon])
  const search = navOpen && <NavSheet pos={pos} heading={heading} portrait={portrait} bottom={insets.bottom} onClose={() => onNav(false)} />
  if (mapOpen)
    return (
      <>
        <RoadMap gps={gps} heading={heading} altitude={altitude} portrait={portrait} onNav={() => onNav(true)} onClose={() => onMap(false)} />
        {search}
      </>
    )
  if (!g || navOpen) return search || null
  const color = guidance?.offRoute ? colors.orange : look.fg
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {arrows && <WayArrows width={win.width} height={win.height} heading={heading} guidance={guidance} floor={0.66} roof={portrait ? 0.4 : 0.41} />}
      {/* cu camera oprită, locul e ocupat de butoanele hărții: stă sub ele */}
      <MapPanel look={look} style={[st.chip, { top: win.height * (portrait ? 0.3 : 0.27) + (arrows ? 0 : 76) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Harta pe tot ecranul')} onPress={() => onMap(true)} style={({ pressed }) => [st.main, pressed && { opacity: 0.6 }]}>
          <WayIcon heading={heading} live={!!gps} size={30} />
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={2} maxFontSizeMultiplier={1.2} style={[st.next, { color }]}>{guidance ? wayText(heading) : tr('aștept semnalul GPS')}</Text>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[st.muted, { color: look.muted }]}>{fmtDist(wayLeft())} {wayGoal()}</Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Oprește navigația')} hitSlop={8} onPress={stopRoute} style={({ pressed }) => [st.stop, pressed && { opacity: 0.6 }]}>
          <Ionicons name="close" size={22} color={look.fg} />
        </Pressable>
      </MapPanel>
    </View>
  )
}

/** ultima poziție cunoscută, cu culorile hărții din locul ei: fără semnal harta rămâne unde era */
function useLastPlace(gps: GpsFix | null) {
  const at = useRef<GpsFix | null>(null)
  if (gps) at.current = gps
  const theme = useMapTheme(at)
  const lat = at.current?.latitude
  const lon = at.current?.longitude
  const pos = useMemo(() => (lat != null && lon != null ? { lat, lon } : null), [lat, lon])
  return { theme, pos }
}

/** Harta mică de pe ecranul camerei; locul și mărimea le alege tema. */
export const RoadMini = memo(function RoadMini({ gps, heading, width, height, touch }: { gps: GpsFix | null; heading: number | null; width: number; height: number; touch: MiniTouch }) {
  useGuideState()
  const { theme, pos } = useLastPlace(gps)
  const source = useSteadySource(pos)
  const feet = useSettings().speedUnit === 'mph'
  return <MiniMap width={width} height={height} source={source} theme={theme} pos={pos} heading={heading} trail={tripTrack()} route={currentGuide()?.guide.pts ?? null} feet={feet} touch={touch} />
})

/** harta mare, montată doar cât e deschisă */
function RoadMap({ gps, heading, altitude, portrait, onNav, onClose }: { onNav: () => void; gps: GpsFix | null; heading: number | null; altitude: number | null; portrait: boolean; onClose: () => void }) {
  const { theme, pos } = useLastPlace(gps)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => (close.current(), true))
    return () => sub.remove()
  }, [])
  return (
    <MapScreen
      theme={theme}
      pos={pos}
      heading={heading}
      altitude={altitude}
      speed={gps?.speed ?? null}
      trail={tripTrack()}
      route={currentGuide()?.guide.pts ?? null}
      portrait={portrait}
      live={!!gps}
      onNav={onNav}
      onClose={onClose}
    />
  )
}

const st = StyleSheet.create({
  chip: { position: 'absolute', alignSelf: 'center', maxWidth: 300, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 4 },
  main: { flexShrink: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  next: { fontSize: 15, fontWeight: '800' },
  muted: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  stop: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
