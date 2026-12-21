import { Ionicons } from '@expo/vector-icons'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { decSep, t, useLang } from '../../../i18n'
import type { ObdHudItem } from '../../../lib/obd/obd'
import { PID_BY_KEY } from '../../../lib/obd/pids'
import { getLive, type LiveTele, onLive } from '../../../lib/telemetry'
import { FitBox } from '../layout'
import { gColor, gRatio, gText, type HudProps, NA } from '../types'
import { useCarExtras, useLiveTrip, useSatellites, useSpeedHistory, useTilt } from './data'
import { type Side, sidePad } from './cockpitShapes'
import { Frame } from './Frame'
import { type Icon, T } from './parts'
import type { Skin } from './skins'

const WARN = '#ffc247'
const BAD = '#ff6a5e'
const dec = (v: number, n = 1) => v.toFixed(n).replace('.', decSep())

export type CardProps = {
  p: HudProps
  skin: Skin
  u: number
  h: number
  swap?: () => void
  /** Cockpit: forma laturilor, după locul cadranului în bord */
  sides?: [Side, Side]
}

/**
 * Un panou: chenarul temei + conținut măsurat la mărimea lui firească. Dacă nu încape (ecran îngust,
 * text lung în altă limbă), se micșorează tot conținutul; nu se taie și nu apare „…”.
 */
function Card({
  skin,
  u,
  h,
  sides,
  flex = 1,
  icon,
  title,
  right,
  onPress,
  label,
  children,
}: Omit<CardProps, 'p' | 'swap'> & {
  flex?: number
  icon?: Icon
  title: string
  right?: ReactNode
  onPress?: () => void
  label?: string
  children: (innerW: number) => ReactNode
}) {
  const [w, setW] = useState(0)
  const [l, r] = sides ?? ['flat', 'flat']
  const padL = skin.id === 'cockpit' ? sidePad(l, u, true) : 10 * u
  const padR = skin.id === 'cockpit' ? sidePad(r, u, false) : 10 * u
  const padV = 7 * u
  const inner = Math.max(0, w - padL - padR)
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityLabel={label}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={{ flex, minWidth: 0, height: h }}
    >
      <Frame skin={skin} u={u} left={l} right={r} />
      {inner > 0 && (
        <FitBox
          both
          origin="left center"
          style={{ position: 'absolute', left: padL, right: padR, top: padV, bottom: padV }}
          contentStyle={{ alignSelf: 'center', minWidth: inner, gap: 2 * u }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 * u }}>
            {icon && <Ionicons name={icon} size={12 * u} color={skin.accent} />}
            <T size={9.5 * u} color={skin.muted} weight="700" style={{ letterSpacing: 0.4, flexGrow: 1 }}>
              {title}
            </T>
            {right}
          </View>
          {children(inner)}
        </FitBox>
      )}
    </Pressable>
  )
}

/** butonul mic care schimbă panourile obișnuite cu cele OBD și înapoi */
function Swap({ skin, u, text, onPress }: { skin: Skin; u: number; text: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={14}
      accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3 * u, paddingHorizontal: 5 * u, paddingVertical: 1.5 * u, borderRadius: 7 * u, backgroundColor: 'rgba(255,255,255,0.14)' }}
    >
      <Ionicons name="swap-horizontal" size={9 * u} color={skin.accent} />
      <T size={8.5 * u} color={skin.text} weight="700">
        {text}
      </T>
    </Pressable>
  )
}

