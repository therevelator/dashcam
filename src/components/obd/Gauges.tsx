import { memo } from 'react'
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg'
import type { GaugeTheme } from '../../lib/settings'
import { N_ } from '../../i18n'

/**
 * Indicatoarele și graficele OBD, desenate cu SVG. Patru teme, aceleași pe ecranul OBD și în
 * widgeturile de pe ecranul principal:
 * - neon: arc gros în degrade cyan → mov, cu strălucire;
 * - sport: arc din segmente, galben → roșu, zonă roșie, gradații;
 * - classic: cadran cu gradații, cifre și ac;
 * - minimal: inel subțire, verde, fără gradații.
 */

export interface GTheme {
  id: GaugeTheme
  label: string
  card: string
  border: string
  track: string
  from: string
  to: string
  text: string
  sub: string
  tick: string
  needle: string
  warn: string
  alarm: string
  line: string
}

export const GAUGE_THEMES: Record<GaugeTheme, GTheme> = {
  neon: {
    id: 'neon',
    label: N_('Neon'),
    card: '#15171d',
    border: 'rgba(0,229,255,0.18)',
    track: '#262a35',
    from: '#00e5ff',
    to: '#d500f9',
    text: '#ffffff',
    sub: '#8f97a8',
    tick: '#3b4152',
    needle: '#ffffff',
    warn: '#ffb020',
    alarm: '#ff3d71',
    line: '#00e5ff',
  },
  sport: {
    id: 'sport',
    label: N_('Sport'),
    card: '#1b1615',
    border: 'rgba(255,90,40,0.22)',
    track: '#3a2b27',
    from: '#ffc400',
    to: '#ff3d00',
    text: '#ffffff',
    sub: '#b09a90',
    tick: '#6b5650',
    needle: '#ff3d00',
    warn: '#ffc400',
    alarm: '#ff1744',
    line: '#ff7a1a',
  },
  classic: {
    id: 'classic',
    label: N_('Clasic'),
    card: '#101215',
    border: 'rgba(255,255,255,0.14)',
    track: '#2b2f36',
    from: '#e8e8e8',
    to: '#e8e8e8',
    text: '#f4f4f4',
    sub: '#9aa0a8',
    tick: '#d9d9d9',
    needle: '#ff6a00',
    warn: '#ffb020',
    alarm: '#ff3b30',
    line: '#e8e8e8',
  },
  minimal: {
    id: 'minimal',
    label: N_('Minimal'),
    card: '#2c2f35',
    border: 'rgba(255,255,255,0.08)',
    track: '#3a3e45',
    from: '#3ccf6e',
    to: '#3ccf6e',
    text: '#ffffff',
    sub: '#9aa0a8',
    tick: '#4b5059',
    needle: '#3ccf6e',
    warn: '#f5a524',
    alarm: '#ff5a4f',
    line: '#3ccf6e',
  },
}

export const themeOf = (id: GaugeTheme | undefined) => GAUGE_THEMES[id ?? 'neon'] ?? GAUGE_THEMES.neon

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
/** unghi în grade, 0 = ora 12, sensul acelor de ceasornic */
const pt = (cx: number, cy: number, r: number, a: number) => {
  const rad = ((a - 90) * Math.PI) / 180
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)] as const
}
const arcPath = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  if (a1 - a0 < 0.01) a1 = a0 + 0.01
  const [x0, y0] = pt(cx, cy, r, a0)
  const [x1, y1] = pt(cx, cy, r, a1)
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
}

const SWEEP = 120 // ±120° (arc de 240°)

let gradSeq = 0
const nextId = (p: string) => `${p}${++gradSeq}`

