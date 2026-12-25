package expo.modules.offlinenav

import com.valhalla.valhalla.Valhalla
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.Executors

/** Rutele fără internet. Ce se cere și cum se citește răspunsul e în src/lib/nav. */
class OfflineNavModule : Module() {
  // o cerere pe rând: motorul nu suportă două fire, iar o rută lungă nu ține pe loc aplicația
  private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "offline-nav").apply { isDaemon = true } }
  private var engine: Valhalla? = null

  private fun run(promise: Promise, work: () -> Any?) {
    io.execute {
      try {
        promise.resolve(work())
      } catch (e: Throwable) {
        // și UnsatisfiedLinkError: navigația lipsește, restul aplicației merge
        promise.reject("ERR_NAV", e.message ?: e.javaClass.simpleName, e)
      }
    }
  }

  private fun ready() = engine ?: throw IllegalStateException("not open")

  private fun close() {
    engine?.close()
    engine = null
  }

  override fun definition() = ModuleDefinition {
    Name("OfflineNav")

    AsyncFunction("open") { config: String, promise: Promise ->
      run(promise) {
        close()
        val file = File(appContext.reactContext!!.cacheDir, "valhalla.json")
        file.writeText(config)
        engine = Valhalla(file.absolutePath)
        null
      }
    }
    AsyncFunction("route") { request: String, promise: Promise -> run(promise) { ready().routeRaw(request) } }
    AsyncFunction("attributes") { request: String, promise: Promise -> run(promise) { ready().traceAttributesRaw(request) } }
    // textele mari se citesc aici: în JavaScript decodarea lor ar ține ecranul pe loc
    AsyncFunction("readText") { path: String, offset: Double, length: Int, promise: Promise ->
      run(promise) {
        RandomAccessFile(path, "r").use { f ->
          f.seek(offset.toLong())
          ByteArray(length).also(f::readFully).toString(Charsets.UTF_8)
        }
      }
    }
    AsyncFunction("close") { promise: Promise -> run(promise) { close() } }

    OnDestroy {
      io.execute { close() }
      io.shutdown()
    }
  }
}
