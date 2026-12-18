import { Ionicons } from '@expo/vector-icons'
import * as Sharing from 'expo-sharing'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { buildDayReport, buildDayZip, dayRange } from '../lib/dailyReport'
import { notify } from '../lib/events'
import { toUri } from '../lib/storage-paths'
import { colors } from './ui'
import { locale, t as tr, useLang, t } from '../i18n'

const dayLabel = (d: Date) => {
  const today = new Date()
  const diff = Math.round((dayRange(today)[0] - dayRange(d)[0]) / 86_400_000)
  if (diff === 0) return t('Azi')
  if (diff === 1) return t('Ieri')
  return d.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
}

/**
 * Raportul zilei din Călătorii: alegi ziua (doar zilele cu drumuri, ultimele 14), apoi PDF-ul
 * (hartă, scor, evenimente, gropi, aglomerat, clipuri cu ID și cod QR) sau pachetul ZIP (PDF + clipuri).
 */
export function DayReportBar({ starts }: { starts: number[] }) {
  useLang()
  const days = useMemo(() => {
    const seen = new Set<number>()
    const out: Date[] = []
    for (const t of [Date.now(), ...starts].sort((a, b) => b - a)) {
      const k = dayRange(new Date(t))[0]
      if (seen.has(k)) continue
      seen.add(k)
      out.push(new Date(k))
      if (out.length >= 14) break
    }
    return out
  }, [starts])
  const [day, setDay] = useState(0)
  const [busy, setBusy] = useState<null | 'pdf' | 'zip'>(null)
  const d = days[Math.min(day, days.length - 1)]

  const run = async (kind: 'pdf' | 'zip') => {
    if (busy) return
    setBusy(kind)
    try {
      if (kind === 'pdf') {
        const r = await buildDayReport(d)
        await Sharing.shareAsync(toUri(r.path), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: tr('Trimite raportul zilei') })
      } else {
        const uri = await buildDayZip(d)
        await Sharing.shareAsync(uri, { mimeType: 'application/zip', dialogTitle: tr('Trimite pachetul zilei') })
      }
    } catch (e) {
      notify(tr('Raportul zilei nu a ieșit: {message}', { message: (e as Error).message }), 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>{tr('Raportul zilei')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {days.map((x, i) => (
          <Pressable key={x.getTime()} onPress={() => setDay(i)} style={[styles.day, i === day && styles.dayOn]}>
            <Text style={[styles.dayText, i === day && styles.dayTextOn]}>{dayLabel(x)}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.row}>
        <Pressable style={styles.btn} onPress={() => void run('pdf')}>
          {busy === 'pdf' ? <ActivityIndicator color={colors.text} /> : <Ionicons name="document-text-outline" size={18} color={colors.text} />}
          <Text style={styles.btnText}>PDF</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={() => void run('zip')}>
          {busy === 'zip' ? <ActivityIndicator color={colors.text} /> : <Ionicons name="archive-outline" size={18} color={colors.text} />}
          <Text style={styles.btnText}>{tr('ZIP cu clipurile')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: 8, padding: 12, marginBottom: 12, gap: 8 },
  title: { color: colors.text, fontSize: 15, fontWeight: '700' },
  days: { gap: 6 },
  day: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: colors.chip },
  dayOn: { backgroundColor: colors.accent },
  dayText: { color: colors.muted, fontSize: 13, textTransform: 'capitalize' },
  dayTextOn: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.chip },
  btnText: { color: colors.text, fontWeight: '600' },
})