/** Arcul / cadranul: turometru, viteză, procente, temperaturi. */
export const ArcGauge = memo(function ArcGauge({
  value,
  min,
  max,
  size,
  theme,
  text,
  unit,
  label,
  redFrom,
  level = 0,
  ticks = 0,
  tickLabel,
}: {
  value: number | null
  min: number
  max: number
  size: number
  theme: GTheme
  text: string
  unit?: string
  label?: string
  /** de aici începe zona roșie (ex. turația maximă) */
  redFrom?: number
  level?: 0 | 1 | 2
  /** câte diviziuni mari (0 = fără gradații) */
  ticks?: number
  tickLabel?: (v: number) => string
}) {
  const id = nextId('g')
  const s = size
  const cx = s / 2
  const cy = s / 2
  const classic = theme.id === 'classic'
  const sport = theme.id === 'sport'
  const minimal = theme.id === 'minimal'
  const sw = minimal ? Math.max(3, s * 0.035) : classic ? Math.max(2, s * 0.02) : Math.max(5, s * 0.085)
  const r = s / 2 - sw / 2 - (classic ? s * 0.02 : 2) - (theme.id === 'neon' ? sw * 0.65 : 0)
  const frac = value == null ? 0 : clamp((value - min) / (max - min || 1), 0, 1)
  const a0 = -SWEEP
  const a1 = -SWEEP + 2 * SWEEP * frac
  const color = level === 2 ? theme.alarm : level === 1 ? theme.warn : undefined
  const showTicks = ticks > 0 && (classic || sport) && s >= 110
  // cu gradații, cifra stă mai jos și mai mică, ca să nu acopere cifrele cadranului
  const valueFont = classic ? Math.max(10, s * (s >= 110 ? 0.13 : 0.2)) : Math.max(11, s * (showTicks ? 0.17 : text.length > 4 ? 0.2 : 0.24))
  const valueY = classic ? cy + s * (s >= 110 ? 0.27 : 0.3) : showTicks ? cy + s * 0.13 : cy + valueFont * 0.35
  const redA = redFrom != null && redFrom < max ? -SWEEP + 2 * SWEEP * clamp((redFrom - min) / (max - min), 0, 1) : null

  const tickEls: React.ReactNode[] = []
  if (showTicks) {
    const minor = ticks * 5
    for (let i = 0; i <= minor; i++) {
      const a = -SWEEP + (2 * SWEEP * i) / minor
      const big = i % 5 === 0
      const rOut = classic ? r - sw : r - sw / 2 - 2
      const rIn = rOut - (big ? s * 0.07 : s * 0.035)
      const [x0, y0] = pt(cx, cy, rOut, a)
      const [x1, y1] = pt(cx, cy, rIn, a)
      const inRed = redA != null && a >= redA
      tickEls.push(
        <Line key={`t${i}`} x1={x0} y1={y0} x2={x1} y2={y1} stroke={inRed ? theme.alarm : theme.tick} strokeWidth={big ? 2 : 1} strokeLinecap="round" />,
      )
      if (big && tickLabel && s >= 150) {
        const [lx, ly] = pt(cx, cy, rIn - s * 0.07, a)
        tickEls.push(
          <SvgText key={`l${i}`} x={lx} y={ly + s * 0.025} fill={inRed ? theme.alarm : theme.sub} fontSize={s * 0.065} fontWeight="600" textAnchor="middle">
            {tickLabel(min + ((max - min) * i) / minor)}
          </SvgText>,
        )
      }
    }
  }

  // sport: arcul din segmente (ca LED-urile unui turometru)
  const segs: React.ReactNode[] = []
  if (sport) {
    const n = s >= 120 ? 30 : 16
    const step = (2 * SWEEP) / n
    for (let i = 0; i < n; i++) {
      const sa = -SWEEP + i * step + step * 0.12
      const ea = sa + step * 0.76
      const on = ea <= a1 + 0.01 && value != null
      const red = redA != null && sa >= redA
      segs.push(
        <Path
          key={`s${i}`}
          d={arcPath(cx, cy, r, sa, ea)}
          stroke={on ? (red ? theme.alarm : color ?? mix(theme.from, theme.to, i / (n - 1))) : theme.track}
          strokeWidth={sw}
          fill="none"
        />,
      )
    }
  }

  const needleA = a1
  const [nx, ny] = pt(cx, cy, r - sw - s * 0.06, needleA)
  const [bx0, by0] = pt(cx, cy, s * 0.05, needleA - 90)
  const [bx1, by1] = pt(cx, cy, s * 0.05, needleA + 90)

  return (
    <Svg width={s} height={s * (classic ? 1 : 0.86)} viewBox={`0 0 ${s} ${s * (classic ? 1 : 0.86)}`}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={color ?? theme.from} />
          <Stop offset="1" stopColor={color ?? theme.to} />
        </LinearGradient>
      </Defs>
      {classic && <Circle cx={cx} cy={cy} r={s / 2 - 1} fill="#0b0c0e" stroke={theme.tick} strokeOpacity={0.25} strokeWidth={1} />}
      {!sport && <Path d={arcPath(cx, cy, r, -SWEEP, SWEEP)} stroke={theme.track} strokeWidth={sw} fill="none" strokeLinecap="round" />}
      {redA != null && !sport && (
        <Path d={arcPath(cx, cy, r, redA, SWEEP)} stroke={theme.alarm} strokeOpacity={classic ? 0.9 : 0.35} strokeWidth={sw} fill="none" />
      )}
      {sport && segs}
      {!sport && !classic && value != null && (
        <>
          {theme.id === 'neon' && (
            <Path d={arcPath(cx, cy, r, a0, a1)} stroke={`url(#${id})`} strokeOpacity={0.25} strokeWidth={sw * 2.2} fill="none" strokeLinecap="round" />
          )}
          <Path d={arcPath(cx, cy, r, a0, a1)} stroke={`url(#${id})`} strokeWidth={sw} fill="none" strokeLinecap="round" />
          {theme.id === 'neon' && (
            <Circle cx={pt(cx, cy, r, a1)[0]} cy={pt(cx, cy, r, a1)[1]} r={sw * 0.55} fill="#fff" />
          )}
        </>
      )}
      {tickEls}
      {classic && value != null && (
        <G>
          <Path d={`M ${bx0} ${by0} L ${nx} ${ny} L ${bx1} ${by1} Z`} fill={color ?? theme.needle} />
          <Circle cx={cx} cy={cy} r={s * 0.06} fill="#1d2025" stroke={color ?? theme.needle} strokeWidth={2} />
        </G>
      )}
      <SvgText
        x={cx}
        y={valueY}
        fill={color ?? theme.text}
        fontSize={valueFont}
        fontWeight="800"
        textAnchor="middle"
      >
        {text}
      </SvgText>
      {!!unit && s >= 80 && (
        <SvgText x={cx} y={classic ? valueY + s * 0.08 : valueY + s * 0.1} fill={theme.sub} fontSize={Math.max(8, s * 0.075)} fontWeight="700" textAnchor="middle">
          {unit}
        </SvgText>
      )}
      {!!label && !classic && (
        <SvgText x={cx} y={s * (classic ? 0.97 : 0.84)} fill={theme.sub} fontSize={Math.max(8, s * 0.075)} fontWeight="700" textAnchor="middle">
          {label}
        </SvgText>
      )}
    </Svg>
  )
})

