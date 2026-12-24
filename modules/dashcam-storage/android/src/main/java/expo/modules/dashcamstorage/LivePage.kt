package expo.modules.dashcamstorage

/**
 * Pagina servită de LiveServer, în tema „Drive” a aplicației (aceleași culori, cifra mare de viteză,
 * carduri, bula g-g). Conține: video (MJPEG din /stream, cu tab Spate/Față și zoom), telemetrie
 * live (viteză, forța g, orizont, călătorie), hartă (Leaflet + OpenStreetMap) și comenzi (rezoluție,
 * cadre/s cu „Auto” adaptiv, bliț). Starea vine din /state la 1 s; cadrele doar cât se uită cineva.
 *
 * Discret: telefonul din mașină nu arată nimic când cineva se uită.
 */
object LivePage {
  /** limba aplicației ("en" / "ro"), trimisă din JS la pornirea Live */
  @Volatile var lang = "en"

  fun html(): String = if (lang == "ro") HTML else EN.fold(HTML.replace("<html lang=\"ro\">", "<html lang=\"en\">")) { acc, (ro, en) -> acc.replace(ro, en) }

  /** textele paginii în engleză (înlocuiri exacte în HTML-ul românesc). Unele ajung în șiruri JS cu
   * apostrof simplu: un „didn't” strică tot scriptul paginii (verificat de tools/live-page/check_live_page.mjs) */
  private val EN = listOf(
    ">conectare…<" to ">connecting…<",
    "Se încarcă imaginea…" to "Loading image…",
    "Se reia imaginea…" to "Resuming video…",
    "Camera nu dă imagine acum. Ține deschis ecranul camerei pe telefonul din mașină." to "The camera gives no image now. Keep the camera screen open on the phone in the car.",
    "telefon cald: 1 cadru/s" to "warm phone: 1 frame/s",
    "Video doar cu aplicația deschisă (în Parcare, sau la condus cu video pornit)." to "Video only while the app is open (in Parking, or while driving with video on).",
    ">Spate<" to ">Rear<",
    ">Față<" to ">Front<",
    ">GoPro nu trimite imagine acum.<" to ">The GoPro is not sending an image right now.<",
    "'Bliț pornit':'Bliț'" to "'Flash on':'Flash'",
    ">Bliț<" to ">Flash<",
    ">Rezoluție max.<" to ">Max resolution<",
    "360p (bandă mică)" to "360p (low bandwidth)",
    "1080p (clar)" to "1080p (sharp)",
    ">Cadre/s<" to ">Frames/s<",
    "Auto (adaptiv)" to "Auto (adaptive)",
    ">Forță g<" to ">G-force<",
    ">Accel/frână<" to ">Accel/brake<",
    ">Orizont<" to ">Horizon<",
    ">Km traseu<" to ">Trip km<",
    ">Medie<" to ">Average<",
    "Nu da linkul mai departe." to "Don't share this link.",
    "Harta nu s-a încărcat (fără internet pe acest telefon)." to "The map did not load (no internet on this phone).",
    "'Nu se pot trimite '+req+' cadre/s (telefon sau rețea). Am trecut pe Auto — alege manual dacă vrei.'" to "'Cannot send '+req+' frames/s (phone or network). Switched to Auto — pick manually if you want.'",
    "s.parking?'Parcare':''" to "s.parking?'Parking':''",
    "'fără poziție':age<5?'poziție live':'poziție de acum '+age+' s'" to "'no location':age<5?'live location':'location '+age+' s ago'",
    "'Accelerare (g)':'Frânare (g)'" to "'Acceleration (g)':'Braking (g)'",
    "el('accelk').textContent='Forță g'" to "el('accelk').textContent='G-force'",
    "ok?'Orizont drept':'Rotit '" to "ok?'Level horizon':'Tilted '",
    "(s.tilt.roll>0?'dreapta':'stânga')" to "(s.tilt.roll>0?'right':'left')",
    "'telefonul din mașină nu răspunde'" to "'the phone in the car is not responding'",
    ">👁 Supraveghere<" to ">👁 Monitoring<",
    "'🔒 Numere ascunse'" to "'🔒 Plates hidden'",
    "'Numerele nu sunt ascunse pe acest telefon'" to "'Plates are not hidden on this phone'",
    ">Maximă<" to ">Max<",
    ">Altitudine<" to ">Altitude<",
    ">Telefon °C<" to ">Phone °C<",
    ">Mașină (OBD-II)<" to ">Car (OBD-II)<",
    "'⛔ Oprește motorul: ':'⚠️ Motor: '" to "'⛔ Stop the engine: ':'⚠️ Engine: '",
  )

