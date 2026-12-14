package expo.modules.dashcamstorage

/**
 * Pagina servită de LiveServer: video (MJPEG din /stream, cu tab Spate / Față când e dual),
 * hartă (Leaflet + OpenStreetMap, cere internet pe telefonul care se uită; fără el rămân
 * coordonatele și linkul de hartă) și viteza, citite din /state la 1 s.
 *
 * Discret: telefonul din mașină nu arată nimic când cineva se uită.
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
 #tabs{display:none;gap:8px;padding:0 14px 8px}
 #tabs button,#q button{background:#1b2027;color:#cfd3d8;border:1px solid #2a2f37;border-radius:18px;padding:6px 16px;font-size:14px}
 #tabs button.on,#q button.on{background:#2f80ff;color:#fff;border-color:#2f80ff}
 #q{display:flex;gap:8px;align-items:center;padding:0 14px 8px}
 #q span{color:#8b929b;font-size:13px;margin-right:2px}
 #q button{padding:5px 14px;font-size:13px}
 #vid{display:block;width:100%;max-height:60vh;object-fit:contain;background:#000}
 #map{height:42vh}
 #novid{padding:24px;text-align:center;color:#8b929b;display:none}
 a{color:#7ab7ff}
</style></head><body>
<header><span id="spd">– km/h</span><span id="mode" class="mut"></span><span id="age" class="mut"></span>
<a id="gmaps" target="_blank" rel="noopener">Google Maps</a></header>
<div id="tabs"><button id="tb" class="on">Spate (drum)</button><button id="tf">Față (interior)</button><button id="fl" style="margin-left:auto">💡 Bliț</button></div>
<div id="q"><span>Calitate:</span><button id="qsd">SD</button><button id="qhd" class="on">HD</button><button id="qfhd">Full</button></div>
<img id="vid" alt="">
<div id="novid">Video doar cu aplicația deschisă (în Parcare, sau la condus cu video pornit).</div>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
let map=null,mk=null,path=null,first=true;
try{map=L.map('map');L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
mk=L.circleMarker([0,0],{radius:9,color:'#fff',weight:2,fillColor:'#2f80ff',fillOpacity:1}).addTo(map);
path=L.polyline([],{color:'#2f80ff',weight:4,opacity:.7}).addTo(map);}catch(e){document.getElementById('map').textContent='Harta nu s-a încărcat (fără internet pe acest telefon).'}
const vid=document.getElementById('vid');let vidOn=null,cam='back';
let snapMode=false,snapTimer=null,checkTimer=null;
const qs=()=>'t='+Date.now();
function snapLoop(){snapTimer=null;if(!vidOn)return;vid.src='/snap.jpg?'+qs();}
vid.onload=()=>{if(snapMode&&vidOn)snapTimer=setTimeout(snapLoop,300)};
function setVid(on){vidOn=on;vid.style.display=on?'block':'none';document.getElementById('novid').style.display=on?'none':'block';
 clearTimeout(checkTimer);clearTimeout(snapTimer);snapTimer=null;if(!on){vid.src='';return}
 if(snapMode){snapLoop();return}
 vid.src='/stream?'+qs();checkTimer=setTimeout(()=>{if(vidOn&&!vid.naturalWidth){snapMode=true;vid.removeAttribute('src');snapLoop()}},8000);}
vid.onerror=()=>{if(snapMode){if(vidOn)snapTimer=setTimeout(snapLoop,1500);return}vidOn=null;setTimeout(()=>tick(),3000)};
function paint(c){cam=c;document.getElementById('tb').className=c==='back'?'on':'';document.getElementById('tf').className=c==='front'?'on':'';}
function pick(c){if(cam===c)return;paint(c);
 // telefonul trece pe camera cerută (o singură cameră: reconfigurează, câteva secunde); pe dual e instant
 fetch('/cam?to='+c,{cache:'no-store'}).catch(()=>{});
 if(vidOn){vidOn=null;setVid(true)}}
document.getElementById('tb').onclick=()=>pick('back');
document.getElementById('tf').onclick=()=>pick('front');
let flashOn=false;
document.getElementById('fl').onclick=()=>{flashOn=!flashOn;const b=document.getElementById('fl');b.className=flashOn?'on':'';b.textContent=flashOn?'💡 Bliț pornit':'💡 Bliț';fetch('/flash?to='+(flashOn?'blink':'off'),{cache:'no-store'}).catch(()=>{});};
const QB={sd:'qsd',hd:'qhd',fhd:'qfhd'};
function paintQ(q){for(const k in QB)document.getElementById(QB[k]).className=k===q?'on':''}
function setQ(q){paintQ(q);fetch('/quality?to='+q,{cache:'no-store'}).catch(()=>{});
 // repornim fluxul ca să ia noua calitate din primul cadru
 if(vidOn){vidOn=null;setVid(true)}}
document.getElementById('qsd').onclick=()=>setQ('sd');
document.getElementById('qhd').onclick=()=>setQ('hd');
document.getElementById('qfhd').onclick=()=>setQ('fhd');
fetch('/quality',{cache:'no-store'}).then(r=>r.json()).then(d=>paintQ(d.quality)).catch(()=>{});
async function tick(){try{const s=await (await fetch('/state',{cache:'no-store'})).json();
 document.getElementById('tabs').style.display='flex';
 document.getElementById('tb').style.display=s.hasFront?'':'none';
 document.getElementById('tf').style.display=s.hasFront?'':'none';
 if(!s.hasFront&&cam==='front')paint('back');
 setVid(!!s.video);
 document.getElementById('spd').textContent=s.speed==null?'– '+(s.unit||'km/h'):Math.round(s.speed)+' '+(s.unit||'km/h');
 document.getElementById('mode').textContent=[s.mode,s.rec?'⏺ REC':'',s.parking?'🅿️ parcare':''].filter(Boolean).join(' · ');
 const age=s.fixAt?Math.round((Date.now()-s.fixAt)/1000):null;
 document.getElementById('age').textContent=age==null?'fără poziție':age<5?'acum':'poziție de acum '+age+' s';
 if(s.lat!=null){const ll=[s.lat,s.lon];document.getElementById('gmaps').href='https://maps.google.com/?q='+s.lat+','+s.lon;
  if(map){mk.setLatLng(ll);const p=path.getLatLngs();const l=p[p.length-1];if(!l||l.lat!==s.lat||l.lng!==s.lon){path.addLatLng(ll);if(p.length>2000)p.shift();}
  if(first){map.setView(ll,16);first=false}else if(!map.getBounds().pad(-0.2).contains(ll))map.panTo(ll);}}
}catch(e){document.getElementById('age').textContent='telefonul din mașină nu răspunde'}}
tick();setInterval(tick,1000);
</script></body></html>"""
}