/** Amestecul a două culori hex (#rrggbb). */
export function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  return `#${pa.map((x, i) => Math.round(x + (pb[i] - x) * t).toString(16).padStart(2, '0')).join('')}`
}

/** Linia în timp, cu suprafață în degrade, maxim punctat și punctul de acum. */
export const LineChart = memo(function LineChart({
  values,
  min,
  max,
  width,
  height,
  theme,
  color,
  zero,
}: {
  values: (number | null)[]
  min: number
  max: number
  width: number
  height: number
  theme: GTheme
  color?: string
  /** linie de referință (ex. 0 la valorile cu semn) */
  zero?: number
}) {
  const id = nextId('l')
  const c = color ?? theme.line
  const n = values.length
  const pad = 3
  const h = height - pad * 2
  const y = (v: number) => pad + h - (clamp((v - min) / (max - min || 1), 0, 1) * h)
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * width)
  // linia, întreruptă unde lipsesc date
  let d = ''
  let area = ''
  let runStart = -1
  let lastI = -1
  const flush = (end: number) => {
    if (runStart < 0) return
    area += ` L ${x(end).toFixed(1)} ${height} L ${x(runStart).toFixed(1)} ${height} Z`
    runStart = -1
  }
  values.forEach((v, i) => {
    if (v == null) {
      flush(lastI)
      return
    }
    const px = x(i).toFixed(1)
    const py = y(v).toFixed(1)
    if (runStart < 0) {
      d += ` M ${px} ${py}`
      area += ` M ${px} ${py}`
      runStart = i
    } else {
      d += ` L ${px} ${py}`
      area += ` L ${px} ${py}`
    }
    lastI = i
  })
  flush(lastI)
  const last = lastI >= 0 ? values[lastI] : null
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c} stopOpacity={theme.id === 'minimal' ? 0.25 : 0.45} />
          <Stop offset="1" stopColor={c} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Line x1={0} y1={pad} x2={width} y2={pad} stroke={theme.tick} strokeDasharray="3 4" strokeWidth={1} />
      <Line x1={0} y1={height - 0.5} x2={width} y2={height - 0.5} stroke={theme.tick} strokeWidth={1} />
      {zero != null && zero > min && zero < max && (
        <Line x1={0} y1={y(zero)} x2={width} y2={y(zero)} stroke={theme.sub} strokeOpacity={0.6} strokeDasharray="2 3" strokeWidth={1} />
      )}
      {!!area && <Path d={area} fill={`url(#${id})`} />}
      {!!d && <Path d={d} stroke={c} strokeWidth={theme.id === 'minimal' ? 1.5 : 2} fill="none" strokeLinejoin="round" strokeLinecap="round" />}
      {last != null && <Circle cx={x(lastI)} cy={y(last)} r={3.5} fill={theme.id === 'neon' ? '#fff' : c} stroke={c} strokeWidth={1.5} />}
    </Svg>
  )
})

