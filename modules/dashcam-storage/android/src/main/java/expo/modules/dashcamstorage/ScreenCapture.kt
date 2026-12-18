package expo.modules.dashcamstorage

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.view.PixelCopy
import java.io.File
import java.io.FileOutputStream

/**
 * Captura ecranului aplicației exact cum se vede: imaginea camerei + tot overlay-ul (viteză, HUD,
 * semne, OBD). PixelCopy pe fereastră citește ce a compus sistemul, deci include și TextureView-ul
 * preview-ului (un View.draw() pe Canvas l-ar lăsa negru). Fișierul e scris pe un fir separat.
 */
object ScreenCapture {
  private val thread by lazy { HandlerThread("dashcam-screenshot").apply { start() } }

  /** Doar pe firul UI. [done] primește calea fișierului JPEG sau o eroare. */
  fun capture(activity: Activity?, output: String, quality: Int, done: (Result<Map<String, Any>>) -> Unit) {
    val window = activity?.window ?: return done(Result.failure(IllegalStateException(L.tr("Fereastra aplicației nu e disponibilă", "App window not available"))))
    val decor = window.decorView
    val w = decor.width
    val h = decor.height
    if (w <= 0 || h <= 0) return done(Result.failure(IllegalStateException(L.tr("Ecranul nu e încă desenat", "Screen not drawn yet"))))
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val handler = Handler(thread.looper)
    val write = {
      try {
        val f = File(output.removePrefix("file://"))
        f.parentFile?.mkdirs()
        FileOutputStream(f).use { bmp.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(50, 100), it) }
        done(Result.success(mapOf("path" to f.absolutePath, "width" to w, "height" to h)))
      } catch (e: Throwable) {
        done(Result.failure(e))
      } finally {
        bmp.recycle()
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      PixelCopy.request(window, bmp, { res ->
        if (res == PixelCopy.SUCCESS) write()
        else {
          bmp.recycle()
          done(Result.failure(IllegalStateException(L.tr("Captura ecranului a eșuat (PixelCopy $res)", "Screen capture failed (PixelCopy $res)"))))
        }
      }, handler)
    } else {
      // Android 7: fără PixelCopy; desenăm ierarhia (imaginea camerei poate ieși neagră)
      decor.draw(Canvas(bmp))
      handler.post(write)
    }
  }
}
