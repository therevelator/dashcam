import { Ionicons } from '@expo/vector-icons'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scanPlatesAvailable } from '../../modules/dashcam-storage/src'
import { clipStats } from '../lib/clipinfo'
import { notify } from '../lib/events'
import { updateSettings, useSettings } from '../lib/settings'
import { findPlates } from '../lib/stamp'
import { type ClipTrack, trackInfo, updateTrack, type TrackInfo } from '../lib/track'
import { clipCsv } from '../lib/tripReport'
import type { Journal } from '../lib/journal'
import { AccelChart } from './AccelChart'
import { GForceSection } from './GForce'
import { RouteMap } from './RouteMap'
import { colors } from './ui'

const fmtClock = (ms: number) =>
  new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
async function shareCsv(uri: string, track: ClipTrack) {
  try {
    const f = new File(Paths.cache, nameOf(uri).replace(/\.(mp4|mov)$/i, '') + '_telemetrie.csv')
    f.write(clipCsv(track))
    await Sharing.shareAsync(f.uri, { mimeType: 'text/csv', dialogTitle: 'Telemetria clipului' })
  } catch (e) {
    notify(`Exportul telemetriei a eșuat: ${(e as Error).message}`, 'error')
  }
}

const nameOf = (uri: string) => decodeURIComponent(uri.split('/').pop() ?? '')

