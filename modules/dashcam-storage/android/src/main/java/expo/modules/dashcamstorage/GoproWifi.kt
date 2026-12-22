package expo.modules.dashcamstorage

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetSocketAddress

/**
 * Wi-Fi-ul camerei, ca rețea separată: doar cererile către GoPro merg prin ea, restul aplicației
 * (Live, Telegram) și al telefonului rămâne pe date mobile. Android 10+ se leagă singur
 * (WifiNetworkSpecifier, cu dialogul sistemului prima dată); pe versiunile mai vechi, sau dacă
 * utilizatorul s-a legat de mână din Setări, folosim rețeaua găsită.
 */
class GoproWifi(private val ctx: Context, private val onChange: (Boolean) -> Unit) {
  private val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
  @Volatile private var own: Network? = null
  private var callback: ConnectivityManager.NetworkCallback? = null

  val canJoin get() = Build.VERSION.SDK_INT >= 29

  /** Rețeaua prin care se vede camera, sau null. */
  fun network(): Network? = own ?: manual()

  @Suppress("DEPRECATION")
  private fun manual(): Network? = try {
    cm.allNetworks.firstOrNull { n ->
      cm.getNetworkCapabilities(n)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true &&
        cm.getLinkProperties(n)?.linkAddresses?.any {
          val a = it.address
          a is Inet4Address && a.hostAddress?.startsWith(SUBNET) == true
        } == true
    }
  } catch (_: Exception) { null }

  /** Cere legătura; `done(true)` când e gata, `done(false)` dacă nu s-a putut sau a fost refuzată. */
  @Synchronized
  fun join(ssid: String, password: String, timeoutMs: Int, done: (Boolean) -> Unit) {
    if (network() != null) return done(true)
    if (Build.VERSION.SDK_INT < 29) return done(false)
    leave()
    val spec = WifiNetworkSpecifier.Builder().setSsid(ssid).setWpa2Passphrase(password).build()
    val req = NetworkRequest.Builder()
      .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
      .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
      .setNetworkSpecifier(spec)
      .build()
    var answered = false
    val cb = object : ConnectivityManager.NetworkCallback() {
      private fun answer(ok: Boolean) {
        if (answered) return
        answered = true
        done(ok)
      }
      override fun onAvailable(n: Network) {
        own = n
        answer(true)
        onChange(true)
      }
      override fun onUnavailable() {
        answer(false)
        release(this)
      }
      override fun onLost(n: Network) {
        if (own != n) return
        release(this)
        onChange(false)
      }
    }
    callback = cb
    cm.requestNetwork(req, cb, timeoutMs)
  }

  @Synchronized
  private fun release(cb: ConnectivityManager.NetworkCallback) {
    if (callback !== cb) return
    callback = null
    own = null
    try { cm.unregisterNetworkCallback(cb) } catch (_: Exception) {}
  }

  fun leave() {
    val cb = callback ?: return
    release(cb)
  }

