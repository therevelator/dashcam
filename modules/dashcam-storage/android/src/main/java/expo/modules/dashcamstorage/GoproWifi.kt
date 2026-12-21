package expo.modules.dashcamstorage

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import java.io.ByteArrayOutputStream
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
    n.socketFactory.createSocket().use { s ->
      s.soTimeout = timeoutMs
      s.connect(InetSocketAddress(HOST, 80), timeoutMs)
      s.getOutputStream().apply {
        write("GET $path HTTP/1.0\r\nHost: $HOST\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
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
