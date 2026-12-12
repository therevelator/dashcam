import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { clearPotholes, listPotholes, onPotholesChanged, potholeLevel, POTHOLE_LABELS } from '../lib/potholes'
import { useSettings } from '../lib/settings'
import { colors } from './ui'

const LEVEL_COLOR = ['#f9a825', '#ef6c00', '#c62828']

/**
 * Harta gropilor simțite de accelerometru (tab „Gropi” în Clipuri). Culoarea = cât de tare a
 * fost șocul, mărimea = de câte ori ai trecut prin ea. Hărțile vin de pe internet (OSM).
 */
export function PotholeMap() {
  const insets = useSafeAreaInsets()
  const s = useSettings()
  const [rev, setRev] = useState(0)
  useEffect(() => onPotholesChanged(() => setRev((r) => r + 1)), [])
  const list = useMemo(() => listPotholes(), [rev])
  const counts = useMemo(() => {
    const c = [0, 0, 0]
    for (const p of list) c[potholeLevel(p.g)]++
    return c
  }, [list])

  const html = useMemo(() => {
    if (!list.length) return ''
    const data = JSON.stringify(
      list.map((p) => [p.lat, p.lon, potholeLevel(p.g), p.n, p.g, new Date(p.last).toLocaleDateString('ro-RO')]),
    )
    return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{height:100%;margin:0;background:#111}</style></head><body><div id="m"></div><script>
var d=${data};var col=${JSON.stringify(LEVEL_COLOR)};var lab=${JSON.stringify(POTHOLE_LABELS)};
var map=L.map('m',{zoomControl:false});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
var all=[];
for(var i=0;i<d.length;i++){var p=d[i];all.push([p[0],p[1]]);
L.circleMarker([p[0],p[1]],{radius:Math.min(14,5+p[3]*1.5),color:'#fff',weight:1,fillColor:col[p[2]],fillOpacity:.9}).addTo(map)
.bindPopup('Groapă '+lab[p[2]]+' ('+p[4].toFixed(2)+' g)<br>'+p[3]+(p[3]==1?' trecere':' treceri')+' · ultima '+p[5]+'<br><a href="https://www.google.com/maps?q='+p[0]+','+p[1]+'">Google Maps</a>');}
map.fitBounds(L.latLngBounds(all),{padding:[40,40],maxZoom:16});
</script></body></html>`
  }, [list])

  const clear = () =>
    Alert.alert('Ștergi toate gropile?', `${list.length} gropi de pe hartă.`, [
      { text: 'Nu', style: 'cancel' },
      { text: 'Șterge', style: 'destructive', onPress: clearPotholes },
    ])

  return (
    <View style={styles.fill}>
      {list.length ? (
        <WebView
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://localhost/' }}
          style={styles.fill}
          javaScriptEnabled
          setSupportMultipleWindows={false}
        />
      ) : (
        <View style={[styles.fill, styles.center]}>
          <Text style={styles.msg}>
            {s.sensors.potholes
              ? 'Nicio groapă încă. Le simte accelerometrul cât înregistrezi la condus, peste 15 km/h.'
              : 'Harta gropilor e oprită din Setări → Senzori.'}
          </Text>
        </View>
      )}
      {list.length > 0 && (
        <View style={[styles.bar, { bottom: insets.bottom + 12 }]}>
          <Text style={styles.text}>
            {list.length} gropi · <Text style={{ color: LEVEL_COLOR[2] }}>{counts[2]} mari</Text> ·{' '}
            <Text style={{ color: LEVEL_COLOR[1] }}>{counts[1]} medii</Text> ·{' '}
            <Text style={{ color: LEVEL_COLOR[0] }}>{counts[0]} mici</Text>
          </Text>
          <Pressable onPress={clear} hitSlop={10}>
            <Text style={styles.clear}>Șterge</Text>
          </Pressable>
        </View>
      )}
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
  clear: { color: colors.accent, fontSize: 14, fontWeight: '700' },
})
