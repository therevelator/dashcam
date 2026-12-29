import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { listJournals, readJournal } from '../../lib/journal'
import { deleteTrail, readTrail, shareTrail } from '../../lib/offroad'
import type { TrailPoint } from '../../lib/offroadCore'
import { trailSummary } from '../../lib/offroadReport'
import { ALL_ORIENTATIONS } from '../../lib/orientations'
import { useScreenLayout } from '../../hooks/useScreenLayout'
import { locale, t as tr, useLang } from '../../i18n'
import { JournalDetail } from '../Journal'
import { Player } from '../Player'
import { Ionicons, Text } from '../scaled'
import { colors } from '../ui'
import { TripFigures, TripTerrain } from './TripSummary'

const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

/** jurnalul se scrie imediat după Finish: cât îl așteptăm */
const JOURNAL_WAIT_MS = 3000
/** mai mult de atât lipsă la capete = aplicația a fost închisă pe traseu, jurnalul nu îl are pe tot */
const EDGE_MS = 2 * 60_000

/**
 * Rezumatul complet al unui traseu: relief, telemetrie, mașină, clipuri și export, ca la o călătorie.
 * Fără jurnal (oprit din Setări sau traseu sub un minut) rămân cifrele și relieful din GPX.
 */
export function TrailReport({ start, end, fresh, onClose, onBack }: { start: number; end: number; /** abia încheiat */ fresh?: boolean; onClose: () => void; /** întoarcerea pe traseul ăsta */ onBack?: (pts: readonly TrailPoint[]) => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const { tablet, contentW } = useScreenLayout()
  const [trip, setTrip] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [rev, setRev] = useState(0)
  const trips = useMemo(
    () => listJournals().filter((x) => x.offroad && x.start < end && x.end > start),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [start, end, rev],
  )
  const wait = !!fresh && !trips.length && rev < JOURNAL_WAIT_MS / 300
  useEffect(() => {
    if (!wait) return
    const id = setTimeout(() => setRev((r) => r + 1), 300)
    return () => clearTimeout(id)
  }, [wait, rev])
  const s = useMemo(() => trailSummary(start, trips.flatMap((x) => readJournal(x.id) ?? [])), [start, trips])
  const two = tablet && contentW >= 760
  const gone = () => {
    deleteTrail(start)
    onClose()
  }
  const back = onBack && (
    <Pressable accessibilityRole="button" style={({ pressed }) => [st.back, { marginBottom: insets.bottom + 10 }, pressed && { opacity: 0.6 }]} onPress={() => onBack(readTrail(start))}>
      <Ionicons name="return-up-back" size={22} color="#10140f" />
      <Text style={st.backText}>{tr('Întoarce-te pe traseu')}</Text>
    </Pressable>
  )
  const player = (
    <Modal visible={!!playing} animationType="fade" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => setPlaying(null)}>
      {playing && <Player uri={playing} onClose={() => setPlaying(null)} />}
    </Modal>
  )
  // un singur jurnal, de la un cap la altul, ca de obicei: direct tot ce s-a măsurat
  if (trips.length === 1 && trips[0].start - start < EDGE_MS && end - trips[0].end < EDGE_MS)
    return (
      <View style={st.fill}>
        <View style={{ flex: 1 }}>
          <JournalDetail id={trips[0].id} onClose={onClose} onPlay={setPlaying} onDeleted={gone} />
        </View>
        {back}
        {player}
      </View>
    )
  return (
    <View style={[st.fill, { paddingTop: insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={st.head}>
        <Pressable hitSlop={10} onPress={onClose} accessibilityLabel={tr('Înapoi')}>
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <Text style={st.title}>{tr('Rezumat Offroad')}</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <Text style={st.h1}>{new Date(start).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Text>
        <Text style={st.muted}>
          {hm(start)} – {hm(end)}
        </Text>
        {trips.map((x) => (
          <Pressable key={x.id} style={st.btn} onPress={() => setTrip(x.id)}>
            <Text style={st.btnText}>{tr('Toată telemetria filmată, {0} – {1}', { 0: hm(x.start), 1: hm(x.end) })}</Text>
          </Pressable>
        ))}
        {!!s && (
          <Pressable style={st.btn} onPress={() => void shareTrail(readTrail(start))}>
            <Text style={st.btnText}>{tr('Trimite GPX')}</Text>
          </Pressable>
        )}
        {wait ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
        ) : !s ? (
          <Text style={[st.muted, { marginTop: 20 }]}>{tr('Traseul e prea scurt pentru un rezumat.')}</Text>
        ) : two ? (
          <View style={{ flexDirection: 'row', gap: 28 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <TripTerrain s={s} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <TripFigures s={s} basics />
            </View>
          </View>
        ) : (
          <>
            <TripTerrain s={s} />
            <TripFigures s={s} basics />
          </>
        )}
      </ScrollView>
      {!!s && back}
      <Modal visible={!!trip} animationType="slide" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => setTrip(null)}>
        {trip && <JournalDetail id={trip} onClose={() => setTrip(null)} onPlay={setPlaying} onDeleted={() => (setTrip(null), setRev((r) => r + 1))} />}
      </Modal>
      {player}
    </View>
  )
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: colors.header },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  h1: { color: colors.text, fontSize: 18, fontWeight: '800', textTransform: 'capitalize' },
  muted: { color: colors.muted, fontSize: 13, marginTop: 2 },
  btn: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.chip },
  back: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 52, marginHorizontal: 16, marginTop: 8, borderRadius: 12, backgroundColor: '#37d5ff' },
  backText: { color: '#10140f', fontSize: 16, fontWeight: '800' },
  btnText: { color: colors.text, fontWeight: '700' },
})
