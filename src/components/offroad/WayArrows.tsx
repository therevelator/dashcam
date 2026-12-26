import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Animated, Easing, StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg'
import { currentGuide, currentTask, fmtDist, offroadFix } from '../../lib/offroad'
import { angDiff, type Guidance, type NextTurn } from '../../lib/offroadCore'
import { aheadArrow, chevrons, TURN_ICON, turnScene, UTURN_ICON } from '../../lib/wayShape'

/** la ce distanță pe drum stă fiecare treaptă a săgeții de mers înainte, m */
const FAR = [7, 10.5, 15, 21, 29, 40, 55]
const NEAR = [7, 11, 17, 26, 38]
/** drumul e în lateral / în spate, grade */
const ASIDE = 55
const BEHIND = 130
/** sub atât ești pe direcție și se vede săgeata de-a lungul drumului */
const STRAIGHT = 22
/** săgeata curbată apare cu atâtea secunde înainte de viraj, în limitele astea (m) */
const AHEAD_S = 9
const AHEAD_M = [40, 250] as const

/** virajul de acum: cel de pe drum, dacă e aproape, sau încotro să întorci ca să ajungi pe el */
function turnNow(turn: number, guidance: Guidance): NextTurn | null {
  if (Math.abs(turn) > ASIDE) return { m: 0, deg: turn }
  // pe o rută virajul îl știe motorul de rute, nu forma drumului: o curbă nu e un viraj
  const next = guidance.offRoute ? null : currentTask() ? currentTask()!.turn() : currentGuide()?.guide.nextTurn(AHEAD_M[1])
  const near = Math.max(AHEAD_M[0], Math.min(AHEAD_M[1], (offroadFix()?.speed ?? 0) * AHEAD_S))
  return next && next.m <= near ? next : null
}

interface Paint {
  /** de la fețele din umbră la cele din lumină */
  tones: [number[], number[], number[]]
  /** fața mare, de sus în jos */
  front: [string, string, string]
  edge: string
  glow: string
}
const BLUE: Paint = { tones: [[10, 58, 150], [28, 122, 240], [200, 243, 255]], front: ['#8ce2ff', '#3aa8ff', '#1573f4'], edge: '#d8f6ff', glow: '#1d8dff' }
/** în afara traseului */
const ORANGE: Paint = { tones: [[120, 48, 0], [232, 122, 0], [255, 236, 190]], front: ['#ffd27a', '#ffa21f', '#f07800'], edge: '#fff0d8', glow: '#ff9500' }

