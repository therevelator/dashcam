import { memo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg'
import { CAUTION, tiltLevel } from '../../lib/offroadCore'
import { colors } from '../ui'

const TONE = [colors.green, colors.orange, colors.red]
/** cât arată arcul în fiecare parte */
const SPAN = 50

const arc = (from: number, to: number, r: number) => {
  // unghiuri față de orizontală, în dreapta și (oglindit) în stânga
  const p = (d: number) => `${(100 + r * Math.cos((d * Math.PI) / 180)).toFixed(1)},${(78 + r * Math.sin((d * Math.PI) / 180)).toFixed(1)}`
  return `M${p(from)}A${r},${r} 0 0 1 ${p(to)}`
}

/** mașina văzută din spate */
const Rear = () => (
  <G>
    <Rect x={64} y={90} width={15} height={22} rx={4} fill="#0b0c0e" stroke="#777d86" strokeWidth={1.5} />
    <Rect x={121} y={90} width={15} height={22} rx={4} fill="#0b0c0e" stroke="#777d86" strokeWidth={1.5} />
    <Path d="M74,48 L126,48 Q130,48 132,53 L137,70 L137,96 Q137,100 133,100 L67,100 Q63,100 63,96 L63,70 L68,53 Q70,48 74,48Z" fill="#dfe3e8" />
    <Path d="M76,53 L124,53 L129,69 L71,69Z" fill="#23272d" />
    <Rect x={67} y={76} width={9} height={10} rx={2} fill={colors.red} />
    <Rect x={124} y={76} width={9} height={10} rx={2} fill={colors.red} />
    <Circle cx={100} cy={82} r={12} fill="#23272d" stroke="#777d86" strokeWidth={2} />
  </G>
)

/** mașina văzută din lateral, cu botul spre dreapta */
const Side = () => (
  <G>
    <Path d="M46,60 Q46,48 54,48 L104,48 Q109,48 113,53 L124,66 L148,70 Q155,72 155,79 L155,94 Q155,97 152,97 L49,97 Q45,97 45,93Z" fill="#dfe3e8" />
    <Path d="M53,54 L76,54 L76,67 L53,67Z M81,54 L103,54 Q106,54 108,57 L115,67 L81,67Z" fill="#23272d" />
    <Rect x={150} y={76} width={6} height={7} rx={2} fill="#ffd23f" />
    {[68, 130].map((x) => (
      <G key={x}>
        <Circle cx={x} cy={98} r={15} fill="#0b0c0e" stroke="#777d86" strokeWidth={2} />
        <Circle cx={x} cy={98} r={6} fill="#777d86" />
      </G>
    ))}
  </G>
)

/** Un cadran de înclinare: mașina se înclină ca în realitate, arcul arată limita aleasă. */
export const Inclinometer = memo(function Inclinometer({
  kind,
  deg,
  limit,
  label,
  note,
  width,
}: {
  kind: 'roll' | 'pitch'
  deg: number | null
  limit: number
  label: string
  /** în ce parte e înclinată, în cuvinte */
  note: string
  width: number
}) {
  const tone = deg == null ? colors.muted : TONE[tiltLevel(deg, limit)]
  // din spate, dreapta în jos = în sensul acelor de ceas; din lateral, botul (dreapta) sus = invers
  const turn = deg == null ? 0 : kind === 'roll' ? deg : -deg
  const lim = Math.min(SPAN, limit)
  const zones: [number, number, string][] = [
    [0, lim * CAUTION, TONE[0]],
    [lim * CAUTION, lim, TONE[1]],
    [lim, SPAN, TONE[2]],
  ]
  const half = [...zones.map(([a, b, c]) => [a, b, c] as const), ...zones.map(([a, b, c]) => [-b, -a, c] as const)].filter(([a, b]) => b > a)
  return (
    <View style={[st.box, { width, borderColor: deg != null && tiltLevel(deg, limit) ? tone : colors.border }]}>
      <View style={st.top}>
        <View style={{ flex: 1 }}>
          <Text style={st.label}>{label}</Text>
          <Text style={st.note} numberOfLines={1}>
            {note}
          </Text>
        </View>
        <Text style={[st.deg, { color: tone }]}>{deg == null ? '—' : `${Math.round(Math.abs(deg))}°`}</Text>
      </View>
      <Svg width={width - 16} height={((width - 16) * 150) / 200} viewBox="0 0 200 150">
        {[0, 180].map((side) => (
          <G key={side} transform={`rotate(${side} 100 78)`}>
            {half.map(([a, b, c]) => (
              <Path key={`${a}`} d={arc(a, b, 88)} stroke={c} strokeWidth={6} fill="none" opacity={0.75} />
            ))}
          </G>
        ))}
        <Line x1={22} y1={78} x2={34} y2={78} stroke="#fff" strokeWidth={2} />
        <Line x1={166} y1={78} x2={178} y2={78} stroke="#fff" strokeWidth={2} />
        <G transform={`rotate(${turn.toFixed(1)} 100 78)`} opacity={deg == null ? 0.35 : 1}>
          <Path d="M6,78 L18,71 L18,85Z M194,78 L182,71 L182,85Z" fill={tone} />
          {kind === 'roll' ? <Rear /> : <Side />}
        </G>
      </Svg>
    </View>
  )
})

const st = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, padding: 6, alignItems: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', paddingHorizontal: 6 },
  label: { color: colors.text, fontSize: 13, fontWeight: '700' },
  deg: { fontSize: 34, fontWeight: '800', lineHeight: 38, fontVariant: ['tabular-nums'] },
  note: { color: colors.muted, fontSize: 12 },
})
