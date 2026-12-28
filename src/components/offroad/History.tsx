import { useMemo, useState } from 'react'
import { Alert, Modal, Pressable, StyleSheet, View } from 'react-native'
import { useOffroadState } from '../../hooks/useOffroad'
import { deleteJournal, type JournalIndexItem, listJournals } from '../../lib/journal'
import { deleteTrail, fmtAlt, fmtDist, importTrail, loadOffroad, readTrail, savedTrails, shareTrail, type TrailInfo } from '../../lib/offroad'
import type { TrailPoint } from '../../lib/offroadCore'
import { ALL_ORIENTATIONS } from '../../lib/orientations'
import { formatDuration } from '../../lib/trip'
import { locale, t as tr, useLang } from '../../i18n'
import { Ionicons, Text } from '../scaled'
import { colors } from '../ui'
import { TrailReport } from './TrailReport'

const DAY_MS = 86_400_000
const PERIODS = [30, 60, 90, 0]

interface Entry {
  start: number
  end: number
  /** după ce se așază în listă: ora traseului sau, la unul adus, când a fost adus */
  at: number
  meters: number
  /** traseul salvat; lipsește la un drum offroad filmat fără traseu */
  trail?: TrailInfo
  journals: JournalIndexItem[]
}

/** Traseele salvate, plus drumurile offroad filmate fără traseu, cele mai noi primele. */
function entries(): Entry[] {
  loadOffroad()
  const journals = listJournals().filter((x) => x.offroad)
  const trails: Entry[] = savedTrails().map((t) => ({ start: t.start, end: t.end, at: t.added ?? t.start, meters: t.meters, trail: t, journals: journals.filter((x) => x.start < t.end && x.end > t.start) }))
  const used = new Set(trails.flatMap((x) => x.journals.map((j) => j.id)))
  const rest = journals.filter((x) => !used.has(x.id)).map((x): Entry => ({ start: x.start, end: x.end, at: x.start, meters: x.distance, journals: [x] }))
  return [...trails, ...rest].sort((a, b) => b.at - a.at)
}

/**
 * Istoricul Offroad, separat de Călătorii: traseele din ultimele 30 / 60 / 90 de zile, cu rezumatul
 * complet, GPX și ștergere. Pe ecranul Offroad are și harta și întoarcerea pe traseu.
 */