  val HTML = """<!doctype html>
<html lang="ro"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>IronGate Drive</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
 :root{--bg:#24272c;--card:#2c2f35;--hdr:#202328;--bd:#3a3e45;--tx:#f2f4f7;--mut:#9aa0a8;--grn:#3ccf6e;--org:#f5a524;--red:#ff5a4f;--chip:#34383f;--sel:#2f80ff}
 *{box-sizing:border-box}
 body{margin:0;background:var(--bg);color:var(--tx);font:15px -apple-system,system-ui,Segoe UI,Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
 .num{font-variant-numeric:tabular-nums}
 header{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;padding:12px 16px 10px;background:var(--hdr);border-bottom:1px solid var(--bd)}
 .spd{display:flex;align-items:baseline;gap:5px}
 .spd b{font-size:54px;font-weight:800;letter-spacing:-2px;line-height:.95}
 .spd span{font-size:11px;font-weight:700;letter-spacing:1px;color:var(--mut)}
 .hr{text-align:right;display:flex;flex-direction:column;gap:4px;align-items:flex-end}
 .chip{display:inline-flex;align-items:center;gap:6px;background:var(--chip);border:1px solid var(--bd);border-radius:16px;padding:5px 12px;font-size:13px;font-weight:700}
 .dot{width:8px;height:8px;border-radius:4px;background:var(--mut)}
 .mut{color:var(--mut);font-size:12px}
 .wrap{padding:12px 14px;max-width:760px;margin:0 auto}
 .vid{position:relative;border-radius:16px;overflow:hidden;background:#000;border:1px solid var(--bd);min-height:210px;display:flex;align-items:center;justify-content:center}
 #vid{display:block;width:100%;max-height:62vh;object-fit:contain;background:#000}
 #novid{padding:28px 16px;text-align:center;color:var(--mut);display:none}
 .vwait{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:80%;text-align:center;color:#fff;background:rgba(32,35,40,.8);border-radius:12px;padding:8px 14px;font-size:13px;z-index:4}
 #vst{margin-top:8px;text-align:center}
 .ov{position:absolute;display:flex;gap:6px;z-index:5}
 .ovtabs{top:10px;left:10px}
 .ovflash{top:10px;right:10px}
 .ovzoom{top:52px;right:10px;flex-direction:column}
 .ov button{background:rgba(32,35,40,.72);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:6px 12px;font-size:13px;font-weight:700;backdrop-filter:blur(6px)}
 .ovzoom button{width:46px;border-radius:23px;padding:7px 0;text-align:center}
 .ov button.on{background:var(--sel);border-color:var(--sel)}
 .ov button.flon{background:var(--org);border-color:var(--org);color:#1a1200}
 .ctrls{display:flex;gap:10px;margin-top:12px}
 .ctrls label{flex:1;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:8px 12px;display:flex;flex-direction:column;gap:3px}
 .ctrls .lbl{font-size:10px;font-weight:700;letter-spacing:.5px;color:var(--mut);text-transform:uppercase}
 select{background:transparent;color:var(--tx);border:0;font-size:16px;font-weight:700;padding:2px 0;outline:none}
 #fpsmsg{display:none;margin-top:10px;background:rgba(245,165,36,.14);border:1px solid var(--org);color:#f5c979;border-radius:12px;padding:9px 12px;font-size:13px}
 .cards{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
 .c{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:11px 13px;min-width:92px;flex:1}
 .c .v{font-size:22px;font-weight:800}
 .c .k{font-size:10px;font-weight:700;letter-spacing:.5px;color:var(--mut);text-transform:uppercase;margin-top:2px}
 .gg{position:relative;width:52px;height:52px;border-radius:50%;border:1px solid var(--bd);margin:0 auto 4px}
 .gg i{position:absolute;background:rgba(255,255,255,.18)}
 .gg .gx{left:50%;top:0;width:1px;height:100%}
 .gg .gy{top:50%;left:0;height:1px;width:100%}
 .gg .gd{width:10px;height:10px;border-radius:5px;background:var(--grn);left:21px;top:21px;transition:all .12s}
 .ggc{text-align:center}
 .hz{position:relative;height:40px;border-radius:8px;background:#1b1e23;overflow:hidden;margin-bottom:4px}
 .hz .ln{position:absolute;left:8%;right:8%;top:50%;height:3px;border-radius:2px;background:var(--grn);transform-origin:center;transition:all .12s}
 .hz .ctr{position:absolute;left:50%;top:50%;width:10px;height:10px;border:2px solid rgba(255,255,255,.5);border-radius:50%;transform:translate(-50%,-50%)}
 #map{height:40vh;border-radius:16px;overflow:hidden;margin-top:12px;border:1px solid var(--bd)}
 a{color:#7ab7ff}
 .lim{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;background:#fff;border:5px solid #e02020;color:#111;font-weight:800;font-size:17px;margin-left:10px;align-self:center}
 .vov{position:absolute;left:0;right:0;bottom:0;padding:22px 66px 8px 10px;background:linear-gradient(transparent,rgba(0,0,0,.72));display:flex;flex-wrap:wrap;gap:4px 12px;align-items:flex-end;font-size:12px;font-weight:700;z-index:4;pointer-events:none}
 .vov .big{font-size:20px;font-weight:800}
 .vov .o{color:#d6dbe2}
 #eng{display:none;margin-top:12px;border-radius:12px;padding:10px 12px;font-weight:700;font-size:14px}
 .obdh{margin:16px 2px 0;font-size:11px;font-weight:700;letter-spacing:.6px;color:var(--mut);text-transform:uppercase}
 .c.w .v{color:var(--org)}
 .c.a .v{color:var(--red)}
 .c .u{font-size:12px;color:var(--mut);font-weight:700;margin-left:3px}
 .chip.sv{background:rgba(47,128,255,.18);border-color:var(--sel);color:#cfe6ff}
</style></head><body>
<header>
 <div class="spd"><b id="spd" class="num">–</b><span id="unit">km/h</span><span id="lim" class="lim num" style="display:none"></span></div>
 <div class="hr"><span id="mode" class="chip"><i class="dot"></i><span id="modet">—</span></span><span id="sv" class="chip sv" style="display:none">👁 Supraveghere</span><span id="bl" class="chip" style="display:none"></span><span id="age" class="mut">conectare…</span></div>
</header>
<div class="wrap">
 <div class="vid">
  <img id="vid" alt="">
  <div id="vwait" class="vwait">Se încarcă imaginea…</div>
  <div id="novid">Video doar cu aplicația deschisă (în Parcare, sau la condus cu video pornit).</div>
  <div class="ov ovtabs" id="tabs"><button id="tb" class="on">Spate</button><button id="tf">Față</button><button id="tg">GoPro</button></div>
  <div id="gpw" class="vwait" style="display:none">GoPro nu trimite imagine acum.</div>
  <div class="ov ovflash"><button id="fl">Bliț</button><button id="ovb" class="on">Overlay</button></div>
  <div class="ov ovzoom" id="zoom"></div>
  <div class="vov" id="vov"></div>
 </div>
 <div id="eng"></div>
 <div class="ctrls">
  <label><span class="lbl">Rezoluție max.</span><select id="qsel"><option value="360">360p (bandă mică)</option><option value="480">480p</option><option value="720" selected>720p</option><option value="1080">1080p (clar)</option></select></label>
  <label><span class="lbl">Cadre/s</span><select id="fsel"><option value="auto" selected>Auto (adaptiv)</option><option value="1">1</option><option value="2">2</option><option value="5">5</option><option value="10">10</option><option value="15">15</option><option value="24">24</option><option value="30">30</option><option value="60">60</option></select></label>
 </div>
 <div id="vst" class="mut num"></div>
 <div id="fpsmsg"></div>
 <div class="cards">
  <div class="c ggc"><div class="gg"><i class="gx"></i><i class="gy"></i><i class="gd" id="ggd"></i></div><div class="k" id="ggk">Forță g</div></div>
  <div class="c"><div class="v num" id="accel">–</div><div class="k" id="accelk">Accel/frână</div></div>
  <div class="c"><div class="v num" id="lat">–</div><div class="k">Lateral</div></div>
  <div class="c"><div class="hz"><div class="ln" id="hzln"></div><div class="ctr"></div></div><div class="k" id="hzk">Orizont</div></div>
  <div class="c"><div class="v num" id="tkm">–</div><div class="k">Km traseu</div></div>
  <div class="c"><div class="v num" id="tavg">–</div><div class="k">Medie</div></div>
  <div class="c"><div class="v num" id="tmax">–</div><div class="k">Maximă</div></div>
  <div class="c"><div class="v num" id="alt">–</div><div class="k">Altitudine</div></div>
  <div class="c"><div class="v num" id="tmp">–</div><div class="k">Telefon °C</div></div>
 </div>
 <div class="obdh" id="obdh" style="display:none">Mașină (OBD-II)</div>
 <div class="cards" id="obd"></div>
 <div id="map"></div>
 <p class="mut" style="text-align:center">Nu da linkul mai departe.</p>
</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var TXT={load:'Se încarcă imaginea…',again:'Se reia imaginea…',cam:'Camera nu dă imagine acum. Ține deschis ecranul camerei pe telefonul din mașină.',hot:'telefon cald: 1 cadru/s'};
var GRN='#3ccf6e',ORG='#f5a524',RED='#ff5a4f';
function el(i){return document.getElementById(i)}
var map=null,mk=null,path=null,first=true;
try{map=L.map('map',{zoomControl:false});L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
mk=L.circleMarker([0,0],{radius:8,color:'#fff',weight:2,fillColor:GRN,fillOpacity:1}).addTo(map);
path=L.polyline([],{color:GRN,weight:4,opacity:.7}).addTo(map);}catch(e){el('map').textContent='Harta nu s-a încărcat (fără internet pe acest telefon).'}

var vid=el('vid'),vidOn=null,cam='back';
// avertismentul Serveo / pinggy ar veni în locul datelor, fără să se vadă
var fetch0=window.fetch;window.fetch=function(u,o){return fetch0.call(window,u,Object.assign({},o,{headers:{'serveo-skip-browser-warning':'true','X-Pinggy-No-Screen':'1'}}))};
var lk=(new URLSearchParams(location.search).get('k'))||(location.pathname.match(/\/k\/([^\/]+)/)||[])[1]||'';
function kq(sep){return lk?(sep||'&')+'k='+encodeURIComponent(lk):''}
// video: citim fluxul noi înșine (nu <img src=stream>), ca să știm când s-a rupt și să-l reluăm.
// `got` = ultimul cadru afișat, trimis la fiecare /state: telefonul nu trimite mai mult decât ajunge.
var sid=Math.random().toString(36).slice(2,12)+Date.now().toString(36);
var got=0,shown=0,run=0,ctl=null,dataAt=0,tries=0,snapMode=false,snapUntil=0,heard=false,quiet=0,retry=null,next=null,painting=false,urlNow=null,frameW=0;
function msg(t){var m=el('vwait');m.style.display=t?'block':'none';if(t)m.textContent=t}
function paint(){if(painting||!next)return;painting=true;var f=next;next=null;
 var u=URL.createObjectURL(f.blob),im=new Image(),end=function(ok){if(ok){vid.src=u;if(urlNow)URL.revokeObjectURL(urlNow);urlNow=u;frameW=im.naturalWidth;shown++;if(f.seq)got=f.seq;tries=0;msg('')}else URL.revokeObjectURL(u);painting=false;paint()};
 im.onload=function(){end(true)};im.onerror=function(){end(false)};im.src=u}
function put(bytes,seq){next={blob:new Blob([bytes],{type:'image/jpeg'}),seq:seq};paint()}
function stopVid(){run++;clearTimeout(retry);if(ctl)ctl.abort();ctl=null;next=null}
function again(my){if(my!==run)return;stopVid();if(!vidOn)return;tries++;if(tries>1)msg(TXT.again);
 retry=setTimeout(startVid,Math.min(4000,300*tries))}
function startVid(){stopVid();var my=run;dataAt=Date.now();got=0;heard=false;ctl=new AbortController();
 if(snapMode&&Date.now()>snapUntil)snapMode=false;
 if(snapMode||!window.ReadableStream){snap(my);return}
 fetch('stream?sid='+sid+'&t='+Date.now()+kq('&'),{cache:'no-store',signal:ctl.signal}).then(function(r){
  if(!r.ok||!r.body)throw 0;var rd=r.body.getReader(),buf=new Uint8Array(262144),len=0;
  function add(c){if(len+c.length>buf.length){var n=new Uint8Array(Math.max(buf.length*2,len+c.length));n.set(buf.subarray(0,len));buf=n}buf.set(c,len);len+=c.length}
  function parse(){var o=0;while(true){var h=-1;for(var i=o;i+3<len&&i<o+1024;i++)if(buf[i]===13&&buf[i+1]===10&&buf[i+2]===13&&buf[i+3]===10){h=i;break}
   if(h<0){if(len-o>1024)throw 0;break}
   var t=String.fromCharCode.apply(null,buf.subarray(o,h)),n=/content-length: *(\d+)/i.exec(t),q=/x-seq: *(\d+)/i.exec(t);if(!n)throw 0;
   var size=+n[1],e=h+4+size+2;if(e>len)break;if(size)put(buf.slice(h+4,h+4+size),q?+q[1]:0);o=e}
   if(o){buf.copyWithin(0,o,len);len-=o}}
  function step(){return rd.read().then(function(x){if(my!==run)return;if(x.done)throw 0;dataAt=Date.now();heard=true;quiet=0;add(x.value);parse();return step()})}
  return step()}).catch(function(){again(my)})}
function snap(my){if(my!==run)return;fetch('snap.jpg?t='+Date.now()+kq('&'),{cache:'no-store',signal:ctl.signal}).then(function(r){if(!r.ok)throw 0;return r.arrayBuffer()}).then(function(b){
 if(my!==run)return;dataAt=Date.now();put(b,0);if(Date.now()>snapUntil){startVid();return}retry=setTimeout(function(){snap(my)},100)}).catch(function(){again(my)})}
// niciun octet de 5 s (telefonul trimite ceva la cel mult 2 s): legătura e moartă
setInterval(function(){if(!vidOn||!ctl||Date.now()-dataAt<5000)return;
 // fluxul tace de la început, de două ori la rând: un proxy îl ține în buffer, o vreme cerem poze succesive
 if(!snapMode&&!heard&&++quiet>=2){quiet=0;snapMode=true;snapUntil=Date.now()+60000}
 again(run)},1000);
function setVid(on){if(on&&document.hidden)on=false;if(vidOn===on)return;vidOn=on;vid.style.display=on?'block':'none';el('novid').style.display=on||document.hidden?'none':'block';
 if(on){tries=0;msg(TXT.load);startVid()}else{stopVid();msg('')}}
// pagina ascunsă: nu consumăm datele telefonului; la revenire pornește imediat
document.addEventListener('visibilitychange',function(){if(document.hidden)setVid(false);else tick()});

function paintCam(c){cam=c;el('tb').className=c==='back'?'on':'';el('tf').className=c==='front'?'on':'';el('tg').className=c==='gopro'?'on':''}
// fluxul continuă cu cadrele noi: reluat la fiecare apăsare, tunelul îl refuza (prea multe deodată)
var pickAt=0;
function pick(c){if(cam===c)return;pickAt=Date.now();paintCam(c);fetch('cam?to='+c+kq('&'),{cache:'no-store'})}
el('tb').onclick=function(){pick('back')};
el('tf').onclick=function(){pick('front')};
el('tg').onclick=function(){pick('gopro')};

var flashOn=false;
function paintFlash(){var b=el('fl');b.className=flashOn?'flon':'';b.textContent=flashOn?'Bliț pornit':'Bliț'}
el('fl').onclick=function(){flashOn=!flashOn;paintFlash();fetch('flash?to='+(flashOn?'blink':'off')+kq('&'),{cache:'no-store'})};

var zoomNow=1,zoomMax=1;
function buildZoom(){var steps=[1,2,3,5,10].filter(function(z){return z<=zoomMax+0.01});if(steps.length<2){el('zoom').innerHTML='';return}
 if(el('zoom').childElementCount===steps.length)return;
 el('zoom').innerHTML='';steps.forEach(function(z){var b=document.createElement('button');b.textContent=z+'x';b.onclick=function(){setZoom(z)};b._z=z;el('zoom').appendChild(b)});paintZoom()}
function paintZoom(){Array.prototype.forEach.call(el('zoom').children,function(b){b.className=Math.abs(b._z-zoomNow)<0.01?'on':''})}
function setZoom(z){zoomNow=z;paintZoom();fetch('zoom?to='+z+kq('&'),{cache:'no-store'})}

// rezoluție + cadre
el('qsel').onchange=function(){fetch('quality?to='+this.value+kq('&'),{cache:'no-store'})};
el('fsel').onchange=function(){userFps=this.value;lag=0;el('fpsmsg').style.display='none';fetch('fps?to='+this.value+kq('&'),{cache:'no-store'})};
fetch('quality'+kq('?'),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){el('qsel').value=d.quality}).catch(function(){});
fetch('fps'+kq('?'),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){el('fsel').value=d.fps?String(d.fps):'auto';userFps=el('fsel').value}).catch(function(){});

// ce e ales deja pe telefon (pagină reîncărcată sau alt vizitator)
fetch('cam'+kq('?'),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){if(d.cam)paintCam(d.cam)}).catch(function(){});
fetch('flash'+kq('?'),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){flashOn=d.flash==='blink';paintFlash()}).catch(function(){});
fetch('zoom'+kq('?'),{cache:'no-store'}).then(function(r){return r.json()}).then(function(d){if(d.zoom>0){zoomNow=d.zoom;paintZoom()}}).catch(function(){});

// „Auto” adaptiv: dacă fps-ul cerut nu iese (telefon sau rețea), coborâm singuri pe Auto, cu mesaj
var userFps='auto',lastT=0,lastShown=0,lag=0,rate=0;
function checkFps(){var now=Date.now();if(!lastT){lastT=now;lastShown=shown;return}
 var out=(shown-lastShown)/Math.max(0.5,(now-lastT)/1000);lastShown=shown;rate=rate*0.6+out*0.4;
 lastT=now;
 if(userFps==='auto'||!vidOn){lag=0;return}
 var req=parseInt(userFps,10);
 if(out<req*0.6){lag++;}else{lag=0}
 if(lag>=4){lag=0;userFps='auto';el('fsel').value='auto';fetch('fps?to=auto'+kq('&'),{cache:'no-store'});
  var m=el('fpsmsg');m.style.display='block';m.textContent='Nu se pot trimite '+req+' cadre/s (telefon sau rețea). Am trecut pe Auto — alege manual dacă vrei.'}}

var ovOn=true;el('ovb').onclick=function(){ovOn=!ovOn;this.className=ovOn?'on':'';el('vov').style.display=ovOn?'flex':'none'};
function esc(t){return String(t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function two(n){return n<10?'0'+n:''+n}
function paintOv(s){if(!ovOn)return;var d=new Date(),p=[];
 p.push('<span class="big num">'+(s.speed==null?'–':Math.round(s.speed))+' '+esc(s.unit||'km/h')+'</span>');
 if(s.limit)p.push('<span>LIM '+s.limit+'</span>');
 if(s.sign)p.push('<span>'+esc(s.sign)+'</span>');
 p.push('<span class="num">'+two(d.getHours())+':'+two(d.getMinutes())+':'+two(d.getSeconds())+'</span>');
 if(s.lat!=null)p.push('<span class="num o">'+s.lat.toFixed(5)+', '+s.lon.toFixed(5)+'</span>');
 if(s.g&&s.g.horiz!=null)p.push('<span class="num o">'+s.g.horiz.toFixed(2)+' g</span>');
 if(s.obd)s.obd.slice(0,8).forEach(function(o){p.push('<span class="num" style="color:'+(o.l===2?RED:o.l===1?ORG:'#fff')+'">'+esc(o.s)+' '+esc(o.v)+esc(o.u?' '+o.u:'')+'</span>')});
 el('vov').innerHTML=p.join('')}
function paintObd(list){var box=el('obd');el('obdh').style.display=list&&list.length?'block':'none';
 if(!list||!list.length){box.innerHTML='';return}
 box.innerHTML=list.map(function(o){return '<div class="c'+(o.l===2?' a':o.l===1?' w':'')+'"><div class="v num">'+esc(o.v)+'<span class="u">'+esc(o.u)+'</span></div><div class="k">'+esc(o.s)+'</div></div>'}).join('')}
function gcolor(g){return g>0.4?RED:g>0.25?ORG:GRN}
// o singură cerere /state deodată: pe rețea slabă nu se adună și nu blochează butoanele
var busy=false,fails=0;
function tick(){if(busy||document.hidden)return;busy=true;var ac=new AbortController(),to=setTimeout(function(){ac.abort()},8000);
 fetch('state?sid='+sid+'&got='+got+kq('&'),{cache:'no-store',signal:ac.signal}).then(function(r){return r.json()}).then(function(s){
 fails=0;
 el('spd').textContent=s.speed==null?'–':Math.round(s.speed);
 el('spd').style.color=s.speedTint||'';
 var lm=el('lim');if(s.limit){lm.style.display='inline-flex';lm.textContent=s.limit}else lm.style.display='none';
 el('sv').style.display=s.surv?'inline-flex':'none';
 var bl=el('bl'),bt=s.blur==='on'?'🔒 Numere ascunse':(s.blur==='unsupported'||s.blur==='nomodel')?'Numerele nu sunt ascunse pe acest telefon':'';bl.textContent=bt;bl.style.display=bt?'inline-flex':'none';
 var en=el('eng');if(s.engine){en.style.display='block';en.style.background=s.engine.sev==='stop'?'rgba(255,90,79,.18)':'rgba(245,165,36,.14)';en.style.border='1px solid '+(s.engine.sev==='stop'?RED:ORG);
  en.textContent=(s.engine.sev==='stop'?'⛔ Oprește motorul: ':'⚠️ Motor: ')+s.engine.text+(s.engine.n>1?' (+'+(s.engine.n-1)+')':'')}else en.style.display='none';
 el('alt').textContent=s.alt==null?'–':Math.round(s.alt)+' m';
 el('tmp').textContent=s.tempC==null?'–':s.tempC;
 paintOv(s);paintObd(s.obd);
 el('unit').textContent=s.unit||'km/h';
 el('modet').textContent=[s.mode,s.rec?'REC':'',s.parking?'Parcare':''].filter(Boolean).join(' · ')||'—';
 el('mode').querySelector('.dot').style.background=s.rec?RED:'#888';
 var age=s.fixAt?Math.round((Date.now()-s.fixAt)/1000):null;
 el('age').textContent=age==null?'fără poziție':age<5?'poziție live':'poziție de acum '+age+' s';
 // video + tab-uri
 el('tabs').style.display=s.hasFront||s.gopro?'flex':'none';el('tf').style.display=s.hasFront?'':'none';el('tg').style.display=s.gopro?'':'none';
 // schimbată de pe telefon (sau de alt vizitator); imediat după o apăsare starea e încă cea veche
 if(s.cam&&s.cam!==cam&&Date.now()-pickAt>3000)paintCam(s.cam);
 if(!s.hasFront&&cam==='front')paintCam('back');
 setVid(!!s.video);
 el('gpw').style.display=s.video&&cam==='gopro'&&s.gopro!=='ok'?'block':'none';
 // zoom
 if(typeof s.zoomMax==='number'){zoomMax=s.zoomMax;buildZoom()}
 // forța g
 if(s.g){var gx=s.g.lat,gy=s.g.lon,tot=Math.hypot(gx,gy);
  var r=21,cl=function(v){return Math.max(-0.6,Math.min(0.6,v))/0.6*(r-5)};
  var d=el('ggd');d.style.left=(r+cl(gx)-5)+'px';d.style.top=(r-cl(gy)-5)+'px';d.style.background=gcolor(tot);
  if(s.g.learned){el('ggk').textContent=tot.toFixed(2)+' g';
   el('accel').textContent=(gy>=0?'▲ ':'▼ ')+Math.abs(gy).toFixed(2);
   el('accel').style.color=gy<-0.25?RED:gy>0.25?ORG:'#fff';
   el('accelk').textContent=gy>=0?'Accelerare (g)':'Frânare (g)';
   el('lat').textContent=Math.abs(gx).toFixed(2);el('lat').style.color=Math.abs(gx)>0.3?ORG:'#fff';
  }else{el('ggk').textContent=tot.toFixed(2)+' g';el('accel').textContent=tot.toFixed(2);el('accelk').textContent='Forță g';el('lat').textContent='–'}
 }
 // orizont
 if(s.tilt){var ln=el('hzln');ln.style.transform='rotate('+(-s.tilt.roll)+'deg)';
  var ok=Math.abs(s.tilt.roll)<=1.5;ln.style.background=ok?GRN:Math.abs(s.tilt.roll)<5?ORG:RED;
  el('hzk').textContent=ok?'Orizont drept':'Rotit '+Math.abs(s.tilt.roll).toFixed(1)+'° '+(s.tilt.roll>0?'dreapta':'stânga')}
 // călătorie
 if(s.trip){el('tkm').textContent=s.trip.km.toFixed(1);el('tavg').textContent=s.trip.avg;if(s.trip.max!=null)el('tmax').textContent=s.trip.max}
 // hartă
 if(s.lat!=null&&map){var ll=[s.lat,s.lon];mk.setLatLng(ll);var p=path.getLatLngs();var l=p[p.length-1];
  if(!l||l.lat!==s.lat||l.lng!==s.lon){path.addLatLng(ll);if(p.length>2000)p.shift()}
  if(first){map.setView(ll,16);first=false}else if(!map.getBounds().pad(-0.2).contains(ll))map.panTo(ll)}
 // adaptiv fps
 checkFps();
 // camera nu mai dă cadre (alt ecran, cameră oprită): altceva decât rețeaua slabă
 if(vidOn){if(s.frameAge>6000&&shown)msg(TXT.cam);else if(el('vwait').textContent===TXT.cam)msg('')}
 el('vst').textContent=vidOn&&frameW?frameW+' px · '+rate.toFixed(rate<10?1:0)+' fps'+(s.slow?' · '+TXT.hot:''):'';
}).catch(function(){fails++;el('age').textContent='telefonul din mașină nu răspunde'}).then(function(){clearTimeout(to);busy=false})}
var acking=false,ackd=0;
function ack(){if(acking||!vidOn||snapMode||got===ackd)return;acking=true;ackd=got;var ac=new AbortController(),to=setTimeout(function(){ac.abort()},4000);
 fetch('ack?sid='+sid+'&got='+got+kq('&'),{cache:'no-store',signal:ac.signal}).catch(function(){}).then(function(){clearTimeout(to);acking=false})}
tick();setInterval(tick,1000);setTimeout(function(){setInterval(ack,1000)},500);
</script></body></html>"""
}
