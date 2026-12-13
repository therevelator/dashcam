package expo.modules.dashcamstorage

/**
 * Pagina servită de LiveServer: video (MJPEG din /stream), hartă (Leaflet + OpenStreetMap, cere
 * internet pe telefonul care se uită; fără el rămân coordonatele și linkul de hartă) și viteza,
 * citite din /state la 2 s.
 */
object LivePage {
  val HTML = """<!doctype html>
<html lang="ro"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DashCam live</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
 body{margin:0;background:#0b0d10;color:#e8eaed;font:15px system-ui,sans-serif}
 header{display:flex;gap:12px;align-items:baseline;padding:10px 14px;flex-wrap:wrap}
 #spd{font-size:34px;font-weight:700}
 .mut{color:#8b929b;font-size:13px}
 #vid{display:block;width:100%;max-height:60vh;object-fit:contain;background:#000}
 #map{height:42vh}
 #novid{padding:24px;text-align:center;color:#8b929b;display:none}
 a{color:#7ab7ff}
</style></head><body>
<header><span id="spd">– km/h</span><span id="mode" class="mut"></span><span id="age" class="mut"></span>
<a id="gmaps" target="_blank" rel="noopener">Google Maps</a></header>
<img id="vid" alt="">
<div id="novid">Video doar cu aplicația în modul Parcare (sau cu „Live și la condus” pornit).</div>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
let map=null,mk=null,path=null,first=true;
try{map=L.map('map');L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
mk=L.circleMarker([0,0],{radius:9,color:'#fff',weight:2,fillColor:'#2f80ff',fillOpacity:1}).addTo(map);
path=L.polyline([],{color:'#2f80ff',weight:4,opacity:.7}).addTo(map);}catch(e){document.getElementById('map').textContent='Harta nu s-a încărcat (fără internet pe acest telefon).'}
const vid=document.getElementById('vid');let vidOn=null;
// MJPEG direct; dacă în 8 s nu apare nicio imagine (un proxy / tunel ține fluxul în buffer),
// trecem pe poze succesive din /snap.jpg
let snapMode=false,snapTimer=null,checkTimer=null;
function snapLoop(){snapTimer=null;if(!vidOn)return;vid.src='/snap.jpg?t='+Date.now();}
vid.onload=()=>{if(snapMode&&vidOn)snapTimer=setTimeout(snapLoop,300)};
function setVid(on){if(on===vidOn)return;vidOn=on;vid.style.display=on?'block':'none';document.getElementById('novid').style.display=on?'none':'block';
 clearTimeout(checkTimer);if(!on){vid.src='';return}
 if(snapMode){if(!snapTimer)snapLoop();return}
 vid.src='/stream?t='+Date.now();checkTimer=setTimeout(()=>{if(vidOn&&!vid.naturalWidth){snapMode=true;vid.removeAttribute('src');snapLoop()}},8000);}
vid.onerror=()=>{if(snapMode){if(vidOn)snapTimer=setTimeout(snapLoop,1500);return}vidOn=null;setTimeout(()=>tick(),3000)};
async function tick(){try{const s=await (await fetch('/state',{cache:'no-store'})).json();
 setVid(!!s.video);
 document.getElementById('spd').textContent=s.speed==null?'– '+(s.unit||'km/h'):Math.round(s.speed)+' '+(s.unit||'km/h');
 document.getElementById('mode').textContent=[s.mode,s.rec?'⏺ REC':'',s.parking?'🅿️ parcare':''].filter(Boolean).join(' · ');
 const age=s.fixAt?Math.round((Date.now()-s.fixAt)/1000):null;
 document.getElementById('age').textContent=age==null?'fără poziție':age<5?'acum':'poziție de acum '+age+' s';
 if(s.lat!=null){const ll=[s.lat,s.lon];document.getElementById('gmaps').href='https://maps.google.com/?q='+s.lat+','+s.lon;
  if(map){mk.setLatLng(ll);const p=path.getLatLngs();const l=p[p.length-1];if(!l||l.lat!==s.lat||l.lng!==s.lon){path.addLatLng(ll);if(p.length>2000)p.shift();}
  if(first){map.setView(ll,16);first=false}else if(!map.getBounds().pad(-0.2).contains(ll))map.panTo(ll);}}
}catch(e){document.getElementById('age').textContent='telefonul din mașină nu răspunde'}}
tick();setInterval(tick,2000);
</script></body></html>"""
}
