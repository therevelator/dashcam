package expo.modules.dashcamstorage

import android.util.Log
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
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
  private val pool = Executors.newCachedThreadPool()
  private val active = ConcurrentHashMap<Int, HttpURLConnection>()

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

  /** conectat acum la relay */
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
      c.disconnect()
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
        connected = true
        error = null
        backoff = 2_000L
        Log.i(TAG, "relay conectat")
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
                  c.disconnect()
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
    if (why != null) error = why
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

  /** o cerere a vizitatorului, făcută local pe LiveServer; răspunsul pleacă pe bucăți */
  private fun serve(ws: WebSocket, my: Int, rid: Int, method: String, path: String, headers: Map<String, String>) {
    var conn: HttpURLConnection? = null
    try {
      if (!path.startsWith("/")) throw IllegalArgumentException("path")
      @Suppress("DEPRECATION")
      conn = (URL("http://127.0.0.1:$localPort$path").openConnection() as HttpURLConnection).apply {
        requestMethod = if (method == "HEAD") "HEAD" else "GET"
        connectTimeout = 5_000
        readTimeout = 30_000
        instanceFollowRedirects = false
        useCaches = false
        for ((k, v) in headers) setRequestProperty(k, v)
      }
      active[rid] = conn
      val code = conn.responseCode
      val out = mutableMapOf<String, String>()
      for ((k, v) in conn.headerFields) {
        if (k == null || v.isNullOrEmpty()) continue
        val lk = k.lowercase()
        if (lk == "content-type" || lk == "set-cookie" || lk == "cache-control") out[lk] = v.joinToString(", ")
      }
      header(ws, rid, code, out)
      val input: InputStream? = if (code >= 400) conn.errorStream else conn.inputStream
      if (input != null && method != "HEAD") pump(ws, my, rid, input)
    } catch (e: Exception) {
      if (active.containsKey(rid)) Log.d(TAG, "cerere $path: ${e.message}")
    } finally {
      active.remove(rid)
      try {
        conn?.disconnect()
      } catch (_: Exception) {}
      if (my == gen) ws.send("{\"t\":\"end\",\"id\":$rid}")
    }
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
