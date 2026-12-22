import { Ionicons } from '@expo/vector-icons'
import { memo, type ReactNode, useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { series } from '../../lib/obd/history'
import { obdFmt, obdLevel, obdUnit, obdValue, useObd, useObdKeys } from '../../lib/obd/obd'
import { metricLabel, type ObdKey, PID_BY_KEY } from '../../lib/obd/pids'
import { currentTrail, fmtAlt, fmtDist, history, offroadFix, peaks } from '../../lib/offroad'
import { bridge } from '../../lib/offroadCore'
import { carKeys, carMode, type TileId, tileMode } from '../../lib/offroadTiles'
import { type AppSettings, updateSettings, useSettings } from '../../lib/settings'
import { t as tr, useLang } from '../../i18n'
import { ObdStatusDot } from '../obd/ObdWidgets'
import { colors } from '../ui'

/** Valorile ecranului Offroad: mașina, terenul și drumul, cu grafice din ultimele minute. */

type Cols = (number | null)[]

/** coloane pe grafic: destule pentru formă, puține pentru telefoanele vechi */
const COLS = 60
const WINDOWS = [1, 5, 20]
const TONE = [colors.text, colors.orange, colors.red]
const LINE = '#8fb8de'
/** verificate între ele și pe fundalul cardului, și pentru cine nu distinge culorile */
export const ROLL_COLOR = '#3b8eea'
export const PITCH_COLOR = '#d9772b'

/** cât trebuie să se schimbe o valoare ca graficul să urce până sus: altfel o tremurătură ar părea o criză */
const MIN_SPAN: Partial<Record<ObdKey, number>> = { coolant: 20, oilTemp: 20, rpm: 1000, load: 40, fuelLevel: 20, adapterVoltage: 2, moduleVoltage: 2 }

/** intervalul axei: datele, lărgite la cel puțin `span` */
function domain(cols: Cols, span: number): [number, number] {
  let a = Infinity
  let b = -Infinity
  for (const v of cols)
    if (v != null) {
      a = Math.min(a, v)
      b = Math.max(b, v)
    }
  if (a > b) return [0, span]
  const add = Math.max(0, span - (b - a)) / 2
  // o valoare pozitivă nu primește axă sub zero
  const lo = a >= 0 ? Math.max(0, a - add) : a - add
  return [lo, Math.max(b + add, lo + span)]
}

function paths(cols: Cols, w: number, h: number, [lo, hi]: [number, number]) {
  const x = (i: number) => (i / (cols.length - 1)) * w
  const y = (v: number) => h - 3 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (h - 6)
  let line = ''
  let area = ''
  let from = -1
  let last = -1
  const close = () => {
    if (from >= 0) area += `L${x(last).toFixed(1)},${h}L${x(from).toFixed(1)},${h}Z`
    from = -1
  }
  cols.forEach((v, i) => {
    if (v == null) return close()
    const p = `${x(i).toFixed(1)},${y(v).toFixed(1)}`
    line += (from < 0 ? 'M' : 'L') + p
    area += (from < 0 ? 'M' : 'L') + p
    if (from < 0) from = i
    last = i
  })
  close()
  return { line, area, end: last >= 0 ? ([x(last), y(cols[last] as number)] as const) : null, y }
}

const Spark = memo(function Spark({ id, cols, width, height, span, color = LINE }: { id: string; cols: Cols; width: number; height: number; span: number; color?: string }) {
  const p = paths(cols, width - 5, height, domain(cols, span))
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={`sp${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0.35} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Line x1={0} y1={height - 0.5} x2={width} y2={height - 0.5} stroke={colors.border} strokeWidth={1} />
      {p.area ? <Path d={p.area} fill={`url(#sp${id})`} /> : null}
      {p.line ? <Path d={p.line} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
      {p.end ? <Circle cx={p.end[0]} cy={p.end[1]} r={3} fill={color} stroke={colors.card} strokeWidth={1.5} /> : null}
    </Svg>
  )
})

/** o valoare cu graficul ei; `get` dă coloanele unei ferestre de timp */
export interface Metric {
  id: string
  label: string
  value: string
  unit?: string
  level?: 0 | 1 | 2
  span?: number
  get?: (windowMs: number, cols: number, now: number) => Cols
  /** cum se scrie o valoare de pe axă */
  fmt?: (v: number) => string
}

function Card({ m, width, tall, windowMs, now, onOpen }: { m: Metric; width: number; tall: boolean; windowMs: number; now: number; onOpen: (m: Metric) => void }) {
  const cols = m.get?.(windowMs, COLS, now)
  const drawn = !!cols && cols.filter((v) => v != null).length > 1
  return (
    <Pressable disabled={!drawn} onPress={() => onOpen(m)} style={({ pressed }) => [st.card, { width }, pressed && { opacity: 0.7 }]}>
      <View style={st.cardTop}>
        {m.level ? <Ionicons name="warning" size={13} color={TONE[m.level]} /> : null}
        <Text style={st.label} numberOfLines={1}>
          {m.label}
        </Text>
      </View>
      <Text style={[st.value, { color: TONE[m.level ?? 0] }]} numberOfLines={1} adjustsFontSizeToFit>
        {m.value}
        {m.unit ? <Text style={st.unit}> {m.unit}</Text> : null}
      </Text>
      {m.get ? <Spark id={m.id} cols={cols ?? []} width={width - 22} height={tall ? 40 : 26} span={m.span ?? 1} color={m.level ? TONE[m.level] : undefined} /> : null}
    </Pressable>
  )
}

function Group({ title, right, items, width, ...rest }: { title: string; right?: ReactNode; items: Metric[]; width: number; tall: boolean; windowMs: number; now: number; onOpen: (m: Metric) => void }) {
  if (!items.length && !right) return null
  const GAP = 8
  const n = Math.max(2, Math.min(items.length > 4 ? 3 : 4, Math.floor((width + GAP) / ((rest.tall ? 138 : 104) + GAP))))
  const w = Math.floor((width - GAP * (n - 1)) / n)
  // cele cu grafic întâi: cardurile dintr-un rând au aceeași înălțime
  const sorted = [...items].sort((a, b) => Number(!!b.get) - Number(!!a.get))
  return (
    <View style={{ gap: 8 }}>
      <View style={st.groupHead}>
        <Text style={st.group}>{title}</Text>
        <View style={{ flex: 1 }} />
        {right}
      </View>
      {items.length > 0 && (
        <View style={st.grid}>
          {sorted.map((m) => (
            <Card key={m.id} m={m} width={w} {...rest} />
          ))}
        </View>
      )}
    </View>
  )
}

const hhmm = (ms: number) => {
  const m = Math.floor(ms / 60_000)
  return m < 60 ? { value: String(m), unit: 'min' } : { value: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, unit: 'h' }
}
const split = (s: string) => {
  const [value, unit] = s.split(' ')
  return { value, unit }
}

function carMetrics(keys: readonly ObdKey[], chart: (k: ObdKey) => boolean): Metric[] {
  return keys.flatMap((k): Metric[] => {
    const def = PID_BY_KEY[k]
    const v = obdValue(k, def?.fast ? 5000 : 30_000)
    // doar ce dă mașina: fără carduri goale
    if (!def || v == null) return []
    const range = def.range[1] - def.range[0]
    return [
      {
        id: k,
        label: metricLabel(def),
        value: obdFmt(k, v),
        unit: obdUnit(k),
        level: obdLevel(k, v),
        span: MIN_SPAN[k] ?? range / 5,
        // valorile citite rar lasă goluri de câteva secunde, care nu sunt pierderi de legătură
        get: chart(k) ? (ms, n, now) => bridge(series(k, ms, n, now).avg, Math.ceil((25_000 / ms) * n)) : undefined,
        fmt: (x) => obdFmt(k, x),
      },
    ]
  })
}

function placeMetrics(s: AppSettings, alt: number | null, speed: number | null, now: number): { terrain: Metric[]; trip: Metric[] } {
  const o = s.offroad
  const mph = s.speedUnit === 'mph'
  const kAlt = mph ? 3.28084 : 1
  const kSpeed = mph ? 2.23694 : 3.6
  const trail = currentTrail()
  const scaled = (ring: typeof history.speed, k: number): Metric['get'] => (ms, n, at) => bridge(ring.columns(ms, n, at), Math.ceil((6000 / ms) * n)).map((v) => (v == null ? null : v * k))
  const round = (v: number) => String(Math.round(v))
  const terrain: Metric[] = []
  const trip: Metric[] = []
  const altUnit = mph ? 'ft' : 'm'
  const on = (id: TileId) => tileMode(o, id) !== 'off'
  const chart = (id: TileId, get: Metric['get']) => (tileMode(o, id) === 'chart' ? get : undefined)
  if (on('alt')) terrain.push({ id: 'alt', label: tr('Altitudine'), value: alt != null ? round(alt * kAlt) : '—', unit: altUnit, span: 20 * kAlt, get: chart('alt', scaled(history.altitude, kAlt)), fmt: round })
  if (on('climb')) terrain.push({ id: 'climb', label: tr('Urcat'), ...(trail ? split(fmtAlt(trail.meter.climb)) : { value: '—' }) })
  if (o.phoneIn === 'mount' && o.show.tilt && o.zero) {
    if (on('maxRoll')) terrain.push({ id: 'maxRoll', label: tr('Ruliu maxim'), value: `${Math.round(Math.abs(peaks.roll.value))}°` })
    if (on('maxPitch')) terrain.push({ id: 'maxPitch', label: tr('Tangaj maxim'), value: `${Math.round(Math.abs(peaks.pitch.value))}°` })
  }
  const speedUnit = mph ? 'mph' : 'km/h'
  if (on('speed')) trip.push({ id: 'speed', label: tr('Viteză'), value: speed != null ? round(speed * kSpeed) : '—', unit: speedUnit, span: 20, get: chart('speed', scaled(history.speed, kSpeed)), fmt: round })
  if (on('maxSpeed')) trip.push({ id: 'maxSpeed', label: tr('Viteză maximă'), value: round(peaks.speed * kSpeed), unit: speedUnit })
  if (on('dist')) trip.push({ id: 'dist', label: tr('Distanță'), ...(trail ? split(fmtDist(trail.meter.meters)) : { value: '—' }) })
  if (on('time')) trip.push({ id: 'time', label: tr('Durată'), ...(trail?.pts.length ? hhmm(now - trail.pts[0].t) : { value: '—' }) })
  return { terrain, trip }
}

const NO_KEYS: ObdKey[] = []

/** toate secțiunile, sub cadranele de înclinare */
export const Telemetry = memo(function Telemetry({ width, full, altitude, speed, onOpenObd, onOpen }: { width: number; /** tabletă: toate valorile, grafice mai înalte */ full: boolean; altitude: number | null; speed: number | null; onOpenObd: () => void; onOpen: (m: Metric) => void }) {
  useLang()
  const s = useSettings()
  const o = s.offroad
  const obdOn = s.obd.enabled && o.show.obd
  const hud = s.obd.hudKeys ?? NO_KEYS
  const keys = useMemo(() => (obdOn ? carKeys(o, full, hud) : null), [obdOn, full, hud, o])
  useObdKeys(keys)
  const obd = useObd()
  // graficele curg și fără valori noi
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const windowMs = o.chartMin * 60_000
  const car = keys ? carMetrics(keys, (k) => carMode(o, k, full, hud) === 'chart') : []
  const { terrain, trip } = placeMetrics(s, altitude, speed, now)
  const fix = offroadFix()
  const acc = fix && now - fix.t < 6000 ? fix.accuracy : null
  const mph = s.speedUnit === 'mph'
  const share = { width, tall: full, windowMs, now, onOpen }
  const state = obd.status === 'ready' ? tr('conectat') : obd.status === 'connecting' || obd.status === 'init' ? tr('se conectează…') : obd.status === 'ecuOff' ? tr('contactul e oprit') : tr('neconectat')
  return (
    <View style={{ gap: 14 }}>
      <View style={st.pills}>
        {obdOn && (
          <Pressable onPress={onOpenObd} hitSlop={6} style={({ pressed }) => [st.pill, pressed && { opacity: 0.6 }]}>
            <ObdStatusDot textStyle={st.pillText} />
            <Text style={st.pillText}>{state}</Text>
          </Pressable>
        )}
        <View style={st.pill}>
          <Ionicons name={acc != null ? 'navigate' : 'navigate-outline'} size={12} color={acc == null ? colors.red : acc > 15 ? colors.orange : colors.green} />
          <Text style={st.pillText}>{acc != null ? `GPS ±${Math.round(acc * (mph ? 3.28084 : 1))} ${mph ? 'ft' : 'm'}` : tr('fără GPS')}</Text>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable
          hitSlop={6}
          accessibilityLabel={tr('Cât timp arată graficele')}
          onPress={() => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, chartMin: WINDOWS[(WINDOWS.indexOf(o.chartMin) + 1) % WINDOWS.length] } }))}
          style={({ pressed }) => [st.pill, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="time-outline" size={13} color={colors.muted} />
          <Text style={st.pillText}>{tr('ultimele {0} min', { 0: o.chartMin })}</Text>
        </Pressable>
      </View>
      <Group title={tr('Mașina')} items={car} {...share} />
      <Group title={tr('Terenul')} items={terrain} {...share} />
      <Group title={tr('Drumul')} items={trip} {...share} />
    </View>
  )
})

/** Ruliul și tangajul din ultimul minut, cu limitele alese. */
export const TiltChart = memo(function TiltChart({ width, rollLimit, pitchLimit }: { width: number; rollLimit: number; pitchLimit: number }) {
  useLang()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  const H = 84
  const w = width - 22 - 30
  const roll = bridge(history.roll.columns(60_000, 120, now), 2)
  const pitch = bridge(history.pitch.columns(60_000, 120, now), 2)
  // axa simetrică: la mers normal se văd bine unghiurile mici, la înclinare mare încape și limita
  const peak = [...roll, ...pitch].reduce<number>((a, v) => (v == null ? a : Math.max(a, Math.abs(v))), 0)
  const top = [10, 20, 30, 45, 65].find((x) => x >= peak) ?? 65
  const a = paths(roll, w, H, [-top, top])
  const b = paths(pitch, w, H, [-top, top])
  const limit = Math.min(rollLimit, pitchLimit)
  return (
    <View style={[st.card, { width }]}>
      <View style={st.legend}>
        <Text style={st.label}>{tr('Înclinare, ultimul minut')}</Text>
        <View style={{ flex: 1 }} />
        <Key color={ROLL_COLOR} text={tr('Ruliu')} />
        <Key color={PITCH_COLOR} text={tr('Tangaj')} dashed />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 30, height: H, justifyContent: 'space-between' }}>
          <Text style={st.axis}>{top}°</Text>
          <Text style={st.axis}>0°</Text>
          <Text style={st.axis}>−{top}°</Text>
        </View>
        <Svg width={w} height={H}>
          <Line x1={0} y1={H / 2} x2={w} y2={H / 2} stroke="#565c66" strokeWidth={1} />
          {[-top, top].map((v) => (
            <Line key={v} x1={0} y1={a.y(v)} x2={w} y2={a.y(v)} stroke={colors.border} strokeWidth={1} />
          ))}
          {limit < top &&
            [-limit, limit].map((v) => <Line key={v} x1={0} y1={a.y(v)} x2={w} y2={a.y(v)} stroke={colors.red} strokeWidth={1} strokeDasharray="5 4" opacity={0.8} />)}
          {b.line ? <Path d={b.line} stroke={PITCH_COLOR} strokeWidth={2} strokeDasharray="5 3" fill="none" strokeLinejoin="round" /> : null}
          {a.line ? <Path d={a.line} stroke={ROLL_COLOR} strokeWidth={2} fill="none" strokeLinejoin="round" /> : null}
        </Svg>
      </View>
    </View>
  )
})

