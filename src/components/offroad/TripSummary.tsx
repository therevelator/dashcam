import { memo, useMemo, useState } from 'react'
import { Linking, Modal, Pressable, StyleSheet, View } from 'react-native'
import Svg, { Circle, Line, Path } from 'react-native-svg'
import { boxOf } from '../../lib/map/geo'
import { useSteadySource } from '../../lib/map/source'
import { fmtAlt, obstacleInfo, obstaclesOn } from '../../lib/offroad'
import { basicStats, climbText, fmtGrade, fmtKm, fmtSpeed, GRADE_NOTE, gradeBands, moments, rollBands, terrainStats } from '../../lib/offroadReport'
import { GRADE_STEPS, gradeColor, levels, type OffroadSummary, painted, type PaintBy, profileAt, profileChart, ROLL_STEPS, rollColor } from '../../lib/offroadSummary'
import { useSettings } from '../../lib/settings'
import { useScreenLayout } from '../../hooks/useScreenLayout'
import { ALL_ORIENTATIONS } from '../../lib/orientations'
import { locale, N_, t as tr, useLang } from '../../i18n'
import { Ionicons, Text } from '../scaled'
import { colors } from '../ui'
import { MapScreen } from './MapScreen'
import { OffroadMap } from './OffroadMap'

const PAINTS: { by: PaintBy; label: string }[] = [
  { by: 'grade', label: N_('Pantă') },
  { by: 'alt', label: N_('Altitudine') },
  { by: 'speed', label: N_('Viteză') },
  { by: 'roll', label: N_('Înclinare') },
]
const H = 150
const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

/** Harta cu curbe de nivel și profilul de altitudine ale unui drum offroad. Degetul pe profil arată locul pe hartă. */
export const TripTerrain = memo(function TripTerrain({ s }: { s: OffroadSummary }) {
  useLang()
  const settings = useSettings()
  const { tablet, landscape } = useScreenLayout()
  const [by, setBy] = useState<PaintBy>('grade')
  const [at, setAt] = useState<number | null>(null)
  const [full, setFull] = useState(false)
  const [broken, setBroken] = useState(false)
  const [w, setW] = useState(0)
  const box = useMemo(() => boxOf(s.profile), [s])
  const source = useSteadySource(box && { lat: (box[1] + box[3]) / 2, lon: (box[0] + box[2]) / 2 })
  const lines = useMemo(() => painted(s, by), [s, by])
  const obstacles = useMemo(() => obstaclesOn(s.profile).map((o) => ({ id: o.id, lat: o.lat, lon: o.lon, color: obstacleInfo(o.kind).color })), [s])
  const cursor = at != null ? profileAt(s, at) : null
  const marks = useMemo(() => {
    const end = s.profile[s.profile.length - 1]
    return [...obstacles, { id: 'end', lat: end.lat, lon: end.lon, color: '#111' }, ...(cursor ? [{ id: 'cursor', lat: cursor.lat, lon: cursor.lon, color: '#e6007a' }] : [])]
  }, [obstacles, s, cursor])
  const theme = settings.offroad.mapTheme === 'auto' ? 'day' : settings.offroad.mapTheme
  const chart = useMemo(() => (w ? profileChart(s, w, H) : null), [s, w])
  const paints = PAINTS.filter((x) => (x.by === 'roll' ? s.tilt : x.by === 'speed' || s.high))
  const map = { theme, trail: s.profile, painted: lines, obstacles: marks, route: null, heading: null, pos: null } as const
  const total = s.profile[s.profile.length - 1].d
  const scrub = (x: number) => setAt(w ? Math.min(1, Math.max(0, x / w)) : null)
  return (
    <>
      <View style={[st.map, { height: tablet ? 420 : 300 }]}>
        {source && box && !broken ? (
          <Pressable style={{ flex: 1 }} accessibilityLabel={tr('Atinge pentru harta completă')} onPress={() => setFull(true)}>
            <View pointerEvents="none" style={{ flex: 1 }}>
              <OffroadMap {...map} key={source.url ?? source.tiles?.[0]} source={source} follow={false} headingUp={false} feet={settings.speedUnit === 'mph'} start={box} pad={36} onError={() => setBroken(true)} />
            </View>
            <Text style={st.credit}>{source.credit}</Text>
            <View style={st.hint}>
              <Text style={st.chipText}>{tr('Atinge pentru harta completă')}</Text>
            </View>
          </Pressable>
        ) : (
          <Text style={[st.muted, { margin: 20 }]}>{broken ? tr('Harta nu s-a putut încărca.') : tr('Nicio hartă pentru locul ăsta, iar internetul lipsește. Profilul și cifrele merg și fără ea.')}</Text>
        )}
      </View>
      {source && source.schema !== 'own' && (
        <Text style={[st.muted, { marginTop: 6 }]}>{tr('Fără curbe de nivel: ele vin din harta României pentru Offroad. O descarci din Setări → Sistem → Descărcări sau din harta completă.')}</Text>
      )}
      <View style={st.chips}>
        {paints.map((x) => (
          <Pressable key={x.by} accessibilityRole="button" accessibilityState={{ selected: by === x.by }} onPress={() => setBy(x.by)} style={[st.chip, by === x.by && st.chipOn]}>
            <Text style={[st.chipText, by === x.by && { color: colors.header }]}>{tr(x.label)}</Text>
          </Pressable>
        ))}
      </View>
      <Scale s={s} by={by} />

      {s.high && (
        <>
          <Text style={st.section}>{tr('Profilul drumului')}</Text>
          <Text style={[st.readout, !cursor && { color: colors.muted, fontWeight: '400' }]}>
            {cursor
              ? [
                  fmtKm(cursor.d),
                  cursor.alt != null && fmtAlt(cursor.alt),
                  cursor.grade != null && fmtGrade(cursor.grade),
                  cursor.spd >= 0 && fmtSpeed(cursor.spd),
                  cursor.roll != null && Math.abs(cursor.roll) >= 1 && (cursor.roll > 0 ? tr('{0}° dreapta', { 0: Math.round(cursor.roll) }) : tr('{0}° stânga', { 0: Math.round(-cursor.roll) })),
                  clock(cursor.t),
                ]
                  .filter(Boolean)
                  .join(' · ')
              : tr('Pune degetul pe grafic: vezi locul pe hartă.')}
          </Text>
          <View
            style={[st.chart, { height: H }]}
            onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => scrub(e.nativeEvent.locationX)}
            onResponderMove={(e) => scrub(e.nativeEvent.locationX)}
          >
            {chart && (
              // desenul nu prinde atingerea, altfel poziția ar fi față de o bucată din el
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Svg width={w} height={H}>
                  {chart.areas.map((a, i) => (
                    <Path key={i} d={a.d} fill={a.color} fillOpacity={0.65} />
                  ))}
                  <Path d={chart.line} fill="none" stroke={colors.text} strokeWidth={1.8} strokeLinejoin="round" />
                  {cursor && <Line x1={(cursor.d / total) * w} x2={(cursor.d / total) * w} y1={0} y2={H} stroke={colors.text} strokeWidth={1} />}
                  {cursor?.alt != null && <Circle cx={(cursor.d / total) * w} cy={H * (1 - (cursor.alt - chart.lo) / (chart.hi - chart.lo))} r={5} fill="#e6007a" stroke="#fff" strokeWidth={2} />}
                </Svg>
                <Text style={[st.scale, { top: 3 }]}>{fmtAlt(chart.hi)}</Text>
                <Text style={[st.scale, { bottom: 3 }]}>{fmtAlt(chart.lo)}</Text>
              </View>
            )}
          </View>
          <View style={st.axis}>
            {[0, total / 2, total].map((m, i) => (
              <Text key={i} style={st.muted}>
                {i ? fmtKm(m) : '0'}
              </Text>
            ))}
          </View>
        </>
      )}
      <Modal visible={full} animationType="slide" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => setFull(false)}>
        {full && <MapScreen {...map} altitude={null} speed={null} whole portrait={!landscape} onClose={() => setFull(false)} />}
      </Modal>
    </>
  )
})

