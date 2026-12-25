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

  /**
   * Scoate plăcile grafului din .tar în `dir`, de la ultima la prima, și taie fișierul după fiecare: nu cere loc dublu,
   * iar dacă aplicația se închide, data viitoare continuă. Textele de la început rămân în el.
   */
  private fun unpack(path: String, dir: File) {
    val tar = File(path)
    RandomAccessFile(tar, "rw").use { f ->
      val found = ArrayList<Triple<String, Long, Int>>()
      val head = ByteArray(512)
      var at = 0L
      while (at + 512 <= f.length()) {
        f.seek(at)
        f.readFully(head)
        if (head[0].toInt() == 0) break
        val name = String(head, 0, 100, Charsets.US_ASCII).substringBefore('\u0000')
        val size = String(head, 124, 12, Charsets.US_ASCII).trim(' ', '\u0000').toLong(8)
        if (name.endsWith(".gph.gz") && !name.contains("..")) found.add(Triple(name, at, size.toInt()))
        at += 512 + (size + 511) / 512 * 512
      }
      for ((name, start, size) in found.asReversed()) {
        // șters între timp din listă
        if (!tar.exists()) throw IllegalStateException("deleted")
        val out = File(dir, name)
        out.parentFile!!.mkdirs()
        val part = File(out.path + ".part")
        val data = ByteArray(size)
        f.seek(start + 512)
        f.readFully(data)
        part.writeBytes(data)
        if (!part.renameTo(out)) throw IllegalStateException(name)
        f.setLength(start)
      }
    }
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
    AsyncFunction("unpack") { path: String, dir: String, promise: Promise -> run(promise) { unpack(path, File(dir)); null } }
    AsyncFunction("close") { promise: Promise -> run(promise) { close() } }

    OnDestroy {
      io.execute { close() }
      io.shutdown()
    }
  }
}
