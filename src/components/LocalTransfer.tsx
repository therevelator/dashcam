import { Ionicons } from '@expo/vector-icons'
import { File, Paths } from 'expo-file-system'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, Modal, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  hotspotAvailable,
  localServerAvailable,
  localServerInfo,
  makeQr,
  onServerStopped,
  startHotspot,
  startLocalServer,
  stopHotspot,
  stopLocalServer,
  wifiQrText,
  type LocalServerInfo,
} from '../../modules/dashcam-storage/src'
import { journalEvent } from '../lib/journal'
import { pushServerStatus } from '../lib/remote'
import { getSettings } from '../lib/settings'
import { allImpactDirs, allLoopDirs, allSavedDirs, toPath } from '../lib/storage'
import { colors, Header, TextButton } from './ui'

function folders() {
  const out: { label: string; path: string }[] = []
  const add = (label: string, dirs: { uri: string; exists: boolean }[]) =>
    dirs.forEach((d, i) => {
      if (d.exists) out.push({ label: dirs.length > 1 && i > 0 ? `${label} (card)` : label, path: toPath(d.uri) })
    })
  add('Impact', allImpactDirs())
  add('Salvate', allSavedDirs())
  add('Buclă', allLoopDirs())
  const journal = new File(Paths.document, 'journal')
  out.push({ label: 'Jurnal (călătorii)', path: toPath(journal.uri) })
  return out
}

const qrFile = (name: string) => toPath(new File(Paths.cache, `qr_${name}.png`).uri)