const Key = ({ color, text, dashed }: { color: string; text: string; dashed?: boolean }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
    <Svg width={16} height={4}>
      <Line x1={0} y1={2} x2={16} y2={2} stroke={color} strokeWidth={2.5} strokeDasharray={dashed ? '5 3' : undefined} />
    </Svg>
    <Text style={st.axis}>{text}</Text>
  </View>
)

/** graficul mare al unei valori, la apăsarea cardului */
export function MetricDetail({ m, width, minutes, now }: { m: Metric; width: number; minutes: number; now: number }) {
  useLang()
  const H = 180
  const w = width - 52
  const cols = m.get?.(minutes * 60_000, 160, now) ?? []
  const [lo, hi] = domain(cols, m.span ?? 1)
  const p = paths(cols, w - 5, H, [lo, hi])
  const got = cols.filter((v): v is number => v != null)
  const f = m.fmt ?? ((v: number) => String(Math.round(v)))
  const stats: [string, number][] = got.length ? [[tr('minim'), Math.min(...got)], [tr('mediu'), got.reduce((x, y) => x + y, 0) / got.length], [tr('maxim'), Math.max(...got)]] : []
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 52, height: H, justifyContent: 'space-between' }}>
          {[hi, (hi + lo) / 2, lo].map((v, i) => (
            <Text key={i} style={st.axis}>
              {f(v)}
            </Text>
          ))}
        </View>
        <Svg width={w} height={H}>
          {[hi, (hi + lo) / 2, lo].map((v, i) => (
            <Line key={i} x1={0} y1={p.y(v)} x2={w} y2={p.y(v)} stroke={colors.border} strokeWidth={1} />
          ))}
          {p.line ? <Path d={p.line} stroke={LINE} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
          {p.end ? <Circle cx={p.end[0]} cy={p.end[1]} r={4} fill={LINE} stroke={colors.bg} strokeWidth={2} /> : null}
        </Svg>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 52 }}>
        <Text style={st.axis}>{tr('acum {0} min', { 0: minutes })}</Text>
        <Text style={st.axis}>{tr('acum')}</Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 6 }}>
        {stats.map(([label, v]) => (
          <View key={label} style={{ alignItems: 'center' }}>
            <Text style={st.label}>{label}</Text>
            <Text style={st.value}>
              {f(v)}
              {m.unit ? <Text style={st.unit}> {m.unit}</Text> : null}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.card },
  pillText: { color: colors.muted, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  groupHead: { flexDirection: 'row', alignItems: 'center' },
  group: { color: colors.text, fontSize: 14, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: colors.card, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 9, gap: 2 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { color: colors.muted, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  value: { color: colors.text, fontSize: 25, lineHeight: 31, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  axis: { color: colors.muted, fontSize: 11, fontWeight: '500', fontVariant: ['tabular-nums'] },
})
