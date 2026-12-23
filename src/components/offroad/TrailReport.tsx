import { useMemo, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { listJournals, readJournal } from '../../lib/journal'
import { trailSummary } from '../../lib/offroadReport'
import { ALL_ORIENTATIONS } from '../../lib/orientations'
import { useScreenLayout } from '../../hooks/useScreenLayout'
import { locale, t as tr, useLang } from '../../i18n'
import { JournalDetail } from '../Journal'
import { Ionicons, Text } from '../scaled'
import { colors } from '../ui'
import { TripFigures, TripTerrain } from './TripSummary'

const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

/** Rezumatul unui traseu salvat. Dacă ai filmat în timpul lui, de aici se ajunge la toată telemetria drumului. */
export function TrailReport({ start, end, onClose }: { start: number; end: number; onClose: () => void }) {
  useLang()
  const insets = useSafeAreaInsets()
  const { tablet, contentW } = useScreenLayout()
  const [trip, setTrip] = useState<string | null>(null)
  const trips = useMemo(() => listJournals().filter((x) => x.offroad && x.start < end && x.end > start), [start, end])
  const s = useMemo(() => trailSummary(start, trips.flatMap((x) => readJournal(x.id) ?? [])), [start, trips])
  const two = tablet && contentW >= 760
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
        {!s ? (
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
      <Modal visible={!!trip} animationType="slide" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => setTrip(null)}>
        {trip && <JournalDetail id={trip} onClose={() => setTrip(null)} onDeleted={() => (setTrip(null), onClose())} />}
      </Modal>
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
  btnText: { color: colors.text, fontWeight: '700' },
})
