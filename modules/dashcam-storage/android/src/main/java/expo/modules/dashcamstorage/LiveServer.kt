package expo.modules.dashcamstorage

import android.util.Log
import java.io.BufferedInputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Server HTTP minimal pentru „Live”: imaginea camerei ca MJPEG + poziția / viteza ca JSON, într-o
 * pagină cu hartă. JS-ul împinge cadrele (JPEG deja codat din preview) și starea; serverul doar le
 * servește. Accesul cere cheia din link (?k=…), care rămâne apoi într-un cookie HttpOnly.
 *
 * Fără biblioteci: java.net.ServerSocket, un fir pe conexiune (maxim MAX_CLIENTS deodată).
 */
object LiveServer {
  private const val TAG = "DashcamLive"
  /** un browser ține până la 6 conexiuni, iar cele moarte de pe un tunel mai stau o vreme agățate */
  private const val MAX_CLIENTS = 24
  /** antet în fiecare răspuns: tunelul își recunoaște telefonul (LiveTunnel.askSelf) */
  const val MARK = "X-Dashcam"
  private const val BOUNDARY = "dashcamframe"

  @Volatile private var server: ServerSocket? = null
  @Volatile private var token: String = ""
  private val pool = Executors.newCachedThreadPool()
  private val clients = AtomicInteger(0)
  private val streaming = AtomicInteger(0)
  /** cadre chiar trimise pe rețea (cumulativ): pagina compară rata reală cu fps-ul cerut (Auto) */
  private val framesSent = AtomicInteger(0)

  private val frameLock = Object()
  @Volatile private var frame: ByteArray? = null
  @Volatile private var frameSeq = 0L
  @Volatile private var frameAt = 0L
  /** ce cameră cere pagina: "back" (drum) sau "front" (interior). Aplicația o citește și împinge
   * camera aleasă în `frame`: pe telefoanele cu o singură cameră schimbă fizic camera, pe cele
   * dual alege doar din care preview trimite (ambele filmează oricum). */
  @Volatile private var wantedCam: String = "back"
  /** blițul cerut de pagină: "off" sau "blink" (clipește). Aplicația îl citește și comandă torța. */
  @Volatile private var flashMode: String = "off"
  /** rezoluția video cerută de pagină: "360", "480", "720" (implicit) sau "1080" (lățimea țintă a
   * cadrului). Aplicația o citește și face cadrele mai mari / mai puțin comprimate. */
  @Volatile private var wantedQuality: String = "720"
  /** cadre/s cerute de pagină: 1..60, sau 0 = Auto (aplicația dă cât poate telefonul). */
  @Volatile private var wantedFps: Int = 0
  /** zoom-ul cerut de pagină (factor, 1..max). 0 = nimic cerut încă. Aplicația îl aplică pe cameră. */
  @Volatile private var wantedZoom: Double = 0.0
  @Volatile private var state: String = "{}"
  @Volatile private var lastRequestAt = 0L
  /** ultima cerere de /snap.jpg (pagina cade pe poze succesive când un proxy ține MJPEG-ul în buffer) */
  @Volatile private var lastSnapAt = 0L

  /**
   * Un vizitator, după `sid`-ul paginii. Pagina spune la fiecare /state ultimul cadru AFIȘAT (`got`),
   * deci știm câți octeți sunt încă pe drum. Fără asta, pe date mobile se adunau secunde întregi de
   * cadre vechi în tunel: imaginea rămânea în urmă, /state nu mai trecea și totul se rupea.
   */
  private class Viewer {
    private class Sent(val seq: Long, val bytes: Int, val at: Long)

    private val sent = ArrayDeque<Sent>()
    private var acked = 0L
    /** cât lăsăm pe drum; crește / scade după întârzierea măsurată */
    private var window = 250_000
    private var limited = false
    private var lastAckAt = 0L
    private var fps = 0.0
    /** octeți pe secundă ajunși la pagină */
    private var rate = 0.0
    var socket: Socket? = null
    @Volatile var seenAt = System.currentTimeMillis()

    @Synchronized
    fun reset(s: Socket) {
      // aceeași pagină a cerut fluxul din nou: conexiunea veche e moartă, o eliberăm
      try {
        socket?.close()
      } catch (_: Exception) {}
      socket = s
      sent.clear()
      limited = false
      lastAckAt = System.currentTimeMillis()
      seenAt = lastAckAt
    }

    @Synchronized
    fun mayStart(bytes: Int): Boolean {
      val inflight = sent.sumOf { it.bytes }
      val ok = inflight == 0 || inflight + bytes <= window
      if (!ok) limited = true
      return ok
    }

