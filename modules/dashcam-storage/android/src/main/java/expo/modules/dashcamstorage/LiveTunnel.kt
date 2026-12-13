package expo.modules.dashcamstorage

import android.util.Log
import com.jcraft.jsch.ChannelShell
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import java.io.InputStream

/**
 * Tunel pentru Live „de oriunde”: telefonul din mașină stă pe date mobile, în spatele NAT-ului
 * operatorului, deci serverul local nu se vede din internet. Deschidem un tunel SSH invers către
 * localhost.run (gratuit, fără cont, fără binare externe: JSch, Java pur) și primim o adresă
 * https://….lhr.life care duce la serverul Live de pe telefon. Adresa se poate schimba la reconectare;
 * JS-ul o citește din `url()` și o retrimite pe Telegram când se schimbă.
 *
 * Reconectare automată cu pauze crescătoare; totul pe un fir separat.
 */
object LiveTunnel {
  private const val TAG = "DashcamTunnel"
  /** serverul de tunel (variabile doar pentru testele de pe desktop) */
  @Volatile var host = "localhost.run"
  @Volatile var sshPort = 22
  /** adresa tunelului (nu linkurile spre documentația localhost.run din mesajul de bun venit) */
  private val URL_RE = Regex("""https://[a-z0-9]{6,}\.lhr\.life""")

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
    var wait = 5_000L
    while (want) {
      val began = System.currentTimeMillis()
      try {
        runOnce()
      } catch (_: InterruptedException) {
        break
      } catch (e: Exception) {
        error = e.message ?: e.javaClass.simpleName
        Log.w(TAG, "tunel: ${error}")
      }
      url = null
      if (!want) break
      // a mers o vreme: reluăm repede; altfel pauze crescătoare (fără net nu batem serverul)
      wait = if (System.currentTimeMillis() - began > 120_000) 5_000L else (wait * 2).coerceAtMost(120_000L)
      try {
        Thread.sleep(wait)
      } catch (_: InterruptedException) {
        break
      }
    }
  }

  private fun runOnce() {
    val jsch = JSch()
    val s = jsch.getSession("nokey", host, sshPort)
    s.setConfig("StrictHostKeyChecking", "no")
    // localhost.run primește utilizatorul „nokey” fără cheie / parolă: JSch încearcă întâi „none”
    s.setServerAliveInterval(20_000)
    s.setServerAliveCountMax(3)
    s.timeout = 30_000
    session = s
    s.connect(20_000)
    // portul 80 pe server -> serverul Live de pe telefon
    // ca `ssh -R 80:localhost:PORT nokey@localhost.run`: OpenSSH trimite adresa de ascultare „localhost”
    s.setPortForwardingR("localhost", 80, "127.0.0.1", localPort)
    val ch = s.openChannel("shell") as ChannelShell
    // cu terminal, ca la `ssh` interactiv: localhost.run scrie adresa tunelului în sesiune
    ch.setPty(true)
    val input: InputStream = ch.inputStream
    ch.connect(15_000)
    error = null
    val buf = ByteArray(4096)
    val text = StringBuilder()
    while (want && s.isConnected && !ch.isClosed) {
      if (input.available() > 0) {
        val n = input.read(buf)
        if (n < 0) break
        text.append(String(buf, 0, n))
        // serverul anunță adresa (uneori o schimbă) în textul sesiunii
        URL_RE.findAll(text).lastOrNull()?.let { url = it.value }
        if (text.length > 16_000) text.delete(0, text.length - 4_000)
      } else Thread.sleep(500)
    }
    try {
      ch.disconnect()
    } catch (_: Exception) {}
    try {
      s.disconnect()
    } catch (_: Exception) {}
    if (want) throw IllegalStateException("conexiunea tunelului s-a închis")
  }
}
