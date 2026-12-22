package expo.modules.dashcamstorage

import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.EOFException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Relay-ul propriu (Cloudflare Worker din tools/live-relay): link FIX spre pagina Live, oricâte
 * reconectări ar fi. Telefonul ține o conexiune WebSocket spre Worker; fiecare cerere a cuiva care
 * se uită vine pe ea, o facem local pe LiveServer (127.0.0.1) și trimitem înapoi răspunsul pe
 * bucăți, inclusiv fluxul MJPEG. Cheia din link o verifică tot LiveServer, ca până acum.
 *
 * Protocolul e descris în tools/live-relay/src/index.js. Bucățile se adună cât e ceva de citit
 * imediat (un cadru întreg = de obicei un singur mesaj): Cloudflare numără mesajele primite.
 */
object LiveRelay {
  private const val TAG = "DashcamRelay"
  /** cel mai mare mesaj binar trimis (un cadru 1080p încape) */
  private const val CHUNK = 512 * 1024
  /** cât lăsăm să se strângă în coada WebSocket-ului (vizitator / rețea lentă) înainte să sărim */
  private const val MAX_QUEUE = 1024L * 1024

  private val client = OkHttpClient.Builder()
    // ping-uri de protocol: Cloudflare le răspunde singur, fără cost; NAT-ul operatorului nu taie.
    // Des, ca o legătură moartă (tunel rutier, schimbare de rețea) să se vadă în ~10-20 s
    .pingInterval(10, TimeUnit.SECONDS)
    .readTimeout(0, TimeUnit.MILLISECONDS)
    .connectTimeout(20, TimeUnit.SECONDS)
    .dns(RelayDns)
    .build()
  private const val VERIFY_MS = 180_000L
  private val checker = client.newBuilder().readTimeout(15, TimeUnit.SECONDS).callTimeout(25, TimeUnit.SECONDS).build()
  private val pool = Executors.newCachedThreadPool()
  private val active = ConcurrentHashMap<Int, Socket>()

  @Volatile private var ws: WebSocket? = null
  @Volatile private var want = false
  @Volatile private var base = ""
  @Volatile private var id = ""
  @Volatile private var secret = ""
  @Volatile private var localPort = 0
  @Volatile private var gen = 0
  @Volatile private var backoff = 2_000L
  /** doar testele de pe desktop (relay local pe http://127.0.0.1) */
  @Volatile var allowInsecure = false

  /** conectat acum la relay ȘI linkul public verificat (vezi verifyLoop) */
  @Volatile var connected = false
    private set
  @Volatile var error: String? = null
    private set

  /** linkul public (fără cheie), sau null cât nu e conectat */
  val url: String?
    get() = if (connected && base.isNotEmpty()) "$base/v/$id" else null

  @Synchronized
  fun start(relayUrl: String, relayId: String, relaySecret: String, port: Int) {
    val b = relayUrl.trim().trimEnd('/')
    if (want && b == base && relayId == id && relaySecret == secret && port == localPort) return
    stop()
    if (!b.startsWith("https://") && !(allowInsecure && b.startsWith("http://"))) {
      error = L.tr("adresa relay-ului trebuie să înceapă cu https://", "the relay address must start with https://")
      return
    }
    base = b
    id = relayId
    secret = relaySecret
    localPort = port
    want = true
    backoff = 2_000L
    connect()
  }

  @Synchronized
  fun stop() {
    want = false
    gen++
    connected = false
    try {
      ws?.close(1000, "stop")
    } catch (_: Exception) {}
    ws = null
    cancelAll()
  }

  private fun cancelAll() {
    for (c in active.values) try {
      c.close()
    } catch (_: Exception) {}
    active.clear()
  }