/** ce înseamnă culorile traseului */
function Scale({ s, by }: { s: OffroadSummary; by: PaintBy }) {
  const items: [string, string][] =
    by === 'grade'
      ? GRADE_STEPS.map((x, i) => [gradeColor(i === GRADE_STEPS.length - 1 ? 99 : x - 0.1), ['<−25%', '−25', '−15', '±5', '+5', '+15', '>25%'][i]])
      : by === 'roll'
        ? ROLL_STEPS.map((x, i) => [rollColor(i === ROLL_STEPS.length - 1 ? 90 : x - 0.1), ['<5°', '5–10°', '10–20°', '20–30°', '>30°'][i]])
        : (() => {
            const l = levels(s, by)
            const f = by === 'speed' ? fmtSpeed : fmtAlt
            return l.colors.map((c, i): [string, string] => [c, i === 0 ? f(l.lo) : i === l.colors.length - 1 ? f(l.hi) : ''])
          })()
  return (
    <View style={{ flexDirection: 'row', marginTop: 8 }}>
      {items.map(([color, label], i) => (
        <View key={i} style={{ flex: 1, gap: 3 }}>
          <View style={{ height: 6, backgroundColor: color, marginRight: 2, borderRadius: 2 }} />
          <Text style={[st.tick, i === items.length - 1 && !(by === 'grade' || by === 'roll') && { textAlign: 'right' }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  )
}

/** Cifrele terenului: pante, urcări, înclinare, extreme, obstacole. `basics` = și distanța, timpii, vitezele. */
export const TripFigures = memo(function TripFigures({ s, basics }: { s: OffroadSummary; basics?: boolean }) {
  useLang()
  // unitățile din setări intră în toate textele
  useSettings()
  const obstacles = obstaclesOn(s.profile)
  const stats = [...(basics ? basicStats(s) : []), ...terrainStats(s)]
  return (
    <>
      <View style={st.grid}>
        {stats.map(([label, value]) => (
          <Stat key={label} label={label} value={value} />
        ))}
      </View>
      {s.high && (
        <>
          <Text style={st.section}>{tr('Pantele drumului')}</Text>
          <Bands rows={gradeBands(s)} />
          <Text style={[st.muted, { marginTop: 4 }]}>{GRADE_NOTE()}</Text>
        </>
      )}
      {s.tilt ? (
        <>
          <Text style={st.section}>{tr('Timp pe înclinare laterală')}</Text>
          <Bands rows={rollBands(s)} />
        </>
      ) : (
        <Text style={[st.muted, { marginTop: 14 }]}>{tr('Înclinarea mașinii lipsește: se măsoară cu telefonul în suport, după ce pui înclinometrul la zero, cât filmezi.')}</Text>
      )}
      <Text style={st.section}>{tr('Extremele drumului')}</Text>
      {moments(s).map((m) => (
        <Place key={m.label} title={m.label} value={m.value} t={m.at.t} lat={m.at.lat} lon={m.at.lon} />
      ))}
      {s.climbs.length > 0 && (
        <>
          <Text style={st.section}>{tr('Urcările mari')}</Text>
          {s.climbs.map((c) => (
            <Place key={c.from} title={tr('de la {0}', { 0: fmtKm(c.from) })} value={climbText(c)} t={c.t} lat={c.lat} lon={c.lon} />
          ))}
        </>
      )}
      {obstacles.length > 0 && (
        <>
          <Text style={st.section}>{tr('Obstacole marcate')}</Text>
          {obstacles.map((o) => (
            <Place key={o.id} title={tr(obstacleInfo(o.kind).label)} value={o.alt != null ? fmtAlt(o.alt) : ''} color={obstacleInfo(o.kind).color} lat={o.lat} lon={o.lon} />
          ))}
        </>
      )}
    </>
  )
})

function Stat({ label, value }: { label: string; value: string }) {
  const { tablet, k } = useScreenLayout()
  return (
    <View style={[st.stat, tablet && { width: 'auto', flexGrow: 1, flexBasis: 130 * k }]}>
      <Text style={st.statLabel}>{label}</Text>
      <Text style={st.statValue}>{value}</Text>
    </View>
  )
}

function Bands({ rows }: { rows: { label: string; color: string; share: number; value: string }[] }) {
  const { k } = useScreenLayout()
  return (
    <>
      {rows.map((b) => (
        <View key={b.label} style={st.band}>
          <Text style={[st.bandLabel, { width: 132 * k }]}>{b.label}</Text>
          <View style={st.bandBar}>
            <View style={{ width: `${100 * b.share}%`, height: '100%', backgroundColor: b.color }} />
          </View>
          <Text style={[st.bandVal, { width: 64 * k }]}>{b.value}</Text>
        </View>
      ))}
    </>
  )
}

function Place({ title, value, t, lat, lon, color }: { title: string; value: string; t?: number; lat: number; lon: number; color?: string }) {
  return (
    <Pressable style={({ pressed }) => [st.place, pressed && { opacity: 0.6 }]} accessibilityRole="link" onPress={() => void Linking.openURL(`https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}`)}>
      {color && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />}
      <View style={{ flex: 1 }}>
        <Text style={st.placeTitle}>{title}</Text>
        <Text style={st.placeValue}>
          {[value, t != null && clock(t)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Ionicons name="location-outline" size={18} color={colors.muted} />
    </Pressable>
  )
}

const st = StyleSheet.create({
  map: { borderRadius: 8, overflow: 'hidden', marginTop: 14, backgroundColor: colors.card },
  credit: { position: 'absolute', left: 6, bottom: 6, maxWidth: '55%', fontSize: 9, color: '#333', backgroundColor: 'rgba(255,255,255,0.75)', borderRadius: 4, paddingHorizontal: 4, overflow: 'hidden' },
  hint: { position: 'absolute', right: 8, top: 8, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { backgroundColor: colors.chip, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: colors.text },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  tick: { color: colors.muted, fontSize: 10, fontVariant: ['tabular-nums'] },
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  readout: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 6, fontVariant: ['tabular-nums'] },
  chart: { backgroundColor: colors.card, borderRadius: 8, overflow: 'hidden' },
  scale: { position: 'absolute', left: 6, color: colors.text, fontSize: 10, fontWeight: '600' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  stat: { width: 150, backgroundColor: colors.card, borderRadius: 8, padding: 10 },
  statValue: { color: colors.text, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 11, marginBottom: 3 },
  band: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 3 },
  bandLabel: { color: colors.text, fontSize: 13 },
  bandBar: { flex: 1, height: 10, borderRadius: 5, backgroundColor: colors.chip, overflow: 'hidden' },
  bandVal: { color: colors.muted, fontSize: 12, textAlign: 'right', fontVariant: ['tabular-nums'] },
  place: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  placeTitle: { color: colors.muted, fontSize: 12 },
  placeValue: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 1, fontVariant: ['tabular-nums'] },
})