/** Barele cu semn (corecții de amestec, avans): sus pozitiv, jos negativ. */
export const SignedBars = memo(function SignedBars({
  values,
  min,
  max,
  width,
  height,
  theme,
}: {
  values: (number | null)[]
  min: number
  max: number
  width: number
  height: number
  theme: GTheme
}) {
  const span = Math.max(Math.abs(min), Math.abs(max)) || 1
  const mid = height / 2
  const bw = width / Math.max(1, values.length)
  return (
    <Svg width={width} height={height}>
      <Line x1={0} y1={mid} x2={width} y2={mid} stroke={theme.sub} strokeOpacity={0.5} strokeWidth={1} />
      {values.map((v, i) => {
        if (v == null) return null
        const hh = (clamp(Math.abs(v) / span, 0, 1) * (height / 2 - 2)) || 0.5
        const pos = v >= 0
        return (
          <Rect
            key={i}
            x={i * bw + bw * 0.15}
            y={pos ? mid - hh : mid}
            width={Math.max(1, bw * 0.7)}
            height={hh}
            rx={Math.min(2, bw * 0.3)}
            fill={pos ? theme.from : theme.to}
            opacity={i === values.length - 1 ? 1 : 0.75}
          />
        )
      })}
    </Svg>
  )
})

/**
 * Bara orizontală cu zone (temperaturi, tensiune, procente): fundal în trepte de culoare și un
 * marcaj la valoarea de acum.
 */
export const ZoneBar = memo(function ZoneBar({
  value,
  min,
  max,
  width,
  height = 12,
  theme,
  zones,
}: {
  value: number | null
  min: number
  max: number
  width: number
  height?: number
  theme: GTheme
  /** [până la, culoare] în ordine; ultima acoperă restul */
  zones: [number, string][]
}) {
  const x = (v: number) => clamp((v - min) / (max - min || 1), 0, 1) * width
  let from = min
  const r = height / 2
  return (
    <Svg width={width} height={height + 8}>
      <G y={4}>
        <Rect x={0} y={0} width={width} height={height} rx={r} fill={theme.track} />
        {zones.map(([to, col], i) => {
          const a = x(from)
          const b = x(Math.min(max, to))
          from = to
          return b > a ? <Rect key={i} x={a} y={0} width={b - a} height={height} fill={col} opacity={0.55} /> : null
        })}
        {value != null && (
          <>
            <Rect x={0} y={0} width={x(value)} height={height} rx={r} fill={theme.from} opacity={0.35} />
            <Rect x={clamp(x(value) - 2, 0, width - 4)} y={-4} width={4} height={height + 8} rx={2} fill={theme.text} />
          </>
        )}
      </G>
    </Svg>
  )
})

/** Zonele de culoare pentru fiecare fel de valoare. */
export function zonesFor(kind: string, key: string, theme: GTheme): [number, string][] | null {
  if (kind === 'volt') return [[11.8, theme.alarm], [12.2, theme.warn], [14.8, '#3ccf6e'], [99, theme.warn]]
  if (key === 'coolant') return [[60, '#2f7bff'], [105, '#3ccf6e'], [112, theme.warn], [999, theme.alarm]]
  if (key === 'oilTemp') return [[70, '#2f7bff'], [125, '#3ccf6e'], [135, theme.warn], [999, theme.alarm]]
  if (key === 'intake') return [[40, '#3ccf6e'], [60, theme.warn], [999, theme.alarm]]
  if (key === 'fuelLevel') return [[10, theme.alarm], [20, theme.warn], [101, '#3ccf6e']]
  return null
}
