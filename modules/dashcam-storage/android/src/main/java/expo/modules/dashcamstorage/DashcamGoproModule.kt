package expo.modules.dashcamstorage

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executors

/** Rețeaua camerei, folosită și de previzualizare (GoproPreviewView). */
object GoproLink {
  @Volatile var wifi: GoproWifi? = null
}

/**
 * GoPro (Hero 5 și mai noi, API neoficial) ca a doua cameră: comenzi pe Bluetooth LE, imagine și
 * comenzi de rezervă pe Wi-Fi-ul camerei. Logica (când pornește, ce trimite) e în src/lib/gopro.
 */
class DashcamGoproModule : Module() {
  // Bluetooth și HTTP pe fire separate: o cerere HTTP blocată nu întârzie comanda de înregistrare
  private val bleIo = Executors.newSingleThreadExecutor { r -> Thread(r, "gopro-ble").apply { isDaemon = true } }
  private val httpIo = Executors.newSingleThreadExecutor { r -> Thread(r, "gopro-http").apply { isDaemon = true } }
  private val fileIo = Executors.newSingleThreadExecutor { r -> Thread(r, "gopro-file").apply { isDaemon = true } }
  private var bleLink: GoproBle? = null

  private fun ble(): GoproBle = bleLink ?: GoproBle(appContext.reactContext!!) { why ->
    sendEvent("onGoproDisconnected", mapOf("reason" to why))
  }.also { bleLink = it }

  private fun wifi(): GoproWifi = GoproLink.wifi ?: GoproWifi(appContext.reactContext!!.applicationContext) { on ->
    sendEvent("onGoproWifi", mapOf("connected" to on))
  }.also { GoproLink.wifi = it }

  private fun run(on: java.util.concurrent.ExecutorService, promise: Promise, work: () -> Any?) {
    on.execute {
      try {
        promise.resolve(work())
      } catch (e: Exception) {
        promise.reject("ERR_GOPRO", e.message ?: e.javaClass.simpleName, e)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("DashcamGopro")
    Events("onGoproDisconnected", "onGoproWifi", "onGoproDownload")

    AsyncFunction("scan") { ms: Int, promise: Promise -> run(bleIo, promise) { ble().scan(ms.toLong().coerceIn(1000, 30_000)) } }
    AsyncFunction("connect") { address: String, promise: Promise -> run(bleIo, promise) { ble().connect(address) } }
    AsyncFunction("request") { channel: String, bytes: List<Int>, timeoutMs: Int, promise: Promise ->
      run(bleIo, promise) {
        ble().request(channel, ByteArray(bytes.size) { bytes[it].toByte() }, timeoutMs.toLong()).map { it.toInt() and 0xFF }
      }
    }
    AsyncFunction("disconnect") { promise: Promise -> run(bleIo, promise) { bleLink?.close(); null } }

    /** true = aplicația se poate lega singură la Wi-Fi-ul camerei */
    Function("canJoinWifi") { wifi().canJoin }
    Function("wifiReady") { wifi().network() != null }
    AsyncFunction("joinWifi") { ssid: String, password: String, timeoutMs: Int, promise: Promise ->
      try {
        wifi().join(ssid, password, timeoutMs) { promise.resolve(it) }
      } catch (e: Exception) {
        promise.reject("ERR_GOPRO_WIFI", e.message ?: e.javaClass.simpleName, e)
      }
    }
    Function("leaveWifi") { GoproLink.wifi?.leave() }
    AsyncFunction("httpGet") { path: String, timeoutMs: Int, promise: Promise -> run(httpIo, promise) { wifi().get(path, timeoutMs) } }
    AsyncFunction("download") { path: String, dest: String, promise: Promise ->
      wifi().cancelled = false
      run(fileIo, promise) {
        wifi().download(path, dest) { done, total -> sendEvent("onGoproDownload", mapOf("done" to done.toDouble(), "total" to total.toDouble())) }.toDouble()
      }
    }
    Function("cancelDownload") { GoproLink.wifi?.cancelled = true }

    View(GoproPreviewView::class) {
      Events("onPreviewState")
      Prop("running") { view: GoproPreviewView, on: Boolean -> view.setRunning(on) }
      OnViewDestroys { view: GoproPreviewView -> view.destroy() }
    }

    OnDestroy {
      bleLink?.close()
      GoproLink.wifi?.cancelled = true
      GoproLink.wifi?.leave()
      GoproLink.wifi = null
      bleIo.shutdownNow()
      httpIo.shutdownNow()
      fileIo.shutdownNow()
    }
  }
}