export function GCard({ p, ...c }: CardProps) {
  useLang()
  const { skin, u } = c
  const [tele, setTele] = useState<LiveTele | null>(getLive)
  useEffect(() => onLive(setTele), [])
  const ratio = gRatio(p)
  return (
    <Card {...c} title={t('FORȚA G')} onPress={p.onSensitivity} label={p.sensitivityLabel}>
      {() => (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 * u }}>
            <T size={20 * u} color={skin.text} weight="800">
              {gText(p.gforce?.g)}
            </T>
            <T size={10.5 * u} color={skin.id === 'cockpit' ? skin.accent : skin.text}>
              {t('g · max')} {gText(p.gforce?.peak)}
            </T>
          </View>
          <View style={{ height: 3.5 * u, borderRadius: 2 * u, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${Math.max(3, ratio * 100)}%`, borderRadius: 2 * u, backgroundColor: gColor(ratio, skin.accent) }} />
          </View>
          {/* pe axele mașinii: accelerare / frânare și viraje (după ce se învață axa) */}
          <T size={10.5 * u} color={skin.text}>
            {tele?.learned
              ? `${tele.lon >= 0 ? '▲' : '▼'} ${Math.abs(tele.lon).toFixed(2)}  ${tele.lat >= 0 ? '▶' : '◀'} ${Math.abs(tele.lat).toFixed(2)}`
              : t('învăț axa…')}
          </T>
          <T size={10 * u} color={skin.id === 'cockpit' ? skin.accent : skin.ok}>
            {p.sensitivityLabel}
          </T>
        </>
      )}
    </Card>
  )
}

export function GpsCard({ p, ...c }: CardProps) {
  useLang()
  const { skin, u } = c
  const g = p.gps
  const coord = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? pos : neg}`
  return (
    <Card {...c} title={g?.accuracy != null ? t('GPS ±{m} m', { m: Math.round(g.accuracy) }) : 'GPS' /* i18n-ignore */} icon="navigate">
      {() =>
        g ? (
          <View style={{ gap: 3 * u, marginTop: 4 * u }}>
            <T size={14.5 * u} color={skin.text} weight="700">
              {coord(g.latitude, 'N', 'S')}
            </T>
            <T size={14.5 * u} color={skin.text} weight="700">
              {coord(g.longitude, 'E', t('V'))}
            </T>
          </View>
        ) : (
          <T size={14.5 * u} color={p.gpsStale ? WARN : skin.muted} weight="700" style={{ marginTop: 6 * u }}>
            {p.gpsStale ? t('Fără GPS') : NA}
          </T>
        )
      }
    </Card>
  )
}

const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SV', 'V', 'NV']

/** Rigla busolei: gradațiile alunecă după direcție, semnul din mijloc e direcția de mers. */
function Ribbon({ w, h, heading, skin }: { w: number; h: number; heading: number; skin: Skin }) {
  const span = 90
  const lines: ReactNode[] = []
  for (let d = Math.ceil((heading - span / 2) / 7.5) * 7.5; d <= heading + span / 2; d += 7.5) {
    const x = ((d - heading) / span + 0.5) * w
    const big = d % 45 === 0
    lines.push(<Line key={d} x1={x} x2={x} y1={big ? 0 : h * 0.25} y2={big ? h : h * 0.75} stroke="#fff" strokeOpacity={big ? 0.85 : 0.4} strokeWidth={1} />)
  }
  return (
    <Svg width={w} height={h}>
      {lines}
      <Line x1={w / 2} x2={w / 2} y1={0} y2={h} stroke={skin.accent} strokeWidth={2} />
    </Svg>
  )
}

export function CompassCard({ p, swap, ...c }: CardProps) {
  useLang()
  const { skin, u } = c
  const d = p.deck
  const tilt = useTilt()
  const sign = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0')
  const h = d?.heading == null ? null : ((Math.round(d.heading) % 360) + 360) % 360
  return (
    <Card {...c} title={t('BUSOLĂ / ALT')} icon="compass" right={swap && <Swap skin={skin} u={u} text="OBD" onPress={swap} />}>
      {(inner) => (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 * u }}>
            <T size={19 * u} color={skin.text} weight="800">
              {h == null ? NA : `${h}°`}
            </T>
            {h != null && (
              <T size={19 * u} color={skin.accent} weight="800">
                {t(WINDS[Math.round(h / 45) % 8])}
              </T>
            )}
          </View>
          <T size={10.5 * u} color={skin.text}>
            {`ALT ${d?.altitude == null ? NA : `${Math.round(d.altitude)} m`}`}
            {d?.grade != null && Math.abs(d.grade) >= 2 ? `  ${d.grade > 0 ? '↗' : '↘'} ${Math.abs(Math.round(d.grade))}%` : ''}
          </T>
          {h != null && <Ribbon w={inner} h={9 * u} heading={h} skin={skin} />}
          <T size={10 * u} color={skin.muted}>
            {tilt ? t('Tangaj {p}° · Ruliu {r}°', { p: sign(tilt.pitch), r: sign(tilt.roll) }) : NA}
          </T>
        </>
      )}
    </Card>
  )
}

export function TripCardDeck({ p, ...c }: CardProps) {
  useLang()
  const { skin, u } = c
  const trip = useLiveTrip()
  const x = useCarExtras()
  const mph = p.speedUnit === 'mph'
  const min = trip ? Math.floor((Date.now() - trip.start) / 60_000) : 0
  const extra = [
    x.ambient != null && t('Afară {c}°C', { c: Math.round(x.ambient) }),
    x.volt != null && `${dec(x.volt)} V`,
  ].filter(Boolean)
  return (
    <Card {...c} title={t('CĂLĂTORIE')} icon="swap-horizontal">
      {() => (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 * u }}>
            <T size={19 * u} color={skin.text} weight="800">
              {trip ? dec(trip.distance / (mph ? 1609.34 : 1000)) : NA}
            </T>
            <T size={11 * u} color={skin.text}>
              {mph ? 'mi' : 'km' /* i18n-ignore: unitate */}
            </T>
            {trip && (
              <T size={11 * u} color={skin.accent} weight="700" style={{ marginLeft: 4 * u }}>
                {`${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`}
              </T>
            )}
          </View>
          <T size={10.5 * u} color={skin.text}>
            {t('Medie')} {trip ? Math.round(trip.avgSpeed * (mph ? 2.23694 : 3.6)) : NA} {p.speedUnit}
          </T>
          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.16)', marginVertical: 1.5 * u }} />
          {extra.length > 0 && (
            <T size={10 * u} color={x.voltLevel ? WARN : skin.text}>
              {extra.join(' · ')}
            </T>
          )}
          <T size={10 * u} color={x.phone != null && x.phone < 15 ? WARN : skin.muted}>
            {t('Baterie telefon')} {x.phone == null ? NA : `${x.phone}%`}
          </T>
        </>
      )}
    </Card>
  )
}

