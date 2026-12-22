import { Ionicons } from '@expo/vector-icons'
import { type ComponentProps, useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getThermal } from '../../modules/dashcam-storage/src'
import { AttitudeSection } from '../components/AttitudeSection'
import { GForceSection } from '../components/GForce'
import { allTrips } from '../components/Journal'
import { BigNum, Card, colors } from '../components/ui'
import { gStats } from '../lib/gstats'
import type { Journal } from '../lib/journal'
import { obdValue, useObd } from '../lib/obd/obd'
import { scoreColor } from '../lib/score'
import { useSettings } from '../lib/settings'
import { frameStatus, getLive, type LiveTele, onFrameStatus, onLive, teleBetween } from '../lib/telemetry'
import { lastSample, samplesBetween } from '../lib/track'
import { formatDuration, liveTrip } from '../lib/trip'
import { lang, locale, t as tr, useLang } from '../i18n'

type Icon = ComponentProps<typeof Ionicons>['name']
export type NavTarget = 'camera' | 'drive' | 'obd' | 'offroad' | 'trips' | 'clips' | 'settings'

const fmt1 = (v: number) => v.toFixed(1)

/**
 * Ecranul „Condus / Telemetrie” (tema Drive): telefonul în suport + OBD, valorile de acum,
 * călătoria curentă cu graficul vitezei și forța g, apoi statisticile pe 7 zile.
 * Camera rămâne montată dedesubt și înregistrează în continuare.
 */