  private fun connect() {
    if (!want) return
    val my = ++gen
    val wsUrl = base.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://") + "/phone/$id?s=$secret"
    val req = Request.Builder().url(wsUrl).build()
    ws = client.newWebSocket(req, object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        if (my != gen) return webSocket.cancel()
        Log.i(TAG, "relay conectat")
        pool.execute { verifyLoop(webSocket, my) }
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        if (my != gen) return
        try {
          val m = JSONObject(text)
          when (m.optString("t")) {
            "req" -> {
              val rid = m.getInt("id")
              val path = m.optString("p", "/")
              val method = m.optString("m", "GET")
              val h = m.optJSONObject("h")
              val headers = mutableMapOf<String, String>()
              h?.keys()?.forEach { k -> headers[k] = h.optString(k) }
              pool.execute { serve(webSocket, my, rid, method, path, headers) }
            }
            "cancel" -> active.remove(m.optInt("id"))?.let { c ->
              pool.execute {
                try {
                  c.close()
                } catch (_: Exception) {}
              }
            }
          }
        } catch (e: Exception) {
          Log.d(TAG, "mesaj relay: ${e.message}")
        }
      }

      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(1000, null)
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = lost(my, if (code == 4000) null else "closed $code")

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        val why = when (response?.code) {
          403 -> L.tr("relay-ul a refuzat secretul (id folosit de alt telefon?)", "the relay refused the secret (id used by another phone?)")
          404 -> L.tr("adresa relay-ului e greșită (404)", "wrong relay address (404)")
          else -> t.message ?: t.javaClass.simpleName
        }
        lost(my, why)
      }
    })
  }

  private fun lost(my: Int, why: String?) {
    if (my != gen) return
    connected = false
    // verificarea eșuată spune mai clar ce nu merge decât „Canceled”
    if (why != null && why != "Canceled") error = why
    cancelAll()
    if (!want) return
    val wait = backoff
    backoff = (backoff * 2).coerceAtMost(15_000L)
    pool.execute {
      try {
        Thread.sleep(wait)
      } catch (_: InterruptedException) {
        return@execute
      }
      synchronized(this) { if (want && my == gen) connect() }
    }
  }

  private fun header(ws: WebSocket, rid: Int, code: Int, headers: Map<String, String>) {
    val h = JSONObject()
    for ((k, v) in headers) h.put(k, v)
    ws.send(JSONObject().put("t", "head").put("id", rid).put("s", code).put("h", h).toString())
  }

  /**
   * o cerere a vizitatorului, făcută local pe LiveServer; răspunsul pleacă pe bucăți.
   *
   * Prin socket simplu, NU prin HttpURLConnection / OkHttp: în release Android le interzice HTTP-ul
   * necriptat, chiar și spre 127.0.0.1, deci nicio cerere nu ajungea la server și pagina spunea
   * „telefonul nu a răspuns”.
   */
  private fun serve(ws: WebSocket, my: Int, rid: Int, method: String, path: String, headers: Map<String, String>) {
    val s = Socket()
    var headSent = false
    try {
      if (!path.startsWith("/") || path.any { it <= ' ' }) throw IllegalArgumentException("path")
      active[rid] = s
      s.tcpNoDelay = true
      s.connect(InetSocketAddress("127.0.0.1", localPort), 5_000)
      s.soTimeout = 30_000
      val req = StringBuilder(if (method == "HEAD") "HEAD" else "GET").append(' ').append(path).append(" HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n")
      for ((k, v) in headers) if ((k + v).none { it == '\r' || it == '\n' }) req.append(k).append(": ").append(v).append("\r\n")
      s.getOutputStream().apply {
        write(req.append("\r\n").toString().toByteArray())
        flush()
      }
      val input = BufferedInputStream(s.getInputStream(), 64 * 1024)
      val code = readLine(input).split(' ').getOrNull(1)?.toIntOrNull() ?: throw IllegalStateException(L.tr("răspuns local greșit", "bad local response"))
      val out = mutableMapOf<String, String>()
      while (true) {
        val line = readLine(input)
        if (line.isEmpty()) break
        val c = line.indexOf(':')
        val k = if (c > 0) line.substring(0, c).trim().lowercase() else continue
        if (k == "content-type" || k == "set-cookie" || k == "cache-control") out[k] = line.substring(c + 1).trim()
      }
      header(ws, rid, code, out)
      headSent = true
      if (method != "HEAD") pump(ws, my, rid, input)
    } catch (e: Exception) {
      if (active.containsKey(rid)) {
        Log.d(TAG, "cerere $path: ${e.message}")
        // spunem ce s-a întâmplat, nu lăsăm relay-ul să creadă că telefonul nu răspunde
        if (!headSent && my == gen) header(ws, rid, 502, mapOf("content-type" to "text/plain; charset=utf-8", "x-dashcam-error" to (e.message ?: e.javaClass.simpleName)))
      }
    } finally {
      active.remove(rid)
      try {
        s.close()
      } catch (_: Exception) {}
      if (my == gen) ws.send("{\"t\":\"end\",\"id\":$rid}")
    }
  }

  private fun readLine(input: InputStream): String {
    val sb = StringBuilder()
    while (true) {
      val b = input.read()
      if (b < 0) throw EOFException(L.tr("serverul local s-a închis", "the local server closed"))
      if (b == '\n'.code) return sb.toString().trimEnd('\r')
      if (sb.length > 16 * 1024) throw IllegalStateException("antet")
      sb.append(b.toChar())
    }
  }

  /**
   * Linkul se dă mai departe doar dacă merge cap-coadă: telefonul își cere singur o pagină prin
   * internet -> relay -> telefon. Fără cheie, LiveServer răspunde 403, deci cererea a ajuns.
   * Se repetă la 3 minute; de trei ori la rând fără răspuns = conexiunea se reface.
   */
  private fun verifyLoop(ws: WebSocket, my: Int) {
    var bad = 0
    while (my == gen && want) {
      val why = verify()
      if (my != gen) return
      if (why == null) {
        bad = 0
        connected = true
        error = null
        backoff = 2_000L
      } else {
        Log.i(TAG, "verificare link: $why")
        error = why
        if (++bad >= 3) {
          connected = false
          ws.cancel() // onFailure -> lost() -> reconectare
          return
        }
      }
      try {
        Thread.sleep(if (bad > 0) 3_000L else VERIFY_MS)
      } catch (_: InterruptedException) {
        return
      }
    }
  }

  /** null = linkul public răspunde; altfel de ce nu */
  private fun verify(): String? =
    try {
      checker.newCall(Request.Builder().url("$base/v/$id/state").build()).execute().use { r ->
        when {
          r.code == 403 || r.code == 200 -> null
          r.code == 429 && r.body?.string()?.startsWith("busy") == true -> null
          else -> L.tr("linkul Cloudflare răspunde cu eroarea ${r.code}", "the Cloudflare link answers with error ${r.code}")
        }
      }
    } catch (e: Exception) {
      e.message ?: e.javaClass.simpleName
    }

  private fun pump(ws: WebSocket, my: Int, rid: Int, input: InputStream) {
    val buf = ByteArray(CHUNK + 4)
    buf[0] = (rid ushr 24).toByte()
    buf[1] = (rid ushr 16).toByte()
    buf[2] = (rid ushr 8).toByte()
    buf[3] = rid.toByte()
    while (my == gen && active.containsKey(rid)) {
      var n = input.read(buf, 4, CHUNK)
      if (n < 0) break
      // adunăm tot ce e deja sosit (antet + cadru + CRLF), ca să plece ca un singur mesaj
      while (n < CHUNK && input.available() > 0) {
        val r = input.read(buf, 4 + n, CHUNK - n)
        if (r < 0) break
        n += r
      }
      // rețea lentă: nu umplem memoria; așteptăm (LiveServer încetinește singur, pagina vede rata reală)
      while (ws.queueSize() > MAX_QUEUE && my == gen && active.containsKey(rid)) Thread.sleep(50)
      if (!ws.send(buf.toByteString(0, n + 4))) break
    }
  }
}