function Spark({ data, w, h, color }: { data: readonly number[]; w: number; h: number; color: string }) {
  if (data.length < 2) return <View style={{ width: w, height: h }} />
  const max = Math.max(30, ...data)
  const pt = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 1.5 - (v / max) * (h - 3)).toFixed(1)}`)
  return (
    <Svg width={w} height={h}>
      <Path d={`M0,${h} L${pt.join(' L')} L${w},${h} Z`} fill={color} fillOpacity={0.28} />
      <Path d={`M${pt.join(' L')}`} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </Svg>
  )
}

export function SystemCard({ p, speed, ...c }: CardProps & { speed: number | null }) {
  useLang()
  const { skin, u } = c
  const d = p.deck
  const sat = useSatellites()
  const history = useSpeedHistory(speed)
  const acc = p.gps?.accuracy ?? null
  const line = (k: string, v: string, color: string, extra?: ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 * u }}>
      <T size={10 * u} color={skin.muted}>
        {k}
      </T>
      <T size={10.5 * u} color={color} weight="700">
        {v}
      </T>
      {extra}
    </View>
  )
  return (
    <Card {...c} title={t('ADAS / SISTEM')} icon="shield-checkmark">
      {(inner) => (
        <>
          {line(t('IMPACT'), d?.impactOn ? t('ACTIV') : t('OPRIT'), d?.impactOn ? skin.ok : WARN)}
          {sat.supported
            ? line(t('SATELIȚI'), sat.value ? `${sat.value.used} / ${sat.value.inView}` : NA, sat.value ? (sat.value.used >= 6 ? skin.ok : WARN) : skin.muted)
            : // iPhone: sistemul nu spune câți sateliți sunt; calitatea semnalului, din precizie
              line(t('SEMNAL GPS'), acc == null ? NA : acc <= 10 ? t('BUN') : acc <= 25 ? t('MEDIU') : t('SLAB'), acc == null ? skin.muted : acc <= 10 ? skin.ok : WARN)}
          <Pressable onPress={d?.onMic} hitSlop={6} accessibilityLabel={t('Microfon')}>
            {line(
              t('SUNET'),
              d?.micOn ? t('PORNIT') : t('OPRIT'),
              d?.micOn ? skin.accent : WARN,
              <Ionicons name={d?.micOn ? 'mic' : 'mic-off'} size={11 * u} color={d?.micOn ? skin.accent : WARN} />,
            )}
          </Pressable>
          <T size={8.5 * u} color={skin.muted}>
            {t('ISTORIC VITEZĂ')}
          </T>
          <Spark data={history} w={inner} h={13 * u} color={skin.accent} />
        </>
      )}
    </Card>
  )
}

/** Zona OBD: ține locul busolei, călătoriei și stării cât vin date de la mașină. */
export function ObdCard({ p, items, flex, swap, ...c }: CardProps & { items: ObdHudItem[]; flex: number }) {
  useLang()
  const { skin, u } = c
  return (
    <Card {...c} flex={flex} title={t('MOTOR · OBD')} icon="hardware-chip" onPress={p.onObd} right={swap && <Swap skin={skin} u={u} text={t('INFO')} onPress={swap} />}>
      {(inner) => {
        const n = items.length
        const fit = Math.max(1, Math.floor(inner / (62 * u)))
        const cols = n <= Math.min(4, fit) ? n : Math.min(fit, Math.ceil(n / 2))
        const one = n <= cols
        const cw = inner / cols
        return (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: inner, rowGap: 3 * u, marginTop: (one ? 6 : 1) * u }}>
            {items.map((it) => (
              <ObdCell key={it.key} it={it} skin={skin} u={u} w={cw} big={one} />
            ))}
          </View>
        )
      }}
    </Card>
  )
}

function ObdCell({ it, skin, u, w, big }: { it: ObdHudItem; skin: Skin; u: number; w: number; big: boolean }) {
  const def = PID_BY_KEY[it.key]
  const [lo, hi] = def?.range ?? [0, 100]
  const frac = it.value == null ? 0 : Math.max(0, Math.min(1, (it.value - lo) / (hi - lo || 1)))
  const color = it.level === 2 ? BAD : it.level === 1 ? WARN : skin.accent
  const innerW = w - 8 * u
  return (
    <View style={{ width: w, opacity: it.stale ? 0.45 : 1 }}>
      <FitBox horizontal style={{ width: innerW }} contentStyle={{ flexDirection: 'column' }}>
        <T size={(big ? 9.5 : 8) * u} color={skin.muted} weight="700">
          {it.short}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 * u }}>
          <T size={(big ? 24 : 15) * u} color={it.level ? color : skin.text} weight="800">
            {it.text}
          </T>
          <T size={(big ? 11 : 8.5) * u} color={skin.muted}>
            {it.unit}
          </T>
        </View>
      </FitBox>
      <View style={{ width: innerW, height: (big ? 4 : 2.5) * u, borderRadius: 2 * u, marginTop: (big ? 3 : 0.5) * u, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
        <View style={{ width: `${frac * 100}%`, height: '100%', backgroundColor: color }} />
      </View>
    </View>
  )
}
