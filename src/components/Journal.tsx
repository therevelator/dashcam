import { File, Paths } from 'expo-file-system'
import * as Print from 'expo-print'
import { zipFiles } from '../../modules/dashcam-storage/src'
import { shareFile } from '../lib/share'
import { type ReactNode, type ComponentProps, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { notify } from '../lib/events'
import {
  deleteJournal,
  type Journal,
  journalDuration,
  type JournalEvent,
  type JournalIndexItem,
  type JournalKind,
  journalPlates,
  fillPlaces,
  listJournals,
  listJournalsFull,
  readJournal,
} from '../lib/journal'
import { NOT_MEASURED, SCORE_RULES, scoreColor, scoreJournal, scoreWord, summaryJournal, type DriverScore } from '../lib/score'
import { getSettings, useSettings } from '../lib/settings'
import { harshCounts } from '../lib/harshEvents'
import { isVideoName, withoutSound } from '../lib/export'
import { toPath, toUri } from '../lib/storage-paths'
import { type ClipTrack, trackPathFor } from '../lib/track'
import { formatDuration, listTrips, tripAvg, tripPausesText, tripScore, type TripSummary } from '../lib/trip'
import { journalCsv, journalHtml, routeTiles } from '../lib/tripReport'
import { climbText, journalSummary, moments, terrainImage, terrainStats } from '../lib/offroadReport'
import { cleanRoute, findJams, type Jam } from '../lib/routeStats'
import { JAM_COLOR, jamKmhLabel, jamText, mapLegendItems, MARK, POTHOLE_COLOR, routeProfile } from '../lib/tripView'
import { potholeLevel, POTHOLE_LABELS, potholesBetween } from '../lib/potholes'
import { AccelChart } from './AccelChart'
import { AttitudeSection } from './AttitudeSection'
import { TripObdSection } from './obd/TripObd'
import { DayReportBar } from './DayReport'
import { GForceSection } from './GForce'
import { TripFigures, TripTerrain } from './offroad/TripSummary'
import { type MapMarker, type MapSegment, RouteMap } from './RouteMap'
import { BigNum, colors } from './ui'
import { locale, t as tr, useLang } from '../i18n'
import { ALL_ORIENTATIONS } from '../lib/orientations'
import { Ionicons, Text } from './scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'
import { APP_NAME } from '../lib/variant'

type IconName = ComponentProps<typeof Ionicons>['name']

/** Ora cu secunde, la fiecare eveniment. */
export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateLong = (ms: number) =>
  new Date(ms).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const dateShort = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })
export const gmaps = (lat: number, lon: number) => `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}`

const KIND_ICON: Record<JournalKind, IconName> = {
  start: 'play-circle-outline',
  stop: 'stop-circle-outline',
  save: 'bookmark-outline',
  impact: 'warning-outline',
  brake: 'hand-left-outline',
  accel: 'rocket-outline',
  turn: 'return-up-forward-outline',
  pothole: 'trail-sign-outline',
  accident: 'medkit-outline',
  overLimit: 'speedometer-outline',
  sign: 'alert-circle-outline',
  thermal: 'thermometer-outline',
  power: 'flash-outline',
  mode: 'swap-horizontal-outline',
  halt: 'pause-circle-outline',
  clip: 'film-outline',
  info: 'information-circle-outline',
  telegram: 'paper-plane-outline',
  engine: 'car-outline',
  obd: 'hardware-chip-outline',
}
const EVENTS_PAGE = 150
function durBig(ms: number): { value: string; unit: string } {
  const m = Math.round(ms / 60000)
  return m < 60 ? { value: String(m), unit: 'min' } : { value: String(Math.floor(m / 60)), unit: `h ${m % 60} min` }
}
const SEV_COLOR = [colors.muted, '#f9a825', colors.accent]

// ---- lista de călătorii (tab „Călătorii”) ----

/** O călătorie din listă: cu jurnal complet sau doar rezumatul din trips.json (jurnal oprit / drum vechi). */
export type TripItem = JournalIndexItem & { summaryOnly?: TripSummary }

/** Drumurile normale. Cele din Offroad au istoricul lor (offroad/History). */
export function allTrips(): TripItem[] {
  const js: TripItem[] = listJournalsFull().filter((x) => !x.offroad)
  // rezumatele fără jurnal: journalStart pornește cu câteva ms înaintea rezumatului
  for (const t of listTrips()) {
    if (t.offroad || js.some((j) => Math.abs(j.start - t.start) < 10_000)) continue
    js.push({
      id: `trip-${t.start}`,
      start: t.start,
      end: t.end,
      distance: t.distance,
      events: t.impacts + t.brakes + (t.accels ?? 0) + (t.turns ?? 0),
      score: tripScore(t) ?? undefined,
      movingMs: t.movingMs,
      avgSpeed: t.avgSpeed,
      maxSpeed: t.maxSpeed,
      impacts: t.impacts,
      brakes: t.brakes,
      summaryOnly: t,
    })
  }
  return js.sort((a, b) => b.start - a.start)
}

export function JournalList({ onPlay, openStart }: { onPlay: (uri: string) => void; openStart?: number }) {
  useLang()
  const insets = useSafeAreaInsets()
  const [rev, setRev] = useState(0)
  const items = useMemo(() => allTrips(), [rev])
  const [open, setOpen] = useState<{ id: string; focus?: number } | null>(() => {
    // venit din rezumatul de la final de drum: deschidem direct călătoria
    if (openStart == null) return null
    const it = allTrips().find((x) => Math.abs(x.start - openStart) < 10_000)
    return it ? { id: it.id } : null
  })
  const settings = useSettings()
  const mph = settings.speedUnit === 'mph'
  const openItem = open ? items.find((x) => x.id === open.id) : undefined
  const dayStarts = useMemo(() => items.map((x) => x.start), [items])

  const { split, contentW } = useScreenLayout()
  const listW = Math.min(440, Math.round(contentW * 0.39))
  // pe tabletă o călătorie e mereu deschisă în dreapta: cea aleasă sau ultima
  const shown = openItem ?? (split ? items[0] : undefined)
  const reload = () => {
    setOpen(null)
    setRev((r) => r + 1)
  }
  const detail = (t: TripItem, w?: number) =>
    t.summaryOnly ? (
      <SummaryOnlyDetail key={t.id} t={t.summaryOnly} onClose={() => setOpen(null)} embedded={w != null} />
    ) : (
      <JournalDetail key={t.id} id={t.id} focus={open?.focus} onPlay={onPlay} onClose={reload} onDeleted={reload} embeddedW={w} />
    )

  const list = (
    <FlatList
      initialNumToRender={12}
      windowSize={7}
      maxToRenderPerBatch={10}
      removeClippedSubviews
      data={items}
      keyExtractor={(j) => j.id}
      contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
      ListHeaderComponent={
        items.length ? (
          <>
            <Totals items={items} mph={mph} />
            <DayReportBar starts={dayStarts} />
          </>
        ) : undefined
      }
      ListEmptyComponent={
        <Text style={styles.empty}>
          {settings.journal.enabled
            ? tr('Nicio călătorie încă. Se salvează singure cât înregistrezi la condus (drumurile sub un minut nu intră): traseul pe hartă, vitezele, scorul, evenimentele, opririle și clipurile.')
            : tr('Jurnalul e oprit din Setări → Jurnal de călătorie, deci se păstrează doar rezumatul.')}
        </Text>
      }
      renderItem={({ item }) => <JournalRow item={item} mph={mph} on={split && item.id === shown?.id} onPress={() => setOpen({ id: item.id })} />}
    />
  )

  if (split && shown)
    return (
      <View style={styles.split}>
        <View style={[styles.splitList, { width: listW }]}>{list}</View>
        <View style={{ flex: 1, minWidth: 0 }}>{detail(shown, contentW - listW)}</View>
      </View>
    )

  return (
    <>
      {list}
      <Modal visible={!!openItem} animationType="slide" onRequestClose={() => setOpen(null)} supportedOrientations={ALL_ORIENTATIONS}>
        {openItem && detail(openItem)}
      </Modal>
    </>
  )
}

