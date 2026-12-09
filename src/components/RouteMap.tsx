import { Ionicons } from '@expo/vector-icons'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { getSettings } from '../lib/settings'
import { readTrack, type ClipTrack } from '../lib/track'

/** distanța în metri între două puncte (haversine) */
function dist(a: [number, number], b: [number, number]) {
  const R = 6371000
  const rad = Math.PI / 180
  const dLat = (b[0] - a[0]) * rad
  const dLon = (b[1] - a[1]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function summary(t: ClipTrack) {
  const pts = t.samples.map((s) => [s[1], s[2]] as [number, number])
  let meters = 0
  for (let i = 1; i < pts.length; i++) meters += dist(pts[i - 1], pts[i])
  const maxSpd = Math.max(0, ...t.samples.map((s) => s[3]))
  return { pts, meters, maxSpd }
}

/**
 * Traseul clipului pe hartă (OpenStreetMap + Leaflet într-un WebView). Hărțile se încarcă de
 * pe internet; traseul în sine vine din fișierul .json salvat lângă clip.
 */
export function RouteMap({ uri, track: given, onClose }: { uri?: string; track?: ClipTrack; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const track = useMemo(() => given ?? (uri ? readTrack(uri) : null), [uri, given])
  const info = useMemo(() => (track ? summary(track) : null), [track])
  const mph = getSettings().speedUnit === 'mph'

  const html = useMemo(() => {
    if (!track || !info) return ''
    // viteza pe fiecare punct colorează linia: verde încet, roșu repede
    const data = JSON.stringify(track.samples.map((s) => [s[1], s[2], s[3]]))
    return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{height:100%;margin:0;background:#111}</style></head><body><div id="m"></div><script>
var d=${data};
var map=L.map('m',{zoomControl:false,attributionControl:true});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
function col(v){var k=Math.max(0,Math.min(1,(v*3.6)/130));var r=Math.round(60+195*k),g=Math.round(200-150*k);return 'rgb('+r+','+g+',70)'}
for(var i=1;i<d.length;i++){L.polyline([[d[i-1][0],d[i-1][1]],[d[i][0],d[i][1]]],{color:col(d[i][2]),weight:6,opacity:.9}).addTo(map)}
var all=d.map(function(p){return [p[0],p[1]]});
L.circleMarker(all[0],{radius:8,color:'#fff',fillColor:'#2e7d32',fillOpacity:1}).addTo(map).bindTooltip('Start');
L.circleMarker(all[all.length-1],{radius:8,color:'#fff',fillColor:'#c62828',fillOpacity:1}).addTo(map).bindTooltip('Sfârșit');
map.fitBounds(L.latLngBounds(all),{padding:[40,40],maxZoom:17});
</script></body></html>`
  }, [track, info])

  const start = track ? new Date(track.start).toLocaleString('ro-RO') : ''
  const km = info ? (mph ? info.meters / 1609.34 : info.meters / 1000) : 0
  const vmax = info ? Math.round(info.maxSpd * (mph ? 2.23694 : 3.6)) : 0

  return (
    <View style={styles.fill}>
      {track && info && info.pts.length >= 2 ? (
        <WebView
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://localhost/' }}
          style={styles.fill}
          javaScriptEnabled
          setSupportMultipleWindows={false}
        />
      ) : (
        <View style={[styles.fill, styles.center]}>
          <Text style={styles.msg}>Clipul nu are traseu GPS salvat.</Text>
        </View>
      )}
      <View style={[styles.bar, { top: insets.top + 12, left: insets.left + 12, right: insets.right + 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{start}</Text>
          {info && (
            <Text style={styles.hint}>
              {km.toFixed(km < 10 ? 2 : 1)} {mph ? 'mi' : 'km'} · max {vmax} {mph ? 'mph' : 'km/h'} · {info.pts.length}{' '}
              puncte
            </Text>
          )}
        </View>
        <Pressable onPressIn={onClose} hitSlop={16} style={styles.close}>
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#111' },
  center: { alignItems: 'center', justifyContent: 'center' },
  msg: { color: '#aaa', fontSize: 15 },
  bar: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  title: { color: '#fff', fontSize: 15, fontWeight: '700' },
  hint: { color: '#ccc', fontSize: 12, marginTop: 2 },
  close: { padding: 4 },
})
