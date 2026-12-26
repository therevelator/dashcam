import * as Location from 'expo-location'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Linking, Pressable, Share, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import {
  clearPotholes,
  deletePothole,
  listPotholes,
  onPotholesChanged,
  type Pothole,
  potholeLevel,
  POTHOLE_LABELS,
} from '../lib/potholes'
import { useSettings } from '../lib/settings'
import { wazeLink } from '../lib/telegram'
import { MAP_USER_AGENT } from '../lib/mapTiles'
import { colors } from './ui'
import { locale, N_, t, useLang, decSep } from '../i18n'
import { Ionicons, Text } from './scaled'

const LEVEL_COLOR = ['#f9a825', '#ef6c00', '#c62828']
const f2 = (v: number) => v.toFixed(2).replace('.', decSep())
const when = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** pe scurt, ce înseamnă șocul pentru mașină */
const IMPACT_WORDS = [N_('ușor, se simte în volan'), N_('puternic, solicită suspensia'), N_('foarte puternic, risc pentru jante și pneuri')]

/**
 * Harta gropilor simțite de accelerometru (tab „Gropi” în Clipuri). Culoarea = cât de tare a
 * fost șocul, mărimea = de câte ori ai trecut prin ea. Atingerea unei gropi deschide fișa ei:
 * forța de impact, viteza, coordonatele exacte și adresa. Hărțile vin de pe internet (OSM).
 */
export function PotholeMap() {
  useLang()
  const insets = useSafeAreaInsets()
  const s = useSettings()
  const [rev, setRev] = useState(0)
  useEffect(() => onPotholesChanged(() => setRev((r) => r + 1)), [])
  const list = useMemo(() => listPotholes(), [rev])
  const [sel, setSel] = useState<Pothole | null>(null)
  const counts = useMemo(() => {
    const c = [0, 0, 0]
    for (const p of list) c[potholeLevel(p.g)]++
    return c
  }, [list])

  const html = useMemo(() => {
    if (!list.length) return ''
    const data = JSON.stringify(list.map((p) => [p.lat, p.lon, potholeLevel(p.g), p.n]))
    return `<!DOCTYPE html><html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{height:100%;margin:0;background:#111}</style></head><body><div id="m"></div><script>
var d=${data};var col=${JSON.stringify(LEVEL_COLOR)};
var map=L.map('m',{zoomControl:false});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
var all=[],ring=null;
function pick(i){var p=d[i];
 if(ring)map.removeLayer(ring);
 ring=L.circleMarker([p[0],p[1]],{radius:Math.min(14,5+p[3]*1.5)+6,color:'#fff',weight:3,fill:false,interactive:false}).addTo(map);
 map.panTo([p[0],p[1]]);
 window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(String(i));}
for(var i=0;i<d.length;i++){(function(i){var p=d[i];all.push([p[0],p[1]]);
 L.circleMarker([p[0],p[1]],{radius:Math.min(14,5+p[3]*1.5),color:'#fff',weight:1,fillColor:col[p[2]],fillOpacity:.9}).addTo(map)
 .on('click',function(e){L.DomEvent.stopPropagation(e);pick(i)});})(i)}
map.on('click',function(){if(ring){map.removeLayer(ring);ring=null}window.ReactNativeWebView&&window.ReactNativeWebView.postMessage('-1')});
map.fitBounds(L.latLngBounds(all),{padding:[40,40],maxZoom:16});
</script></body></html>`
  }, [list])

  const clear = () =>
    Alert.alert(t('Ștergi toate gropile?'), t('{length} gropi de pe hartă.', { length: list.length }), [
      { text: t('Nu'), style: 'cancel' },
      { text: t('Șterge'), style: 'destructive', onPress: clearPotholes },
    ])

  return (
    <View style={styles.fill}>
      {list.length ? (
        <WebView
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://localhost/' }}
          style={styles.fill}
          javaScriptEnabled
          applicationNameForUserAgent={MAP_USER_AGENT}
          setSupportMultipleWindows={false}
          onMessage={(e) => {
            const i = Number(e.nativeEvent.data)
            setSel(i >= 0 ? (list[i] ?? null) : null)
          }}
        />
      ) : (
        <View style={[styles.fill, styles.center]}>
          <Text style={styles.msg}>
            {s.sensors.potholes
              ? t('Nicio groapă încă. Le simte accelerometrul cât înregistrezi la condus, peste 15 km/h.')
              : t('Harta gropilor e oprită din Setări → Jurnal și scor.')}
          </Text>
        </View>
      )}
      {sel ? (
        <PotholeCard
          p={sel}
          bottom={insets.bottom + 12}
          mph={s.speedUnit === 'mph'}
          onClose={() => setSel(null)}
          onDeleted={() => setSel(null)}
        />
      ) : (
        list.length > 0 && (
          <View style={[styles.bar, { bottom: insets.bottom + 12 }]}>
            <Text style={styles.text}>
              {list.length}{' '}{list.length === 1 ? t('groapă ·') : t('gropi ·')}{' '}<Text style={{ color: LEVEL_COLOR[2] }}>{counts[2]}{' '}{t('mari')}</Text> ·{' '}
              <Text style={{ color: LEVEL_COLOR[1] }}>{counts[1]}{' '}{t('medii')}</Text> ·{' '}
              <Text style={{ color: LEVEL_COLOR[0] }}>{counts[0]}{' '}{t('mici')}</Text>
              {'\n'}
              <Text style={styles.hint}>{t('Atinge o groapă pentru forța de impact și locul exact.')}</Text>
            </Text>
            <Pressable onPress={clear} hitSlop={10}>
              <Text style={styles.clear}>{t('Șterge')}</Text>
            </Pressable>
          </View>
        )
      )}
    </View>
  )
}

