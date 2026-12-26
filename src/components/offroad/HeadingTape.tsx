import { Ionicons } from '@expo/vector-icons'
import { memo, useEffect, useRef, useState } from 'react'
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { G, Line, Path, Text as SvgText } from 'react-native-svg'
import { fmtDist, wayGoal, wayLeft, wayText } from '../../lib/offroad'
import { angDiff, type Guidance } from '../../lib/offroadCore'
import { t as tr, useLang, windName } from '../../i18n'
import { colors } from '../ui'

const BACK = '#37d5ff'
const H = 62
/** câte grade încap pe bandă */
const SPAN = 120
const EDGE = 16

/** Gradațiile de la nord la nord, plus câte o jumătate de bandă la capete. Se desenează o dată. */
const Strip = memo(function Strip({ px, names }: { px: number; names: string }) {
  const winds = names.split(' ')
  const half = SPAN / 2 + 15
  const marks = Array.from({ length: (360 + 2 * half) / 5 + 1 }, (_, i) => i * 5 - half)
  return (
    <Svg width={(360 + 2 * half) * px} height={H} style={{ position: 'absolute', left: -half * px, top: 0 }}>
      {marks.map((a) => {
        const deg = (a + 360) % 360
        const x = (a + half) * px
        const wind = deg % 45 === 0 ? winds[deg / 45] : null
        const main = deg % 90 === 0
        const long = deg % 15 === 0
        const color = deg === 0 ? colors.red : main ? '#fff' : wind ? '#d6dae0' : colors.muted
        return (
          <G key={a}>
            <Line x1={x} y1={0} x2={x} y2={wind ? 13 : long ? 10 : 6} stroke={color} strokeWidth={wind ? 3 : 1.5} />
            {(wind || long) && (
              <SvgText x={x} y={wind ? 34 : 28} fill={color} fontSize={main ? 21 : wind ? 16 : 12} fontWeight={wind ? '800' : '600'} textAnchor="middle">
                {wind ?? String(deg)}
              </SvgText>
            )}
          </G>
        )
      })}
    </Svg>
  )
})

