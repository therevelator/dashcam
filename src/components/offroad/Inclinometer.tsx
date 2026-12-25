import { memo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, ClipPath, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { type Bit, carById, carHex, rearView, shade, sideView } from '../../lib/offroadCar'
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

/** pământul de sub roți: se înclină odată cu mașina */
const GROUND = 114

const Tyre = ({ x }: { x: number }) => (
  <G>
    <Rect x={x} y={88} width={19} height={27} rx={5} fill="#0c0d10" stroke="#3c4149" strokeWidth={1} />
    <Path d={[92, 96, 100, 104, 108, 112].map((y) => `M${x + 2.5},${y}h5M${x + 11.5},${y}h5`).join('')} stroke="#3c4149" strokeWidth={1.6} />
  </G>
)

/** mașina văzută din spate: caroserie înaltă, roată de rezervă, suport pe plafon */
const Rear = memo(function Rear() {
  return (
    <G>
      <Path d="M72,100H128V106H72Z" fill="#17191d" />
      <Circle cx={100} cy={105} r={5} fill="#2a2e34" />
      <Tyre x={57} />
      <Tyre x={124} />
      {/* suportul de pe plafon */}
      <Path d="M71,37H129M76,37V42M100,37V42M124,37V42" stroke="#1c1f24" strokeWidth={3.2} strokeLinecap="round" />
      {/* caroseria, cu aripile ieșite */}
      <Path d="M77,41H123Q128,41 129.5,46L134,65Q141,67 142,74V92Q142,96 138,96H62Q58,96 58,92V74Q59,67 66,65L70.5,46Q72,41 77,41Z" fill="url(#rearBody)" stroke="#6d747e" strokeWidth={1} />
      <Path d="M58,79H66V96H62Q58,96 58,92ZM134,79H142V92Q142,96 138,96H134Z" fill="#24282e" />
      {/* luneta */}
      <Path d="M79,46H121Q124,46 125,49L128,63Q128,66 125,66H75Q72,66 72,63L75,49Q76,46 79,46Z" fill="url(#glass)" stroke="#3a4048" strokeWidth={1.2} />
      <Path d="M82,48H93L85,64H76Z" fill="#fff" opacity={0.16} />
      <Path d="M100,64L114,57" stroke="#14161a" strokeWidth={1.6} strokeLinecap="round" />
      {/* hayonul și lămpile */}
      <Path d="M74,69V95M126,69V95" stroke="#7d848e" strokeWidth={1} />
      <Rect x={67} y={70} width={5.5} height={15} rx={1.8} fill="#ff4438" />
      <Rect x={127.5} y={70} width={5.5} height={15} rx={1.8} fill="#ff4438" />
      <Rect x={67} y={80} width={5.5} height={5} rx={1.5} fill="#ffb13d" />
      <Rect x={127.5} y={80} width={5.5} height={5} rx={1.5} fill="#ffb13d" />
      {/* roata de rezervă */}
      <Circle cx={100} cy={79} r={14.5} fill="#0f1114" stroke="#3c4149" strokeWidth={1.5} />
      <Circle cx={100} cy={79} r={8.5} fill="#8b929c" />
      <Circle cx={100} cy={79} r={3} fill="#2a2e34" />
      <Path d="M100,71.500V75M100,83V86.500M92.5,79H96M104,79H107.5" stroke="#2a2e34" strokeWidth={1.8} />
      {/* bara */}
      <Rect x={61} y={94} width={78} height={8} rx={2.5} fill="#2a2e34" stroke="#4a5059" strokeWidth={0.8} />
      <Rect x={112} y={96} width={15} height={4} rx={0.8} fill="#e8ebef" />
    </G>
  )
})

const Wheel = ({ x }: { x: number }) => (
  <G>
    <Circle cx={x} cy={99} r={16} fill="#0c0d10" stroke="#3c4149" strokeWidth={1.4} />
    <Circle cx={x} cy={99} r={13} fill="none" stroke="#2b2f36" strokeWidth={2.4} strokeDasharray="3 2.4" />
    <Circle cx={x} cy={99} r={9} fill="#a7aeb8" />
    <Path d={[0, 72, 144, 216, 288].map((a) => `M${x},99L${(x + 8 * Math.sin((a * Math.PI) / 180)).toFixed(1)},${(99 - 8 * Math.cos((a * Math.PI) / 180)).toFixed(1)}`).join('')} stroke="#4a5059" strokeWidth={2.6} />
    <Circle cx={x} cy={99} r={2.6} fill="#24282e" />
  </G>
)

/** mașina văzută din lateral, cu botul spre dreapta */
const Side = memo(function Side() {
  return (
    <G>
      <Path d="M52,92H150V99H52Z" fill="#17191d" />
      {/* roata de rezervă de pe hayon și suportul de pe plafon */}
      <Rect x={35} y={64} width={8} height={25} rx={3.5} fill="#0f1114" stroke="#3c4149" strokeWidth={1} />
      <Path d="M50,40H108M56,40V45M80,40V45M103,40V45" stroke="#1c1f24" strokeWidth={3.2} strokeLinecap="round" />
      {/* caroseria */}
      <Path d="M50,44H108Q112,44 114,48L122,65L154,69Q161,70 162,77V90Q162,93 159,93H46Q42,93 42,89V52Q42,44 50,44Z" fill="url(#sideBody)" stroke="#6d747e" strokeWidth={1} />
      {/* geamurile */}
      <Path d="M49,49H70V65H47.500V52Q47.5,49 49,49ZM74,49H92V65H74ZM96,49H106Q108.5,49 109.5,51L116,65H96Z" fill="url(#glass)" stroke="#3a4048" strokeWidth={1} />
      <Path d="M52,50.500H60L54,64H48.500V54ZM98,50.500H102L98,60Z" fill="#fff" opacity={0.16} />
      {/* ușile, mânerele, linia de jos */}
      <Path d="M72,66V88M94,66V88M118,67L117,84" stroke="#7d848e" strokeWidth={1} fill="none" />
      <Path d="M86,71H91M108,71H113" stroke="#3a4048" strokeWidth={2} strokeLinecap="round" />
      <Path d="M44,75H160" stroke="#fff" strokeWidth={1.2} opacity={0.45} />
      {/* aripile peste roți */}
      <Path d="M47,93Q48,79 64,79T81,93ZM119,93Q120,79 136,79T153,93Z" fill="#24282e" />
      <Path d="M83,91H117V95H83Z" fill="#2a2e34" />
      {/* oglinda, farul, stopul, bara și snorkelul */}
      <Path d="M112,61H118V66H113Z" fill="#2a2e34" />
      <Path d="M119.5,64V45H123" stroke="#1c1f24" strokeWidth={2.8} fill="none" strokeLinejoin="round" />
      <Rect x={156} y={73} width={6} height={7} rx={2} fill="#ffe27a" />
      <Rect x={42} y={70} width={3.5} height={11} rx={1.2} fill="#ff4438" />
      <Rect x={154} y={86} width={12} height={8} rx={2.5} fill="#2a2e34" stroke="#4a5059" strokeWidth={0.8} />
      <Wheel x={64} />
      <Wheel x={136} />
    </G>
  )
})

const inkOf = (hex: string) => (x?: string) => (x === 'edge' ? shade(hex, -0.45) : x === 'post' ? shade(hex, -0.15) : x)

/** Mașina aleasă, desenată din proporțiile ei. `body` și `glass` sunt degradeurile din <Defs>. */
export const CarDrawing = memo(function CarDrawing({ id, color, view, prefix = '' }: { id: string; color: string; view: 'rear' | 'side'; prefix?: string }) {
  const car = carById(id)
  if (!car) return null
  const ink = inkOf(carHex(color))
  const fill = (b: Bit) => (b.fill === 'body' ? `url(#${prefix}${view}Body)` : b.fill === 'glass' ? `url(#${prefix}glass)` : (ink(b.fill) ?? 'none'))
  return (
    <G>
      {(view === 'rear' ? rearView(car) : sideView(car)).map((b, i) => (
        <Path key={i} d={b.d} fill={fill(b)} stroke={ink(b.stroke) ?? 'none'} strokeWidth={b.sw ?? 0} opacity={b.op ?? 1} strokeDasharray={b.dash} />
      ))}
    </G>
  )
})

/** Desenul singur, pentru lista din care alegi mașina. */
export function CarPreview({ id, color, view, width }: { id: string; color: string; view: 'rear' | 'side'; width: number }) {
  const hex = carHex(color)
  // fiecare desen cu degradeurile lui: numele se văd între ele pe același ecran
  const prefix = `p${view}`
  return (
    <Svg width={width} height={(width * 90) / 140} viewBox="30 30 140 90">
      <Defs>
        <BodyPaint id={`${prefix}${view}Body`} hex={hex} />
        <Glass id={`${prefix}glass`} />
      </Defs>
      <Line x1={34} y1={115.5} x2={166} y2={115.5} stroke="#b98a55" strokeWidth={1.4} />
      <CarDrawing id={id} color={color} view={view} prefix={prefix} />
    </Svg>
  )
}

const BodyPaint = ({ id, hex }: { id: string; hex: string }) => (
  <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor={shade(hex, 0.35)} />
    <Stop offset="0.55" stopColor={hex} />
    <Stop offset="1" stopColor={shade(hex, -0.3)} />
  </LinearGradient>
)
const Glass = ({ id }: { id: string }) => (
  <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#4d5f70" />
    <Stop offset="1" stopColor="#1a2027" />
  </LinearGradient>
)

/** Un cadran de înclinare: mașina se înclină ca în realitate, arcul arată limita aleasă. */
export const Inclinometer = memo(function Inclinometer({
  kind,
  deg,
  limit,
  label,
  note,
  width,
  car,
  color,
}: {
  kind: 'roll' | 'pitch'
  deg: number | null
  limit: number
  label: string
  /** în ce parte e înclinată, în cuvinte */
  note: string
  width: number
  /** mașina aleasă; null = desenul general */
  car: string | null
  color: string
}) {
  const known = carById(car)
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
      <Svg width={width - 16} height={((width - 16) * 156) / 200} viewBox="0 0 200 156">
        <Defs>
          <ClipPath id={`${kind}Dial`}>
            <Circle cx={100} cy={78} r={80} />
          </ClipPath>
          <BodyPaint id={kind === 'roll' ? 'rearBody' : 'sideBody'} hex={carHex(known ? color : 'silver')} />
          <Glass id="glass" />
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1b2129" />
            <Stop offset="1" stopColor="#3a4653" />
          </LinearGradient>
          <LinearGradient id="soil" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#8a6238" />
            <Stop offset="0.35" stopColor="#4d3822" />
            <Stop offset="1" stopColor="#241b12" />
          </LinearGradient>
        </Defs>
        <G clipPath={`url(#${kind}Dial)`}>
          <Rect x={18} y={-4} width={164} height={164} fill="url(#sky)" />
          {/* orizontul real, nemișcat */}
          <Line x1={20} y1={78} x2={180} y2={78} stroke="#fff" strokeWidth={1} strokeDasharray="4 5" opacity={0.35} />
          <G transform={`rotate(${turn.toFixed(1)} 100 78)`} opacity={deg == null ? 0.4 : 1}>
            <Rect x={-40} y={GROUND} width={280} height={160} fill="url(#soil)" />
            <Line x1={-40} y1={GROUND} x2={240} y2={GROUND} stroke="#b98a55" strokeWidth={1.6} />
            {known ? <CarDrawing id={known.id} color={color} view={kind === 'roll' ? 'rear' : 'side'} /> : kind === 'roll' ? <Rear /> : <Side />}
          </G>
        </G>
        {[0, 180].map((side) => (
          <G key={side} transform={`rotate(${side} 100 78)`}>
            {half.map(([a, b, c]) => (
              <Path key={`${a}`} d={arc(a, b, 88)} stroke={c} strokeWidth={6} fill="none" opacity={0.85} />
            ))}
          </G>
        ))}
        {/* acul de pe arc: cât e înclinată */}
        <G transform={`rotate(${turn.toFixed(1)} 100 78)`} opacity={deg == null ? 0 : 1}>
          <Path d="M5,78L20,70V86ZM195,78L180,70V86Z" fill={tone} stroke="#14161a" strokeWidth={1.5} strokeLinejoin="round" />
        </G>
      </Svg>
    </View>
  )
})

const st = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1.5, padding: 6, alignItems: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', paddingHorizontal: 6 },
  label: { color: colors.text, fontSize: 13, fontWeight: '700' },
  deg: { fontSize: 34, fontWeight: '800', lineHeight: 38, fontVariant: ['tabular-nums'] },
  note: { color: colors.muted, fontSize: 12 },
})