/** Totaluri sus: 7 zile, 30 de zile, tot. */
function Totals({ items, mph }: { items: TripItem[]; mph: boolean }) {
  useLang()
  const sum = (days: number | null) => {
    const from = days == null ? 0 : Date.now() - days * 86_400_000
    const xs = items.filter((x) => x.start >= from)
    const m = xs.reduce((a, x) => a + x.distance, 0)
    return {
      n: xs.length,
      dist: mph ? m / 1609.34 : m / 1000,
      ms: xs.reduce((a, x) => a + (x.movingMs || x.end - x.start), 0),
      vmax: Math.max(0, ...xs.map((x) => x.maxSpeed ?? 0)),
    }
  }
  const cols: [string, ReturnType<typeof sum>][] = [
    [tr('7 zile'), sum(7)],
    [tr('30 de zile'), sum(30)],
    [tr('Total'), sum(null)],
  ]
  const u = mph ? 'mi' : 'km'
  return (
    <View style={styles.totals}>
      {cols.map(([label, t]) => (
        <View key={label} style={{ flex: 1 }}>
          <Text style={styles.muted}>{label}</Text>
          <Text style={styles.statValue}>
            {t.dist.toFixed(t.dist < 100 ? 1 : 0)} {u}
          </Text>
          <Text style={styles.muted}>
            {t.n} {t.n === 1 ? tr('drum') : tr('drumuri')} · {formatDuration(t.ms)}
          </Text>
          <Text style={styles.muted}>max {Math.round(t.vmax * (mph ? 2.23694 : 3.6))} {mph ? 'mph' : 'km/h'}</Text>
        </View>
      ))}
    </View>
  )
}

function JournalRow({ item, mph, on, onPress }: { item: TripItem; mph: boolean; /** deschisă acum în dreapta (tabletă) */ on?: boolean; onPress: () => void }) {
  useLang()
  const km = mph ? item.distance / 1609.34 : item.distance / 1000
  const spd = (v?: number) => `${Math.round((v ?? 0) * (mph ? 2.23694 : 3.6))}`
  const route = item.from || item.to ? `${item.from ?? '?'} → ${item.to ?? '?'}` : null
  return (
    <Pressable style={[styles.card, on && styles.cardOn]} onPress={onPress}>
      <View style={{ flex: 1 }}>
        <Text style={styles.cardTitle}>
          {dateLong(item.start)}
        </Text>
        {route && (
          <Text style={styles.cardRoute} numberOfLines={2}>
            {route}
          </Text>
        )}
        <Text style={styles.cardHint}>
          {clock(item.start).slice(0, 5)} – {clock(item.end).slice(0, 5)} · {formatDuration(item.end - item.start)} ·{' '}
          {km.toFixed(1)} {mph ? 'mi' : 'km'}
        </Text>
        <Text style={styles.cardHint}>
          {tr('medie')}{' '}{spd(tripAvg(item))}{' '}{tr('· max')}{' '}{spd(item.maxSpeed)} {mph ? 'mph' : 'km/h'}
          {item.impacts ? (item.impacts === 1 ? tr(' · ⚠️ 1 impact') : tr(' · ⚠️ {impacts} impacturi', { impacts: item.impacts })) : ''}
          {item.brakes ? (item.brakes === 1 ? tr(' · ✋ 1 frânare') : tr(' · ✋ {brakes} frânări', { brakes: item.brakes })) : ''}
          {item.clips ? ` · 🎬 ${item.clips}` : ''}
          {item.summaryOnly ? tr(' · doar rezumat') : ''}
        </Text>
      </View>
      {item.score != null && <ScorePill score={item.score} />}
      <Ionicons name="chevron-forward" size={20} color={colors.muted} />
    </Pressable>
  )
}