export function DriveScreen({ onNav }: { onNav: (t: NavTarget) => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const settings = useSettings()
  const mph = settings.speedUnit === 'mph'
  const k = mph ? 2.23694 : 3.6
  const su = mph ? 'mph' : 'km/h'
  const obd = useObd()
  const [frame, setFrame] = useState(frameStatus)
  useEffect(() => onFrameStatus(setFrame), [])
  const [tele, setTele] = useState<LiveTele | null>(getLive)
  useEffect(() => onLive(setTele), [])
  // restul (GPS, călătoria, temperatura) o dată la 2 s: ecranul e ușor, camera de dedesubt nu se atinge
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 2000)
    return () => clearInterval(t)
  }, [])

  const s = lastSample()
  const fresh = s && Date.now() - s.t < 5000 ? s : undefined
  const th = useMemo(() => getThermal(), [tick])
  const trip = useMemo(() => liveTrip(), [tick])
  const tripData = useMemo(() => {
    if (!trip) return null
    const now = Date.now()
    const samples = samplesBetween(trip.start, now)
    const cols = 60
    const span = Math.max(1, now - trip.start)
    const sp = new Array<number>(cols).fill(0)
    for (const x of samples) {
      const c = Math.min(cols - 1, Math.floor(((x.t - trip.start) / span) * cols))
      if (x.spd > sp[c]) sp[c] = x.spd
    }
    const tl = teleBetween(trip.start, now, 1000)
    return { sp, tl, g: gStats(tl), now }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.start, Math.floor(tick / 5)])
  const week = useMemo(() => weekStats(), [])
  const obdOn = settings.obd?.enabled
  const obdLine =
    obd.status === 'ready'
      ? `${tr('Conectat')}${obd.car?.name ? ` · ${obd.car.name}` : ''}`
      : obd.status === 'off'
        ? obdOn
          ? tr('pornire…')
          : tr('oprit (Setări → OBD-II)')
        : obd.message || obd.status
  const gNow = tele ? (tele.learned ? Math.hypot(tele.lon, tele.lat) : tele.horiz) : null
  const coolant = obdValue('coolant')
  const fuel = obdValue('fuelLevel')
  const volt = obdValue('moduleVoltage') ?? obdValue('adapterVoltage')
  const rpm = obdValue('rpm')

  return (
    <View style={[st.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={[st.head, { paddingTop: insets.top + 10 }]}>
        <Pressable hitSlop={14} onPressIn={() => onNav('camera')} style={st.headSide}>
          <Ionicons name="videocam-outline" size={22} color={colors.text} />
        </Pressable>
        <Text style={st.brand}>
          Dash<Text style={{ color: colors.green }}>{'.cam' /* i18n-ignore: marcă */}</Text>
        </Text>
        <View style={st.headSide} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 30 }}>
        <View style={st.cards}>
          <View style={st.outline}>
            <Text style={st.outTitle}>{tr('Telefon în suport')}</Text>
            <Text style={[st.outSub, { color: frame.learned ? colors.green : colors.orange }]}>
              {frame.learned ? tr('✓ axă învățată') : tr('învăț axa {0}%', { 0: Math.round(frame.progress * 100) })}
              {frame.leveled ? tr(' · nivel salvat') : ''}
            </Text>
          </View>
          <Pressable style={({ pressed }) => [st.outline, pressed && { opacity: 0.6 }]} onPress={() => onNav('obd')}>
            <Text style={st.outTitle}>OBD-II  ›</Text>
            <Text style={[st.outSub, { color: obd.status === 'ready' ? colors.green : colors.muted }]} numberOfLines={1}>
              {obd.status === 'ready' ? '✓ ' : '⚡ '}
              {obdLine}
            </Text>
          </Pressable>
        </View>

        <Text style={st.h}>
          {tr('Acum')}{' '}<Text style={st.hSmall}>{obd.status === 'ready' ? tr('telefon + mașină') : tr('telemetrie live')}</Text>
        </Text>
        <View style={st.row}>
          <BigNum label={tr('Viteză')} value={fresh && fresh.spd >= 0 ? String(Math.round(fresh.spd * k)) : '—'} unit={su} color={colors.green} />
          <BigNum label={tr('Forță g')} value={gNow != null ? gNow.toFixed(2) : '—'} color={gNow != null && gNow > 0.4 ? colors.red : colors.text} />
          <BigNum label={tr('Altitudine')} value={fresh && Number.isFinite(fresh.alt) ? String(Math.round(fresh.alt)) : '—'} unit="m" />
          <BigNum
            label={tr('Telefon')}
            value={th.batteryTempC != null ? String(Math.round(th.batteryTempC)) : '—'}
            unit="°"
            color={th.batteryTempC != null && th.batteryTempC >= settings.thermal.warmC ? colors.orange : colors.text}
          />
        </View>
        {obd.status === 'ready' && (
          <View style={[st.row, { marginTop: 14 }]}>
            {coolant != null && <BigNum label={tr('Motor')} value={String(Math.round(coolant))} unit="°C" color={coolant > 105 ? colors.red : colors.green} />}
            {fuel != null && <BigNum label={tr('Combustibil')} value={String(Math.round(fuel))} unit="%" color={fuel < 15 ? colors.orange : colors.text} />}
            {volt != null && <BigNum label={tr('Baterie')} value={fmt1(volt)} unit="V" color={volt < 12 ? colors.orange : colors.text} />}
            {rpm != null && <BigNum label={tr('Turație')} value={String(Math.round(rpm))} unit="rpm" />}
          </View>
        )}
        {obd.dtcs.length > 0 && (
          <Text style={[st.muted, { color: colors.orange, marginTop: 8 }]}>{tr('Erori motor:')}{' '}{obd.dtcs.join(', ')}</Text>
        )}

        <View style={st.hRow}>
          <Text style={st.h}>
            {tr('Călătoria curentă')}{' '}
            <Text style={[st.hSmall, { color: trip ? colors.green : colors.muted }]}>{trip ? tr('în desfășurare') : tr('nicio călătorie')}</Text>
          </Text>
          {trip && <Text style={st.muted}>{tr('Pornită')}{' '}{new Date(trip.start).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</Text>}
        </View>
        <Card>
          {trip && tripData ? (
            <>
              <View style={[st.row, { alignItems: 'flex-end' }]}>
                <Ionicons name="car-sport-outline" size={28} color={colors.muted} />
                <BigNum label={tr('Durată')} {...durParts(Date.now() - trip.start)} size={20} />
                <BigNum label={tr('Distanță')} value={((mph ? trip.distance / 1609.34 : trip.distance / 1000)).toFixed(1)} unit={mph ? 'mi' : 'km'} size={20} />
                <BigNum label={tr('Media')} value={String(Math.round(trip.avgSpeed * k))} unit={su} size={20} color={colors.orange} />
              </View>
              <Spark values={tripData.sp.map((v) => v * k)} unit={su} />
              <View style={[st.row, { gap: 14, marginTop: 8 }]}>
                <Text style={st.small}>
                  {tr('▲ acc')}{' '}<Text style={st.b}>{tripData.g.maxAccel.toFixed(2)} g</Text>
                </Text>
                <Text style={[st.small, { color: colors.red }]}>
                  {tr('▼ frână')}{' '}<Text style={st.b}>{tripData.g.maxBrake.toFixed(2)} g</Text>
                </Text>
                <Text style={st.small}>
                  ◀▶ <Text style={st.b}>{Math.max(tripData.g.maxLeft, tripData.g.maxRight).toFixed(2)} g</Text>
                </Text>
                <Text style={st.small}>
                  max <Text style={st.b}>{Math.round(trip.maxSpeed * k)} {su}</Text>
                </Text>
              </View>
            </>
          ) : (
            <Text style={st.muted}>
              {tr('Călătoria pornește singură cu înregistrarea în modurile de condus. Aici vezi durata, distanța, media, graficul vitezei și forța g, live.')}
            </Text>
          )}
          <View style={st.btns}>
            <OutBtn icon="videocam-outline" text={tr('Cameră')} onPress={() => onNav('camera')} />
            <OutBtn icon="information-circle-outline" text={tr('Călătorii')} onPress={() => onNav('trips')} />
          </View>
        </Card>

        {trip && tripData && tripData.tl.length > 1 && (
          <>
            <GForceSection j={{ start: trip.start, tele: tripData.tl } as unknown as Journal} />
            <AttitudeSection tele={tripData.tl} start={trip.start} end={tripData.now} />
          </>
        )}

        <Text style={st.h}>
          {tr('Statistici')}{' '}<Text style={st.hSmall}>{tr('ultimele 7 zile')}</Text>
        </Text>
        <View style={st.row}>
          <BigNum label={tr('Distanță')} value={String(Math.round(mph ? week.dist / 1609.34 : week.dist / 1000))} unit={mph ? 'mi' : 'km'} />
          <BigNum label={tr('Drumuri')} value={String(week.n)} />
          <BigNum label={tr('Scor mediu')} value={week.score != null ? String(week.score) : '—'} color={week.score != null ? scoreColor(week.score) : colors.text} />
        </View>
        <View style={st.week}>
          {week.days.map((d, i) => (
            <View key={i} style={st.weekCol}>
              <View style={st.weekBarBox}>
                <View
                  style={[
                    st.weekBar,
                    { height: `${week.maxDay ? Math.max(d.m ? 4 : 0, (100 * d.m) / week.maxDay) : 0}%`, backgroundColor: i === 6 ? colors.green : '#4b5059' },
                  ]}
                />
              </View>
              <Text style={st.weekLbl}>{d.label}</Text>
            </View>
          ))}
        </View>
        <View style={[st.row, { marginTop: 8, gap: 14 }]}>
          <Text style={st.muted}>
            {tr('Record viteză')}{' '}<Text style={st.b}>{Math.round(week.vmax * k)} {su}</Text>
          </Text>
          <Text style={st.muted}>
            {tr('În mișcare')}{' '}<Text style={st.b}>{formatDuration(week.ms)}</Text>
          </Text>
        </View>
      </ScrollView>

      <BottomNav at="drive" onNav={onNav} bottom={insets.bottom} />
    </View>
  )
}

