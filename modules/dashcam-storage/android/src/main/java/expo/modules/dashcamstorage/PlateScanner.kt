package expo.modules.dashcamstorage

import android.media.MediaMetadataRetriever
import kotlin.math.max

/**
 * Numerele de înmatriculare dintr-un clip, cu momentul în care apar: un cadru pe secundă
 * (cel mult ~600), OCR local (ML Kit). Același număr văzut din nou în 5 s nu se repetă.
 * Rezultatul se salvează doar pe telefon, lângă clip.
 */
object PlateScanner {
  fun scan(input: String, isCancelled: () -> Boolean, onProgress: (Double) -> Unit): List<Map<String, Any>> {
    val mmr = MediaMetadataRetriever()
    val out = mutableListOf<Map<String, Any>>()
    val lastSeen = HashMap<String, Long>()
    try {
      mmr.setDataSource(input)
      val durUs = (mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) * 1000
      if (durUs <= 0) throw IllegalStateException(L.tr("Clipul nu are durată", "The clip has no duration"))
      val step = max(1_000_000L, durUs / 600)
      var t = 0L
      var errors = 0
      var frames = 0
      var noFrame = 0
      var lastError: Throwable? = null
      while (t <= durUs) {
        if (isCancelled()) throw InterruptedException(L.tr("Anulat", "Cancelled"))
        // unele clipuri (4K HEVC / HDR) nu dau cadru „sync” la orice moment: încercăm și cel mai apropiat
        val raw = mmr.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
          ?: mmr.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST)
        if (raw == null) noFrame++
        if (raw != null) {
          frames++
          val texts = try {
            PlateDetector.texts(raw)
          } catch (e: InterruptedException) {
            throw e
          } catch (e: Throwable) {
            errors++
            lastError = e
            PlateDetector.resetClient()
            if (errors > 20) throw IllegalStateException(L.tr("Recunoașterea textului a eșuat: ${describe(e)}", "Text recognition failed: ${describe(e)}"), e)
            emptyList()
          } finally {
            raw.recycle()
          }
          val ms = t / 1000
          for (p in texts) {
            val prev = lastSeen[p]
            lastSeen[p] = ms
            if (prev != null && ms - prev < 5_000) continue
            out.add(mapOf("ms" to ms.toDouble(), "text" to p))
          }
        }
        onProgress(t.toDouble() / durUs)
        t += step
      }
      // altfel un clip scurt cu OCR-ul stricat ar ieși „fără numere”, nu cu eroarea reală
      if (frames == 0) throw IllegalStateException(L.tr("Cadrele nu pot fi extrase din clip ($noFrame încercări; codec nesuportat de MediaMetadataRetriever?)", "Frames can't be extracted from the clip ($noFrame attempts; codec not supported by MediaMetadataRetriever?)"))
      if (errors == frames) throw IllegalStateException(L.tr("Recunoașterea textului a eșuat: ${describe(lastError)}", "Text recognition failed: ${describe(lastError)}"), lastError)
    } finally {
      try { mmr.release() } catch (_: Exception) {}
    }
    onProgress(1.0)
    return out
  }
}