/** Călătorie fără jurnal (doar rezumatul): cifrele, fără hartă. */
function SummaryOnlyDetail({ t, onClose, embedded }: { t: TripSummary; onClose: () => void; embedded?: boolean }) {
  useLang()
  const insets = useSafeAreaInsets()
  const mph = useSettings().speedUnit === 'mph'
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const j = useMemo(() => summaryJournal(t), [t])
  const score = useMemo(() => scoreJournal(j), [j])
  return (
    <View style={[styles.fill, { paddingTop: embedded ? 0 : insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {!embedded && <Head title={tr('Călătorie')} onClose={onClose} />}
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.h1}>{dateLong(t.start)}</Text>
        <Text style={styles.sub}>
          {clock(t.start)} – {clock(t.end)}
        </Text>
        <View style={styles.grid}>
          <Stat label={tr('Distanță')} value={mph ? `${(t.distance / 1609.34).toFixed(1)} mi` : `${(t.distance / 1000).toFixed(1)} km`} />
          <Stat label={tr('Durată')} value={formatDuration(t.end - t.start)} />
          <Stat label={tr('În mișcare')} value={formatDuration(t.movingMs)} />
          <Stat label={tr('Viteză medie')} value={spd(tripAvg(t))} />
          <Stat label={tr('Viteză maximă')} value={spd(t.maxSpeed)} />
          <Stat label={tr('Impacturi / frânări')} value={`${t.impacts} / ${t.brakes}`} />
          <Stat label={tr('Accelerări / viraje')} value={`${t.accels ?? '—'} / ${t.turns ?? '—'}`} />
          <Stat label={tr('Urcare / coborâre')} value={t.climb == null ? '—' : `${Math.round(t.climb)} / ${Math.round(t.descent ?? 0)} m`} />
        </View>
        {!!t.pauses?.length && <Text style={[styles.muted, { marginTop: 12 }]}>{tripPausesText(t)}</Text>}
        <ExportBar j={j} />
        <ScoreSection score={score} />
        <Text style={[styles.muted, { marginTop: 16 }]}>
          {tr('Pentru acest drum există doar rezumatul (jurnalul era oprit sau drumul e mai vechi), deci fără traseu și cronologie.')}
        </Text>
      </ScrollView>
    </View>
  )
}

function ScorePill({ score, big }: { score: number; big?: boolean }) {
  return (
    <View style={[styles.pill, big && styles.pillBig, { backgroundColor: scoreColor(score) }]}>
      <Text style={[styles.pillText, big && styles.pillTextBig]}>{score}</Text>
    </View>
  )
}

// ---- un drum ----

export function JournalDetail({
  id,
  focus,
  onClose,
  onPlay,
  onDeleted,
  embeddedW,
}: {
  id: string
  /** momentul venit din Scor șofer: evenimentele din jurul lui sunt evidențiate și listate sus */
  focus?: number
  onClose: () => void
  onPlay?: (uri: string) => void
  onDeleted?: () => void
  /** pe tabletă stă lângă listă, cu lățimea asta; fără = tot ecranul, cu „înapoi” */
  embeddedW?: number
}) {
  useLang()
  const insets = useSafeAreaInsets()
  const { tablet, contentW } = useScreenLayout()
  const embedded = embeddedW != null
  // loc destul: harta și graficele în stânga, cifrele și cronologia în dreapta
  const two = tablet && (embeddedW ?? contentW) >= 760
  const settings = useSettings()
  const [j, setJ] = useState(() => readJournal(id))
  // plecarea / sosirea ca adrese: dacă la închidere n-a fost internet, încercăm acum
  useEffect(() => {
    if (!j || (j.places?.from && j.places?.to)) return
    let alive = true
    void fillPlaces(j).then((n) => alive && n && setJ(n))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const markers = useMemo(() => (j ? journalMarkers(j, settings.speedUnit === 'mph') : []), [j, settings.speedUnit])
  const prof = useMemo(() => (j ? routeProfile(j) : null), [j])
  const jams = useMemo(() => (j?.route && !j.offroad ? findJams(j.route) : []), [j])
  const jamSegs = useMemo(() => jamSegments(jams, j?.start ?? 0, settings.speedUnit === 'mph'), [jams, j, settings.speedUnit])
  const score = useMemo(() => (j && !j.offroad ? scoreJournal(j) : null), [j])
  const terrain = useMemo(() => (j?.offroad ? journalSummary(j) : null), [j])
  const harsh = useMemo(() => harshCounts(j?.tele, j?.route), [j])
  const plates = useMemo(() => (j ? journalPlates(j) : []), [j])
  // același obiect între randări, ca harta să nu se refacă
  const track = useMemo<ClipTrack | null>(
    () => {
      const samples = cleanRoute(j?.route ?? [])
      return j && samples.length >= 2 ? { v: 1, start: j.start, end: j.end, samples } : null
    },
    [j],
  )
  const [map, setMap] = useState(false)
  const [allEvents, setAllEvents] = useState(false)
  const mph = settings.speedUnit === 'mph'
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`

  if (!j)
    return (
      <View style={[styles.fill, { paddingTop: embedded ? 0 : insets.top + 8 }]}>
        {!embedded && <Head title={tr('Jurnal')} onClose={onClose} />}
        <Text style={styles.empty}>{tr('Jurnalul nu mai există.')}</Text>
      </View>
    )

  const s = j.summary
  const near = (e: JournalEvent) => focus != null && Math.abs(e.t - focus) <= 3000
  const focused = j.events.filter(near)
  const temps = j.temps?.filter((x) => x[1] != null) ?? []
  const tMin = temps.length ? Math.min(...temps.map((x) => x[1] as number)) : null
  const tMax = temps.length ? Math.max(...temps.map((x) => x[1] as number)) : null
  const batt = j.temps?.filter((x) => x[3] != null) ?? []

  const del = () =>
    Alert.alert(tr('Ștergi jurnalul drumului?'), tr('Clipurile nu se șterg.'), [
      { text: tr('Nu'), style: 'cancel' },
      {
        text: tr('Șterge'),
        style: 'destructive',
        onPress: () => {
          deleteJournal(j.id)
          onDeleted?.()
        },
      },
    ])

  const mapPart = terrain ? (
    <TripTerrain s={terrain} />
  ) : (
    <>
      {track && (
        <>
          <Pressable style={[styles.mapBox, tablet && { height: 380 }]} onPress={() => setMap(true)}>
            <View pointerEvents="none" style={{ flex: 1 }}>
              <RouteMap track={track} markers={markers} segments={jamSegs} embedded />
            </View>
            <View style={styles.mapHint}>
              <Text style={styles.chipText}>{tr('Atinge pentru harta completă')}</Text>
            </View>
          </Pressable>
          <MapLegend />
        </>
      )}
    </>
  )
  const focusPart = (
    <>
      {focused.length > 0 && (
        <>
          <Text style={styles.section}>{tr('Momentul marcat')}</Text>
          {focused.map((e, i) => (
            <EventRow key={`f${i}`} e={e} hl />
          ))}
        </>
      )}
    </>
  )
  const statsPart = (
    <>
      <View style={styles.grid}>
        {s && (
          <>
            <Stat label={tr('Distanță')} value={mph ? `${(s.distance / 1609.34).toFixed(1)} mi` : `${(s.distance / 1000).toFixed(1)} km`} />
            <Stat label={tr('Durată')} value={formatDuration(s.end - s.start)} />
            <Stat label={tr('În mișcare')} value={formatDuration(s.movingMs)} />
            <Stat label={tr('Viteză medie')} value={spd(tripAvg(s))} />
            {s.movingMs > 0 && <Stat label={tr('Medie în mișcare')} value={spd(s.movingAvgSpeed ?? s.distance / (s.movingMs / 1000))} />}
            <Stat label={tr('Viteză maximă')} value={spd(s.maxSpeed)} />
            <Stat label={tr('Impacturi / frânări')} value={`${s.impacts} / ${Math.max(s.brakes, harsh.brakes)}`} />
            <Stat
              label={tr('Accelerări / viraje')}
              value={`${s.accels == null && !harsh.source ? '—' : Math.max(s.accels ?? 0, harsh.accels)} / ${s.turns == null && !harsh.source ? '—' : Math.max(s.turns ?? 0, harsh.turns)}`}
            />
            {!j.offroad && (
              <Stat label={tr('Peste limită')} value={s.overLimitMs ? `${journalDuration(s.overLimitMs)}, max +${Math.round(s.maxOverKmh ?? 0)}` : '—'} />
            )}
            <Stat label={tr('Urcare / coborâre')} value={s.climb == null ? '—' : `${Math.round(s.climb)} / ${Math.round(s.descent ?? 0)} m`} />
            {!!s.pauses?.length && (
              <Stat label={tr('Pauze')} value={`${s.pauses.length}× · ${formatDuration(s.pauses.reduce((a, p) => a + p.end - p.start, 0))}`} />
            )}
          </>
        )}
        <Stat label={tr('Forță g maximă')} value={j.gMax ? `${j.gMax.toFixed(2)} g` : '—'} />
        <Stat label={tr('Opriri')} value={`${j.halts.length}`} />
        {jams.length > 0 && (
          <Stat label={tr('În aglomerat')} value={`${formatDuration(jams.reduce((a, x) => a + x.to - x.from, 0))} · ${jams.length}×`} />
        )}
        {!j.offroad && <Stat label={tr('Semne văzute')} value={`${j.signs.length}`} />}
        {tMax != null && <Stat label={tr('Temperatură')} value={`${tMin!.toFixed(0)}–${tMax.toFixed(0)} °C`} />}
        {batt.length > 0 && <Stat label={tr('Baterie')} value={`${batt[0][3]}% → ${batt[batt.length - 1][3]}%`} />}
        {j.longestStintMs > 0 && <Stat label={tr('Cel mai lung fără pauză')} value={formatDuration(j.longestStintMs)} />}
        {j.nightMs > 0 && <Stat label={tr('Condus noaptea')} value={formatDuration(j.nightMs)} />}
      </View>
      {terrain && <TripFigures s={terrain} />}
    </>
  )
  const speedPart = (
    <>
      {prof?.maxAt && (
        <View style={[styles.evRow, { marginTop: 10 }]}>
          <Ionicons name="speedometer-outline" size={16} color={colors.accent} style={{ marginTop: 2 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.evText}>
              {tr('Viteza maximă')}{' '}{spd(prof.maxAt.v)} {tr('la')} <Text style={styles.time}>{clock(prof.maxAt.t)}</Text>
            </Text>
            <MapsLink lat={prof.maxAt.lat} lon={prof.maxAt.lon} />
          </View>
        </View>
      )}

      {prof && prof.speed.length > 1 && (
        <>
          <Text style={styles.section}>{tr('Viteza pe parcurs')}</Text>
          <Profile values={prof.speed.map((v) => v * (mph ? 2.23694 : 3.6))} color={speedColor} unit={mph ? 'mph' : 'km/h'} />
          <View style={styles.chartAxis}>
            <Text style={styles.muted}>{clock(j.start).slice(0, 5)}</Text>
            <Text style={styles.muted}>{clock(j.end).slice(0, 5)}</Text>
          </View>
        </>
      )}
      {!terrain?.high && prof && prof.alt.length > 1 && (
        <>
          <Text style={styles.section}>{tr('Altitudine')}</Text>
          <Profile values={prof.alt} base={Math.min(...prof.alt)} color={() => '#5c8ddb'} unit="m" />
        </>
      )}
      {prof && prof.bands.some((b) => b.ms > 0) && (
        <>
          <Text style={styles.section}>{tr('Timp pe trepte de viteză')}</Text>
          {prof.bands.map((b) => {
            const tot = prof.bands.reduce((a, x) => a + x.ms, 0) || 1
            return (
              <View key={b.label} style={styles.band}>
                <Text style={styles.bandLabel}>{tr(mph ? b.labelMph : b.label)}</Text>
                <View style={styles.bandBar}>
                  <View style={{ width: `${(100 * b.ms) / tot}%`, height: '100%', backgroundColor: b.color }} />
                </View>
                <Text style={styles.bandVal}>{formatDuration(b.ms)}</Text>
              </View>
            )
          })}
        </>
      )}
    </>
  )
  const jamsPart = (
    <>
      {jams.length > 0 && (
        <>
          <Text style={styles.section}>{tr('Porțiuni aglomerate (')}{jams.length})</Text>
          <Text style={[styles.muted, { marginBottom: 4 }]}>
            {tr('Mers sub')}{' '}{jamKmhLabel(mph)}{' '}{tr('în medie, cel puțin 2 minute. Pe hartă: dungile roșii.')}
          </Text>
          {jams.map((x, i) => (
            <View key={i} style={styles.evRow}>
              <Ionicons name="car-outline" size={16} color={JAM_COLOR} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.evText}>
                  <Text style={styles.time}>
                    {clock(j.start + x.from)} – {clock(j.start + x.to)}
                  </Text>
                  {'  '}
                  {jamText(x, mph)}
                </Text>
                <MapsLink lat={x.lat} lon={x.lon} />
              </View>
            </View>
          ))}
        </>
      )}
    </>
  )
  const sensorPart = (
    <>
      {j.route && j.route.length > 2 && <AccelChart route={j.route} start={j.start} />}

      {j.tele && j.tele.length > 1 && <GForceSection j={j} />}

      <AttitudeSection tele={j.tele} start={j.start} end={j.end} carFrom={j.offroad?.tiltFrom} />

      <TripObdSection log={j.obd} span={j.end - j.start} />
    </>
  )
  const listPart = (
    <>
      {track && (
        <Pressable style={[styles.btn, { alignSelf: 'flex-start', marginTop: 16 }]} onPress={() => setMap(true)}>
          <Text style={styles.btnText}>{tr('Traseul pe hartă')}</Text>
        </Pressable>
      )}

      <Text style={styles.section}>{tr('Cronologie (')}{j.events.length})</Text>
      {/* drumurile lungi au mii de evenimente (semne, opriri): primele 150, restul la cerere */}
      {(allEvents ? j.events : j.events.slice(0, EVENTS_PAGE)).map((e, i) => (
        <EventRow key={i} e={e} hl={near(e)} clip={onPlay ? clipFor(j, e) : null} onPlay={onPlay} />
      ))}
      {!allEvents && j.events.length > EVENTS_PAGE && (
        <Pressable style={[styles.btn, { alignSelf: 'flex-start', marginTop: 6 }]} onPress={() => setAllEvents(true)}>
          <Text style={styles.btnText}>{tr('Arată toate cele')}{' '}{j.events.length}</Text>
        </Pressable>
      )}

      {j.halts.length > 0 && (
        <>
          <Text style={styles.section}>{tr('Opriri')}</Text>
          {j.halts.map((h, i) => (
            <View key={i} style={styles.evRow}>
              <Ionicons name="pause-circle-outline" size={16} color={colors.muted} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.evText}>
                  <Text style={styles.time}>
                    {clock(h.start)} – {clock(h.end)}
                  </Text>
                  {'  '}
                  {journalDuration(h.end - h.start)}
                </Text>
                <MapsLink lat={h.lat} lon={h.lon} />
              </View>
            </View>
          ))}
        </>
      )}

      {j.signChecks.length > 0 && (
        <>
          <Text style={styles.section}>{tr('Stop și Cedează')}</Text>
          {j.signChecks.map((c, i) => (
            <Text key={i} style={styles.row}>
              <Text style={styles.time}>{clock(c.t)}</Text>  {tr(c.sign)}{tr(': minim')}{' '}{c.minKmh} km/h{' '}
              <Text style={{ color: c.ok ? colors.ok : colors.accent }}>{c.ok ? tr('✓ respectat') : tr('✗ nerespectat')}</Text>
            </Text>
          ))}
        </>
      )}

      {settings.plates.save && settings.journal.plates && (
        <>
          <Text style={styles.section}>{tr('Numere de înmatriculare')}</Text>
          {plates.length ? (
            plates.map((p, i) => (
              <Text key={i} style={styles.row}>
                <Text style={styles.time}>{clock(p.t)}</Text>  <Text style={styles.plate}>{p.plate}</Text>
              </Text>
            ))
          ) : (
            <Text style={styles.muted}>{tr('Niciun număr găsit în clipurile drumului (se caută din detaliile clipului).')}</Text>
          )}
        </>
      )}

      {temps.length > 0 && (
        <>
          <Text style={styles.section}>{tr('Temperatură și baterie')}</Text>
          {(j.temps ?? [])
            .filter((_, i, a) => i % 5 === 0 || i === a.length - 1)
            .map((x, i) => (
              <Text key={i} style={styles.row}>
                <Text style={styles.time}>{clock(x[0])}</Text>  {x[1] != null ? `${x[1].toFixed(1)} °C` : '—'}
                {x[3] != null ? tr(' · baterie {0}%', { 0: x[3] }) : ''}
                {x[4] ? tr(' · la încărcat') : tr(' · pe baterie')}
              </Text>
            ))}
        </>
      )}

      {j.clips.length > 0 && (
        <>
          <Text style={styles.section}>{tr('Clipuri păstrate')}</Text>
          {j.clips.map((c, i) => {
            const uri = toUri(c.path)
            const exists = (() => {
              try {
                return new File(uri).exists
              } catch {
                return false
              }
            })()
            return (
              <Pressable key={i} style={styles.evRow} disabled={!exists || !onPlay} onPress={() => onPlay?.(uri)}>
                <Ionicons name="film-outline" size={16} color={exists ? colors.text : colors.muted} style={{ marginTop: 2 }} />
                <Text style={[styles.evText, !exists && { color: colors.muted }]}>
                  <Text style={styles.time}>{clock(c.t)}</Text>  {tr(c.label)} · {tr(c.reason)}
                  {exists ? '' : tr(' (șters)')}
                </Text>
              </Pressable>
            )
          })}
        </>
      )}

      <Pressable style={[styles.btn, { marginTop: 24, alignSelf: 'flex-start' }]} onPress={del}>
        <Text style={[styles.btnText, { color: colors.accent }]}>{tr('Șterge jurnalul')}</Text>
      </Pressable>
    </>
  )

  return (
    <View style={[styles.fill, { paddingTop: embedded ? 0 : insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {!embedded && <Head title={j.offroad ? tr('Rezumat Offroad') : tr('Detalii călătorie')} onClose={onClose} />}
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.h1}>{dateLong(j.start)}</Text>
        <Text style={styles.sub}>
          {clock(j.start)} – {clock(j.end)}
          {j.mode ? tr(' · mod {mode}', { mode: tr(j.mode) }) : ''}
        </Text>
        {(j.places?.from || j.places?.to) && (
          <Text style={styles.cardRoute}>
            {j.places?.from ?? '?'} → {j.places?.to ?? '?'}
          </Text>
        )}

        {s && (
          <View style={styles.bigRow}>
            <BigNum label={tr('Durată')} {...durBig(s.end - s.start)} />
            <BigNum label={tr('Distanță')} value={(mph ? s.distance / 1609.34 : s.distance / 1000).toFixed(1)} unit={mph ? 'mi' : 'km'} />
            <BigNum label={tr('Max')} value={String(Math.round(s.maxSpeed * (mph ? 2.23694 : 3.6)))} unit={mph ? 'mph' : 'km/h'} color={colors.orange} />
            {score && <BigNum label={tr('Scor')} value={String(score.total)} color={scoreColor(score.total)} />}
          </View>
        )}
        <ExportBar j={j} />
        {score && <ScoreSection score={score} />}
        {two ? (
          <View style={styles.cols}>
            <View style={styles.colHalf}>
              {mapPart}
              {speedPart}
              {sensorPart}
            </View>
            <View style={styles.colHalf}>
              {focusPart}
              {statsPart}
              {jamsPart}
              {listPart}
            </View>
          </View>
        ) : (
          <>
            {mapPart}
            {focusPart}
            {statsPart}
            {speedPart}
            {jamsPart}
            {sensorPart}
            {listPart}
          </>
        )}
      </ScrollView>
      <Modal visible={map} animationType="slide" onRequestClose={() => setMap(false)} supportedOrientations={ALL_ORIENTATIONS}>
        {map && track && <RouteMap track={track} markers={markers} segments={jamSegs} onClose={() => setMap(false)} />}
      </Modal>
    </View>
  )
}

function EventRow({
  e,
  hl,
  clip,
  onPlay,
}: {
  e: JournalEvent
  hl?: boolean
  clip?: string | null
  onPlay?: (uri: string) => void
}) {
  useLang()
  return (
    <View style={[styles.evRow, hl && styles.hl]}>
      <Ionicons name={KIND_ICON[e.kind] ?? 'ellipse-outline'} size={16} color={SEV_COLOR[e.sev ?? 0]} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={styles.evText}>
          <Text style={styles.time}>{clock(e.t)}</Text>  {tr(e.text)}
        </Text>
        {clip && (
          <Text style={styles.link} onPress={() => onPlay?.(clip)}>
            {tr('▶ Vezi clipul')}
          </Text>
        )}
        {e.lat != null && e.lon != null && (e.kind === 'halt' || e.kind === 'stop' || e.kind === 'start' || (e.sev ?? 0) > 0) && (
          <MapsLink lat={e.lat} lon={e.lon} />
        )}
      </View>
    </View>
  )
}

/** clipul păstrat pentru un impact / o frânare: cel salvat în minutul și jumătate de după */
function clipFor(j: Journal, e: JournalEvent): string | null {
  if (e.kind !== 'impact' && e.kind !== 'brake' && e.kind !== 'save') return null
  for (const c of j.clips) {
    if (c.t < e.t - 5000 || c.t > e.t + 90_000) continue
    const uri = toUri(c.path)
    try {
      if (new File(uri).exists) return uri
    } catch {}
  }
  return null
}

function journalMarkers(j: Journal, mph: boolean): MapMarker[] {
  const out: MapMarker[] = []
  for (const e of j.events) {
    const m = MARK[e.kind]
    if (!m || e.lat == null || e.lon == null) continue
    out.push({ lat: e.lat, lon: e.lon, color: m[0], label: `${clock(e.t)} · ${tr(e.text)}`, big: e.kind === 'impact' })
  }
  // gropile prin care am trecut în drumul ăsta, din harta gropilor (locul proiectat pe direcție,
  // mai exact decât poziția evenimentului din jurnal)
  for (const h of potholesBetween(j.start, j.end)) {
    const lvl = potholeLevel(h.g)
    const at = h.hits?.filter((x) => x[2] >= j.start && x[2] <= j.end).pop()
    out.push({
      lat: h.lat,
      lon: h.lon,
      color: POTHOLE_COLOR,
      label: tr('{0} · groapă {1}, {2} g{3}{4}', {
        0: clock(at?.[2] ?? h.last),
        1: tr(POTHOLE_LABELS[lvl]),
        2: (at?.[1] ?? h.g).toFixed(2),
        3: at && at[0] >= 0 ? ` · ${Math.round(mph ? at[0] / 1.609 : at[0])} ${mph ? 'mph' : 'km/h'}` : '',
        4: h.n > 1 ? tr(' · {n} treceri', { n: h.n }) : '',
      }),
      big: lvl === 2,
      diamond: true,
    })
  }
  const p = routeProfile(j)
  if (p.maxAt)
    out.push({
      lat: p.maxAt.lat,
      lon: p.maxAt.lon,
      color: '#ffffff',
      label: tr('{0} · viteza maximă {1} {2}', { 0: clock(p.maxAt.t), 1: Math.round(p.maxAt.v * (mph ? 2.23694 : 3.6)), 2: mph ? 'mph' : 'km/h' }),
      big: true,
    })
  return out
}

function jamSegments(jams: Jam[], start: number, mph: boolean): MapSegment[] {
  return jams.map((x) => ({
    from: x.from,
    to: x.to,
    color: JAM_COLOR,
    label: `${tr('Aglomerat')} ${clock(start + x.from).slice(0, 5)}–${clock(start + x.to).slice(0, 5)}<br>${jamText(x, mph)}`,
  }))
}

function MapLegend() {
  useLang()
  const items = mapLegendItems()
  return (
    <View style={styles.legend}>
      {items.map(([c, l]) => (
        <View key={l} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: c }, c === POTHOLE_COLOR && styles.legendDiamond]} />
          <Text style={styles.muted}>{l}</Text>
        </View>
      ))}
    </View>
  )
}

const speedColor = (kmh: number) => {
  const k = Math.max(0, Math.min(1, kmh / 130))
  return `rgb(${Math.round(60 + 195 * k)},${Math.round(200 - 150 * k)},70)`
}

/** Grafic simplu din bare (fără bibliotecă de grafice). */
function Profile({ values, color, unit, base = 0 }: { values: number[]; color: (v: number) => string; unit: string; base?: number }) {
  const max = Math.max(...values)
  const top = Math.max(1, max - base)
  return (
    <View>
      <Text style={[styles.muted, { marginBottom: 4 }]}>
        max {Math.round(max)} {unit}
        {base ? ` · min ${Math.round(base)} ${unit}` : ''}
      </Text>
      <View style={styles.prof}>
        {values.map((v, i) => (
          <View
            key={i}
            style={{ flex: 1, height: `${Math.max(2, (100 * (v - base)) / top)}%`, backgroundColor: color(v), borderRadius: 1 }}
          />
        ))}
      </View>
    </View>
  )
}

function MapsLink({ lat, lon }: { lat: number; lon: number }) {
  const url = gmaps(lat, lon)
  return (
    <Text style={styles.link} onPress={() => void Linking.openURL(url)}>
      {url}
    </Text>
  )
}

function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.header}>
      <Pressable hitSlop={10} onPress={onClose}>
        <Ionicons name="chevron-back" size={26} color={colors.text} />
      </Pressable>
      <Text style={styles.title}>{title}</Text>
    </View>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  const { tablet, k } = useScreenLayout()
  return (
    <View style={[styles.stat, tablet && { width: 'auto', flexGrow: 1, flexBasis: 130 * k }]}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  )
}

/** Toate formatele în care pleacă o călătorie, sus în pagină. Un drum fără traseu nu are GPX și CSV. */
function ExportBar({ j }: { j: Journal }) {
  useLang()
  const [busy, setBusy] = useState<ExportKind | null>(null)
  const route = (j.route?.length ?? 0) > 1
  const kinds: [ExportKind, string, IconName][] = [
    ['pdf', 'PDF', 'document-text-outline'],
    ['zip', tr('ZIP cu clipurile'), 'archive-outline'],
    ...(route ? ([['gpx', 'GPX', 'map-outline'], ['csv', 'CSV', 'grid-outline']] as [ExportKind, string, IconName][]) : []),
    ['json', 'JSON', 'code-slash-outline'],
    ['txt', 'Text', 'reader-outline'],
  ]
  const run = async (kind: ExportKind) => {
    if (busy) return
    setBusy(kind)
    await exportJournal(j, kind)
    setBusy(null)
  }
  return (
    <>
      <Text style={styles.section}>{tr('Trimite călătoria')}</Text>
      <View style={[styles.actions, { marginTop: 0 }]}>
        {kinds.map(([kind, label, icon]) => (
          <Pressable key={kind} style={[styles.btn, styles.exportBtn, !!busy && busy !== kind && { opacity: 0.5 }]} disabled={!!busy} onPress={() => void run(kind)}>
            {busy === kind ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name={icon} size={17} color={colors.text} />}
            <Text style={styles.btnText}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </>
  )
}

// ---- scorul pe componente ----

/** Scorul drumului cu toți parametrii lui, la vedere; regulile de calcul se deschid la cerere. */
function ScoreSection({ score }: { score: DriverScore }) {
  useLang()
  const [rules, setRules] = useState(false)
  return (
    <>
      <Text style={styles.section}>
        {tr('Scor șofer')}: {score.total}/100 · {scoreWord(score.total)}
      </Text>
      <Text style={styles.muted}>{tr('Media ponderată a componentelor măsurate pe acest drum. Ce nu s-a putut măsura nu intră în calcul.')}</Text>
      <ScoreBreakdown score={score} rules={rules} />
      <Text style={[styles.link, { marginTop: 8 }]} onPress={() => setRules((x) => !x)}>
        {rules ? tr('Ascunde regulile') : tr('Cum se calculează')}
      </Text>
    </>
  )
}

function ScoreBreakdown({ score, rules, onMoment }: { score: DriverScore; rules?: boolean; onMoment?: (t: number) => void }) {
  useLang()
  return (
    <View style={{ marginTop: 12 }}>
      {score.components.map((c) => (
        <View key={c.key} style={styles.comp}>
          <View style={styles.compHead}>
            <Text style={styles.compLabel}>
              {c.label} <Text style={styles.muted}>{tr('· pondere')}{' '}{c.weight}%</Text>
            </Text>
            <Text style={[styles.compScore, { color: c.score == null ? colors.muted : scoreColor(c.score) }]}>
              {c.score == null ? tr('nemăsurat') : c.score}
            </Text>
          </View>
          {c.score != null && (
            <View style={styles.barBg}>
              <View style={[styles.barFg, { width: `${c.score}%`, backgroundColor: scoreColor(c.score) }]} />
            </View>
          )}
          {c.why.map((w, i) => (
            <Text key={i} style={styles.why}>
              • {w}
            </Text>
          ))}
          {rules && <Text style={[styles.muted, { marginTop: 2 }]}>{c.rule}</Text>}
          {c.moments.length > 0 && (
            <View style={styles.chips}>
              {c.moments.slice(0, 12).map((t) => (
                <Pressable key={t} style={styles.chip} disabled={!onMoment} onPress={() => onMoment?.(t)}>
                  <Text style={styles.chipText}>{clock(t)}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ))}
    </View>
  )
}

/** Pe tabletă, două coloane alăturate; pe telefon, una sub alta. */
function Cols({ a, b }: { a: ReactNode; b: ReactNode }) {
  const { split } = useScreenLayout()
  if (!split)
    return (
      <>
        {a}
        {b}
      </>
    )
  return (
    <View style={styles.cols}>
      <View style={styles.colHalf}>{a}</View>
      <View style={styles.colHalf}>{b}</View>
    </View>
  )
}

// ---- tab „Scor șofer” ----

interface Scored {
  item: JournalIndexItem
  score: DriverScore
}

export function DriverScoreView({ onPlay }: { onPlay: (uri: string) => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const [rev, setRev] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [journal, setJournal] = useState<{ id: string; focus?: number } | null>(null)
  const [rules, setRules] = useState(false)
  // citim jurnalele din ultimele 90 de zile (scorul pe componente nu e în index)
  const scored = useMemo<Scored[]>(() => {
    const limit = Date.now() - 90 * 86_400_000
    return listJournals()
      .filter((j) => j.start >= limit && !j.offroad)
      .map((item) => {
        const j = readJournal(item.id)
        return j ? { item, score: scoreJournal(j) } : null
      })
      .filter((x): x is Scored => !!x)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev])

  // media pe perioadă, ponderată cu distanța (un drum lung contează mai mult decât unul de 2 km)
  const avg = (days: number) => {
    const from = Date.now() - days * 86_400_000
    const xs = scored.filter((s) => s.item.start >= from)
    const w = xs.reduce((a, s) => a + Math.max(1, s.item.distance), 0)
    return xs.length ? Math.round(xs.reduce((a, s) => a + s.score.total * Math.max(1, s.item.distance), 0) / w) : null
  }
  const week = avg(7)
  const month = avg(30)
  const prevWeek = (() => {
    const xs = scored.filter((s) => s.item.start < Date.now() - 7 * 86_400_000 && s.item.start >= Date.now() - 14 * 86_400_000)
    return xs.length ? Math.round(xs.reduce((a, s) => a + s.score.total, 0) / xs.length) : null
  })()
  const comps = SCORE_RULES.map((r) => {
    const xs = scored
      .filter((s) => s.item.start >= Date.now() - 30 * 86_400_000)
      .map((s) => s.score.components.find((c) => c.key === r.key)?.score)
      .filter((x): x is number => x != null)
    return { ...r, avg: xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null }
  })
  const last = [...scored].slice(0, 20).reverse()
  const openScored = scored.find((s) => s.item.id === open)

  return (
    <>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }}>
        {!scored.length ? (
          <Text style={styles.empty}>
            {tr('Scorul se calculează din Jurnalul de călătorie. După primul drum (cu înregistrarea pornită la condus) apare aici.')}
          </Text>
        ) : (
          <>
            <View style={styles.scoreTop}>
              <ScorePill score={week ?? month ?? scored[0].score.total} big />
              <View style={{ flex: 1 }}>
                <Text style={styles.h1}>{scoreWord(week ?? month ?? scored[0].score.total)}</Text>
                <Text style={styles.sub}>
                  {tr('Ultimele 7 zile:')}{' '}{week ?? '—'}{' '}{tr('· 30 de zile:')}{' '}{month ?? '—'}
                  {week != null && prevWeek != null
                    ? tr(' · față de săptămâna trecută {0}{1}', { 0: week - prevWeek >= 0 ? '+' : '', 1: week - prevWeek })
                    : ''}
                </Text>
              </View>
            </View>

            <Cols
              a={
                <>
                  <Text style={styles.section}>{tr('Tendință (ultimele')}{' '}{last.length}{' '}{tr('drumuri)')}</Text>
                  <View style={styles.chart}>
                    {last.map((s) => (
                      <Pressable key={s.item.id} style={styles.chartCol} onPress={() => setOpen(s.item.id)}>
                        <View style={[styles.chartBar, { height: `${Math.max(4, s.score.total)}%`, backgroundColor: scoreColor(s.score.total) }]} />
                      </Pressable>
                    ))}
                  </View>
                  <View style={styles.chartAxis}>
                    <Text style={styles.muted}>{last.length ? dateShort(last[0].item.start) : ''}</Text>
                    <Text style={styles.muted}>{last.length ? dateShort(last[last.length - 1].item.start) : ''}</Text>
                  </View>

                  <Text style={styles.section}>{tr('Pe componente (30 de zile)')}</Text>
                  {comps.map((c) => (
                    <View key={c.key} style={styles.comp}>
                      <View style={styles.compHead}>
                        <Text style={styles.compLabel}>
                          {tr(c.label)} <Text style={styles.muted}>· {c.weight}%</Text>
                        </Text>
                        <Text style={[styles.compScore, { color: c.avg == null ? colors.muted : scoreColor(c.avg) }]}>
                          {c.avg ?? tr('nemăsurat')}
                        </Text>
                      </View>
                      {c.avg != null && (
                        <View style={styles.barBg}>
                          <View style={[styles.barFg, { width: `${c.avg}%`, backgroundColor: scoreColor(c.avg) }]} />
                        </View>
                      )}
                    </View>
                  ))}

                </>
              }
              b={
                <>
                  <Text style={styles.section}>{tr('Drumuri')}</Text>
                  {scored.map((s) => {
                    const worst = s.score.components
                      .filter((c) => c.score != null && (c.score as number) < 100)
                      .sort((a, b) => (a.score as number) - (b.score as number))[0]
                    return (
                      <Pressable key={s.item.id} style={styles.card} onPress={() => setOpen(s.item.id)}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cardTitle}>
                            {dateShort(s.item.start)} · {clock(s.item.start)} · {(s.item.distance / 1000).toFixed(1)} km
                          </Text>
                          <Text style={styles.cardHint}>{worst ? tr('A scăzut la: {0} ({score})', { 0: worst.label.toLowerCase(), score: worst.score }) : tr('Fără scăderi')}</Text>
                        </View>
                        <ScorePill score={s.score.total} />
                      </Pressable>
                    )
                  })}
                </>
              }
            />
          </>
        )}

        <Pressable onPress={() => setRules((x) => !x)}>
          <Text style={styles.section}>{tr('Cum se calculează')}{' '}{rules ? '▲' : '▼'}</Text>
        </Pressable>
        {rules && (
          <>
            <Text style={styles.why}>
              {tr('Fiecare componentă pornește de la 100 și scade după regula ei. Scorul drumului e media ponderată a componentelor măsurate; o componentă nemăsurată (de ex. fără o limită de viteză recunoscută) nu intră în medie. Media pe perioadă e ponderată cu distanța. Pragurile vin din aceleași detecții ca rezumatul de călătorie (GPS 1/s, accelerometru).')}
            </Text>
            {SCORE_RULES.map((r) => (
              <Text key={r.key} style={styles.why}>
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {tr(r.label)} ({r.weight}%):
                </Text>{' '}
                {tr(r.rule)}
              </Text>
            ))}
            <Text style={[styles.why, { marginTop: 8 }]}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{tr('Ce nu se poate măsura cu telefonul:')}</Text>{' '}
              {NOT_MEASURED.map((x) => tr(x)).join('; ')}
              .
            </Text>
          </>
        )}
      </ScrollView>

      <Modal visible={!!openScored} animationType="slide" onRequestClose={() => setOpen(null)} supportedOrientations={ALL_ORIENTATIONS}>
        {openScored && (
          <TripScore
            s={openScored}
            onClose={() => setOpen(null)}
            onJournal={(focus) => setJournal({ id: openScored.item.id, focus })}
          />
        )}
        <Modal visible={!!journal} animationType="slide" onRequestClose={() => setJournal(null)} supportedOrientations={ALL_ORIENTATIONS}>
          {journal && (
            <JournalDetail
              id={journal.id}
              focus={journal.focus}
              onPlay={onPlay}
              onClose={() => setJournal(null)}
              onDeleted={() => {
                setJournal(null)
                setOpen(null)
                setRev((r) => r + 1)
              }}
            />
          )}
        </Modal>
      </Modal>
    </>
  )
}

function TripScore({ s, onClose, onJournal }: { s: Scored; onClose: () => void; onJournal: (focus?: number) => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const { tablet } = useScreenLayout()
  return (
    <View style={[styles.fill, { paddingTop: insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Head title={tr('Scor șofer')} onClose={onClose} />
      <ScrollView contentContainerStyle={{ ...(tablet && { width: '100%', maxWidth: 860, alignSelf: 'center' }), padding: 16, paddingBottom: insets.bottom + 30 }}>
        <View style={styles.scoreTop}>
          <ScorePill score={s.score.total} big />
          <View style={{ flex: 1 }}>
            <Text style={styles.h1}>{scoreWord(s.score.total)}</Text>
            <Text style={styles.sub}>
              {dateLong(s.item.start)}, {clock(s.item.start)} – {clock(s.item.end)}
            </Text>
          </View>
        </View>
        <Pressable style={[styles.btn, { alignSelf: 'flex-start', marginTop: 12 }]} onPress={() => onJournal()}>
          <Text style={styles.btnText}>{tr('Deschide jurnalul drumului')}</Text>
        </Pressable>
        <Text style={[styles.muted, { marginTop: 12 }]}>{tr('Apasă pe o oră ca să vezi momentul în jurnal.')}</Text>
        <ScoreBreakdown score={s.score} onMoment={(t) => onJournal(t)} />
      </ScrollView>
    </View>
  )
}

// ---- export: text / GPX / JSON ----

export function journalText(j: Journal, mph: boolean): string {
  const s = j.summary
  const hc = harshCounts(j.tele, j.route)
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const out: string[] = []
  out.push(tr('JURNAL DE CĂLĂTORIE · {0}', { 0: dateLong(j.start) }))
  out.push(`${clock(j.start)} – ${clock(j.end)}${j.mode ? tr(' · mod {mode}', { mode: tr(j.mode) }) : ''}`)
  out.push('')
  if (s) {
    out.push(tr('Distanță: {0}', { 0: mph ? `${(s.distance / 1609.34).toFixed(1)} mi` : `${(s.distance / 1000).toFixed(1)} km` }))
    out.push(tr('Durată: {0} (în mișcare {1})', { 0: formatDuration(s.end - s.start), 1: formatDuration(s.movingMs) }))
    out.push(tr('Viteză medie: {0} (în mișcare {1}) · maximă: {2}', { 0: spd(tripAvg(s)), 1: spd(s.movingAvgSpeed ?? (s.movingMs > 0 ? s.distance / (s.movingMs / 1000) : 0)), 2: spd(s.maxSpeed) }))
    out.push(tr('Impacturi: {impacts} · Frânări bruște: {brakes} · Accelerări bruște: {0} · Viraje strânse: {1}', {
      impacts: s.impacts,
      brakes: Math.max(s.brakes, hc.brakes),
      0: s.accels == null && !hc.source ? '—' : Math.max(s.accels ?? 0, hc.accels),
      1: s.turns == null && !hc.source ? '—' : Math.max(s.turns ?? 0, hc.turns),
    }))
    if (s.overLimitMs) out.push(tr('Peste limită: {0}, maxim +{1} km/h', { 0: journalDuration(s.overLimitMs), 1: Math.round(s.maxOverKmh ?? 0) }))
    if (s.climb != null) out.push(tr('Urcare: {0} m · Coborâre: {1} m', { 0: Math.round(s.climb ?? 0), 1: Math.round(s.descent ?? 0) }))
    if (s.pauses?.length) out.push(tripPausesText(s))
  }
  const terrain = j.offroad ? journalSummary(j) : null
  if (terrain) {
    for (const [label, value] of terrainStats(terrain)) out.push(`${label}: ${value}`)
    for (const m of moments(terrain)) out.push(`${clock(m.at.t)}  ${m.label}: ${m.value}  ${gmaps(m.at.lat, m.at.lon)}`)
    for (const c of terrain.climbs) out.push(`${clock(c.t)}  ${climbText(c)}  ${gmaps(c.lat, c.lon)}`)
  }
  if (!j.offroad) {
    const sc = scoreJournal(j)
    out.push(tr('Scor șofer: {total}/100 ({0})', { total: sc.total, 0: scoreWord(sc.total) }))
    for (const c of sc.components) out.push(`  ${c.label}: ${c.score ?? tr('nemăsurat')}${c.why.length ? ` — ${c.why.join('; ')}` : ''}`)
  }
  if (j.gMax) out.push(tr('Forță g maximă: {0} g', { 0: j.gMax.toFixed(2) }))
  if (j.events.length) out.push('', tr('CRONOLOGIE'))
  for (const e of j.events)
    out.push(`${clock(e.t)}  ${tr(e.text)}${e.lat != null && e.lon != null ? `  ${gmaps(e.lat, e.lon)}` : ''}`)
  if (j.halts.length) {
    out.push('')
    out.push(tr('OPRIRI'))
    for (const h of j.halts)
      out.push(`${clock(h.start)} – ${clock(h.end)}  ${journalDuration(h.end - h.start)}  ${gmaps(h.lat, h.lon)}`)
  }
  const jams = j.route && !j.offroad ? findJams(j.route) : []
  if (jams.length) {
    out.push('')
    out.push(tr('PORȚIUNI AGLOMERATE'))
    for (const x of jams)
      out.push(`${clock(j.start + x.from)} – ${clock(j.start + x.to)}  ${jamText(x, mph)}  ${gmaps(x.lat, x.lon)}`)
  }
  if (j.signs.length) {
    out.push('')
    out.push(tr('SEMNE'))
    for (const [t, l] of j.signs) out.push(`${clock(t)}  ${tr(l)}`)
  }
  const plates = journalPlates(j)
  if (plates.length) {
    out.push('')
    out.push(tr('NUMERE DE ÎNMATRICULARE'))
    for (const p of plates) out.push(`${clock(p.t)}  ${p.plate}`)
  }
  if (j.temps?.length) {
    out.push('')
    out.push(tr('TEMPERATURĂ ȘI BATERIE'))
    for (const x of j.temps)
      out.push(`${clock(x[0])}  ${x[1] != null ? `${x[1].toFixed(1)} °C` : '—'}${x[3] != null ? ` · ${x[3]}%` : ''}${x[4] ? tr(' · la încărcat') : ''}`)
  }
  if (j.clips.length) {
    out.push('')
    out.push(tr('CLIPURI'))
    for (const c of j.clips) out.push(`${clock(c.t)}  ${tr(c.label)} · ${tr(c.reason)} · ${c.path.split('/').pop()}`)
  }
  return out.join('\n')
}

function journalGpx(j: Journal): string {
  const pts = (j.route ?? [])
    .map(
      (p) =>
        `<trkpt lat="${p[1]}" lon="${p[2]}">${p[4] !== -9999 ? `<ele>${p[4]}</ele>` : ''}<time>${new Date(j.start + p[0]).toISOString()}</time>${p[3] >= 0 ? `<extensions><speed>${p[3]}</speed></extensions>` : ''}</trkpt>`,
    )
    .join('\n')
  const wpts = j.events
    .filter((e) => e.lat != null && e.lon != null && e.kind !== 'sign')
    .map((e) => `<wpt lat="${e.lat}" lon="${e.lon}"><time>${new Date(e.t).toISOString()}</time><name>${esc(e.text)}</name></wpt>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="${APP_NAME}" xmlns="http://www.topografix.com/GPX/1/1">
${wpts}
<trk><name>Drum ${new Date(j.start).toLocaleString(locale())}</name><trkseg>
${pts}
</trkseg></trk>
</gpx>`
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type ExportKind = 'txt' | 'gpx' | 'json' | 'csv' | 'pdf' | 'zip'

const pad2 = (n: number) => String(n).padStart(2, '0')
/** data și ora plecării, în ora telefonului, pentru numele fișierelor */
const fileStamp = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}`
}
const fileExists = (path: string) => {
  try {
    return new File(toUri(path)).exists
  } catch {
    return false
  }
}

/** Raportul PDF al călătoriei, în cache. */
async function journalPdf(j: Journal, mph: boolean): Promise<File> {
  const html = journalHtml(j, mph, {
    tiles: await routeTiles(j),
    terrain: await terrainImage(j),
    // aceeași regulă ca pe ecran
    plates: getSettings().plates.save ? journalPlates(j) : [],
    clipExists: fileExists,
  })
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 })
  const dest = new File(Paths.cache, `calatorie_${fileStamp(j.start)}.pdf`)
  if (dest.exists) dest.delete()
  new File(uri).moveSync(dest)
  return dest
}

function journalFile(j: Journal, kind: 'txt' | 'gpx' | 'json' | 'csv', mph: boolean): File {
  const f = new File(Paths.cache, `jurnal_${fileStamp(j.start)}.${kind}`)
  const body = {
    txt: () => journalText(j, mph),
    gpx: () => journalGpx(j),
    csv: () => journalCsv(j),
    json: () => JSON.stringify({ ...j, plates: journalPlates(j) }, null, 1),
  }[kind]()
  f.writeSync(body)
  return f
}

/** Tot drumul într-o arhivă: raportul în toate formatele și clipurile păstrate, cu traseul lor. */
async function journalZip(j: Journal, mph: boolean): Promise<File> {
  const files = [await journalPdf(j, mph), journalFile(j, 'txt', mph), journalFile(j, 'json', mph)]
  if ((j.route?.length ?? 0) > 1) files.push(journalFile(j, 'gpx', mph), journalFile(j, 'csv', mph))
  const entries = files.map((f) => ({ path: toPath(f.uri), name: f.name }))
  const seen = new Set<string>()
  for (const c of j.clips) {
    for (const path of [c.path, trackPathFor(c.path)]) {
      const name = path.split('/').pop() ?? path
      if (seen.has(name) || !fileExists(path)) continue
      seen.add(name)
      entries.push({ path: toPath(isVideoName(name) ? await withoutSound(path) : path), name: `${tr('clipuri')}/${name}` })
    }
  }
  const out = new File(Paths.cache, `calatorie_${fileStamp(j.start)}.zip`)
  if (out.exists) out.delete()
  await zipFiles(entries, toPath(out.uri), `trip${Date.now().toString(36)}`)
  return out
}

async function exportJournal(j: Journal, kind: ExportKind) {
  try {
    const mph = getSettings().speedUnit === 'mph'
    if (kind === 'pdf') {
      const f = await journalPdf(j, mph)
      await shareFile(f.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: tr('Trimite raportul') })
      return
    }
    if (kind === 'zip') {
      const f = await journalZip(j, mph)
      await shareFile(f.uri, { mimeType: 'application/zip', dialogTitle: tr('Trimite jurnalul') })
      return
    }
    const mime = { txt: 'text/plain', gpx: 'application/gpx+xml', csv: 'text/csv', json: 'application/json' }[kind]
    await shareFile(journalFile(j, kind, mph).uri, { mimeType: mime, dialogTitle: tr('Trimite jurnalul') })
  } catch (e) {
    notify(tr('Exportul jurnalului a eșuat: {message}', { message: (e as Error).message }), 'error')
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: colors.header },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  h1: { color: colors.text, fontSize: 18, fontWeight: '800', textTransform: 'capitalize' },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  empty: { color: colors.muted, padding: 24, lineHeight: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 14,
    marginBottom: 10,
  },
  cardOn: { backgroundColor: colors.chip, borderLeftWidth: 3, borderLeftColor: colors.green, paddingLeft: 11 },
  split: { flex: 1, flexDirection: 'row' },
  splitList: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  cols: { flexDirection: 'row', gap: 28 },
  colHalf: { flex: 1, minWidth: 0 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700', textTransform: 'capitalize' },
  cardHint: { color: colors.muted, fontSize: 12, marginTop: 3 },
  cardRoute: { color: colors.text, fontSize: 13, marginTop: 3 },
  totals: { flexDirection: 'row', gap: 10, backgroundColor: colors.card, borderRadius: 8, padding: 14, marginBottom: 14 },
  mapBox: { height: 250, borderRadius: 4, overflow: 'hidden', marginTop: 14, backgroundColor: colors.card },
  mapHint: { position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendDiamond: { width: 9, height: 9, borderRadius: 1.5, transform: [{ rotate: '45deg' }] },
  prof: { flexDirection: 'row', alignItems: 'flex-end', height: 90, gap: 1, backgroundColor: colors.card, borderRadius: 8, padding: 6 },
  band: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 3 },
  bandLabel: { color: colors.text, fontSize: 13, width: 92, fontVariant: ['tabular-nums'] },
  bandBar: { flex: 1, height: 10, borderRadius: 5, backgroundColor: colors.chip, overflow: 'hidden' },
  bandVal: { color: colors.muted, fontSize: 12, width: 64, textAlign: 'right', fontVariant: ['tabular-nums'] },
  pill: { minWidth: 40, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, alignItems: 'center' },
  pillBig: { minWidth: 72, paddingVertical: 14, borderRadius: 20 },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  pillTextBig: { fontSize: 30 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  bigRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 22, marginTop: 14 },
  stat: { width: 150, backgroundColor: colors.card, borderRadius: 8, padding: 10 },
  statValue: { color: colors.text, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 11, marginBottom: 3 },
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  row: { color: colors.text, fontSize: 14, paddingVertical: 3 },
  time: { fontVariant: ['tabular-nums'], color: colors.muted, fontWeight: '700' },
  evRow: { flexDirection: 'row', gap: 8, paddingVertical: 5, paddingHorizontal: 4, borderRadius: 8 },
  evText: { color: colors.text, fontSize: 14, flexShrink: 1 },
  hl: { backgroundColor: 'rgba(255,59,48,0.18)' },
  link: { color: '#64a8ff', fontSize: 12, marginTop: 2 },
  plate: { fontWeight: '800', letterSpacing: 1 },
  muted: { color: colors.muted, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  btn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.chip },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  btnText: { color: colors.text, fontWeight: '700' },
  comp: { marginBottom: 14 },
  compHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  compLabel: { color: colors.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  compScore: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  barBg: { height: 6, borderRadius: 3, backgroundColor: colors.chip, marginTop: 6, overflow: 'hidden' },
  barFg: { height: 6, borderRadius: 3 },
  why: { color: colors.muted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { backgroundColor: colors.chip, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  chipText: { color: colors.text, fontSize: 12, fontVariant: ['tabular-nums'] },
  scoreTop: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 110, gap: 4, backgroundColor: colors.card, borderRadius: 12, padding: 8 },
  chartCol: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  chartBar: { borderRadius: 3, minHeight: 3 },
  chartAxis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
})