export function TrailHistory({ onMap, onBacktrack, onFollow }: { onMap?: (pts: readonly TrailPoint[]) => void; onBacktrack?: (pts: readonly TrailPoint[]) => void; /** în sensul în care a fost făcut */ onFollow?: (pts: readonly TrailPoint[]) => void }) {
  useLang()
  useOffroadState()
  const [days, setDays] = useState(30)
  const [report, setReport] = useState<Entry | null>(null)
  const [rev, setRev] = useState(0)
  const [busy, setBusy] = useState(false)
  const bring = () => {
    if (busy) return
    setBusy(true)
    void importTrail().finally(() => setBusy(false))
  }
  const saved = savedTrails()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(entries, [saved, rev])
  const list = days ? all.filter((x) => x.at >= Date.now() - days * DAY_MS) : all
  // un traseu adus de la altcineva nu intră în kilometrii tăi
  const mine = list.filter((x) => !x.trail?.added)
  const climb = mine.reduce((a, x) => a + (x.trail?.climb ?? 0), 0)

  const remove = (x: Entry) =>
    Alert.alert(tr('Ștergi traseul?'), x.trail?.added ? undefined : tr('Dispare cu tot cu rezumatul lui. Clipurile filmate rămân în Clipuri → Offroad.'), [
      { text: tr('Nu'), style: 'cancel' },
      {
        text: tr('Șterge'),
        style: 'destructive',
        onPress: () => {
          x.journals.forEach((j) => deleteJournal(j.id))
          if (x.trail) deleteTrail(x.trail.start)
          setRev((r) => r + 1)
        },
      },
    ])

  return (
    <View style={{ gap: 8 }}>
      <View style={st.chips}>
        {PERIODS.map((d) => (
          <Pressable key={d} onPress={() => setDays(d)} accessibilityRole="button" accessibilityState={{ selected: d === days }} style={[st.chip, d === days && st.chipOn]}>
            <Text style={[st.chipText, d === days && st.chipTextOn]}>{d ? tr('{0} de zile', { 0: d }) : tr('Toate')}</Text>
          </Pressable>
        ))}
      </View>
      <Act icon="download-outline" text={busy ? tr('Se citește…') : tr('Adu un traseu GPX')} onPress={bring} />
      {mine.length > 0 && (
        <View style={st.totals}>
          <Total label={tr('Trasee')} value={String(mine.length)} />
          <Total label={tr('Distanță')} value={fmtDist(mine.reduce((a, x) => a + x.meters, 0))} />
          <Total label={tr('Urcare')} value={fmtAlt(climb)} />
        </View>
      )}
      {!list.length && <Text style={st.muted}>{all.length ? tr('Niciun traseu în perioada asta.') : tr('Niciun traseu încă. Se salvează când apeși Încheie în Offroad.')}</Text>}
      {list.map((x) => (
        <View key={x.start} style={st.item}>
          <Pressable style={({ pressed }) => [st.main, pressed && { opacity: 0.6 }]} onPress={() => (x.trail?.added ? onMap?.(readTrail(x.start)) : setReport(x))} accessibilityLabel={x.trail?.added ? tr('Hartă') : tr('Rezumat')}>
            <View style={{ flex: 1 }}>
              <Text style={st.title}>{x.trail?.added ? x.trail.name : new Date(x.start).toLocaleString(locale(), { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</Text>
              <Text style={st.muted}>
                {fmtDist(x.meters)} · {x.trail?.added ? tr('adus din GPX') : formatDuration(x.end - x.start - (x.trail?.pausedMs ?? 0))}
                {x.trail ? ` · ↗ ${fmtAlt(x.trail.climb)}` : ''}
              </Text>
            </View>
            {(!x.trail?.added || onMap) && <Ionicons name="chevron-forward" size={20} color={colors.muted} />}
          </Pressable>
          <View style={st.actions}>
            {x.trail && onMap && <Act icon="map-outline" text={tr('Hartă')} onPress={() => onMap(readTrail(x.start))} />}
            {x.trail && onBacktrack && <Act icon="return-up-back" text={tr('Înapoi pe el')} onPress={() => onBacktrack(readTrail(x.start))} />}
            {x.trail && onFollow && <Act icon="trending-up" text={tr('Urmează-l')} onPress={() => onFollow(readTrail(x.start))} />}
            {x.trail && <Act icon="share-outline" text="GPX" onPress={() => void shareTrail(readTrail(x.start))} />}
            <Act icon="trash-outline" text={tr('Șterge')} onPress={() => remove(x)} />
          </View>
        </View>
      ))}
      <Modal visible={!!report} animationType="slide" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => setReport(null)}>
        {report && (
          <TrailReport
            start={report.start}
            end={report.end}
            onBack={
              report.trail && onBacktrack
                ? (pts) => {
                    setReport(null)
                    onBacktrack(pts)
                  }
                : undefined
            }
            onClose={() => {
              setReport(null)
              setRev((r) => r + 1)
            }}
          />
        )}
      </Modal>
    </View>
  )
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={st.muted}>{label}</Text>
      <Text style={st.big} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  )
}

function Act({ icon, text, onPress }: { icon: 'map-outline' | 'download-outline' | 'trending-up' | 'return-up-back' | 'share-outline' | 'trash-outline'; text: string; onPress: () => void }) {
  return (
    <Pressable hitSlop={4} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [st.act, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={18} color={colors.text} />
      <Text style={st.actText}>{text}</Text>
    </Pressable>
  )
}

const st = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: colors.chip },
  chipOn: { backgroundColor: colors.text },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: colors.header, fontWeight: '700' },
  totals: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 10, backgroundColor: colors.card },
  big: { color: colors.text, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  muted: { color: colors.muted, fontSize: 13 },
  item: { borderRadius: 10, backgroundColor: colors.card, padding: 12, gap: 10 },
  main: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  act: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.chip },
  actText: { color: colors.text, fontSize: 13, fontWeight: '600' },
})
