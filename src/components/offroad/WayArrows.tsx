import { memo, useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { currentGuide, fmtDist, offroadFix } from '../../lib/offroad'
import { angDiff, type Guidance, type NextTurn } from '../../lib/offroadCore'
import { aheadArrow, chevrons, slantArrow, TURN_ICON, turnScene, UTURN_ICON } from '../../lib/wayShape'

/** la ce distanță pe drum stă fiecare săgeată, m */
const FAR = [7, 10.5, 15, 21, 29, 40, 55]
const NEAR = [7, 11, 17, 26, 38]
/** drumul e în lateral / în spate, grade */
const ASIDE = 55
const BEHIND = 130
/** sub atât ești pe direcție și se vede șirul de săgeți */
const STRAIGHT = 22
/** săgeata curbată apare cu atâtea secunde înainte de viraj, în limitele astea (m) */
const AHEAD_S = 9
const AHEAD_M = [40, 250] as const

/** virajul de acum: cel de pe drum, dacă e aproape, sau încotro să întorci ca să ajungi pe el */
function turnNow(turn: number, guidance: Guidance): NextTurn | null {
  if (Math.abs(turn) > ASIDE) return { m: 0, deg: turn }
  const next = guidance.offRoute ? null : currentGuide()?.guide.nextTurn(AHEAD_M[1])
  const near = Math.max(AHEAD_M[0], Math.min(AHEAD_M[1], (offroadFix()?.speed ?? 0) * AHEAD_S))
  return next && next.m <= near ? next : null
}

/**
 * Săgețile albastre transparente peste imaginea camerei: plutesc în fața mașinii și se îndoaie după drumul
 * înapoi; înainte de un viraj le ia locul o săgeată curbată, în picioare. Nu sunt lipite de asfalt, deci
 * nu cer calibrarea camerei.
 */
export const WayArrows = memo(function WayArrows({ width, height, heading, guidance, compact = false, label = false, floor, foot }: { width: number; height: number; heading: number | null; guidance: Guidance | null; /** în busolă */ compact?: boolean; /** distanța, deasupra săgeții curbate */ label?: boolean; /** vezi chevrons */ floor?: number; /** vezi aheadArrow */ foot?: number }) {
  // drumul din față se schimbă odată cu poziția, adică la fiecare `guidance` nou
  const steps = useMemo(() => (guidance && !guidance.offRoute ? (currentGuide()?.guide.sample(compact ? NEAR : FAR) ?? []) : []), [guidance, compact])
  const turn = heading != null && guidance ? angDiff(heading, guidance.bearing) : 0
  const next = useMemo(() => (guidance ? turnNow(turn, guidance) : null), [guidance, turn])
  if (heading == null || !guidance || width < 40 || height < 40) return null
  const [light, deep, edge] = guidance.offRoute ? ['#ffd08a', '#ff9500', '#fff0d8'] : ['#9be9ff', '#1d7dff', '#d8f6ff']
  const scene = next && turnScene(width, height, next.deg, next.m, compact, floor)
  const row = scene || Math.abs(turn) > STRAIGHT ? [] : chevrons(width, height, heading, steps, floor)
  // drumul iese repede din imagine: o săgeată rămasă singură n-ar spune încotro
  const shapes = row.length > 1 ? row : []
  const glass = scene?.arrows ?? [shapes.length ? aheadArrow(width, height, compact, foot) : slantArrow(width, height, turn, floor)]
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="way" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={light} stopOpacity={0.8} />
            <Stop offset="1" stopColor={deep} stopOpacity={0.55} />
          </LinearGradient>
        </Defs>
        {/* de la cea mai depărtată la cea mai apropiată */}
        {shapes.map((s, i) => [
          <Path key={`e${i}`} d={s.edge} fill={deep} fillOpacity={0.55 * s.fade} />,
          <Path key={`t${i}`} d={s.top} fill="url(#way)" fillOpacity={s.fade} stroke={edge} strokeOpacity={0.85 * s.fade} strokeWidth={Math.max(1, s.line)} strokeLinejoin="round" />,
        ])}
        {/* sticlă luminată pe margini: două halouri late, apoi conturul */}
        {glass.map((a, i) => {
          const k = Math.max(1, a.size / 40)
          return [
            <Path key={`h${i}`} d={a.d} fill="none" stroke={deep} strokeOpacity={0.22 * a.fade} strokeWidth={k * 6} strokeLinejoin="round" />,
            <Path key={`g${i}`} d={a.d} fill="url(#way)" fillOpacity={0.8 * a.fade} stroke={deep} strokeOpacity={0.45 * a.fade} strokeWidth={k * 3} strokeLinejoin="round" />,
            <Path key={`l${i}`} d={a.d} fill="none" stroke={edge} strokeOpacity={0.95 * a.fade} strokeWidth={k} strokeLinejoin="round" />,
          ]
        })}
      </Svg>
      {label && scene && next && next.m >= 15 && (
        <View style={[st.sign, { left: scene.label.x - 70, top: scene.label.y - 50, borderColor: deep }]}>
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