/** Busola ca o bandă: gradele curg, reperul din mijloc e direcția mașinii. Pana albastră e drumul înapoi. */
export function HeadingTape({ heading, target, off }: { heading: number | null; /** încotro e drumul înapoi, grade */ target: number | null; off: boolean }) {
  useLang()
  const [w, setW] = useState(0)
  const px = w / SPAN
  const slide = useRef(new Animated.Value(heading ?? 0)).current
  const at = useRef(heading ?? 0)
  useEffect(() => {
    if (heading == null) return
    const to = ((heading % 360) + 360) % 360
    // peste nord banda sare la capătul celălalt, unde e desenat același lucru, și curge mai departe
    const from = to - angDiff(at.current, to)
    at.current = to
    slide.setValue(from)
    const a = Animated.timing(slide, { toValue: to, duration: 220, easing: Easing.linear, useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [heading, slide])
  const turn = target != null && heading != null ? angDiff(heading, target) : null
  const lim = w / 2 - EDGE
  const x = turn == null ? 0 : Math.max(-lim, Math.min(lim, turn * px))
  const side = turn == null || Math.abs(turn * px) <= lim ? 0 : Math.sign(turn)
  /** mergi spre drumul înapoi: reperul se face albastru, că pana ar sta ascunsă sub el */
  const ahead = turn != null && Math.abs(turn * px) < 44
  const names = Array.from({ length: 8 }, (_, i) => windName(i * 45)).join(' ')
  return (
    <View
      style={st.tape}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={heading != null ? tr('Busolă: {0}° {1}', { 0: Math.round(heading) % 360, 1: windName(heading) }) : tr('pornește, ca să aflu direcția')}
    >
      {w > 0 && (
        <>
          <Animated.View style={{ position: 'absolute', left: w / 2, top: 0, height: H, opacity: heading == null ? 0.3 : 1, transform: [{ translateX: Animated.multiply(slide, -px) }] }}>
            <Strip px={px} names={names} />
          </Animated.View>
          {turn != null && !ahead && (
            <Svg width={32} height={18} style={{ position: 'absolute', bottom: 0, left: w / 2 + x - 16 }}>
              {/* în afara benzii: vârful arată în ce parte să întorci */}
              <Path d={side ? (side > 0 ? 'M8,2L26,9L8,16Z' : 'M24,2L6,9L24,16Z') : 'M16,1L28,17H4Z'} fill={off ? colors.orange : BACK} stroke="#0e1013" strokeWidth={1.5} strokeLinejoin="round" />
            </Svg>
          )}
          {/* vârf mic sus, ca să nu taie litera de sub el */}
          <Svg width={22} height={14} style={{ position: 'absolute', top: 0, left: w / 2 - 11 }}>
            <Path d="M1,0H21L11,13Z" fill="#ffd23f" stroke="#0e1013" strokeWidth={1.5} strokeLinejoin="round" />
          </Svg>
          {heading != null && (
            <View style={[st.now, ahead && { backgroundColor: off ? colors.orange : BACK, borderColor: off ? colors.orange : BACK }]}>
              <Text style={[st.nowText, ahead && { color: '#0e1013' }]}>
                {Math.round(heading) % 360}° {windName(heading)}
              </Text>
            </View>
          )}
        </>
      )}
      {heading == null && <Text style={st.wait}>{tr('pornește, ca să aflu direcția')}</Text>}
    </View>
  )
}

/** ce are de arătat marginea de jos a hărții mari */
export interface Way {
  /** întoarcerea pornită; `guidance` lipsește cât nu e semnal */
  back: { guidance: Guidance | null; total: number } | null
  onStart: () => void
  onStop: () => void
  /** deschide căutarea și alegerea drumului */
  onNav?: () => void
}

/** Marginea de jos a hărții pe tot ecranul: drumul înapoi și busola-bandă. */
export function MapDock({ heading, way, wide }: { heading: number | null; way: Way; /** ecran culcat: una lângă alta */ wide: boolean }) {
  useLang()
  const g = way.back?.guidance ?? null
  const color = g?.offRoute ? colors.orange : BACK
  const turn = g && heading != null ? angDiff(heading, g.bearing) : null
  return (
    <View style={[st.dock, wide && st.wide]}>
      {way.back ? (
        <View style={[st.way, wide && { width: 350 }]}>
          <View style={[st.arrow, { borderColor: color }]}>
            {turn != null ? (
              <Svg width={44} height={44} viewBox="0 0 44 44" style={{ transform: [{ rotate: `${Math.round(turn)}deg` }] }}>
                <Path d="M22,3L38,39L22,31L6,39Z" fill={color} />
              </Svg>
            ) : (
              <Ionicons name="return-up-back" size={28} color={color} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.big} numberOfLines={1} adjustsFontSizeToFit>
              {fmtDist(wayLeft())} <Text style={st.muted}>{wayGoal()}</Text>
            </Text>
            <Text style={[st.next, g?.offRoute && { color: colors.orange }]} numberOfLines={2}>
              {g ? wayText(heading) : tr('aștept semnalul GPS')}
            </Text>
          </View>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={way.onStop} style={({ pressed }) => [st.btn, pressed && { opacity: 0.6 }]}>
            <Text style={st.btnText}>{tr('Oprește')}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {way.onNav && (
            <Pressable accessibilityRole="button" onPress={way.onNav} style={({ pressed }) => [st.start, { flex: wide ? undefined : 1, paddingHorizontal: 12 }, pressed && { opacity: 0.6 }]}>
              <Ionicons name="search" size={22} color={BACK} />
              <Text style={st.startText}>{tr('Navigație')}</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" onPress={way.onStart} style={({ pressed }) => [st.start, { flex: wide ? undefined : 1, paddingHorizontal: 12 }, pressed && { opacity: 0.6 }]}>
            <Ionicons name="return-up-back" size={22} color={BACK} />
            <Text style={st.startText} numberOfLines={1} adjustsFontSizeToFit>
              {tr('Drumul înapoi')}
            </Text>
          </Pressable>
        </View>
      )}
      <View style={wide ? { flex: 1 } : undefined}>
        <HeadingTape heading={heading} target={g?.bearing ?? null} off={!!g?.offRoute} />
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  dock: { gap: 8, backgroundColor: 'rgba(24,26,30,0.92)', borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 8 },
  wide: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tape: { height: H, borderRadius: 10, overflow: 'hidden', backgroundColor: '#0e1013', alignItems: 'center', justifyContent: 'center' },
  now: { position: 'absolute', bottom: 2, alignSelf: 'center', borderRadius: 7, borderWidth: 1.5, borderColor: '#ffd23f', backgroundColor: '#0e1013', paddingHorizontal: 8 },
  nowText: { color: '#fff', fontSize: 14, lineHeight: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  wait: { color: colors.text, fontSize: 13, fontWeight: '700' },
  way: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrow: { width: 60, height: 60, borderRadius: 30, borderWidth: 2, backgroundColor: '#0e1013', alignItems: 'center', justifyContent: 'center' },
  big: { color: colors.text, fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  next: { color: '#bfefff', fontSize: 14, fontWeight: '700' },
  btn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.chip },
  btnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  start: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, backgroundColor: colors.chip },
  startText: { color: colors.text, fontSize: 15, fontWeight: '700' },
})
