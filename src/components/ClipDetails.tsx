import { Ionicons } from '@expo/vector-icons'
import { useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scanPlatesAvailable } from '../../modules/dashcam-storage/src'
import { clipStats } from '../lib/clipinfo'
import { notify } from '../lib/events'
import { useSettings } from '../lib/settings'
import { findPlates } from '../lib/stamp'
import { readTrack, updateTrack } from '../lib/track'
import { colors } from './ui'

const fmtClock = (ms: number) =>
  new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const fmtIn = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Datele clipului, fără să-l deschidem: din fișierul de traseu salvat lângă el (JSON).
 * Distanță, viteze, altitudine, pantă, forță g, timp peste limită, semnele văzute și,
 * dacă e pornit din Setări, numerele de înmatriculare găsite în clip.
 */
export function ClipDetails({ uri, onClose }: { uri: string; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const settings = useSettings()
  const [rev, setRev] = useState(0)
  const [scanning, setScanning] = useState<number | null>(null)
  const track = useMemo(() => readTrack(uri), [uri, rev])
  const st = useMemo(() => (track ? clipStats(track) : null), [track])
  const mph = settings.speedUnit === 'mph'
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`

  const scan = async () => {
    setScanning(0)
    try {
      const n = await findPlates(uri, (p) => setScanning(p))
      notify(n ? `Am găsit ${n} ${n === 1 ? 'număr' : 'numere'}` : 'N-am găsit numere lizibile', 'save')
    } catch (e) {
      notify(`Căutarea numerelor a eșuat: ${(e as Error).message}`, 'error')
    } finally {
      setScanning(null)
      setRev((r) => r + 1)
    }
  }
  const clearPlates = () =>
    Alert.alert('Ștergi numerele salvate pentru clipul ăsta?', undefined, [
      { text: 'Nu', style: 'cancel' },
      {
        text: 'Șterge',
        style: 'destructive',
        onPress: () => {
          updateTrack(uri, { plates: undefined })
          setRev((r) => r + 1)
        },
      },
    ])

  return (
    <View style={[styles.fill, { paddingTop: insets.top + 8, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={styles.header}>
        <Pressable hitSlop={10} onPress={onClose}>
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Detalii clip</Text>
      </View>
      {!track || !st ? (
        <Text style={styles.empty}>Clipul nu are date salvate (GPS / senzori).</Text>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }}>
          <Text style={styles.sub}>
            {new Date(track.start).toLocaleString('ro-RO')} · {fmtIn(st.durationSec * 1000)}
          </Text>
          <View style={styles.grid}>
            <Stat label="Distanță" value={mph ? `${(st.distance / 1609.34).toFixed(2)} mi` : `${(st.distance / 1000).toFixed(2)} km`} />
            <Stat label="Viteză maximă" value={spd(st.maxSpeed)} />
            <Stat label="Viteză medie" value={spd(st.avgSpeed)} />
            {st.gMax != null && <Stat label="Forță g maximă" value={`${st.gMax.toFixed(2)} g`} />}
            {st.altMin != null && st.altMax != null && (
              <Stat label="Altitudine" value={`${Math.round(st.altMin)}–${Math.round(st.altMax)} m`} />
            )}
            {st.altMin != null && <Stat label="Urcare / coborâre" value={`${Math.round(st.climb)} / ${Math.round(st.descent)} m`} />}
            {st.gradeUp != null && (
              <Stat label="Panta maximă" value={`+${Math.round(st.gradeUp)}% / ${Math.round(st.gradeDown ?? 0)}%`} />
            )}
            <Stat
              label="Peste limită"
              value={st.overLimitSec > 0 ? `${st.overLimitSec} s (max +${Math.round(st.maxOverKmh)})` : '—'}
            />
          </View>

          <Text style={styles.section}>Semne de circulație</Text>
          {st.signs.length ? (
            st.signs.map((s, i) => (
              <Text key={`${s.ms}_${i}`} style={styles.row}>
                {fmtIn(s.ms)}  ·  {fmtClock(track.start + s.ms)}  ·  {s.label}
              </Text>
            ))
          ) : (
            <Text style={styles.muted}>Niciun semn recunoscut în clip.</Text>
          )}

          {settings.plates.save && (
            <>
              <Text style={styles.section}>Numere de înmatriculare</Text>
              <Text style={styles.muted}>Salvate doar pe telefon, lângă clip. Nu pleacă nicăieri.</Text>
              {st.plates.map((p, i) => (
                <Text key={`${p.ms}_${i}`} style={styles.row}>
                  {fmtIn(p.ms)}  ·  {fmtClock(track.start + p.ms)}  ·  <Text style={styles.plate}>{p.text}</Text>
                </Text>
              ))}
              {track.plates && !st.plates.length && <Text style={styles.muted}>N-am găsit numere lizibile.</Text>}
              <View style={styles.actions}>
                {scanPlatesAvailable() && (
                  <Pressable style={styles.btn} disabled={scanning != null} onPress={() => void scan()}>
                    <Text style={styles.btnText}>
                      {scanning != null ? `Caut… ${Math.round(scanning * 100)}%` : track.plates ? 'Caută din nou' : 'Caută numere în clip'}
                    </Text>
                  </Pressable>
                )}
                {!!track.plates && (
                  <Pressable style={styles.btn} onPress={clearPlates}>
                    <Text style={[styles.btnText, { color: colors.accent }]}>Șterge numerele</Text>
                  </Pressable>
                )}
              </View>
            </>
          )}
          <Text style={[styles.muted, { marginTop: 18 }]}>
            Datele complete (secundă cu secundă) intră în Pachetul de probă: traseu.gpx, date.csv, semne.csv
            {settings.plates.save ? ', numere.csv' : ''}.
          </Text>
        </ScrollView>
      )}
    </View>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 13 },
  empty: { color: colors.muted, padding: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 },
  stat: { width: 150 },
  statValue: { color: colors.text, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statLabel: { color: colors.muted, fontSize: 12 },
  section: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 20, marginBottom: 6 },
  row: { color: colors.text, fontSize: 14, paddingVertical: 3, fontVariant: ['tabular-nums'] },
  plate: { fontWeight: '800', letterSpacing: 1 },
  muted: { color: colors.muted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  btn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.chip },
  btnText: { color: colors.text, fontWeight: '700' },
})
