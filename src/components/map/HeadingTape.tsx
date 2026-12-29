import { memo, useEffect, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import Svg, { G, Line, Path, Text as SvgText } from 'react-native-svg'
import { angDiff } from '../../lib/nav/guideCore'
import { t as tr, useLang, windName } from '../../i18n'
import { colors } from '../ui'
import { INK, type MapLook } from './look'

/** drumul din față, ca săgețile de peste imagine */
const WAY = '#37d5ff'
const H = 62
/** câte grade încap pe bandă */
const SPAN = 120
const EDGE = 16

/** Gradațiile de la nord la nord, plus câte o jumătate de bandă la capete. Se desenează o dată. */
const Strip = memo(function Strip({ px, names, fg, muted }: { px: number; names: string; fg: string; muted: string }) {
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
        const color = deg === 0 ? colors.red : wind ? fg : muted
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

/** Busola ca o bandă: gradele curg, reperul din mijloc e direcția mașinii. Pana albastră e încotro merge ruta. */
export function HeadingTape({ look, heading, target, off }: { look: MapLook; heading: number | null; /** încotro merge ruta, grade */ target: number | null; off: boolean }) {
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
  /** mergi pe direcția rutei: reperul se face albastru, că pana ar sta ascunsă sub el */
  const ahead = turn != null && Math.abs(turn * px) < 44
  const names = Array.from({ length: 8 }, (_, i) => windName(i * 45)).join(' ')
  return (
    <View
      style={[st.tape, { borderRadius: Math.max(4, look.radius - 6) }]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={heading != null ? tr('Busolă: {0}° {1}', { 0: Math.round(heading) % 360, 1: windName(heading) }) : tr('pornește, ca să aflu direcția')}
    >
      {w > 0 && (
        <>
          <Animated.View style={{ position: 'absolute', left: w / 2, top: 0, height: H, opacity: heading == null ? 0.3 : 1, transform: [{ translateX: Animated.multiply(slide, -px) }] }}>
            <Strip px={px} names={names} fg={look.fg} muted={look.muted} />
          </Animated.View>
          {turn != null && !ahead && (
            <Svg width={32} height={18} style={{ position: 'absolute', bottom: 0, left: w / 2 + x - 16 }}>
              {/* în afara benzii: vârful arată în ce parte să întorci */}
              <Path d={side ? (side > 0 ? 'M8,2L26,9L8,16Z' : 'M24,2L6,9L24,16Z') : 'M16,1L28,17H4Z'} fill={off ? colors.orange : WAY} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
            </Svg>
          )}
          {/* vârf mic sus, ca să nu taie litera de sub el */}
          <Svg width={22} height={14} style={{ position: 'absolute', top: 0, left: w / 2 - 11 }}>
            <Path d="M1,0H21L11,13Z" fill={look.accent} stroke={INK} strokeWidth={1.5} strokeLinejoin="round" />
          </Svg>
          {heading != null && (
            <View style={[st.now, { borderColor: look.accent }, ahead && { backgroundColor: off ? colors.orange : WAY, borderColor: off ? colors.orange : WAY }]}>
              <Text maxFontSizeMultiplier={1} style={[st.nowText, { color: ahead ? INK : look.fg }]}>
                {Math.round(heading) % 360}° {windName(heading)}
              </Text>
            </View>
          )}
        </>
      )}
      {heading == null && <Text style={[st.wait, { color: look.fg }]}>{tr('pornește, ca să aflu direcția')}</Text>}
    </View>
  )
}

const st = StyleSheet.create({
  tape: { height: H, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  now: { position: 'absolute', bottom: 2, alignSelf: 'center', borderRadius: 7, borderWidth: 1.5, backgroundColor: INK, paddingHorizontal: 8 },
  nowText: { fontSize: 14, lineHeight: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  wait: { fontSize: 13, fontWeight: '700' },
})