export function LocalTransfer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const [info, setInfo] = useState<LocalServerInfo | null>(() => localServerInfo())
  const [wifi, setWifi] = useState<{ ssid: string; password: string | null } | null>(null)
  const [busy, setBusy] = useState<'server' | 'hotspot' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [qrStamp, setQrStamp] = useState(0)

  const url = info?.addresses[0] ? `http://${info.addresses[0]}:${info.port}/?t=${info.token}` : null

  useEffect(() => onServerStopped((reason) => {
    if (reason === 'restart') return
    setInfo(null)
    setWifi(null)
    pushServerStatus(false)
    if (reason === 'idle') setError('Serverul s-a oprit singur după pauza setată.')
  }), [])

  // adresele apar cu o mică întârziere după ce pornește hotspot-ul / se conectează Wi‑Fi-ul
  useEffect(() => {
    if (!visible || !info) return
    const t = setInterval(() => {
      const i = localServerInfo()
      if (!i) return setInfo(null)
      setInfo((old) => (old && old.addresses.join() === i.addresses.join() && old.requests === i.requests ? old : i))
    }, 2500)
    return () => clearInterval(t)
  }, [visible, info])

  useEffect(() => {
    if (url) makeQr(url, qrFile('url'))
    if (wifi) makeQr(wifiQrText(wifi.ssid, wifi.password), qrFile('wifi'))
    setQrStamp(Date.now())
  }, [url, wifi])

  const start = useCallback(() => {
    setError(null)
    setBusy('server')
    try {
      const i = startLocalServer(folders(), getSettings().remote.transferIdleMin)
      setInfo(i)
      pushServerStatus(true)
      journalEvent('info', 'Transfer local pornit')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }, [])

  const stop = useCallback(() => {
    stopLocalServer()
    stopHotspot()
    pushServerStatus(false)
    setInfo(null)
    setWifi(null)
  }, [])

  const hotspot = useCallback(async () => {
    setError(null)
    setBusy('hotspot')
    try {
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        const r = await PermissionsAndroid.request('android.permission.NEARBY_WIFI_DEVICES' as never)
        if (r !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Fără permisiunea „Dispozitive din apropiere” nu pot porni hotspot-ul.')
      }
      const h = await startHotspot()
      setWifi({ ssid: h.ssid, password: h.password })
      if (!localServerInfo()) start()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }, [start])

  const canHotspot = hotspotAvailable() && Platform.OS === 'android' && Platform.Version >= 26

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={[styles.fill, { paddingTop: insets.top }]}>
        <Header title="Transfer local" onBack={onClose} />
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}>
          {!localServerAvailable() ? (
            <Text style={styles.p}>Transferul local merge deocamdată doar pe Android. Pe iPhone folosește Trimite din Clipuri.</Text>
          ) : (
            <>
              <Text style={styles.p}>
                Fără internet. Alt dispozitiv (laptop, telefon, tabletă) intră pe același Wi‑Fi cu telefonul sau pe hotspot-ul lui și deschide pagina în
                browser. Acolo vede clipurile, le descarcă (cu reluare) și are butoanele „Clipește” și „Salvează”.
              </Text>

              {!info ? (
                <View style={styles.actions}>
                  <Big icon="wifi" title="Pornește (același Wi‑Fi)" onPress={start} busy={busy === 'server'} />
                  {canHotspot ? (
                    <Big icon="radio-outline" title="Pornește cu hotspot propriu" onPress={hotspot} busy={busy === 'hotspot'} />
                  ) : (
                    <Text style={styles.hint}>
                      Pe Android 7 telefonul nu poate face singur hotspot-ul: pornește „Hotspot” din setările telefonului, apoi „Pornește (același Wi‑Fi)”.
                    </Text>
                  )}
                </View>
              ) : (
                <>
                  {wifi && (
                    <View style={styles.card}>
                      <Text style={styles.step}>1. Conectează-te la Wi‑Fi-ul telefonului</Text>
                      <Image source={{ uri: `file://${qrFile('wifi')}?${qrStamp}` }} style={styles.qr} />
                      <Text style={styles.mono}>Rețea: {wifi.ssid}</Text>
                      {wifi.password ? <Text style={styles.mono}>Parolă: {wifi.password}</Text> : null}
                      <Text style={styles.hint}>Camera iPhone/Android citește codul direct. Pe laptop scrie numele și parola. Rețeaua n-are internet, e normal.</Text>
                    </View>
                  )}
                  <View style={styles.card}>
                    <Text style={styles.step}>{wifi ? '2. ' : ''}Deschide pagina</Text>
                    {url ? (
                      <>
                        <Image source={{ uri: `file://${qrFile('url')}?${qrStamp}` }} style={styles.qr} />
                        <Text style={styles.mono} selectable>
                          {url}
                        </Text>
                        {info.addresses.length > 1 && (
                          <Text style={styles.hint}>
                            Alte adrese ale telefonului: {info.addresses.slice(1).map((a) => `${a}:${info.port}`).join(', ')}
                          </Text>
                        )}
                        <Text style={styles.hint}>
                          Linkul conține cheia de acces (nouă la fiecare pornire). Nu-l trimite nimănui. Cereri până acum: {info.requests ?? 0}.
                        </Text>
                      </>
                    ) : (
                      <Text style={styles.hint}>Telefonul nu e pe nicio rețea Wi‑Fi încă. Conectează-l la Wi‑Fi sau pornește hotspot-ul.</Text>
                    )}
                  </View>
                  <View style={styles.actions}>
                    {!wifi && canHotspot && <Big icon="radio-outline" title="Folosește hotspot propriu" onPress={hotspot} busy={busy === 'hotspot'} />}
                    <TextButton title="Oprește transferul" danger onPress={stop} />
                  </View>
                  <Text style={styles.hint}>
                    Se oprește singur după {getSettings().remote.transferIdleMin} min fără nicio cerere. Merge cât DashCam e deschis.
                  </Text>
                </>
              )}
              {error && <Text style={styles.error}>{error}</Text>}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}

function Big({ icon, title, onPress, busy }: { icon: 'wifi' | 'radio-outline'; title: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={busy} style={({ pressed }) => [styles.big, { opacity: pressed || busy ? 0.6 : 1 }]}>
      {busy ? <ActivityIndicator color={colors.text} /> : <Ionicons name={icon} size={22} color={colors.text} />}
      <Text style={styles.bigText}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 16, gap: 14 },
  p: { color: colors.text, fontSize: 15, lineHeight: 21 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.accent, fontSize: 14 },
  actions: { gap: 10 },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, gap: 8, alignItems: 'center' },
  step: { color: colors.text, fontSize: 16, fontWeight: '600', alignSelf: 'flex-start' },
  qr: { width: 240, height: 240, backgroundColor: '#fff', borderRadius: 8 },
  mono: { color: colors.text, fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }), fontSize: 13 },
  big: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.chip, borderRadius: 12, padding: 14 },
  bigText: { color: colors.text, fontSize: 16 },
})
