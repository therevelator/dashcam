import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ExportSheet, type ExportTarget } from '../components/ExportSheet'
import { RouteMap } from '../components/RouteMap'
import { ClipDetails } from '../components/ClipDetails'
import { DriverScoreView, JournalList } from '../components/Journal'
import { TrailHistory } from '../components/offroad/History'
import type { TrailPoint } from '../lib/offroadCore'
import { Player } from '../components/Player'
import { PotholeMap } from '../components/PotholeMap'
import { colors, Header } from '../components/ui'
import { notify } from '../lib/events'
import { cleanExports } from '../lib/export'
import {
  clearImpactClips,
  clearLoopClips,
  clearSavedClips,
  clipDurationSec,
  deleteKeptClip,
  deleteLoopClip,
  formatBytes,
  formatDuration,
  isOffroadName,
  isParkingName,
  isProcessing,
  keepFile,
  listImpactClips,
  listLoopClips,
  listSavedClips,
  moveKept,
  onProcessingChanged,
  recordedAt,
  type SavedClip,
} from '../lib/storage'
import { useSettings } from '../lib/settings'
import { hasRoute, readTrack } from '../lib/track'
import { locale, N_, t as tr, useLang } from '../i18n'
import { ALL_ORIENTATIONS } from '../lib/orientations'
import { Ionicons, Text } from '../components/scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

export type ClipsTab = 'impact' | 'saved' | 'loop' | 'offroad' | 'parking' | 'journal' | 'score' | 'potholes'
const TAB_LABELS: Record<ClipsTab, string> = {
  impact: N_('Impact'),
  saved: N_('Salvate'),
  loop: N_('Toate'),
  offroad: N_('Offroad'),
  parking: N_('Parcare'),
  journal: N_('Călătorii'),
  score: N_('Scor șofer'),
  potholes: N_('Gropi'),
}

/** Două secțiuni: drumurile și fișierele filmate. */
const SECTIONS = [
  { title: N_('Călătorii'), tabs: ['journal', 'score', 'potholes'] },
  { title: N_('Clipuri'), tabs: ['loop', 'saved', 'impact', 'parking', 'offroad'] },
] as const satisfies readonly { title: string; tabs: readonly ClipsTab[] }[]
export const isTripsTab = (tab?: ClipsTab) => (SECTIONS[0].tabs as readonly ClipsTab[]).includes(tab as ClipsTab)
/** în secțiunea Călătorii, tabul jurnalului se cheamă „Drumuri”, ca să nu repete numele secțiunii */
const tabLabel = (tab: ClipsTab) => (tab === 'journal' ? N_('Drumuri') : TAB_LABELS[tab])

/** Unde stă fișierul: în buclă, în Salvate sau în Impact. Lista „Toate” le arată pe toate, fără copii. */
type ClipKind = 'loop' | 'saved' | 'impact'
/** Clipurile filmate în Offroad și în Parcare au tabul lor, oriunde ar fi fișierul; „Toate” le arată și pe ele. */
type ListTab = ClipKind | 'offroad' | 'parking'
const placeOf = (name: string) => (isOffroadName(name) ? 'offroad' : isParkingName(name) ? 'parking' : 'road')
type ClipItem = SavedClip & { kind: ClipKind; at: number }

/** Ordine cronologică după ora filmării (din nume), cele mai noi primele. */
const chrono = (kind: ClipKind, list: Omit<SavedClip, 'isVideo'>[]): ClipItem[] =>
  list
    .map((c) => ({ ...c, isVideo: 'isVideo' in c ? Boolean(c.isVideo) : true, kind, at: recordedAt(c.name, c.modified) }))
    .sort((a, b) => b.at - a.at)

const totalBytes = (list: { size: number }[]) => list.reduce((a, c) => a + c.size, 0)

/** „02:45 · 312 MB · LOOP_….mp4” pentru clipuri, „4.2 MB · poza.jpg” pentru poze */
function metaLine(name: string, size: number, modified: number, isVideo: boolean) {
  const d = isVideo ? clipDurationSec(name, modified) : null
  return [d != null ? formatDuration(d) : null, formatBytes(size), name].filter(Boolean).join(' · ')
}

