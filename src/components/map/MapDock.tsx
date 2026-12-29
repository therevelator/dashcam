import { Ionicons } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { t as tr, useLang } from '../../i18n'
import { currentGuide, currentTask, fmtDist, stopRoute, wayGoal, wayLeft, wayText } from '../../lib/nav/guide'
import { angDiff } from '../../lib/nav/guideCore'
import { colors } from '../ui'
import { HeadingTape } from './HeadingTape'
import { INK, type MapLook, MapPanel } from './look'
import { TurnIcon } from './WayArrows'

const WAY = '#37d5ff'

/** Săgeata rutei: virajul care urmează sau încotro e drumul. */
export function WayIcon({ heading, live, size }: { heading: number | null; /** e semnal GPS */ live: boolean; size: number }) {
  const g = live ? (currentGuide()?.guidance ?? null) : null
  const color = g?.offRoute ? colors.orange : WAY
  const turn = g && heading != null ? angDiff(heading, g.bearing) : null
  const next = g && !g.offRoute ? currentTask()?.turn() : null
  if (next && turn != null && Math.abs(turn) < 55) return <TurnIcon deg={next.deg} size={size} color={color} />
  if (turn == null) return <Ionicons name="navigate" size={size * 0.85} color={color} />
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44" style={{ transform: [{ rotate: `${Math.round(turn)}deg` }] }}>
      <Path d="M22,3L38,39L22,31L6,39Z" fill={color} />
    </Svg>
  )
}

/** Marginea de jos a hărții mari: butonul de navigație sau, cu ruta pornită, ce urmează pe ea; dedesubt busola-bandă. */
export function MapDock({ look, heading, live, wide, onNav }: { look: MapLook; heading: number | null; live: boolean; /** ecran culcat: una lângă alta */ wide: boolean; onNav: () => void }) {
  useLang()
  const way = currentGuide()
  const g = live ? (way?.guidance ?? null) : null
  const corner = { borderRadius: Math.max(4, look.radius - 6) }
  return (
    <MapPanel look={look} style={[st.dock, wide && st.wide]}>
      {way ? (
        <View style={[st.way, wide && { width: 350 }]}>
          <Pressable accessibilityRole="button" accessibilityHint={tr('Navigație')} onPress={onNav} style={({ pressed }) => [st.main, pressed && { opacity: 0.6 }]}>
            <WayIcon heading={heading} live={live} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={[st.big, { color: look.fg }]} numberOfLines={1} adjustsFontSizeToFit>
                {fmtDist(wayLeft())} <Text style={[st.goal, { color: look.muted }]}>{wayGoal()}</Text>
              </Text>
              <Text style={[st.next, { color: g?.offRoute ? colors.orange : look.fg }]} numberOfLines={2}>
                {g ? wayText(heading) : tr('aștept semnalul GPS')}
              </Text>
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Oprește navigația')} hitSlop={8} onPress={stopRoute} style={({ pressed }) => [st.stop, corner, { borderColor: look.border }, pressed && { opacity: 0.6 }]}>
            <Text style={[st.stopText, { color: look.fg }]}>{tr('Oprește')}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={onNav} style={({ pressed }) => [st.start, corner, { backgroundColor: look.accent }, wide && { width: 210, height: 62 }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="navigate" size={22} color={INK} />
          <Text numberOfLines={1} adjustsFontSizeToFit style={[st.startText, look.skin.upper && { textTransform: 'uppercase', letterSpacing: 0.6 }]}>
            {tr('Navigație')}
          </Text>
        </Pressable>
      )}
      <View style={wide ? { flex: 1 } : undefined}>
        <HeadingTape look={look} heading={heading} target={g?.bearing ?? null} off={!!g?.offRoute} />
      </View>
    </MapPanel>
  )
}

const st = StyleSheet.create({
  dock: { gap: 8, padding: 8 },
  wide: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  way: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  main: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  big: { fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  goal: { fontSize: 12, fontWeight: '500' },
  next: { fontSize: 14, fontWeight: '700' },
  stop: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.3)' },
  stopText: { fontSize: 13, fontWeight: '700' },
  start: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  startText: { color: INK, fontSize: 16, fontWeight: '800' },
})
