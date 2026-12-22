package expo.modules.dashcamstorage

import android.util.Log
import com.jcraft.jsch.ChannelShell
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import java.io.InputStream

/**
 * Tunel pentru Live „de oriunde”: telefonul din mașină stă pe date mobile / hotspot, în spatele
 * NAT-ului operatorului, deci serverul local nu se vede din internet. Deschidem un tunel SSH invers
 * (JSch, Java pur, fără binare externe) către un serviciu gratuit și primim o adresă https publică
 * care duce la serverul Live de pe telefon.
 *
 * Mai multe servicii, pe rând (unele pică / au limită de timp). Pe date mobile și pe hotspot
 * operatorul blochează des portul 22 ieșitor, de aceea punem întâi serviciile pe portul 443
 * (serveo, pinggy), care trec prin aproape orice rețea; localhost.run (port 22) rămâne pentru Wi-Fi.
 * Dacă unul nu răspunde, trecem la următorul. Adresa se poate schimba la reconectare; JS-ul o
 * citește din `url` și o retrimite pe Telegram când se schimbă.
 */
object LiveTunnel {
  private const val TAG = "DashcamTunnel"

  /** un serviciu de tunel SSH invers */
  private data class Provider(
    val name: String,
    val host: String,
    val port: Int,
    val user: String,
    /** portul cerut pe server (80 = subdomeniu http; 0 = server alege) */
    val remotePort: Int,
    /** adresa publică din textul sesiunii */
    val urlRe: Regex,
  )

  private val PROVIDERS = listOf(
    // 443 întâi (trece de blocarea portului 22 pe date mobile / hotspot):
    // serveo dă adresa pe serveousercontent.com (NU serveo.net)
    Provider("serveo.net:443", "serveo.net", 443, "nokey", 80, Regex("""https://[a-z0-9-]+\.serveousercontent\.com""")),
    Provider("pinggy:443", "free.pinggy.io", 443, "nokey", 0, Regex("""https://[a-z0-9-]+\.[a-z0-9.-]*pinggy\.(link|online|dev)""")),
    // port 22 (merge pe Wi-Fi obișnuit, des blocat pe date mobile):
    Provider("localhost.run", "localhost.run", 22, "nokey", 80, Regex("""https://[a-z0-9]{6,}\.lhr\.life""")),
    Provider("serveo.net:22", "serveo.net", 22, "nokey", 80, Regex("""https://[a-z0-9-]+\.serveousercontent\.com""")),
  )

  /** suprascrise doar de testele de pe desktop (un singur provider, pe 127.0.0.1) */
  @Volatile var testHost: String? = null
  @Volatile var testPort = 0

  @Volatile private var thread: Thread? = null
  @Volatile private var session: Session? = null
  @Volatile private var want = false
  @Volatile private var localPort = 0
  @Volatile var url: String? = null
    private set
  @Volatile var error: String? = null
    private set

  @Synchronized
  fun start(port: Int) {
    if (want && port == localPort && thread?.isAlive == true) return
    stop()
    want = true
    localPort = port
    thread = Thread({ loop() }, "dashcam-tunnel").apply {
      isDaemon = true
      start()
    }
  }

  @Synchronized
  fun stop() {
    want = false
    url = null
    try {
      session?.disconnect()
    } catch (_: Exception) {}
    session = null
    thread?.interrupt()
    thread = null
  }

  private fun loop() {
    var wait = 4_000L
    var idx = 0
    while (want) {
      val provider = if (testHost != null)
        Provider("test", testHost!!, testPort, "nokey", 80, Regex("""https://[a-z0-9]{6,}\.lhr\.life"""))
      else PROVIDERS[idx % PROVIDERS.size]
      val began = System.currentTimeMillis()
      var ok = false
      try {
        runOnce(provider)
        ok = true
      } catch (_: InterruptedException) {
        break
      } catch (e: Exception) {
        error = "${provider.name}: ${e.message ?: e.javaClass.simpleName}"
        Log.w(TAG, "tunel $error")
      }
      url = null
      if (!want) break
      // a ținut peste 2 min = provider bun, rămânem pe el și reluăm repede; altfel trecem la următorul
      val lasted = System.currentTimeMillis() - began
      if (ok && lasted > 120_000) {
        wait = 4_000L
        idx = 0 // întâi serveo din nou, chiar dacă ținea altul
      } else {
        idx++
        wait = (wait + 3_000L).coerceAtMost(60_000L)
      }
      try {
        Thread.sleep(wait)
      } catch (_: InterruptedException) {
        break
      }
    }
  }

  private fun runOnce(p: Provider) {
    val jsch = JSch()
    val s = jsch.getSession(p.user, p.host, p.port)
    s.setConfig("StrictHostKeyChecking", "no")
    // serviciile primesc utilizatorul fără cheie / parolă: JSch încearcă întâi „none”
    s.setConfig("PreferredAuthentications", "none,publickey,keyboard-interactive,password")
    // legătura moartă se vede în ~30 s, nu în peste un minut
    s.setServerAliveInterval(10_000)
    s.setServerAliveCountMax(2)
    s.timeout = 45_000
    session = s
    s.connect(45_000)
    // ca `ssh -R [remotePort]:localhost:PORT`: bind gol (toate adresele), nu „localhost”
    s.setPortForwardingR("", p.remotePort, "127.0.0.1", localPort)
    val ch = s.openChannel("shell") as ChannelShell
    // fără pty: unele servere nu răspund la pty-req (-> „channel request: timeout”); adresa vine oricum
    ch.setPty(false)
    val input: InputStream = ch.inputStream
    ch.connect(45_000)
    error = null
    val buf = ByteArray(4096)
    val text = StringBuilder()
    while (want && s.isConnected && !ch.isClosed) {
      if (input.available() > 0) {
        val n = input.read(buf)
        if (n < 0) break
        text.append(String(buf, 0, n))
        // serverul anunță adresa (uneori o schimbă) în textul sesiunii
        p.urlRe.findAll(text).lastOrNull()?.let { url = it.value }
        if (text.length > 16_000) text.delete(0, text.length - 4_000)
      } else Thread.sleep(400)
    }
    try {
      ch.disconnect()
    } catch (_: Exception) {}
    try {
      s.disconnect()
    } catch (_: Exception) {}
    if (want) throw IllegalStateException(L.tr("conexiunea s-a închis", "the connection was closed"))
  }
}