const fmtDate = (ms: number) => (ms ? new Date(ms).toLocaleString(locale()) : '')

export function ClipsScreen({
  onBack,
  initialTab,
  openTrip,
  onTab,
  onBacktrack,
  onFollow,
}: {
  onBack: () => void
  initialTab?: ClipsTab
  /** startul unei călătorii de deschis direct (din rezumatul de la final de drum) */
  openTrip?: number
  /** tabul ales, ca bara de navigare a tabletei să arate Călătorii sau Clipuri */
  onTab?: (tab: ClipsTab) => void
  /** pornește întoarcerea sau urmarea unui traseu, pe ecranul Offroad */
  onBacktrack?: (pts: readonly TrailPoint[]) => void
  onFollow?: (pts: readonly TrailPoint[]) => void
}) {
  useLang()
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<ClipsTab>(initialTab ?? 'loop')
  useEffect(() => {
    if (initialTab) setTab(initialTab)
  }, [initialTab])
  const pick = (t: ClipsTab) => {
    setTab(t)
    onTab?.(t)
  }
  const section = isTripsTab(tab) ? SECTIONS[0] : SECTIONS[1]
  const { split, landscape } = useScreenLayout()
  const cols = split && landscape ? 2 : 1
  /** Offroad e altă zonă: traseele ei stau aici, nu la Călătorii */
  const [offroadPart, setOffroadPart] = useState<'trails' | 'clips'>('trails')
  const [loop, setLoop] = useState<ClipItem[]>([])
  const [saved, setSaved] = useState<ClipItem[] | null>(null)
  const [impact, setImpact] = useState<ClipItem[]>([])
  const [playing, setPlaying] = useState<string | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [route, setRoute] = useState<string | null>(null)
  const [details, setDetails] = useState<string | null>(null)
  const [exporting, setExporting] = useState<ExportTarget | null>(null)
  const [, setProcTick] = useState(0)
  // copiile exportate (blur / ZIP) rămân în cache după partajare: le curățăm când intri în listă
  useEffect(() => cleanExports(), [])

  const refresh = useCallback(async () => {
    setLoop(chrono('loop', listLoopClips()))
    setSaved(chrono('saved', listSavedClips()))
    setImpact(chrono('impact', listImpactClips()))
  }, [])
  // după ștampilă fișierul se schimbă (mărime), deci reîncărcăm lista
  useEffect(
    () =>
      onProcessingChanged(() => {
        setProcTick((t) => t + 1)
        void refresh()
      }),
    [refresh],
  )
  // „Toate” = tot ce s-a filmat; Salvate și Impact sunt doar de la condus, Parcare și Offroad au filtrul lor
  const lists = useMemo<Record<ListTab, ClipItem[]>>(() => {
    const all = [...loop, ...(saved ?? []), ...impact].sort((a, b) => b.at - a.at)
    const road = (xs: ClipItem[], place = 'road') => xs.filter((c) => placeOf(c.name) === place)
    return { loop: all, saved: road(saved ?? []), impact: road(impact), offroad: road(all, 'offroad'), parking: road(all, 'parking') }
  }, [loop, saved, impact])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Header
        title={tr('Înregistrări')}
        onBack={onBack}
        right={
          <View style={[styles.tabs, { flexShrink: 1, marginLeft: 8 }]}>
            {SECTIONS.map((x) => (
              <Pressable key={x.title} onPress={() => x !== section && pick(x.tabs[0])} accessibilityRole="tab" accessibilityState={{ selected: x === section }} style={[styles.tab, x === section && styles.tabOn]}>
                <Text style={[styles.tabText, x === section && styles.tabTextOn]}>{tr(x.title)}</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterBar} contentContainerStyle={styles.filters}>
        {section.tabs.map((t) => (
          <Pressable
            key={t}
            onPress={() => pick(t)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t }}
            style={[styles.tab, styles.filter, tab === t && (t === 'impact' ? styles.tabImpact : styles.tabOn)]}
          >
            <Text style={[styles.tabText, tab === t && t !== 'impact' && styles.tabTextOn]}>
              {tr(tabLabel(t))}
              {t === 'impact' && lists.impact.length ? ` ${lists.impact.length}` : ''}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {tab === 'offroad' && (
        <View style={[styles.tabs, styles.parts]}>
          {(['trails', 'clips'] as const).map((x) => (
            <Pressable key={x} onPress={() => setOffroadPart(x)} accessibilityRole="button" style={[styles.tab, { flex: 1, alignItems: 'center' }, offroadPart === x && styles.tabOn]}>
              <Text style={[styles.tabText, offroadPart === x && styles.tabTextOn]}>{x === 'trails' ? tr('Trasee') : tr('Clipuri')}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {tab === 'potholes' ? (
        <PotholeMap />
      ) : tab === 'journal' ? (
        <JournalList onPlay={setPlaying} openStart={openTrip} />
      ) : tab === 'score' ? (
        <DriverScoreView onPlay={setPlaying} />
      ) : tab === 'offroad' && offroadPart === 'trails' ? (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 8 }}>
          <TrailHistory onBacktrack={onBacktrack} onFollow={onFollow} />
        </ScrollView>
      ) : saved == null ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
      ) : (
        <ClipList
          key={`${tab}${cols}`}
          tab={tab}
          cols={cols}
          data={lists[tab]}
          bottom={insets.bottom}
          onPlay={setPlaying}
          onView={setViewing}
          onRoute={setRoute}
          onDetails={setDetails}
          onShare={setExporting}
          refresh={refresh}
        />
      )}
      <Modal
        visible={viewing != null}
        animationType="fade"
        supportedOrientations={ALL_ORIENTATIONS}
        onRequestClose={() => setViewing(null)}
      >
        {viewing && <PhotoViewer uri={viewing} onClose={() => setViewing(null)} />}
      </Modal>
      <Modal visible={playing != null} animationType="fade" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => setPlaying(null)}>
        {playing && <Player uri={playing} onClose={() => setPlaying(null)} />}
      </Modal>
      <Modal
        visible={route != null}
        animationType="slide"
        supportedOrientations={ALL_ORIENTATIONS}
        onRequestClose={() => setRoute(null)}
      >
        {route && <RouteMap uri={route} onClose={() => setRoute(null)} />}
      </Modal>
      <Modal
        visible={details != null}
        animationType="slide"
        supportedOrientations={ALL_ORIENTATIONS}
        onRequestClose={() => setDetails(null)}
      >
        {details && <ClipDetails uri={details} onClose={() => setDetails(null)} />}
      </Modal>
      <ExportSheet target={exporting} onClose={() => setExporting(null)} />
    </View>
  )
}

function ClipList({
  tab,
  cols,
  data,
  bottom,
  onPlay,
  onView,
  onRoute,
  onDetails,
  onShare,
  refresh,
}: {
  tab: ListTab
  /** pe tabletă, două clipuri pe rând */
  cols: number
  data: ClipItem[]
  bottom: number
  onPlay: (uri: string) => void
  /** pozele se deschid în vizualizator (înainte tap-ul pe o poză nu făcea nimic) */
  onView: (uri: string) => void
  onRoute: (uri: string) => void
  onDetails: (uri: string) => void
  onShare: (t: ExportTarget) => void
  refresh: () => Promise<void>
}) {
  useLang()
  const { k } = useScreenLayout()
  const { maxGb } = useSettings().parking
  // ștergerea atinge doar ce se vede în tab: clipurile din Offroad și din Parcare nu dispar cu bucla, nici invers
  const inTab = (name: string) => placeOf(name) === (tab === 'offroad' || tab === 'parking' ? tab : 'road')
  /** ce atinge „Șterge tot” aici: în Toate, doar clipurile de la condus */
  const mineItems = data.filter((c) => inTab(c.name))
  const loopItems = mineItems.filter((c) => c.kind === 'loop')
  const remove = (item: ClipItem) => {
    if (item.kind === 'loop') {
      Alert.alert(tr('Ștergi clipul?'), item.name, [
        { text: tr('Nu'), style: 'cancel' },
        {
          text: tr('Șterge'),
          style: 'destructive',
          onPress: () => {
            deleteLoopClip(item.uri)
            void refresh()
          },
        },
      ])
      return
    }
    const doDelete = () => {
      try {
        deleteKeptClip(item.uri)
      } catch (e) {
        notify(tr('Ștergerea a eșuat: {message}', { message: (e as Error).message }), 'error')
      }
      void refresh()
    }
    if (item.kind === 'impact' && placeOf(item.name) === 'parking') {
      Alert.alert(tr('Ștergi clipul?'), item.name, [
        { text: tr('Nu'), style: 'cancel' },
        { text: tr('Șterge'), style: 'destructive', onPress: doDelete },
      ])
      return
    }
    if (item.kind === 'saved') {
      Alert.alert(tr('Ștergi clipul salvat?'), tr('{name}\nCopia din galeria telefonului, dacă există, rămâne.', { name: item.name }), [
        { text: tr('Nu'), style: 'cancel' },
        { text: tr('Șterge'), style: 'destructive', onPress: doDelete },
      ])
      return
    }
    // clip de impact: dublă confirmare, e o probă
    Alert.alert(tr('Clip de impact blocat'), tr('{name}\nE singura cale prin care dispare. Sigur îl ștergi?', { name: item.name }), [
      { text: tr('Nu'), style: 'cancel' },
      {
        text: tr('Da, șterge'),
        style: 'destructive',
        onPress: () =>
          Alert.alert(tr('Ultima confirmare'), tr('Clipul de impact se șterge definitiv.'), [
            { text: tr('Renunț'), style: 'cancel' },
            { text: tr('Șterge definitiv'), style: 'destructive', onPress: doDelete },
          ]),
      },
    ])
  }

  const wipe = (...clears: (() => { deleted: number; bytes: number })[]) => {
    const done = clears.map((c) => c())
    const deleted = done.reduce((a, r) => a + r.deleted, 0)
    const bytes = done.reduce((a, r) => a + r.bytes, 0)
    notify(tr('Au fost șterse {deleted} fișiere ({0})', { deleted, 0: formatBytes(bytes) }), 'save')
    void refresh()
  }
  const size = { length: data.length, 0: formatBytes(totalBytes(data)) }

  const askSaved = () =>
    Alert.alert(
      tr('Ștergi toate clipurile salvate?'),
      tr('{length} fișiere, {0}. Clipurile din Impact nu se ating, iar copiile din galeria telefonului rămân.', size),
      [
        { text: tr('Nu'), style: 'cancel' },
        { text: tr('Șterge tot'), style: 'destructive', onPress: () => wipe(() => clearSavedClips(inTab)) },
      ],
    )

  // dispar și probele de impact: a doua confirmare, ca la un singur clip de impact
  const confirmAgain = (go: () => void) =>
    Alert.alert(tr('Ultima confirmare'), tr('Se șterg definitiv și clipurile de impact. Nu se mai pot recupera.'), [
      { text: tr('Renunț'), style: 'cancel' },
      { text: tr('Șterge definitiv'), style: 'destructive', onPress: go },
    ])

  const askImpact = () =>
    Alert.alert(
      tr('Ștergi toate clipurile de impact?'),
      tr('{length} fișiere, {0}. Celelalte clipuri nu se ating.', size),
      [
        { text: tr('Nu'), style: 'cancel' },
        { text: tr('Șterge tot'), style: 'destructive', onPress: () => confirmAgain(() => wipe(() => clearImpactClips(inTab))) },
      ],
    )

  const askParking = () => {
    const all = () => wipe(() => clearLoopClips(inTab), () => clearSavedClips(inTab), () => clearImpactClips(inTab))
    const mine = data.filter((c) => c.kind === 'saved').length
    Alert.alert(
      tr('Ștergi toate clipurile din parcare?'),
      tr('{length} fișiere, {0}, cu tot cu loviturile din parcare și cele salvate de tine ({n}). Nu se mai pot recupera.', { ...size, n: mine }),
      [
        { text: tr('Nu'), style: 'cancel' },
        { text: tr('Șterge tot'), style: 'destructive', onPress: all },
      ],
    )
  }

  // în Toate se văd toate, deci întrebăm ce anume se șterge
  const askLoop = () => {
    const onlyLoop = loopItems.length === mineItems.length
    const n = { n: loopItems.length, b: formatBytes(totalBytes(loopItems)), length: mineItems.length, 0: formatBytes(totalBytes(mineItems)) }
    Alert.alert(
      tr('Ce ștergi?'),
      tab === 'offroad'
        ? tr('Doar cele nesalvate: {n} clipuri, {b}. Tot: {length} fișiere offroad, {0}, cu tot cu cele salvate și de impact. Clipul care se înregistrează acum rămâne.', n)
        : tr('Doar cele de la condus; Parcare și Offroad se șterg din filtrele lor. Doar nesalvate: {n} clipuri, {b}. Tot: {length} fișiere, {0}, cu tot cu Salvate și Impact. Clipul care se înregistrează acum rămâne.', n),
      [
        { text: tr('Nu'), style: 'cancel' },
        ...(loopItems.length ? [{ text: tr('Doar nesalvate'), style: 'destructive' as const, onPress: () => wipe(() => clearLoopClips(inTab)) }] : []),
        ...(onlyLoop
          ? []
          : [
              {
                text: tr('Tot'),
                style: 'destructive' as const,
                onPress: () => confirmAgain(() => wipe(() => clearLoopClips(inTab), () => clearSavedClips(inTab), () => clearImpactClips(inTab))),
              },
            ]),
      ],
    )
  }

  const keep = async (item: ClipItem) => {
    try {
      await keepFile(item.uri)
      notify(tr('Clip salvat (se aplică ștampila)'), 'save')
      void refresh()
    } catch (e) {
      notify(tr('Eroare: {message}', { message: (e as Error).message }), 'error')
    }
  }

  const toggleLock = async (item: ClipItem) => {
    const impact = item.kind === 'impact'
    try {
      await moveKept(item.uri, !impact)
      const parked = placeOf(item.name) === 'parking'
      notify(parked ? (impact ? tr('Păstrat: nu se mai șterge singur') : tr('Se poate șterge singur când nu mai e loc')) : impact ? tr('Mutat în Salvate') : tr('Blocat în Impact'), 'save')
      void refresh()
    } catch (e) {
      notify(tr('Eroare: {message}', { message: (e as Error).message }), 'error')
    }
  }

  return (
    <FlatList
      initialNumToRender={12}
      windowSize={7}
      maxToRenderPerBatch={10}
      removeClippedSubviews
      numColumns={cols}
      columnWrapperStyle={cols > 1 ? { gap: 12 } : undefined}
      data={data}
      keyExtractor={(c) => c.uri}
      contentContainerStyle={{ padding: 16, paddingBottom: bottom + 24 }}
      ListEmptyComponent={
        <Text style={styles.empty}>
          {tab === 'loop'
            ? tr('Niciun clip încă. Aici apare tot ce filmezi.')
            : tab === 'offroad'
              ? tr('Niciun clip din Offroad. Aici apar toate clipurile filmate cu modul Offroad pornit, cu OffRoad în nume.')
              : tab === 'parking'
                ? tr('Niciun clip din parcare. Aici apar clipurile filmate în modul Parcare. Când nu mai încap, cele mai vechi se șterg singure.')
                : tab === 'impact'
                  ? tr('Niciun clip de impact. Aici apar clipurile de la impact. Sunt protejate și nu se șterg automat.')
                  : tr('Niciun clip salvat. Atinge de trei ori imaginea în timpul înregistrării (sau butonul de salvare) pentru a salva un clip.')}
        </Text>
      }
      ListHeaderComponent={
        !data.length ? undefined : tab === 'impact' ? (
          <View style={styles.listHeader}>
            <Text style={[styles.itemHint, { flex: 1 }]}>
              {data.length}{' '}{data.length === 1 ? tr('clip blocat ·') : tr('clipuri blocate ·')}{' '}{formatBytes(totalBytes(data))}{' '}{tr('· se șterg doar manual')}
            </Text>
            <ClearButton label={tr('Șterge tot')} onPress={askImpact} />
          </View>
        ) : (
          <View style={styles.listHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemHint}>
                {data.length}{' '}{tr('fișiere ·')}{' '}{formatBytes(totalBytes(data))}
              </Text>
              {tab === 'parking' && <Text style={styles.itemHint}>{tr('Cele mai vechi se șterg singure când nu mai încap în {gb} GB. Cele cu verde, păstrate de tine, rămân.', { gb: maxGb })}</Text>}
              {(tab === 'loop' || tab === 'offroad') && (
                <View style={styles.legend}>
                  <View style={[styles.legendBox, styles.itemSaved]} />
                  <Text style={styles.legendText}>{tr('Salvate')}</Text>
                  <View style={[styles.legendBox, styles.itemImpact]} />
                  <Text style={styles.legendText}>{tr('Impact')}</Text>
                </View>
              )}
            </View>
            {mineItems.length > 0 && <ClearButton label={tab === 'loop' ? tr('Șterge…') : tr('Șterge tot')} onPress={tab === 'saved' ? askSaved : tab === 'parking' ? askParking : askLoop} />}
          </View>
        )
      }
      renderItem={({ item }) => {
        const parked = placeOf(item.name) === 'parking'
        // în Parcare toate sunt evenimente: roșul ar fi peste tot și n-ar spune nimic
        const impact = item.kind === 'impact' && !parked
        const kept = item.kind !== 'loop'
        return (
          <View style={[styles.item, cols > 1 && styles.itemHalf, item.kind === 'saved' && styles.itemSaved, impact && styles.itemImpact]}>
            <Pressable style={[styles.itemMain, { flexBasis: 230 * k }]} onPress={() => (item.isVideo ? onPlay(item.uri) : onView(item.uri))}>
              <Ionicons
                name={impact ? 'warning' : !item.isVideo ? 'image' : kept && !(parked && item.kind === 'impact') ? 'videocam' : 'play-circle'}
                size={26}
                color={impact ? colors.accent : item.kind === 'saved' ? colors.green : colors.text}
              />
              <View style={{ flex: 1 }}>
                <View style={styles.titleRow}>
                  {impact && <Text style={styles.impactBadge}>IMPACT</Text>}
                  <Text style={styles.itemTitle}>{fmtDate(item.at)}</Text>
                </View>
                <Text style={styles.itemHint}>
                  {isProcessing(item.uri) ? tr('în procesare… · ') : ''}
                  {metaLine(item.name, item.size, item.modified, item.isVideo)}
                </Text>
              </View>
            </Pressable>
            <View style={styles.actions}>
              {!kept && (
                <Pressable hitSlop={8} onPress={() => void keep(item)}>
                  <Ionicons name="bookmark-outline" size={24} color={colors.text} />
                </Pressable>
              )}
              {kept && item.isVideo && <DetailsButton uri={item.uri} onOpen={onDetails} />}
              {item.isVideo && <RouteButton uri={item.uri} onOpen={onRoute} />}
              {kept && item.isVideo && (
                <Pressable hitSlop={8} onPress={() => void toggleLock(item)}>
                  {parked ? (
                    <Ionicons name={item.kind === 'saved' ? 'bookmark' : 'bookmark-outline'} size={22} color={item.kind === 'saved' ? colors.green : colors.text} />
                  ) : (
                    <Ionicons name={impact ? 'lock-closed' : 'lock-open-outline'} size={22} color={impact ? colors.accent : colors.text} />
                  )}
                </Pressable>
              )}
              <ShareButton onPress={() => onShare({ uri: item.uri, isVideo: item.isVideo })} />
              <Pressable hitSlop={8} onPress={() => remove(item)}>
                <Ionicons name="trash-outline" size={24} color={colors.accent} />
              </Pressable>
            </View>
          </View>
        )
      }}
    />
  )
}

function ClearButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.clearBtn} hitSlop={6}>
      <Ionicons name="trash" size={16} color="#fff" />
      <Text style={styles.clearText}>{label}</Text>
    </Pressable>
  )
}

/**
 * Detaliile clipului (viteze, altitudine, semne, numere). Butonul apare la orice clip: dacă lipsesc
 * datele, ecranul spune de ce și tot poți căuta numerele.
 */
function DetailsButton({ uri, onOpen }: { uri: string; onOpen: (uri: string) => void }) {
  return (
    <Pressable hitSlop={8} onPress={() => onOpen(uri)}>
      <Ionicons name="information-circle-outline" size={24} color={colors.text} />
    </Pressable>
  )
}

/** Butonul de hartă apare doar dacă avem traseu GPS salvat pentru clip. */
function RouteButton({ uri, onOpen }: { uri: string; onOpen: (uri: string) => void }) {
  const ok = useMemo(() => hasRoute(readTrack(uri)), [uri])
  if (!ok) return null
  return (
    <Pressable hitSlop={8} onPress={() => onOpen(uri)}>
      <Ionicons name="map-outline" size={23} color={colors.text} />
    </Pressable>
  )
}

/** Deschide meniul de export: Blur numere / Fără blur / Pachet probă. */
function ShareButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable hitSlop={8} onPress={onPress}>
      <Ionicons name="share-social-outline" size={24} color={colors.text} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  tabs: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 10, padding: 3 },
  filterBar: { flexGrow: 0, flexShrink: 0 },
  filters: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  filter: { backgroundColor: colors.card },
  parts: { marginHorizontal: 16, marginTop: 12 },
  tab: { minHeight: 32, paddingVertical: 4, paddingHorizontal: 12, borderRadius: 8, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.text },
  tabTextOn: { color: colors.header, fontWeight: '700' },
  tabImpact: { backgroundColor: '#c62828' },
  itemSaved: { borderColor: colors.green },
  itemImpact: { borderColor: '#e53935' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  legendBox: { width: 16, height: 12, borderRadius: 3, borderWidth: 2 },
  legendText: { color: colors.muted, fontSize: 12, marginRight: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  impactBadge: { color: '#fff', backgroundColor: '#c62828', fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  tabText: { color: colors.text, fontWeight: '600', lineHeight: 18, includeFontPadding: false },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 40 },
  // pe ecran îngust butoanele trec pe rândul de jos, ca data și numele să nu se înghesuie
  item: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 18, rowGap: 10, backgroundColor: colors.card, borderRadius: 8, borderWidth: 2, borderColor: 'transparent', padding: 12, marginBottom: 8 },
  // nu crește: ultimul clip, dacă rămâne singur pe rând, are aceeași lățime
  itemHalf: { width: '50%', flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 18, marginLeft: 'auto' },
  itemMain: { flexGrow: 1, flexShrink: 1, flexBasis: 230, flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  itemHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  clearText: { color: '#fff', fontWeight: '700', fontSize: 13 },
})

/** Poza pe tot ecranul; atinge oriunde (sau Înapoi) ca să închizi. */
function PhotoViewer({ uri, onClose }: { uri: string; onClose: () => void }) {
  useLang()
  const [failed, setFailed] = useState(false)
  return (
    <Pressable style={viewer.fill} onPress={onClose}>
      {failed ? (
        <Text style={viewer.msg}>{tr('Imaginea nu poate fi deschisă')}</Text>
      ) : (
        <Image source={{ uri }} style={viewer.fill} resizeMode="contain" onError={() => setFailed(true)} />
      )}
      <View style={viewer.close}>
        <Ionicons name="close" size={26} color="#fff" />
      </View>
    </Pressable>
  )
}

const viewer = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  msg: { color: '#aaa', fontSize: 16 },
  close: { position: 'absolute', top: 24, right: 24, padding: 8, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)' },
})