function durParts(ms: number): { value: string; unit: string } {
  const m = Math.floor(ms / 60000)
  return m < 60 ? { value: String(m), unit: 'min' } : { value: String(Math.floor(m / 60)), unit: `h ${m % 60} min` }
}

function weekStats() {
  const now = new Date()
  const days: { label: string; m: number; from: number }[] = []
  const names = lang() === 'ro' ? ['D', 'L', 'Ma', 'Mi', 'J', 'V', 'S'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'] // i18n-ignore
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    days.push({ label: names[d.getDay()], m: 0, from: d.getTime() })
  }
  const from = days[0].from
  const items = allTrips().filter((x) => x.start >= from)
  let scoreSum = 0
  let scoreN = 0
  for (const it of items) {
    const di = days.findIndex((d, i) => it.start >= d.from && (i === 6 || it.start < days[i + 1].from))
    if (di >= 0) days[di].m += it.distance
    if (it.score != null) {
      scoreSum += it.score
      scoreN++
    }
  }
  return {
    n: items.length,
    dist: items.reduce((a, x) => a + x.distance, 0),
    ms: items.reduce((a, x) => a + (x.movingMs || x.end - x.start), 0),
    vmax: Math.max(0, ...items.map((x) => x.maxSpeed ?? 0)),
    score: scoreN ? Math.round(scoreSum / scoreN) : null,
    days,
    maxDay: Math.max(0, ...days.map((d) => d.m)),
  }
}