    @Synchronized
    fun sending(seq: Long, bytes: Int) {
      sent.addLast(Sent(seq, bytes, System.currentTimeMillis()))
    }

    @Synchronized
    fun ack(seq: Long) {
      val now = System.currentTimeMillis()
      seenAt = now
      if (seq <= acked && sent.isNotEmpty() && now - lastAckAt < 400) return
      var n = 0
      var got = 0L
      var last: Sent? = null
      while (sent.isNotEmpty() && sent.first().seq <= seq) {
        last = sent.removeFirst()
        n++
        got += last.bytes
      }
      acked = maxOf(acked, seq)
      if (last == null && sent.isEmpty()) return
      val dt = (now - lastAckAt).coerceAtLeast(200)
      lastAckAt = now
      fps = fps * 0.6 + (n * 1000.0 / dt) * 0.4
      rate = rate * 0.6 + (got * 1000.0 / dt) * 0.4
      // fără nicio confirmare: întârzierea e cel puțin vârsta celui mai vechi cadru neconfirmat
      val delay = now - (last?.at ?: sent.first().at)
      if (delay > SLOW_MS) window = minOf(window.toDouble(), rate * 0.8).toInt().coerceAtLeast(30_000)
      else if (limited && delay < 1_000) window = (window * 8 / 5).coerceAtMost(1_500_000)
      adapt(limited, delay, fps)
      limited = false
    }
  }

  private val viewersBySid = java.util.concurrent.ConcurrentHashMap<String, Viewer>()

  private fun viewer(sid: String?): Viewer? {
    if (sid == null || sid.length !in 4..40) return null
    val now = System.currentTimeMillis()
    if (viewersBySid.size > 20) viewersBySid.entries.removeAll { now - it.value.seenAt > 60_000 }
    return viewersBySid.getOrPut(sid) { Viewer() }
  }

  /** treapta de micșorare a imaginii (0 = cât a cerut pagina), aleasă după cât duce rețeaua */
  @Volatile private var level = 0
  @Volatile private var autoFps = AUTO_FPS_MAX
  private var bad = 0
  private var good = 0
  /** câte confirmări bune cer înainte să urc; se dublează când urcarea s-a dovedit prea mult */
  private var needGood = 8
  private var raisedAt = 0L

  @Synchronized
  private fun adapt(limited: Boolean, delay: Long, fps: Double) {
    val slow = delay > SLOW_MS
    autoFps = if (slow) (fps * 1.2 + 1).toInt().coerceIn(4, AUTO_FPS_MAX) else (autoFps + 1).coerceAtMost(AUTO_FPS_MAX)
    if ((slow || (limited && delay > 1_000)) && fps < SMOOTH_FPS) {
      good = 0
      if (++bad >= 3 && level < SCALE.size - 1) {
        level++
        bad = 0
        if (System.currentTimeMillis() - raisedAt < 15_000) needGood = (needGood * 2).coerceAtMost(60)
      }
    } else if (!slow) {
      bad = 0
      if (delay < 1_000 && level > 0 && ++good >= needGood) {
        level--
        good = 0
        raisedAt = System.currentTimeMillis()
      }
    }
  }

  /** peste atât, cadrele se adună pe drum: rețeaua nu duce */
  private const val SLOW_MS = 1_600L
  private const val AUTO_FPS_MAX = 15
  /** sub atât se vede cadru cu cadru: pe rețea slabă micșorăm imaginea, nu ritmul */
  private const val SMOOTH_FPS = 11.0
  private val SCALE = doubleArrayOf(1.0, 0.75, 0.55, 0.42, 0.32)

  /** cu cât se micșorează cadrul față de rezoluția cerută (1 = deloc) */
  fun scale(): Double = SCALE[level]

  /** cadre/s potrivite acum pentru „Auto” */
  fun autoFps(): Int = autoFps

  val port: Int get() = server?.localPort ?: 0
  val running: Boolean get() = server?.isClosed == false

  /** pornește (sau repornește cu alt port / altă cheie); întoarce portul real */
  @Synchronized
  fun start(wantPort: Int, key: String): Int {
    if (running && server?.localPort == wantPort && token == key) return wantPort
    stop()
    token = key
    val s = ServerSocket()
    s.reuseAddress = true
    try {
      s.bind(InetSocketAddress(wantPort))
    } catch (e: Exception) {
      // portul e ocupat: luăm unul liber, JS-ul afișează linkul cu portul real
      Log.w(TAG, "portul $wantPort e ocupat, aleg altul", e)
      s.bind(InetSocketAddress(0))
    }
    server = s
    Thread({ acceptLoop(s) }, "dashcam-live-accept").apply { isDaemon = true }.start()
    return s.localPort
  }

