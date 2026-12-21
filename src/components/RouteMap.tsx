import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { getSettings } from '../lib/settings'
import { cleanRoute } from '../lib/routeStats'
import { readTrack, type ClipTrack } from '../lib/track'
import { locale, t as tr, useLang } from '../i18n'

/** serverele OpenStreetMap cer ca aplicația să se prezinte; altfel pot refuza bucățile de hartă */
export const MAP_USER_AGENT = `DashCam/${Constants.expoConfig?.version ?? '1.0'}`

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
  // fără Math.max(...): un drum de 8 h are ~29 000 de puncte
  const maxSpd = t.samples.reduce((a, s) => Math.max(a, s[3]), 0)
  return { pts, meters, maxSpd }
}

/** un punct marcat pe traseu (impact, frânare, oprire, clip…) */
export interface MapMarker {
  lat: number
  lon: number
  color: string
  /** textul din bula de la atingere */
  label: string
  /** marcaj mare (ex. viteza maximă) */
  big?: boolean
  /** romb în loc de cerc (gropile), să nu se confunde cu evenimentele */
  diamond?: boolean
}

/** o porțiune evidențiată pe traseu (ex. aglomerație): ms de la startul traseului */
export interface MapSegment {
  from: number
  to: number
  color: string
  label: string
}

/**
 * Traseul clipului pe hartă (OpenStreetMap + Leaflet într-un WebView). Hărțile se încarcă de
 * pe internet; traseul în sine vine din fișierul .json salvat lângă clip.
 */