  /**
   * GET către cameră, pe un socket legat de rețeaua ei. Scris de mână (nu HttpURLConnection) ca să
   * nu fie nevoie de http necriptat permis în toată aplicația.
   */
  fun get(path: String, timeoutMs: Int): String {
    val n = network() ?: throw IOException(L.tr("Telefonul nu e pe Wi-Fi-ul camerei", "The phone is not on the camera's Wi-Fi"))
    val (port, p) = target(path)
    n.socketFactory.createSocket().use { s ->
      s.soTimeout = timeoutMs
      s.connect(InetSocketAddress(HOST, port), timeoutMs)
      s.getOutputStream().apply {
        write("GET $p HTTP/1.0\r\nHost: $HOST\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
        flush()
      }
      val out = ByteArrayOutputStream()
      val buf = ByteArray(8192)
      val inp = s.getInputStream()
      val end = System.currentTimeMillis() + timeoutMs
      while (out.size() < MAX_BODY && System.currentTimeMillis() < end) {
        val k = inp.read(buf)
        if (k < 0) break
        out.write(buf, 0, k)
        if (complete(out.toByteArray())) break
      }
      return body(out.toByteArray())
    }
  }

  private fun split(raw: ByteArray): Pair<String, String>? {
    val t = raw.toString(Charsets.UTF_8)
    val i = t.indexOf("\r\n\r\n")
    return if (i < 0) null else t.substring(0, i) to t.substring(i + 4)
  }

  /** Unele servere țin conexiunea deschisă: ne oprim la Content-Length. */
  private fun complete(raw: ByteArray): Boolean {
    val (head, body) = split(raw) ?: return false
    val len = Regex("(?im)^content-length:\\s*(\\d+)").find(head)?.groupValues?.get(1)?.toIntOrNull() ?: return false
    return body.toByteArray(Charsets.UTF_8).size >= len
  }

  private fun body(raw: ByteArray): String {
    val (head, body) = split(raw) ?: throw IOException(L.tr("Camera nu a răspuns", "The camera did not answer"))
    val code = head.substringAfter(' ', "").take(3).toIntOrNull() ?: 0
    if (code !in 200..299) throw IOException("HTTP $code")
    return body
  }

  /** oprește copierea în curs (începe filmarea) */
  @Volatile var cancelled = false

  /** „:8080/cale” → (8080, „/cale”); fără port, 80 */
  private fun target(path: String): Pair<Int, String> {
    val m = Regex("^:(\\d+)(/.*)$").find(path) ?: return 80 to path
    return m.groupValues[1].toInt() to m.groupValues[2]
  }

  /**
   * Copiază un fișier de pe cardul camerei. Scrie întâi în `.part`, de unde poate continua data
   * viitoare dacă serverul camerei acceptă (206); altfel o ia de la capăt.
   */
  fun download(path: String, dest: String, progress: (Long, Long) -> Unit): Long {
    val n = network() ?: throw IOException(L.tr("Telefonul nu e pe Wi-Fi-ul camerei", "The phone is not on the camera's Wi-Fi"))
    val (port, p) = target(path)
    val part = File("$dest.part")
    val had = if (part.exists()) part.length() else 0L
    n.socketFactory.createSocket().use { s ->
      s.soTimeout = 15_000
      s.receiveBufferSize = 1024 * 1024
      s.connect(InetSocketAddress(HOST, port), 8000)
      val range = if (had > 0) "Range: bytes=$had-\r\n" else ""
      s.getOutputStream().apply {
        write("GET $p HTTP/1.0\r\nHost: $HOST\r\n${range}Connection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
        flush()
      }
      val input = BufferedInputStream(s.getInputStream(), 256 * 1024)
      val head = StringBuilder()
      while (!head.endsWith("\r\n\r\n")) {
        val c = input.read()
        if (c < 0 || head.length > 16_384) throw IOException(L.tr("Camera nu a răspuns", "The camera did not answer"))
        head.append(c.toChar())
      }
      val code = head.substring(head.indexOf(" ") + 1).take(3).toIntOrNull() ?: 0
      // .part e deja mai mare decât fișierul: nu e al lui
      if (code == 416) part.delete()
      if (code != 200 && code != 206) throw IOException("HTTP $code")
      val len = Regex("(?im)^content-length:\\s*(\\d+)").find(head)?.groupValues?.get(1)?.toLongOrNull()
        ?: throw IOException("Content-Length")
      var done = if (code == 206) had else 0L
      val total = done + len
      var said = 0L
      FileOutputStream(part, code == 206).use { out ->
        val buf = ByteArray(256 * 1024)
        while (done < total) {
          if (cancelled) throw IOException(L.tr("Copierea a fost oprită", "The copy was stopped"))
          val k = input.read(buf, 0, minOf(buf.size.toLong(), total - done).toInt())
          if (k < 0) throw IOException(L.tr("Legătura s-a întrerupt", "The connection was interrupted"))
          out.write(buf, 0, k)
          done += k
          val now = System.currentTimeMillis()
          if (now - said > 500) {
            said = now
            progress(done, total)
          }
        }
        out.fd.sync()
      }
      val file = File(dest)
      if (!part.renameTo(file)) throw IOException("rename")
      return total
    }
  }

  /** Socketul pentru imagine: camera trimite pe portul 8554 al telefonului. */
  fun previewSocket(): DatagramSocket {
    val n = network() ?: throw IOException(L.tr("Telefonul nu e pe Wi-Fi-ul camerei", "The phone is not on the camera's Wi-Fi"))
    val s = DatagramSocket(null)
    try {
      s.reuseAddress = true
      s.receiveBufferSize = 1024 * 1024
      s.bind(InetSocketAddress(PREVIEW_PORT))
      n.bindSocket(s)
    } catch (e: Exception) {
      s.close()
      throw e
    }
    return s
  }

  companion object {
    const val HOST = "10.5.5.9"
    const val PREVIEW_PORT = 8554
    private const val SUBNET = "10.5.5."
    private const val MAX_BODY = 2 * 1024 * 1024
  }
}
