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
      if (durUs <= 0) throw IllegalStateException("Clipul nu are durată")
      val step = max(1_000_000L, durUs / 600)
      var t = 0L
      var errors = 0
      while (t <= durUs) {
        if (isCancelled()) throw InterruptedException("Anulat")
        val raw = mmr.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
        if (raw != null) {
          val texts = try {
            PlateDetector.texts(raw)
          } catch (e: InterruptedException) {
            throw e
          } catch (e: Throwable) {
            errors++
            PlateDetector.resetClient()
            if (errors > 20) throw IllegalStateException("Recunoașterea textului nu merge: ${describe(e)}", e)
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
    } finally {
      try { mmr.release() } catch (_: Exception) {}
    }
    onProgress(1.0)
    return out
  }
}