const shade = (t: Paint['tones'], tone: number) => {
  const [a, b, k] = tone < 0.5 ? [t[0], t[1], tone * 2] : [t[1], t[2], tone * 2 - 1]
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`
}

/** urcă și coboară încet, ca un obiect care stă în aer; o mișcă sistemul, fără redesenare */
function Hover({ by, children }: { by: number; children: ReactNode }) {
  const [t] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const go = (toValue: number) => Animated.timing(t, { toValue, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false })
    const loop = Animated.loop(Animated.sequence([go(1), go(0)]))
    loop.start()
    return () => loop.stop()
  }, [t])
  return <Animated.View style={{ transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [by, -by] }) }] }}>{children}</Animated.View>
}

/** cât se vede drumul prin săgeată */
const GLASS = 0.5

/**
 * Săgeata de peste imaginea camerei: un corp 3D ca de sticlă, care plutește în fața mașinii, deasupra umbrei lui.
 * La mers înainte sunt treptele albastre de-a lungul drumului; înainte de un viraj, săgeata curbată, în picioare;
 * cu drumul puțin într-o parte, o săgeată dreaptă care arată spre el. Niciodată două feluri deodată (cerut așa).
 * Nu e lipită de asfalt, deci nu cere calibrarea camerei.
 */
export const WayArrows = memo(function WayArrows({ width, height, heading, guidance, compact = false, label = false, floor, roof }: { width: number; height: number; heading: number | null; guidance: Guidance | null; /** în busolă */ compact?: boolean; /** distanța, deasupra săgeții curbate */ label?: boolean; /** între ce înălțimi e loc, vezi wayShape */ floor?: number; roof?: number }) {
  // drumul din față se schimbă odată cu poziția, adică la fiecare `guidance` nou
  const steps = useMemo(() => (guidance && !guidance.offRoute ? (currentGuide()?.guide.sample(compact ? NEAR : FAR) ?? []) : []), [guidance, compact])
  const turn = heading != null && guidance ? angDiff(heading, guidance.bearing) : 0
  const next = useMemo(() => (guidance ? turnNow(turn, guidance) : null), [guidance, turn])
  if (heading == null || !guidance || width < 40 || height < 40) return null
  const paint = guidance.offRoute ? ORANGE : BLUE
  const scene = next && turnScene(width, height, next.deg, next.m, compact, floor, roof)
  const row = scene || Math.abs(turn) > STRAIGHT ? [] : chevrons(width, height, heading, steps, floor)
  // drumul iese repede din imagine: o treaptă rămasă singură n-ar spune încotro
  const arrows = scene ? [scene.arrow] : row.length > 1 ? row : [aheadArrow(width, height, turn, compact, floor, roof)]
  const big = arrows[arrows.length - 1].size
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* umbra stă pe loc, săgeata plutește deasupra ei */}
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {arrows.map((a, i) => a.shadow.map((d, n) => <Path key={`${i} ${n}`} d={d} fill="#000" fillOpacity={0.09} />))}
      </Svg>
      <Hover by={Math.max(2, big * 0.035)}>
        {/* transparența e a imaginii întregi (View-ul, nu Svg-ul): pe fiecare față în parte s-ar vedea dosul prin ea */}
        <View needsOffscreenAlphaCompositing style={{ opacity: GLASS }}>
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="way" x1="0" y1="0" x2="0.25" y2="1">
                <Stop offset="0" stopColor={paint.front[0]} />
                <Stop offset="0.5" stopColor={paint.front[1]} />
                <Stop offset="1" stopColor={paint.front[2]} />
              </LinearGradient>
            </Defs>
            {/* de la cea mai depărtată la cea mai apropiată */}
            {arrows.map((a, i) => (
              <G key={i}>
                <Path d={a.outline} fill="none" stroke={paint.glow} strokeOpacity={0.25} strokeWidth={a.size * 0.09} strokeLinejoin="round" />
                {a.faces.map((f, n) => (
                  // conturul de aceeași culoare închide crăpăturile dintre fețe
                  <Path key={n} d={f.d} fill={shade(paint.tones, f.tone)} stroke={shade(paint.tones, f.tone)} strokeWidth={0.7} strokeLinejoin="round" />
                ))}
                <Path d={a.front} fill="url(#way)" />
              </G>
            ))}
          </Svg>
        </View>
        {/* marginea rămâne clară, ca săgeata să se vadă și pe asfalt, și pe cer */}
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
          {arrows.map((a, i) => (
            <G key={i}>
              {arrows.length === 1 && <Path d={a.outline} fill="none" stroke={paint.front[2]} strokeOpacity={0.9} strokeWidth={Math.max(1, a.size * 0.012)} strokeLinejoin="round" />}
              <Path d={a.front} fill="none" stroke={paint.edge} strokeOpacity={0.9} strokeWidth={Math.max(1, Math.min(2.5, a.size * 0.01))} strokeLinejoin="round" />
            </G>
          ))}
        </Svg>
      </Hover>
      {label && scene && next && next.m >= 15 && (
        <View style={[st.sign, { left: scene.label.x - 70, top: scene.label.y - 50, borderColor: paint.front[2] }]}>
          <TurnIcon deg={next.deg} size={20} color="#fff" />
          <Text maxFontSizeMultiplier={1.1} style={st.signText}>{fmtDist(Math.round(next.m / 10) * 10)}</Text>
        </View>
      )}
    </View>
  )
})

/** aceeași săgeată curbată, mică, pentru rândul de text */
export function TurnIcon({ deg, size, color }: { deg: number; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="-2 -2 104 104" style={deg < 0 ? { transform: [{ scaleX: -1 }] } : undefined}>
      <Path d={Math.abs(deg) > BEHIND ? UTURN_ICON : TURN_ICON} fill={color} />
    </Svg>
  )
}

const st = StyleSheet.create({
  sign: { position: 'absolute', width: 140, height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 8, borderWidth: 1.5, backgroundColor: 'rgba(20,60,90,0.62)' },
  signText: { color: '#fff', fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
})