  @Synchronized
  fun stop() {
    try {
      server?.close()
    } catch (_: Exception) {}
    server = null
    flashMode = "off"
    synchronized(frameLock) {
      frame = null
      frameSeq++
      frameLock.notifyAll()
    }
  }

  fun pushFrame(bytes: ByteArray) {
    synchronized(frameLock) {
      frame = bytes
      frameSeq++
      frameAt = System.currentTimeMillis()
      frameLock.notifyAll()
    }
  }

  /** camera cerută de pagină ("back" / "front" / "gopro") */
  fun wantedCam(): String = wantedCam

  /** aleasă din pagină sau de pe telefon (schimbarea camerei) */
  fun setCam(cam: String?) {
    if (cam == "front" || cam == "back" || cam == "gopro") wantedCam = cam
  }

  /** blițul cerut de pagină ("off" / "blink") */
  fun flashMode(): String = flashMode

  /** rezoluția video cerută de pagină ("360" / "480" / "720" / "1080") */
  fun quality(): String = wantedQuality

  /** cadre/s cerute de pagină (1..60, 0 = Auto) */
  fun fps(): Int = wantedFps

  /** zoom-ul cerut de pagină (factor; 0 = nimic cerut) */
  fun zoom(): Double = wantedZoom

  /** cadre trimise pe rețea până acum (cumulativ); pagina calculează rata reală */
  fun framesSent(): Int = framesSent.get()

  fun setState(json: String) {
    state = json
  }

  /** câți se uită acum la video (JS-ul face cadre doar atunci) */
  fun viewers(): Int = streaming.get() + if (System.currentTimeMillis() - lastSnapAt < 4_000) 1 else 0

  /** ms de la ultima cerere (pagină / poziție / video); JS-ul îl arată ca „cineva e conectat” */
  fun idleMs(): Long = if (lastRequestAt == 0L) Long.MAX_VALUE else System.currentTimeMillis() - lastRequestAt