/** Fișa unei gropi: forța de impact, viteza, coordonatele exacte, adresa, trecerile. */
function PotholeCard({
  p,
  bottom,
  mph,
  onClose,
  onDeleted,
}: {
  p: Pothole
  bottom: number
  mph: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  useLang()
  const lvl = potholeLevel(p.g)
  const coords = `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`
  const [addr, setAddr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setAddr(null)
    Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lon })
      .then(([r]) => {
        if (!alive || !r) return
        const street = [r.street ?? r.name, r.streetNumber].filter(Boolean).join(' ')
        setAddr([street, r.city ?? r.subregion ?? r.district].filter(Boolean).join(', ') || null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [p.lat, p.lon])
  const spd = (kmh: number) => (mph ? `${Math.round(kmh / 1.609)} mph` : `${kmh} km/h`)
  const hits = (p.hits ?? []).filter((h) => h[0] >= 0)
  const del = () =>
    Alert.alert(t('Ștergi groapa?'), addr ?? coords, [
      { text: t('Nu'), style: 'cancel' },
      {
        text: t('Șterge'),
        style: 'destructive',
        onPress: () => {
          deletePothole(p)
          onDeleted()
        },
      },
    ])

  return (
    <View style={[styles.card, { bottom }]}>
      <View style={styles.cardHead}>
        <View style={[styles.dot, { backgroundColor: LEVEL_COLOR[lvl] }]} />
        <Text style={styles.cardTitle}>{t('Groapă')}{' '}{t(POTHOLE_LABELS[lvl])}</Text>
        <Pressable onPress={onClose} hitSlop={12}>
          <Ionicons name="close" size={22} color={colors.muted} />
        </Pressable>
      </View>

      <View style={styles.impactRow}>
        <View>
          <Text style={[styles.big, { color: LEVEL_COLOR[lvl] }]}>{f2(p.g)} g</Text>
          <Text style={styles.label}>{t('forța de impact (vertical)')}</Text>
        </View>
        <View>
          <Text style={styles.big}>{(p.g * 9.81).toFixed(1).replace('.', decSep())}</Text>
          <Text style={styles.label}>m/s²</Text>
        </View>
        {p.kmh != null && p.kmh >= 0 && (
          <View>
            <Text style={styles.big}>{spd(p.kmh)}</Text>
            <Text style={styles.label}>{t('viteza la impact')}</Text>
          </View>
        )}
      </View>
      <View style={styles.scale}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.scaleSeg, { backgroundColor: i <= lvl ? LEVEL_COLOR[i] : colors.chip }]} />
        ))}
      </View>
      <Text style={styles.label}>{t('Șoc')}{' '}{t(IMPACT_WORDS[lvl])}{t('. Praguri: mică sub 1 g, medie 1–1,6 g, mare peste 1,6 g.')}</Text>

      <Text style={styles.addr} selectable>
        {addr ?? t('Se caută adresa…')}
      </Text>
      <Text style={styles.coords} selectable>
        {coords}
      </Text>
      <Text style={styles.label}>
        {p.n} {p.n === 1 ? t('trecere') : t('treceri')}{' '}{t('· prima')}{' '}{when(p.first)}
        {p.n > 1 ? t(' · ultima {0}', { 0: when(p.last) }) : ''}
      </Text>
      {hits.length > 1 && (
        <Text style={styles.label}>
          {t('Ultimele treceri:')}{' '}{hits.map((h) => t('{g} g la {speed}', { g: f2(h[1]), speed: spd(h[0]) })).join(' · ')}
        </Text>
      )}

      <View style={styles.actions}>
        <Pressable style={styles.btn} onPress={() => void Linking.openURL(`https://www.google.com/maps?q=${p.lat},${p.lon}`)}>
          <Text style={styles.btnText}>{t('Google Maps')}</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={() => void Linking.openURL(wazeLink(p.lat, p.lon))}>
          <Text style={styles.btnText}>{t('Waze')}</Text>
        </Pressable>
        <Pressable
          style={styles.btn}
          onPress={() =>
            void Share.share({
              message: t('Groapă {0} ({1} g){2}: https://www.google.com/maps?q={lat},{lon}', { 0: t(POTHOLE_LABELS[lvl]), 1: f2(p.g), 2: addr ? `, ${addr}` : '', lat: p.lat, lon: p.lon }),
            })
          }
        >
          <Text style={styles.btnText}>{t('Trimite')}</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={del}>
          <Text style={[styles.btnText, { color: colors.accent }]}>{t('Șterge')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#111' },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  msg: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  bar: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  text: { flex: 1, color: '#fff', fontSize: 14 },
  hint: { color: colors.muted, fontSize: 12 },
  clear: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  card: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: 'rgba(32,35,40,0.96)',
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  cardTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '800' },
  impactRow: { flexDirection: 'row', gap: 22, alignItems: 'flex-end', marginTop: 4 },
  big: { color: colors.text, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  label: { color: colors.muted, fontSize: 12 },
  scale: { flexDirection: 'row', gap: 4, marginTop: 2 },
  scaleSeg: { flex: 1, height: 6, borderRadius: 3 },
  addr: { color: colors.text, fontSize: 14, fontWeight: '600', marginTop: 4 },
  coords: { color: colors.text, fontSize: 13, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  btn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: colors.chip },
  btnText: { color: colors.text, fontWeight: '700', fontSize: 13 },
})
