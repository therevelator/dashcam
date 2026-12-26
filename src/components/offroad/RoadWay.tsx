import { Ionicons } from '@expo/vector-icons'
import { memo, useEffect, useMemo, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import type { GpsFix } from '../../hooks/useLocation'
import { useMapTheme } from '../../hooks/useMapTheme'
import { useOffroadState } from '../../hooks/useOffroad'
import { t as tr, useLang } from '../../i18n'
import { notify } from '../../lib/events'
import { currentGuide, currentTask, currentTrail, fmtDist, startBacktrack, stopBacktrack, wayGoal, wayLeft, wayText } from '../../lib/offroad'
import { angDiff } from '../../lib/offroadCore'
import { useSteadySource } from '../../lib/map/source'
import { getSettings, useSettings } from '../../lib/settings'
import { tripTrack } from '../../lib/wayBack'
import { NavSheet } from '../nav/NavSheet'
import { Sights } from '../nav/Sights'
import { colors } from '../ui'
import { MapScreen } from './MapScreen'
import { MiniMap } from './MiniMap'
import { TurnIcon, WayArrows } from './WayArrows'

/** drumul pe care ai venit: traseul Offroad sau călătoria */
const track = () => (getSettings().offroad.enabled ? currentTrail()?.pts : null) ?? tripTrack()

/** Pornește întoarcerea pe drumul pe care ai venit. */
export function startWayBack() {
  if (!startBacktrack(track())) return notify(tr('Nu am un drum înregistrat pe care să te întorci. Se ține minte de când pornești înregistrarea.'), 'error')
  notify(tr('Te întorci pe drumul pe care ai venit. Atenție la sensurile unice.'))
}

/**
 * Drumul înapoi și harta mare, pe ecranul camerei (Zi, Noapte): aceleași săgeți și aceeași hartă ca în
 * Offroad. Nu pornește nimic singur.
 */
export function RoadWay({ gps, heading, altitude, arrows, mapOpen, onMap, navOpen, onNav }: { /** căutarea și alegerea drumului */ navOpen: boolean; onNav: (open: boolean) => void; /** null = fără semnal */ gps: GpsFix | null; heading: number | null; altitude: number | null; /** imaginea camerei se vede */ arrows: boolean; mapOpen: boolean; onMap: (open: boolean) => void }) {
  useLang()
  useOffroadState()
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
  const sights = arrows && !navOpen && <Sights width={win.width} height={win.height} pos={pos} heading={heading} altitude={altitude} room={{ x: insets.left + 6, y: win.height * 0.16, w: win.width - insets.left - insets.right - 12, h: win.height * (portrait ? 0.48 : 0.5) }} taken={g ? [{ x: win.width / 2 - 190, y: win.height * (portrait ? 0.3 : 0.27), w: 380, h: 84 }] : undefined} max={g ? 5 : 8} />
  if (!g || navOpen)
    return (
      <>
        {sights}
        {search}
      </>
    )
  const turn = guidance && heading != null ? angDiff(heading, guidance.bearing) : null
  const next = guidance && !guidance.offRoute ? (currentTask() ? currentTask()!.turn() : g.guide.nextTurn()) : null
  const color = guidance?.offRoute ? colors.orange : '#37d5ff'
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {sights}
      {arrows && <WayArrows width={win.width} height={win.height} heading={heading} guidance={guidance} floor={0.66} roof={portrait ? 0.4 : 0.41} />}
      {/* cu camera oprită, locul e ocupat de butoanele hărții: stă sub ele */}
      <View style={[st.chip, { top: win.height * (portrait ? 0.3 : 0.27) + (arrows ? 0 : 76) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={tr('Harta pe tot ecranul')} onPress={() => onMap(true)} style={({ pressed }) => [st.main, pressed && { opacity: 0.6 }]}>
          {next && turn != null && Math.abs(turn) < 55 ? (
            <TurnIcon deg={next.deg} size={28} color={color} />
          ) : turn != null ? (
            <Svg width={30} height={30} viewBox="0 0 44 44" style={{ transform: [{ rotate: `${Math.round(turn)}deg` }] }}>
              <Path d="M22,3L38,39L22,31L6,39Z" fill={color} />
            </Svg>
          ) : (
            <Ionicons name={currentTask() ? 'navigate' : 'return-up-back'} size={24} color={color} />
          )}
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={2} maxFontSizeMultiplier={1.2} style={[st.next, guidance?.offRoute && { color }]}>{guidance ? wayText(heading) : tr('aștept semnalul GPS')}</Text>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={st.muted}>{fmtDist(wayLeft())} {wayGoal()}</Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={currentTask() ? tr('Oprește navigația') : tr('Oprește întoarcerea')} hitSlop={8} onPress={stopBacktrack} style={({ pressed }) => [st.stop, pressed && { opacity: 0.6 }]}>
          <Ionicons name="close" size={22} color={colors.text} />
        </Pressable>
      </View>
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
export const RoadMini = memo(function RoadMini({ gps, heading, width, height, onPress }: { gps: GpsFix | null; heading: number | null; width: number; height: number; onPress: () => void }) {
  useOffroadState()
  const { theme, pos } = useLastPlace(gps)
  const source = useSteadySource(pos)
  const feet = useSettings().speedUnit === 'mph'
  return <MiniMap width={width} height={height} source={source} theme={theme} pos={pos} heading={heading} trail={track()} route={currentGuide()?.guide.pts ?? null} feet={feet} onPress={onPress} />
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
  const g = currentGuide()
  return (
    <MapScreen
      theme={theme}
      pos={pos}
      heading={heading}
      altitude={altitude}
      speed={gps?.speed ?? null}
      trail={track()}
      route={g?.guide.pts ?? null}
      obstacles={NONE}
      portrait={portrait}
      way={{ back: g ? { guidance: gps ? g.guidance : null, total: g.guide.total } : null, onStart: startWayBack, onStop: stopBacktrack, onNav }}
      onCamera={onClose}
      onClose={onClose}
    />
  )
}
const NONE: never[] = []

const st = StyleSheet.create({
  chip: { position: 'absolute', alignSelf: 'center', maxWidth: 300, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 26, paddingLeft: 12, paddingRight: 4, backgroundColor: 'rgba(10,14,20,0.78)', borderWidth: 1, borderColor: 'rgba(120,220,255,0.45)' },
  main: { flexShrink: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  next: { color: '#bfefff', fontSize: 15, fontWeight: '800' },
  muted: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  stop: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