/** Grafic linie din bare subțiri, cu max / 0 punctate, ca în prototip. */
function Spark({ values, unit }: { values: number[]; unit: string }) {
  const max = Math.max(1, ...values)
  return (
    <View style={{ marginTop: 12 }}>
      <View style={st.sparkLine} />
      <View style={st.spark}>
        {values.map((v, i) => (
          <View key={i} style={{ flex: 1, height: `${(100 * v) / max}%`, backgroundColor: i === values.length - 1 ? '#fff' : '#cfd3d8', opacity: i === values.length - 1 ? 1 : 0.7, borderRadius: 1 }} />
        ))}
      </View>
      <View style={[st.sparkLine, { top: undefined, bottom: 0 }]} />
      <Text style={st.sparkMax}>
        max {Math.round(max)} {unit}
      </Text>
    </View>
  )
}

function OutBtn({ icon, text, onPress }: { icon: Icon; text: string; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [st.outBtn, pressed && { opacity: 0.6 }]} onPress={onPress}>
      <Ionicons name={icon} size={16} color={colors.text} />
      <Text style={st.outBtnText}>{text}</Text>
    </Pressable>
  )
}

/** Bara de jos a temei Drive: Condus, Călătorii, Clipuri, Setări (+ camera). */
export function BottomNav({ at, onNav, bottom }: { at: NavTarget; onNav: (t: NavTarget) => void; bottom: number }) {
  useLang()
  const s = useSettings()
  const obdOn = s.obd.enabled
  const items: [NavTarget, Icon, string][] = [
    ['camera', 'videocam-outline', tr('Cameră')],
    ['drive', 'speedometer-outline', tr('Condus')],
    ...(obdOn || at === 'obd' ? ([['obd', 'pulse-outline', 'OBD']] as [NavTarget, Icon, string][]) : []),
    ...(s.offroad.enabled ? ([['offroad', 'compass-outline', tr('Offroad')]] as [NavTarget, Icon, string][]) : []),
    ['trips', 'map-outline', tr('Călătorii')],
    ['clips', 'film-outline', tr('Clipuri')],
    ['settings', 'settings-outline', tr('Setări')],
  ]
  return (
    <View style={[st.nav, { paddingBottom: bottom + 10 }]}>
      {items.map(([t, icon, label]) => (
        <Pressable key={t} style={st.navItem} onPressIn={() => t !== at && onNav(t)} hitSlop={6}>
          <Ionicons name={icon} size={20} color={t === at ? colors.text : colors.muted} />
          <Text style={[st.navText, t === at && { color: colors.text }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.header, paddingHorizontal: 16, paddingBottom: 14 },
  headSide: { width: 40, alignItems: 'center' },
  brand: { color: colors.text, fontSize: 19, fontWeight: '700' },
  cards: { flexDirection: 'row', gap: 10 },
  outline: { flex: 1, borderWidth: 1, borderColor: '#474b52', borderRadius: 6, padding: 11 },
  outTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  outSub: { fontSize: 11, marginTop: 4 },
  h: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 22, marginBottom: 10 },
  hSmall: { color: colors.muted, fontSize: 11, fontWeight: '500' },
  hRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  small: { color: colors.text, fontSize: 12 },
  b: { fontWeight: '700' },
  spark: { flexDirection: 'row', alignItems: 'flex-end', height: 64, gap: 1, marginRight: 44 },
  sparkLine: { position: 'absolute', left: 0, right: 44, top: 0, borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#555a62' },
  sparkMax: { position: 'absolute', right: 0, top: -4, color: colors.muted, fontSize: 9 },
  btns: { flexDirection: 'row', gap: 10, marginTop: 14 },
  outBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#5a5f66', borderRadius: 4, paddingVertical: 9 },
  outBtnText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  week: { flexDirection: 'row', gap: 10, height: 96, marginTop: 14 },
  weekCol: { flex: 1, alignItems: 'center' },
  weekBarBox: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  weekBar: { width: '100%', borderRadius: 3 },
  weekLbl: { color: colors.muted, fontSize: 10, marginTop: 4 },
  nav: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.header, paddingTop: 10 },
  navItem: { alignItems: 'center', minWidth: 56 },
  navText: { color: colors.muted, fontSize: 11, marginTop: 3 },
})
