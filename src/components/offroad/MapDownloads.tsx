import { Ionicons } from '@expo/vector-icons'
import * as Network from 'expo-network'
import { type ComponentProps, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { errorText } from '../../lib/share'
import { notify } from '../../lib/events'
import type { Box } from '../../lib/map/geo'
import {
  checkOfflineMap,
  checkOfflineNav,
  checkOfflineRelief,
  deleteOfflineMap,
  deleteOfflineNav,
  deleteOfflineRelief,
  downloadOfflineMap,
  downloadOfflineNav,
  downloadOfflineRelief,
  type OfflineMap,
  pauseOfflineMap,
  pauseOfflineNav,
  pauseOfflineRelief,
  useOfflineMap,
  useOfflineNav,
  useOfflineRelief,
} from '../../lib/map/offline'
import { navSupported } from '../../lib/nav/engine'
import { deleteZone, downloadZone, resumeZone, useZones, zoneFits } from '../../lib/map/zones'
import { locale, t as tr, useLang } from '../../i18n'
import { colors } from '../ui'

const mb = (n: number) => `${Math.round(n / 1e6)} MB`
/** „2026-12-22” cum se scrie în limba aplicației */
const day = (v: string | number) => new Date(v).toLocaleDateString(locale())

const ask = (title: string, text: string | undefined, yes: string, onYes: () => void, destructive = false) =>
  Alert.alert(title, text, [
    { text: tr('Nu'), style: 'cancel' },
    { text: yes, style: destructive ? 'destructive' : 'default', onPress: onYes },
  ])

/** Sute de MB nu pleacă pe datele mobile fără să întrebe. */
async function withWifi(run: () => void) {
  const n = await Network.getNetworkStateAsync().catch(() => null)
  if (n?.type !== Network.NetworkStateType.CELLULAR) return run()
  ask(tr('Descarci pe datele mobile?'), tr('Harta are câteva sute de MB. Pe Wi-Fi nu consumă din abonament.'), tr('Descarcă'), run)
}

/** Hărțile de pe telefon: fișierul României și zonele din alte țări. */
export function MapDownloads({ visible }: { /** zona de pe ecran, dacă e deschisă harta */ visible?: () => Promise<Box | null> }) {
  useLang()
  const map = useOfflineMap()
  const relief = useOfflineRelief()
  const zones = useZones()
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    void checkOfflineMap()
    void checkOfflineRelief()
  }, [])

  const addZone = async () => {
    if (!visible || adding) return
    setAdding(true)
    try {
      const box = await visible()
      if (!box) return
      if (!zoneFits(box)) return notify(tr('Zona e prea mare. Apropie harta până vezi cam 70 km.'), 'error')
      await downloadZone(tr('Zona din {0}', { 0: day(Date.now()) }), box)
    } catch (e) {
      notify(tr('Zona nu s-a descărcat: {0}', { 0: errorText(e) }), 'error')
    } finally {
      setAdding(false)
    }
  }

  return (
    <View style={{ gap: 10 }}>
      <FileCard
        name={tr('România')}
        m={map}
        start={downloadOfflineMap}
        pause={pauseOfflineMap}
        remove={() => ask(tr('Ștergi harta României?'), tr('Fără ea, ecranul Offroad are hartă doar cu internet.'), tr('Șterge'), deleteOfflineMap, true)}
        about={tr('Forestiere cu gradul lor, poteci, izvoare, refugii, vaduri și curbe de nivel. Merge fără semnal. Ține aplicația deschisă cât se descarcă.')}
      />
      <FileCard
        name={tr('Relief 3D, România')}
        m={relief}
        start={downloadOfflineRelief}
        pause={pauseOfflineRelief}
        remove={() => ask(tr('Ștergi relieful?'), tr('Umbrele dealurilor de pe hartă vin atunci doar prin internet.'), tr('Șterge'), deleteOfflineRelief, true)}
        about={tr('Umbrele dealurilor și văilor, pentru harta 3D. Cu el se văd și fără semnal.')}
      />

      {navSupported() && <NavDownload />}

      {(visible || zones.length > 0) && <Text style={st.head}>{tr('Zone din alte țări')}</Text>}
      {zones.map((z) => (
        <View key={z.id} style={st.card}>
          <View style={st.row}>
            <Ionicons name={z.done ? 'checkmark-circle' : 'cloud-download-outline'} size={24} color={z.done ? colors.green : colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={st.title}>{z.name}</Text>
              <Text style={st.muted}>{z.done ? mb(z.bytes) : `${Math.round(z.percent)}% · ${mb(z.bytes)}`}</Text>
            </View>
            {!z.done && !z.error && <Icon name="play" label={tr('Continuă')} onPress={() => void resumeZone(z.id).catch((e) => notify(errorText(e), 'error'))} />}
            <Icon name="trash-outline" label={tr('Șterge')} onPress={() => ask(tr('Ștergi zona?'), undefined, tr('Șterge'), () => void deleteZone(z.id).catch((e) => notify(errorText(e), 'error')), true)} />
          </View>
          {z.error && <Text style={st.error}>{z.error}</Text>}
        </View>
      ))}
      {visible && (
        <View style={st.card}>
          <Big icon="scan-outline" text={tr('Descarcă zona de pe ecran')} busy={adding} onPress={() => void addZone()} />
          <Text style={st.muted}>{tr('Cel mult 70 pe 70 km și 50 MB odată. Hărțile altor țări nu au gradul forestierelor și nici curbe de nivel.')}</Text>
        </View>
      )}
    </View>
  )
}