  /** adresele IPv4 ale telefonului (Wi-Fi, hotspot, date mobile), cele locale primele */
  fun addresses(): List<String> {
    val out = mutableListOf<Pair<Int, String>>()
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) {
        if (!ni.isUp || ni.isLoopback) continue
        for (a in ni.inetAddresses) {
          if (a !is Inet4Address || a.isLoopbackAddress) continue
          val name = ni.name ?: ""
          val rank = when {
            name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan") -> 0
            a.isSiteLocalAddress -> 1
            else -> 2
          }
          out += rank to (a.hostAddress ?: continue)
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "adrese", e)
    }
    return out.sortedBy { it.first }.map { it.second }.distinct()
  }

  private fun acceptLoop(s: ServerSocket) {
    while (!s.isClosed) {
      val c = try {
        s.accept()
      } catch (_: Exception) {
        break
      }
      if (clients.incrementAndGet() > MAX_CLIENTS) {
        clients.decrementAndGet()
        try {
          c.close()
        } catch (_: Exception) {}
        continue
      }
      try {
        pool.execute {
          try {
            handle(c)
          } catch (e: Exception) {
            Log.d(TAG, "conexiune închisă: ${e.message}")
          } finally {
            clients.decrementAndGet()
            try {
              c.close()
            } catch (_: Exception) {}
          }
        }
      } catch (e: Exception) {
        clients.decrementAndGet()
        try {
          c.close()
        } catch (_: Exception) {}
      }
    }
  }

  private class Req(val method: String, val path: String, val query: Map<String, String>, val headers: Map<String, String>)

  private fun readReq(c: Socket): Req? {
    c.soTimeout = 10_000
    val input = BufferedInputStream(c.getInputStream())
    val lines = mutableListOf<String>()
    val sb = StringBuilder()
    var total = 0
    while (true) {
      val b = input.read()
      if (b < 0) return null
      total++
      if (total > 16 * 1024) return null
      if (b == '\n'.code) {
        val line = sb.toString().trimEnd('\r')
        sb.setLength(0)
        if (line.isEmpty()) break
        lines += line
      } else sb.append(b.toChar())
    }
    val first = lines.firstOrNull()?.split(' ') ?: return null
    if (first.size < 2) return null
    val target = first[1]
    val qi = target.indexOf('?')
    val path = if (qi >= 0) target.substring(0, qi) else target
    val query = mutableMapOf<String, String>()
    if (qi >= 0) {
      for (kv in target.substring(qi + 1).split('&')) {
        val i = kv.indexOf('=')
        if (i > 0) query[kv.substring(0, i)] = URLDecoder.decode(kv.substring(i + 1), "UTF-8")
      }
    }
    val headers = mutableMapOf<String, String>()
    for (l in lines.drop(1)) {
      val i = l.indexOf(':')
      if (i > 0) headers[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim()
    }
    return Req(first[0], path, query, headers)
  }

  private fun cookieKey(r: Req): String? =
    r.headers["cookie"]?.split(';')?.map { it.trim() }?.firstOrNull { it.startsWith("dclive=") }?.substringAfter('=')

  private fun same(a: String?, b: String): Boolean =
    a != null && b.isNotEmpty() && MessageDigest.isEqual(a.toByteArray(), b.toByteArray())

  private fun handle(c: Socket) {
    val r0 = readReq(c) ?: return
    val out = c.getOutputStream()
    val key = token
    // Suportăm atât ?k=<key> cât și /k/<key>/... (unele proxy-uri/tuneluri taie query string-ul la redirect)
    val pathKeyMatch = Regex("^/k/([^/]+)(/.*)?$").matchEntire(r0.path)
    val pathKey = pathKeyMatch?.groupValues?.getOrNull(1)
    val cleanPath = if (pathKeyMatch != null) (pathKeyMatch.groupValues.getOrNull(2)?.ifEmpty { "/" } ?: "/") else r0.path
val r = if (cleanPath != r0.path) Req(r0.method, cleanPath, r0.query, r0.headers) else r0
    val viaQuery = same(r.query["k"], key) || same(pathKey, key)
    if (!viaQuery && !same(cookieKey(r), key)) {
      Thread.sleep(400) // fără ghicit cheia în buclă
      send(out, 403, "text/plain; charset=utf-8", L.tr("Acces refuzat: deschide linkul complet primit pe Telegram / din aplicație.", "Access denied: open the full link you got on Telegram / in the app.").toByteArray())
      return
    }
    lastRequestAt = System.currentTimeMillis()
    val cookie = if (viaQuery) "Set-Cookie: dclive=$key; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400\r\n" else ""
    when (r.path) {
      "/", "/index.html" -> send(out, 200, "text/html; charset=utf-8", LivePage.html().toByteArray(), cookie)
      "/state" -> {
        viewer(r.query["sid"])?.let { v ->
          v.ack(r.query["got"]?.toLongOrNull() ?: 0L)
          synchronized(frameLock) { frameLock.notifyAll() }
        }
        // vârsta ultimului cadru: pagina deosebește „rețea slabă” de „camera nu dă imagine”
        val age = if (frameAt == 0L) -1 else System.currentTimeMillis() - frameAt
        val s = state
        val body = if (s.length > 2 && s.endsWith("}")) s.dropLast(1) + ",\"frameAge\":$age}" else s
        send(out, 200, "application/json; charset=utf-8", body.toByteArray(), cookie)
      }
      // confirmarea dintre două /state (la 0,5 s): cu cât vine mai des, cu atât stau mai puține cadre pe drum
      "/ack" -> {
        viewer(r.query["sid"])?.ack(r.query["got"]?.toLongOrNull() ?: 0L)
        synchronized(frameLock) { frameLock.notifyAll() }
        send(out, 200, "text/plain; charset=utf-8", "ok".toByteArray(), cookie)
      }
      "/cam" -> {
        val to = r.query["to"]
        setCam(to)
        send(out, 200, "application/json; charset=utf-8", "{\"cam\":\"$wantedCam\"}".toByteArray(), cookie)
      }
      "/flash" -> {
        val to = r.query["to"]
        if (to == "blink" || to == "off") flashMode = to
        send(out, 200, "application/json; charset=utf-8", "{\"flash\":\"$flashMode\"}".toByteArray(), cookie)
      }
      "/quality" -> {
        val to = r.query["to"]
        if (to == "360" || to == "480" || to == "720" || to == "1080") wantedQuality = to
        send(out, 200, "application/json; charset=utf-8", "{\"quality\":\"$wantedQuality\"}".toByteArray(), cookie)
      }
      "/fps" -> {
        val to = r.query["to"]
        if (to == "auto") wantedFps = 0
        else to?.toIntOrNull()?.let { if (it in 1..60) wantedFps = it }
        send(out, 200, "application/json; charset=utf-8", "{\"fps\":$wantedFps}".toByteArray(), cookie)
      }
      "/zoom" -> {
        r.query["to"]?.toDoubleOrNull()?.let { if (it in 0.5..30.0) wantedZoom = it }
        send(out, 200, "application/json; charset=utf-8", "{\"zoom\":$wantedZoom}".toByteArray(), cookie)
      }
      "/snap.jpg" -> {
        lastSnapAt = System.currentTimeMillis()
        val f = frame
        if (f == null) send(out, 503, "text/plain; charset=utf-8", L.tr("Fără imagine încă", "No image yet").toByteArray(), cookie)
        else send(out, 200, "image/jpeg", f, cookie)
      }
      "/stream" -> viewer(r.query["sid"]).let { v -> if (v != null) pacedStream(c, out, cookie, v) else stream(c, out, cookie) }
      else -> send(out, 404, "text/plain; charset=utf-8", "404".toByteArray(), cookie)
    }
  }

  private fun send(out: OutputStream, code: Int, type: String, body: ByteArray, extra: String = "") {
    val status = when (code) {
      200 -> "OK"
      403 -> "Forbidden"
      404 -> "Not Found"
      else -> "Service Unavailable"
    }
    val head = "HTTP/1.1 $code $status\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\n" +
      "Cache-Control: no-store\r\n$MARK: 1\r\nConnection: close\r\n$extra\r\n"
    out.write(head.toByteArray())
    out.write(body)
    out.flush()
  }

  /**
   * Fluxul paginii: mereu cel mai nou cadru, trimis doar dacă cele de pe drum au ajuns. Fiecare parte
   * are numărul cadrului (X-Seq). Fără cadre noi, la 1,5 s pleacă o parte goală: pagina știe că legătura trăiește.
   */
  private fun pacedStream(c: Socket, out: OutputStream, extra: String, v: Viewer) {
    c.soTimeout = 0
    c.tcpNoDelay = true
    v.reset(c)
    out.write(
      ("HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=$BOUNDARY\r\n" +
        "Cache-Control: no-store\r\nX-Accel-Buffering: no\r\nConnection: close\r\n$extra\r\n").toByteArray(),
    )
    out.flush()
    streaming.incrementAndGet()
    try {
      var seen = -1L
      var lastWrite = System.currentTimeMillis()
      while (running && !c.isClosed) {
        var bytes: ByteArray? = null
        synchronized(frameLock) {
          val f = frame
          if (f != null && frameSeq != seen && v.mayStart(f.size)) {
            bytes = f
            seen = frameSeq
          } else {
            try {
              frameLock.wait(500)
            } catch (_: InterruptedException) {
              return
            }
          }
        }
        val now = System.currentTimeMillis()
        // pagina nu mai cere /state: a plecat, dar tunelul ține conexiunea deschisă
        if (now - v.seenAt > 20_000) return
        val b = bytes
        if (b == null) {
          if (now - lastWrite < 1_500) continue
          out.write("--$BOUNDARY\r\nContent-Type: image/jpeg\r\nContent-Length: 0\r\n\r\n\r\n".toByteArray())
        } else {
          v.sending(seen, b.size)
          out.write("--$BOUNDARY\r\nContent-Type: image/jpeg\r\nX-Seq: $seen\r\nContent-Length: ${b.size}\r\n\r\n".toByteArray())
          out.write(b)
          out.write("\r\n".toByteArray())
          framesSent.incrementAndGet()
        }
        out.flush()
        lastWrite = System.currentTimeMillis()
        lastRequestAt = lastWrite
      }
    } finally {
      streaming.decrementAndGet()
    }
  }

  private fun stream(c: Socket, out: OutputStream, extra: String) {
    c.soTimeout = 0
    c.tcpNoDelay = true
    out.write(
      ("HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=$BOUNDARY\r\n" +
        "Cache-Control: no-store\r\nConnection: close\r\n$extra\r\n").toByteArray(),
    )
    out.flush()
    streaming.incrementAndGet()
    try {
      var seen = -1L
      while (running) {
        var f: ByteArray?
        synchronized(frameLock) {
          if (frameSeq == seen) {
            try {
              frameLock.wait(10_000)
            } catch (_: InterruptedException) {
              return
            }
          }
          seen = frameSeq
          f = frame
        }
        val bytes = f ?: continue
        lastRequestAt = System.currentTimeMillis()
        out.write("--$BOUNDARY\r\nContent-Type: image/jpeg\r\nContent-Length: ${bytes.size}\r\n\r\n".toByteArray())
        out.write(bytes)
        out.write("\r\n".toByteArray())
        out.flush() // dacă clientul e lent, flush blochează -> rată reală mai mică (o vede pagina)
        framesSent.incrementAndGet()
      }
    } catch (_: SocketTimeoutException) {
    } finally {
      streaming.decrementAndGet()
    }
  }
}