/** De ce nu avem date: spus pe față, cu calea fișierului căutat (pentru diagnostic). */
function whyNoData(info: TrackInfo): string {
  const file = decodeURIComponent(info.path.split('/').pop() ?? '')
  switch (info.state) {
    case 'missing':
      return (
        `Lângă clip nu există fișierul cu date (${file}). Se întâmplă la clipurile înregistrate ` +
        'înainte de funcție, la cele oprite brusc (aplicația închisă sau omorâtă în timpul înregistrării) ' +
        'sau când scrierea a eșuat. Numerele pot fi căutate oricum, mai jos.'
      )
    case 'corrupt':
      return (
        `Fișierul cu date (${file}, ${info.size ?? 0} B) e stricat: ${info.detail ?? 'nu se poate citi'}. ` +
        'Probabil aplicația s-a oprit în timp ce îl scria. La căutarea numerelor, fișierul va fi refăcut (fără GPS).'
      )
    case 'error':
      return `Fișierul cu date nu poate fi citit (${file}): ${info.detail ?? 'eroare necunoscută'}.`
    default:
      return 'Clipul nu are date GPS / senzori salvate; aici apar doar numerele găsite în el.'
  }
}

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
  const [scanError, setScanError] = useState<string | null>(null)
  const info = useMemo(() => trackInfo(uri), [uri, rev])
  const track = info.track
  // fișierul „gol” (creat doar pentru numere) nu are statistici de arătat
  const st = useMemo(() => (track && !track.bare ? clipStats(track) : null), [track])
  const plates = useMemo(() => (track?.plates ?? []).map(([ms, text]) => ({ ms, text })), [track])
  const ocr = scanPlatesAvailable()
  const mph = settings.speedUnit === 'mph'
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`

  const scan = async () => {
    setScanning(0)
    setScanError(null)
    try {
      const n = await findPlates(uri, (p) => setScanning(p))
      notify(n ? `Am găsit ${n} ${n === 1 ? 'număr' : 'numere'}` : 'Nu s-au găsit numere lizibile', 'save')
    } catch (e) {
      const msg = (e as Error).message || String(e)
      setScanError(msg)
      notify(`Căutarea numerelor a eșuat: ${msg}`, 'error')
    } finally {
      setScanning(null)
      setRev((r) => r + 1)
    }
  }
  const clearPlates = () =>
    Alert.alert('Ștergi numerele salvate pentru acest clip?', undefined, [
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
      <Text style={[styles.sub, { paddingHorizontal: 16, marginTop: 4 }]} numberOfLines={1}>
        {nameOf(uri)}
      </Text>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 30 }}>
        {track && st ? (
          <>
            <Text style={styles.sub}>
              {new Date(track.start).toLocaleString('ro-RO')} · {fmtIn(st.durationSec * 1000)}
            </Text>
            <View style={styles.grid}>
              <Stat label="Distanță" value={mph ? `${(st.distance / 1609.34).toFixed(2)} mi` : `${(st.distance / 1000).toFixed(2)} km`} />
              <Stat label="Viteză maximă" value={spd(st.maxSpeed)} />
              <Stat label="Viteză medie" value={spd(st.avgSpeed)} />
              <Stat label="În mișcare" value={`${fmtIn(st.movingSec * 1000)} din ${fmtIn(st.durationSec * 1000)}`} />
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
            {track.samples.length >= 2 && (
              <View style={styles.mapBox}>
                <RouteMap track={track} embedded />
              </View>
            )}
            {track.samples.length >= 2 && <SpeedBars track={track} mph={mph} />}
            {track.samples.length > 2 && <AccelChart route={track.samples} start={track.start} cols={60} />}
            {!!track.tele && track.tele.length > 1 && (
              <GForceSection j={{ start: track.start, tele: track.tele } as unknown as Journal} />
            )}
            {!!track.g && track.g.length > 0 && <GPeaks track={track} />}
            <View style={styles.actions}>
              <Pressable style={styles.btn} onPress={() => void shareCsv(uri, track)}>
                <Text style={styles.btnText}>Telemetrie CSV</Text>
              </Pressable>
            </View>
            {!track.tele?.length && (
              <Text style={[styles.muted, { marginTop: 6 }]}>
                Clipul nu are telemetrie pe axe (înregistrat înainte de funcție sau cu telemetria oprită): CSV-ul are doar GPS-ul.
              </Text>
            )}
            {!track.samples.length && (
              <Text style={[styles.muted, { marginTop: 8 }]}>
                Fără puncte GPS în clip (locație oprită sau fără semnal), de-aia distanța și vitezele sunt zero.
              </Text>
            )}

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
          </>
        ) : (
          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={18} color={colors.muted} />
            <Text style={[styles.muted, { flex: 1 }]}>{whyNoData(info)}</Text>
          </View>
        )}

        <Text style={styles.section}>Numere de înmatriculare</Text>
        {!settings.plates.save ? (
          <>
            <Text style={styles.muted}>
              Citirea numerelor e oprită (Setări → Numere de înmatriculare → „Salvează numerele găsite”). Numerele
              rămân doar pe telefon, lângă clip.
            </Text>
            <View style={styles.actions}>
              <Pressable
                style={styles.btn}
                onPress={() => updateSettings((x) => ({ ...x, plates: { ...x.plates, save: true } }))}
              >
                <Text style={styles.btnText}>Pornește citirea numerelor</Text>
              </Pressable>
            </View>
          </>
        ) : !ocr ? (
          <Text style={styles.muted}>
            Recunoașterea textului lipsește din această versiune (modulul nativ nu include scanPlates), deci numerele nu pot fi citite.
          </Text>
        ) : (
          <>
            <Text style={styles.muted}>Salvate doar pe telefon, lângă clip. Nu pleacă nicăieri.</Text>
            {plates.map((p, i) => (
              <Text key={`${p.ms}_${i}`} style={styles.row}>
                {fmtIn(p.ms)}  ·  {track && !track.bare ? `${fmtClock(track.start + p.ms)}  ·  ` : ''}
                <Text style={styles.plate}>{p.text}</Text>
              </Text>
            ))}
            {!track?.plates && scanning == null && (
              <Text style={[styles.muted, { marginTop: 6 }]}>Numerele nu au fost încă căutate în acest clip.</Text>
            )}
            {!!track?.plates && !plates.length && (
              <Text style={[styles.muted, { marginTop: 6 }]}>
                Nu s-au găsit numere lizibile (prea departe, neclare din cauza mișcării sau noaptea, fără lumină suficientă).
              </Text>
            )}
            {!!scanError && <Text style={[styles.muted, { color: colors.accent, marginTop: 6 }]}>Eroare: {scanError}</Text>}
            <View style={styles.actions}>
              <Pressable style={styles.btn} disabled={scanning != null} onPress={() => void scan()}>
                <Text style={styles.btnText}>
                  {scanning != null ? `Căutare… ${Math.round(scanning * 100)}%` : track?.plates ? 'Caută din nou' : 'Caută numere în clip'}
                </Text>
              </Pressable>
              {!!track?.plates && (
                <Pressable style={styles.btn} onPress={clearPlates}>
                  <Text style={[styles.btnText, { color: colors.accent }]}>Șterge numerele</Text>
                </Pressable>
              )}
            </View>
          </>
        )}
        {st && (
          <Text style={[styles.muted, { marginTop: 18 }]}>
            Datele complete (secundă cu secundă) intră în Pachetul de probă: traseu.gpx, date.csv, semne.csv
            {settings.plates.save ? ', numere.csv' : ''}.
          </Text>
        )}
      </ScrollView>
    </View>
  )
}

/** Viteza pe parcursul clipului, pe ~60 de coloane (maximul din fiecare). */
function SpeedBars({ track, mph }: { track: ClipTrack; mph: boolean }) {
  const k = mph ? 2.23694 : 3.6
  const cols = useMemo(() => {
    const n = 60
    const span = Math.max(1, track.end - track.start)
    const out = new Array<number>(n).fill(0)
    for (const s of track.samples) {
      if (s[3] < 0 || s[3] > 70) continue
      const c = Math.min(n - 1, Math.max(0, Math.floor((s[0] / span) * n)))
      out[c] = Math.max(out[c], s[3] * k)
    }
    return out
  }, [track, k])
  const max = Math.max(1, ...cols)
  return (
    <>
      <Text style={styles.section}>Viteza în clip</Text>
      <Text style={styles.muted}>
        max {Math.round(max)} {mph ? 'mph' : 'km/h'}
      </Text>
      <View style={styles.bars}>
        {cols.map((v, i) => (
          <View
            key={i}
            style={{ flex: 1, height: `${Math.max(2, (100 * v) / max)}%`, borderRadius: 1, backgroundColor: v * (mph ? 1.609 : 1) > 90 ? '#f5a524' : v * (mph ? 1.609 : 1) > 50 ? '#e8c21b' : '#3ccf6e' }}
          />
        ))}
      </View>
      <View style={styles.axis}>
        <Text style={styles.muted}>0:00</Text>
        <Text style={styles.muted}>{fmtIn(track.end - track.start)}</Text>
      </View>
    </>
  )
}

/** Cele mai mari șocuri din clip (forța g totală), cu momentul din clip și ora. */
function GPeaks({ track }: { track: ClipTrack }) {
  const top = useMemo(() => {
    const xs = [...(track.g ?? [])].sort((a, b) => b[1] - a[1])
    const out: [number, number][] = []
    for (const x of xs) {
      if (x[1] < 0.2 || out.length >= 5) break
      // un șoc = un moment: ignorăm vârfurile la mai puțin de 2 s de unul deja ales
      if (out.some((o) => Math.abs(o[0] - x[0]) < 2000)) continue
      out.push(x)
    }
    return out.sort((a, b) => a[0] - b[0])
  }, [track])
  if (!top.length) return null
  return (
    <>
      <Text style={styles.section}>Cele mai mari șocuri</Text>
      {top.map(([ms, g], i) => (
        <Text key={i} style={styles.row}>
          {fmtIn(ms)}  ·  {fmtClock(track.start + ms)}  ·  <Text style={{ fontWeight: '800' }}>{g.toFixed(2).replace('.', ',')} g</Text>
        </Text>
      ))}
    </>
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
  notice: { flexDirection: 'row', gap: 8, padding: 12, borderRadius: 10, backgroundColor: colors.chip },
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
  mapBox: { height: 190, borderRadius: 12, overflow: 'hidden', marginTop: 14 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 1, height: 70, marginTop: 4 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
})