/** Fișierul de rute; îl cere și ecranul de navigație. */
export function NavDownload() {
  useLang()
  const nav = useOfflineNav()
  useEffect(() => void checkOfflineNav(), [])
  return (
    <FileCard
      name={tr('Navigație, România')}
      m={nav}
      start={downloadOfflineNav}
      pause={pauseOfflineNav}
      remove={() => ask(tr('Ștergi fișierul de navigație?'), tr('Fără el nu merg căutarea, rutele și locurile de pe imaginea camerei.'), tr('Șterge'), deleteOfflineNav, true)}
      about={tr('Rute cu mașina și pe jos, trasee marcate, vârfuri, lacuri, refugii și străzi. Merge fără semnal. Se adaugă la harta de mai sus.')}
    />
  )
}

/** Un fișier de pe telefon: starea lui și butonul care se potrivește. */
function FileCard({ name, about, m, start, pause, remove }: { name: string; about: string; m: OfflineMap; start: () => Promise<void>; pause: () => void; remove: () => void }) {
  const running = !!m.job?.running
  const percent = m.job && m.job.total > 0 ? m.job.got / m.job.total : 0
  const newer = !m.job && m.file && m.latest && m.latest.version !== m.file.version ? m.latest : null
  const go = () => void withWifi(() => void start())
  return (
    <View style={st.card}>
      <View style={st.row}>
        <Ionicons name={m.file ? 'checkmark-circle' : 'map-outline'} size={24} color={m.file ? colors.green : colors.muted} />
        <View style={{ flex: 1 }}>
          <Text style={st.title}>{name}</Text>
          <Text style={st.muted}>
            {m.job
              ? running
                ? tr('se descarcă: {0} din {1}', { 0: mb(m.job.got), 1: mb(m.job.total) })
                : tr('oprită la {0} din {1}', { 0: mb(m.job.got), 1: mb(m.job.total) })
              : m.file
                ? tr('pe telefon, {0}, din {1}', { 0: mb(m.file.bytes), 1: day(m.file.version) })
                : m.latest
                  ? mb(m.latest.bytes)
                  : tr('nedescărcată')}
          </Text>
        </View>
        {(m.file || m.job) && (
          <Icon name="trash-outline" label={tr('Șterge harta')} onPress={remove} />
        )}
      </View>
      {m.job && (
        <View style={st.bar}>
          <View style={[st.fill, { width: `${Math.round(percent * 100)}%` }]} />
        </View>
      )}
      {m.error && <Text style={st.error}>{m.error}</Text>}
      {running ? (
        <Big icon="pause" text={tr('Pauză')} onPress={pause} />
      ) : m.job ? (
        <Big icon="play" text={tr('Continuă')} onPress={go} />
      ) : newer ? (
        <Big icon="refresh" text={tr('Actualizează ({0})', { 0: mb(newer.bytes) })} onPress={go} />
      ) : (
        !m.file && <Big icon="download-outline" text={tr('Descarcă')} onPress={go} />
      )}
      <Text style={st.muted}>{about}</Text>
    </View>
  )
}

type IconName = ComponentProps<typeof Ionicons>['name']

function Icon({ name, label, onPress }: { name: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ padding: 4 }}>
      <Ionicons name={name} size={21} color={colors.muted} />
    </Pressable>
  )
}

function Big({ icon, text, busy, onPress }: { icon: IconName; text: string; busy?: boolean; onPress: () => void }) {
  return (
    <Pressable disabled={busy} onPress={onPress} style={({ pressed }) => [st.big, pressed && { opacity: 0.6 }]}>
      {busy ? <ActivityIndicator color={colors.text} /> : <Ionicons name={icon} size={20} color={colors.text} />}
      <Text style={st.bigText}>{text}</Text>
    </Pressable>
  )
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  head: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: 6 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.orange, fontSize: 13, fontWeight: '600' },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.chip, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.green },
  big: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 10, backgroundColor: colors.chip },
  bigText: { color: colors.text, fontSize: 15, fontWeight: '700' },
})