export function RouteMap({
  uri,
  track: given,
  onClose,
  markers,
  segments,
  embedded,
}: {
  uri?: string
  track?: ClipTrack
  onClose?: () => void
  markers?: MapMarker[]
  segments?: MapSegment[]
  /** hartă mică în pagină: fără gesturi (le-ar fura derularea), fără bara de sus */
  embedded?: boolean
}) {
  useLang()
  const insets = useSafeAreaInsets()
  // fără punctele stricate (0,0 / salturi de GPS): altfel harta încadrează o zonă goală
  const track = useMemo(() => {
    const t = given ?? (uri ? readTrack(uri) : null)
    return t ? { ...t, samples: cleanRoute(t.samples) } : null
  }, [uri, given])
  const info = useMemo(() => (track ? summary(track) : null), [track])
  const mph = getSettings().speedUnit === 'mph'

  const html = useMemo(() => {
    if (!track || !info) return ''
    // viteza pe fiecare punct colorează linia: verde încet, roșu repede
    // trasee lungi (8 h = 28 800 de puncte): rărim la ~4000, linia arată la fel
    const step = Math.max(1, Math.ceil(track.samples.length / 4000))
    const pts = track.samples.filter((_, i) => i % step === 0 || i === track.samples.length - 1)
    const data = JSON.stringify(pts.map((s) => [s[1], s[2], s[3]]))
    // porțiunile evidențiate: din probele complete (nu rărite), ca să urmeze exact drumul
    const seg = JSON.stringify(
      (segments ?? []).map((g) => {
        const xs = track.samples.filter((p) => p[0] >= g.from && p[0] <= g.to)
        const k = Math.max(1, Math.ceil(xs.length / 600))
        return [xs.filter((_, i) => i % k === 0 || i === xs.length - 1).map((p) => [p[1], p[2]]), g.color, g.label]
      }),
    ).replace(/</g, '\\u003c')
    const mk = JSON.stringify(
      (markers ?? []).filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lon)).map((m) => [m.lat, m.lon, m.color, m.label, m.big ? 1 : 0, m.diamond ? 1 : 0]),
    ).replace(/</g, '\\u003c')
    const opts = embedded
      ? "{zoomControl:false,attributionControl:true,dragging:false,touchZoom:false,doubleClickZoom:false,scrollWheelZoom:false,boxZoom:false,keyboard:false,tap:false}"
      : '{zoomControl:false,attributionControl:true}'
    // Fără Leaflet (fără internet), plain() desenează măcar traseul.
    // WebView-ul poate porni cu înălțimea 0 (în pagină / în animația Modal-ului): Leaflet ar încadra
    // greșit și ar rămâne pe o zonă goală. Reîncadrăm (fit) când primește mărimea reală, dacă nu l-a atins nimeni.
    return `<!DOCTYPE html><html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" onerror="this.onerror=null;this.href='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>if(!window.L)document.write('<script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"><\\/script>')</script>
<style>#msg{display:none;position:absolute;left:0;right:0;bottom:22px;z-index:1000;text-align:center;pointer-events:none;font:12px sans-serif;color:#cfd3d8}html,body,#m{height:100%;margin:0;background:#1c1f23}.ph i{display:block;width:100%;height:100%;background:#b5651d;border:2px solid #fff;transform:rotate(45deg);box-sizing:border-box;border-radius:2px}.ph.big i{background:#7a3b0c}.leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.4)}.leaflet-container{background:#1c1f23}.leaflet-control-attribution{background:rgba(32,35,40,.7)!important;color:#9aa0a8}.leaflet-control-attribution a{color:#9aa0a8}</style></head><body><div id="m"></div><div id="msg">${tr('Harta nu s-a putut încărca (fără internet?). Traseul e cel înregistrat.')}</div><script>
var d=${data};
var mk=${mk};
var seg=${seg};
function col(v){var k=v*3.6;return k<0?'#9aa0a8':k<30?'#3ccf6e':k<50?'#9bd84a':k<90?'#e8c21b':k<130?'#f5a524':'#ff5a4f'}
function msg(on){document.getElementById('msg').style.display=on?'block':'none'}
if(window.L)leaflet();else{msg(true);plain();addEventListener('resize',plain)}
function plain(){
var w=innerWidth,h=innerHeight,m=${embedded ? 18 : 60};if(w<=2*m||h<=2*m)return;
var a=1/0,b=-1/0,c=1/0,e=-1/0;d.forEach(function(p){a=Math.min(a,p[0]);b=Math.max(b,p[0]);c=Math.min(c,p[1]);e=Math.max(e,p[1])});
var k=Math.cos((a+b)/2*Math.PI/180),dx=Math.max(1e-5,(e-c)*k),dy=Math.max(1e-5,b-a),z=Math.min((w-2*m)/dx,(h-2*m)/dy);
function X(o){return ((w-dx*z)/2+(o-c)*k*z).toFixed(1)}function Y(l){return ((h+dy*z)/2-(l-a)*z).toFixed(1)}
function dot(p,r,f){return '<circle cx="'+X(p[1])+'" cy="'+Y(p[0])+'" r="'+r+'" fill="'+f+'" stroke="#fff" stroke-width="2"/>'}
var o='';for(var i=1;i<d.length;i++)o+='<line x1="'+X(d[i-1][1])+'" y1="'+Y(d[i-1][0])+'" x2="'+X(d[i][1])+'" y2="'+Y(d[i][0])+'" stroke="'+col(d[i][2])+'"/>';
o='<g stroke-width="5" stroke-linecap="round">'+o+'</g>'+dot(d[0],8,'#3ccf6e')+dot(d[d.length-1],8,'#202328');
mk.forEach(function(q){o+=dot(q,q[4]?9:6,q[2])});
document.getElementById('m').innerHTML='<svg width="'+w+'" height="'+h+'">'+o+'</svg>'}
function leaflet(){
var map=L.map('m',${opts});
var ok=false;L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).on('tileload',function(){ok=true;msg(false)}).on('tileerror',function(){if(!ok)msg(true)}).addTo(map);
for(var i=1;i<d.length;i++){L.polyline([[d[i-1][0],d[i-1][1]],[d[i][0],d[i][1]]],{color:col(d[i][2]),weight:5,opacity:1,lineCap:'round'}).addTo(map)}
seg.forEach(function(s){if(s[0].length<2)return;L.polyline(s[0],{color:s[1],weight:14,opacity:.45,lineCap:'round'}).addTo(map).bindPopup(s[2]);L.polyline(s[0],{color:s[1],weight:3,opacity:1,dashArray:'6,6'}).addTo(map).bindPopup(s[2])});
var all=d.map(function(p){return [p[0],p[1]]});
L.circleMarker(all[0],{radius:8,color:'#fff',weight:3,fillColor:'#3ccf6e',fillOpacity:1}).addTo(map).bindTooltip('Start');
L.circleMarker(all[all.length-1],{radius:8,color:'#fff',weight:3,fillColor:'#202328',fillOpacity:1}).addTo(map).bindTooltip(${JSON.stringify(tr('Sfârșit'))});
mk.forEach(function(m){if(m[5]){var z=m[4]?16:13;L.marker([m[0],m[1]],{icon:L.divIcon({className:'ph'+(m[4]?' big':''),html:'<i></i>',iconSize:[z,z]}),zIndexOffset:500}).addTo(map).bindPopup(m[3]);return}L.circleMarker([m[0],m[1]],{radius:m[4]?9:6,color:'#fff',weight:2,fillColor:m[2],fillOpacity:1}).addTo(map).bindPopup(m[3])});
var bounds=L.latLngBounds(all),pad=${embedded ? 18 : 40};
function fit(){map.invalidateSize(false);map.fitBounds(bounds,{padding:[pad,pad],maxZoom:17,animate:false})}
fit();
var lw=innerWidth,lh=innerHeight,touched=false;
document.addEventListener('touchstart',function(){touched=true},{passive:true});
function chk(){if(innerWidth!==lw||innerHeight!==lh){lw=innerWidth;lh=innerHeight;if(!touched)fit()}}
addEventListener('resize',chk);setTimeout(function(){if(!touched)fit()},400);setTimeout(chk,1200);
}
</script></body></html>`
  }, [track, info, markers, segments, embedded])

  const start = track ? new Date(track.start).toLocaleString(locale()) : ''
  const km = info ? (mph ? info.meters / 1609.34 : info.meters / 1000) : 0
  const vmax = info ? Math.round(info.maxSpd * (mph ? 2.23694 : 3.6)) : 0

  if (embedded)
    return track && info && info.pts.length >= 2 ? (
      <WebView
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://localhost/' }}
        style={styles.fill}
        javaScriptEnabled
        applicationNameForUserAgent={MAP_USER_AGENT}
        scrollEnabled={false}
        setSupportMultipleWindows={false}
      />
    ) : null

  return (
    <View style={styles.fill}>
      {track && info && info.pts.length >= 2 ? (
        <WebView
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://localhost/' }}
          style={styles.fill}
          javaScriptEnabled
          applicationNameForUserAgent={MAP_USER_AGENT}
          setSupportMultipleWindows={false}
        />
      ) : (
        <View style={[styles.fill, styles.center]}>
          <Text style={styles.msg}>{tr('Clipul nu are traseu GPS salvat.')}</Text>
        </View>
      )}
      <View style={[styles.bar, { top: insets.top + 12, left: insets.left + 12, right: insets.right + 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{start}</Text>
          {info && (
            <Text style={styles.hint}>
              {km.toFixed(km < 10 ? 2 : 1)} {mph ? 'mi' : 'km'}{' '}{tr('· max')}{' '}{vmax} {mph ? 'mph' : 'km/h'} · {info.pts.length}{' '}
              {tr('puncte')}
            </Text>
          )}
        </View>
        <Pressable onPressIn={() => onClose?.()} hitSlop={16} style={styles.close}>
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
