package expo.modules.dashcamstorage

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Server HTTP mic pentru transferul clipurilor fără internet (același Wi‑Fi sau hotspot-ul
 * telefonului) și pentru pagina de control din browser (stare + „Clipește”).
 *
 * - Fără dependențe: ServerSocket + câteva fire. Merge din orice browser (PC, Mac, iPhone).
 * - Acces doar cu token (192 biți, nou la fiecare pornire). Tokenul vine o dată în URL (din QR),
 *   apoi stă într-un cookie HttpOnly; după prea multe încercări greșite, IP-ul e blocat un minut.
 * - Doar folderele date de aplicație, doar fișierele de pe primul nivel; numele sunt verificate
 *   (fără „/”, fără „..”) și calea canonică trebuie să rămână în folder.
 * - Descărcare cu Range (reluare, derulare în browser).
 * - Se oprește singur după [idleMs] fără nicio cerere.
 */
class LocalServer(
  private val roots: List<Pair<String, File>>,
  private val idleMs: Long,
  private val onCommand: (cmd: String, arg: String) -> Unit,
  private val onStopped: (reason: String) -> Unit,
) {
  val token: String = ByteArray(24).also { SecureRandom().nextBytes(it) }
    .let { Base64.encodeToString(it, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING) }
  private val tokenHash = sha(token)

  @Volatile var status: String = "{}"
  @Volatile private var lastActivity = System.currentTimeMillis()
  @Volatile private var running = false
  private var socket: ServerSocket? = null
  private val pool = Executors.newFixedThreadPool(6)
  private var timer: ScheduledExecutorService? = null
  private val failures = HashMap<String, Pair<Int, Long>>()
  private val requests = AtomicInteger(0)

  val port: Int get() = socket?.localPort ?: 0
  val requestCount: Int get() = requests.get()

  fun start(preferredPort: Int) {
    val s = ServerSocket()
    s.reuseAddress = true
    try {
      s.bind(InetSocketAddress(preferredPort))
    } catch (_: Exception) {
      s.bind(InetSocketAddress(0))
    }
    socket = s
    running = true
    lastActivity = System.currentTimeMillis()
    Thread({ acceptLoop(s) }, "dashcam-http").apply { isDaemon = true }.start()
    timer = Executors.newSingleThreadScheduledExecutor().also {
      it.scheduleWithFixedDelay({
        if (running && System.currentTimeMillis() - lastActivity > idleMs) stop("idle")
      }, 30, 30, TimeUnit.SECONDS)
    }
  }

  fun stop(reason: String = "manual") {
    if (!running) return
    running = false
    try { socket?.close() } catch (_: Exception) {}
    timer?.shutdownNow()
    pool.shutdownNow()
    onStopped(reason)
  }

  val isRunning: Boolean get() = running

  private fun acceptLoop(s: ServerSocket) {
    while (running) {
      val c = try { s.accept() } catch (_: Exception) { break }
      try {
        pool.execute { handle(c) }
      } catch (_: Exception) {
        try { c.close() } catch (_: Exception) {}
      }
    }
  }

  // ---------------- HTTP ----------------

  private class Req(
    val method: String,
    val path: String,
    val query: Map<String, String>,
    val headers: Map<String, String>,
  )

  private fun readLine(inp: InputStream): String? {
    val sb = StringBuilder()
    while (true) {
      val b = inp.read()
      if (b < 0) return if (sb.isEmpty()) null else sb.toString()
      if (b == '\n'.code) return sb.toString().trimEnd('\r')
      if (sb.length > 8192) return null
      sb.append(b.toChar())
    }
  }

  private fun parse(inp: InputStream): Req? {
    val first = readLine(inp) ?: return null
    val parts = first.split(' ')
    if (parts.size < 2) return null
    val headers = HashMap<String, String>()
    var n = 0
    while (true) {
      val l = readLine(inp) ?: break
      if (l.isEmpty()) break
      if (++n > 100) return null
      val i = l.indexOf(':')
      if (i > 0) headers[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim()
    }
    val target = parts[1]
    val q = target.indexOf('?')
    val path = if (q >= 0) target.substring(0, q) else target
    val query = HashMap<String, String>()
    if (q >= 0) {
      for (kv in target.substring(q + 1).split('&')) {
        if (kv.isEmpty()) continue
        val e = kv.indexOf('=')
        val k = dec(if (e >= 0) kv.substring(0, e) else kv)
        query[k] = if (e >= 0) dec(kv.substring(e + 1)) else ""
      }
    }
    return Req(parts[0].uppercase(), path, query, headers)
  }

  private fun dec(s: String) = try { URLDecoder.decode(s, "UTF-8") } catch (_: Exception) { s }

  private fun handle(c: Socket) {
    c.soTimeout = 30_000
    try {
      c.use { sock ->
        val inp = BufferedInputStream(sock.getInputStream())
        val out = sock.getOutputStream()
        val req = parse(inp) ?: return
        requests.incrementAndGet()
        lastActivity = System.currentTimeMillis()
        route(req, out, sock.inetAddress?.hostAddress ?: "?")
        out.flush()
      }
    } catch (_: Exception) {
    }
  }

  private fun cookieToken(h: Map<String, String>): String? =
    h["cookie"]?.split(';')?.map { it.trim() }?.firstOrNull { it.startsWith("dc=") }?.substring(3)

  private fun sha(s: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(s.toByteArray())
  private fun tokenOk(t: String?) = t != null && MessageDigest.isEqual(sha(t), tokenHash)

  @Synchronized private fun blocked(ip: String): Boolean {
    val f = failures[ip] ?: return false
    if (System.currentTimeMillis() - f.second > 60_000) {
      failures.remove(ip)
      return false
    }
    return f.first >= 10
  }

  @Synchronized private fun fail(ip: String) {
    val f = failures[ip]
    val now = System.currentTimeMillis()
    failures[ip] = if (f == null || now - f.second > 60_000) 1 to now else (f.first + 1) to f.second
  }

  private fun route(r: Req, out: OutputStream, ip: String) {
    if (blocked(ip)) return send(out, 429, "text/plain", "Prea multe încercări. Mai încearcă peste un minut.")
    val viaQuery = r.query["t"]
    val authed = tokenOk(viaQuery) || tokenOk(cookieToken(r.headers))
    if (!authed) {
      fail(ip)
      return send(out, 403, "text/html; charset=utf-8", DENIED_HTML)
    }
    // tokenul din QR trece în cookie și dispare din bara de adrese
    if (tokenOk(viaQuery) && r.method == "GET" && r.path == "/") {
      return send(out, 302, "text/plain", "", mapOf(
        "Location" to "/",
        "Set-Cookie" to "dc=$token; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400",
      ))
    }
    when {
      r.method == "GET" && r.path == "/" -> send(out, 200, "text/html; charset=utf-8", PAGE_HTML)
      r.method == "GET" && r.path == "/api/files" -> send(out, 200, "application/json", filesJson())
      r.method == "GET" && r.path == "/api/status" -> send(out, 200, "application/json", status)
      r.method == "POST" && r.path == "/api/cmd" -> {
        // doar comenzi cunoscute; argumentul e un număr mic
        val cmd = r.query["c"].orEmpty()
        if (cmd !in setOf("flash", "flashstop", "photo", "save")) return send(out, 400, "text/plain", "comandă necunoscută")
        val arg = (r.query["a"] ?: "").filter { it.isDigit() }.take(3)
        // fără CSRF din alte pagini: cerem antetul nostru (formularele străine nu-l pot pune)
        if (r.headers["x-dashcam"] != "1") return send(out, 403, "text/plain", "lipsă antet")
        onCommand(cmd, arg)
        send(out, 200, "application/json", "{\"ok\":true}")
      }
      (r.method == "GET" || r.method == "HEAD") && r.path.startsWith("/f/") -> serveFile(r, out)
      else -> send(out, 404, "text/plain", "nu există")
    }
  }

  private fun resolve(path: String): File? {
    // /f/<index folder>/<nume fișier>
    val rest = path.removePrefix("/f/")
    val slash = rest.indexOf('/')
    if (slash <= 0) return null
    val idx = rest.substring(0, slash).toIntOrNull() ?: return null
    val name = dec(rest.substring(slash + 1))
    if (name.isEmpty() || name.contains('/') || name.contains('\\') || name.startsWith(".")) return null
    val dir = roots.getOrNull(idx)?.second ?: return null
    val f = File(dir, name)
    val canon = try { f.canonicalFile } catch (_: Exception) { return null }
    if (canon.parentFile != dir.canonicalFile || !canon.isFile) return null
    return canon
  }

  private fun mime(n: String) = when (n.substringAfterLast('.', "").lowercase()) {
    "mp4" -> "video/mp4"
    "mov" -> "video/quicktime"
    "jpg", "jpeg" -> "image/jpeg"
    "png" -> "image/png"
    "json" -> "application/json"
    "gpx" -> "application/gpx+xml"
    "txt" -> "text/plain; charset=utf-8"
    "zip" -> "application/zip"
    else -> "application/octet-stream"
  }

  private fun serveFile(r: Req, out: OutputStream) {
    val f = resolve(r.path) ?: return send(out, 404, "text/plain", "nu există")
    val len = f.length()
    var start = 0L
    var end = len - 1
    var partial = false
    r.headers["range"]?.let { range ->
      val m = Regex("bytes=(\\d*)-(\\d*)").find(range) ?: return@let
      val a = m.groupValues[1]
      val b = m.groupValues[2]
      if (a.isEmpty() && b.isNotEmpty()) {
        start = maxOf(0L, len - b.toLong())
      } else if (a.isNotEmpty()) {
        start = a.toLong()
        if (b.isNotEmpty()) end = minOf(b.toLong(), len - 1)
      }
      partial = true
    }
    if (len == 0L) { start = 0; end = -1; partial = false }
    if (partial && (start >= len || start > end)) {
      return send(out, 416, "text/plain", "", mapOf("Content-Range" to "bytes */$len"))
    }
    val count = end - start + 1
    val headers = linkedMapOf(
      "Accept-Ranges" to "bytes",
      "Content-Length" to count.coerceAtLeast(0).toString(),
      "Cache-Control" to "no-store",
    )
    if (partial) headers["Content-Range"] = "bytes $start-$end/$len"
    if (r.query.containsKey("dl")) {
      val ascii = f.name.replace(Regex("[^A-Za-z0-9._-]"), "_")
      headers["Content-Disposition"] = "attachment; filename=\"$ascii\"; filename*=UTF-8''" +
        java.net.URLEncoder.encode(f.name, "UTF-8").replace("+", "%20")
    }
    head(out, if (partial) 206 else 200, mime(f.name), headers)
    if (r.method == "HEAD" || count <= 0) return
    RandomAccessFile(f, "r").use { raf ->
      raf.seek(start)
      val buf = ByteArray(256 * 1024)
      var left = count
      while (left > 0 && running) {
        val n = raf.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
        if (n < 0) break
        out.write(buf, 0, n)
        left -= n
        lastActivity = System.currentTimeMillis()
      }
    }
  }

  private fun filesJson(): String {
    val arr = JSONArray()
    roots.forEachIndexed { i, (label, dir) ->
      val files = JSONArray()
      dir.listFiles()
        ?.filter { it.isFile && !it.name.startsWith(".") }
        ?.sortedByDescending { it.lastModified() }
        ?.forEach {
          files.put(JSONObject().put("name", it.name).put("size", it.length()).put("mtime", it.lastModified()))
        }
      arr.put(JSONObject().put("index", i).put("label", label).put("files", files))
    }
    return JSONObject().put("folders", arr).toString()
  }

  private fun reason(code: Int) = when (code) {
    200 -> "OK"; 206 -> "Partial Content"; 302 -> "Found"; 400 -> "Bad Request"; 403 -> "Forbidden"
    404 -> "Not Found"; 416 -> "Range Not Satisfiable"; 429 -> "Too Many Requests"; else -> "Error"
  }

  private fun head(out: OutputStream, code: Int, type: String, extra: Map<String, String>) {
    val sb = StringBuilder("HTTP/1.1 $code ${reason(code)}\r\n")
    sb.append("Content-Type: $type\r\n")
    sb.append("Connection: close\r\n")
    sb.append("X-Content-Type-Options: nosniff\r\n")
    sb.append("Referrer-Policy: no-referrer\r\n")
    for ((k, v) in extra) sb.append("$k: $v\r\n")
    sb.append("\r\n")
    out.write(sb.toString().toByteArray())
  }

  private fun send(out: OutputStream, code: Int, type: String, body: String, extra: Map<String, String> = emptyMap()) {
    val bytes = body.toByteArray()
    val h = LinkedHashMap(extra)
    h["Content-Length"] = bytes.size.toString()
    h["Cache-Control"] = "no-store"
    if (type.startsWith("text/html")) {
      h["Content-Security-Policy"] = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'; frame-ancestors 'none'"
    }
    head(out, code, type, h)
    out.write(bytes)
  }

  companion object {
    /** adresele IPv4 locale (Wi‑Fi, hotspot), fără loopback */
    fun localAddresses(): List<String> = try {
      NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback }
        .flatMap { ni -> ni.inetAddresses.toList().filterIsInstance<Inet4Address>().map { ni.name to it.hostAddress } }
        // întâi Wi‑Fi / hotspot, apoi restul (date mobile nu ajută aici, dar nu stricăm nimic)
        .sortedBy { (name, _) -> if (name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap")) 0 else 1 }
        .mapNotNull { it.second }
        .filter { it.startsWith("192.168.") || it.startsWith("10.") || it.startsWith("172.") }
        .distinct()
    } catch (_: Exception) {
      emptyList()
    }

    private const val DENIED_HTML = """<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<body style="font-family:sans-serif;background:#111;color:#eee;padding:24px">
<h2>DashCam</h2><p>Lipsește accesul. Scanează din nou codul QR din aplicație (Setări → Transfer local).</p></body>"""

    private const val PAGE_HTML = """<!doctype html><html lang="ro"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>DashCam</title>
<style>
body{font-family:system-ui,sans-serif;background:#0d0f12;color:#e8eaed;margin:0;padding:16px;max-width:900px;margin:auto}
h1{font-size:20px;margin:4px 0 12px}h2{font-size:16px;margin:20px 0 8px;color:#9aa0a6}
.card{background:#1a1d22;border-radius:12px;padding:12px 14px;margin-bottom:10px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button{background:#2b2f36;color:#e8eaed;border:0;border-radius:10px;padding:10px 14px;font-size:15px;cursor:pointer}
button.red{background:#b3261e}button:active{opacity:.7}
a{color:#8ab4f8;text-decoration:none}
.f{display:flex;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #262a30;font-size:14px}
.f span{color:#9aa0a6;white-space:nowrap}.name{word-break:break-all}
#st{font-size:14px;line-height:1.6;white-space:pre-line}
video{width:100%;max-height:60vh;background:#000;border-radius:10px;margin-top:8px}
</style></head><body>
<h1>DashCam · transfer local</h1>
<div class="card"><div id="st">Se încarcă starea…</div>
<div class="row" style="margin-top:10px">
<button class="red" onclick="cmd('flash',30)">⚡ Clipește 30 s</button>
<button onclick="cmd('flash',10)">Clipește 10 s</button>
<button onclick="cmd('flashstop')">Oprește blițul</button>
<button onclick="cmd('save')">Salvează clipul</button>
</div></div>
<div id="player"></div>
<div id="files">Se încarcă lista…</div>
<script>
function mb(b){return b>1073741824?(b/1073741824).toFixed(2)+' GB':(b/1048576).toFixed(1)+' MB'}
function esc(s){return s.replace(/[&<>"']/g,function(c){return'&#'+c.charCodeAt(0)+';'})}
function cmd(c,a){fetch('/api/cmd?c='+c+(a?'&a='+a:''),{method:'POST',headers:{'X-Dashcam':'1'}}).then(function(r){toast(r.ok?'Trimis':'Eroare '+r.status)})}
function toast(t){var s=document.getElementById('st');s.dataset.t=t;load();}
function play(u){var p=document.getElementById('player');p.innerHTML='<div class="card"><video controls autoplay></video></div>';p.querySelector('video').src=u;scrollTo(0,0)}
function load(){fetch('/api/status').then(function(r){return r.json()}).then(function(s){
var l=[];if(s.recording!=null)l.push((s.recording?'● Înregistrează':'○ Oprit')+(s.mode?' · '+s.mode:''));
if(s.battery!=null)l.push('Baterie '+s.battery+'%'+(s.charging?' (se încarcă)':''));
if(s.tempC!=null)l.push('Temperatură '+s.tempC+'°C');if(s.freeGb!=null)l.push('Liber '+s.freeGb+' GB');
if(s.lat!=null)l.push('Poziție: <a target="_blank" rel="noreferrer" href="https://maps.google.com/?q='+s.lat+','+s.lon+'">hartă</a> (merge doar cu net)');
var st=document.getElementById('st');st.innerHTML=(st.dataset.t?esc(st.dataset.t)+'\n':'')+l.join('\n')})}
fetch('/api/files').then(function(r){return r.json()}).then(function(d){var h='';d.folders.forEach(function(f){
if(!f.files.length)return;h+='<h2>'+esc(f.label)+' ('+f.files.length+')</h2><div class="card">';
f.files.forEach(function(x){var u='/f/'+f.index+'/'+encodeURIComponent(x.name);var v=/\.(mp4|mov)$/i.test(x.name);var dt=new Date(x.mtime).toLocaleString('ro-RO');
h+='<div class="f"><div class="name">'+(v?'<a href="#" data-u="'+esc(u)+'" onclick="play(this.dataset.u);return false">▶</a> ':'')+'<a href="'+u+'?dl=1">'+esc(x.name)+'</a></div><span>'+dt+' · '+mb(x.size)+'</span></div>'});h+='</div>'});
document.getElementById('files').innerHTML=h||'<p>Niciun fișier.</p>'})
load();setInterval(load,5000);
</script></body></html>"""
  }
}
