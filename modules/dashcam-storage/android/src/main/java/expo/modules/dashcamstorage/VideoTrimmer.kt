package expo.modules.dashcamstorage

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.Presentation
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import java.io.File

/**
 * Taie o bucată din clip (startMs..endMs) și o micșorează la `maxShortSide` (ex. 720p),
 * ca să încapă în limita de 50 MB a botului Telegram. Originalul rămâne neatins.
 * Trebuie pornit pe un thread cu Looper (main).
 */
@UnstableApi
class VideoTrimmer(
  private val context: Context,
  private val input: String,
  private val output: String,
  private val startMs: Long,
  private val endMs: Long,
  private val maxShortSide: Int,
  private val bitrate: Int,
  private val onDone: (Throwable?) -> Unit
) {
  fun start() {
    var w = 0
    var h = 0
    val mmr = MediaMetadataRetriever()
    try {
      mmr.setDataSource(input)
      w = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
      h = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
      val rot = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      if (rot == 90 || rot == 270) {
        val t = w; w = h; h = t
      }
    } catch (_: Exception) {
    } finally {
      try { mmr.release() } catch (_: Exception) {}
    }

    if (w <= 0 || h <= 0) {
      try {
        val p = probeVideo(input)
        w = p.width; h = p.height
      } catch (_: Exception) {}
    }

    val clipping = MediaItem.ClippingConfiguration.Builder()
      .setStartPositionMs(startMs.coerceAtLeast(0))
      .apply { if (endMs > startMs) setEndPositionMs(endMs) }
      .build()
    val mediaItem = MediaItem.Builder()
      .setUri(Uri.fromFile(File(input)))
      .setClippingConfiguration(clipping)
      .build()

    val builder = EditedMediaItem.Builder(mediaItem)
    val effects = mutableListOf<androidx.media3.common.Effect>()
    // copiile mici (Telegram) la max 30 fps: 4K60 / 1080p60 de la Fold depășesc nivelul H.264
    // pe care îl redau unele clienturi
    if (maxShortSide <= 1080) effects += FrameDropEffect.createDefaultFrameDropEffect(30f)
    val shortSide = minOf(w, h)
    if (maxShortSide > 1080) {
      // copia de partajare (până la 4K): rezoluția și cadrele le alegem după ce duce encoderul,
      // nu lăsăm Media3 să coboare singur (ieșeau clipuri de ~848×478)
      effects += encoderFitEffects(input, maxShortSide)
    } else if (shortSide > maxShortSide) {
      // latura scurtă devine maxShortSide; ambele laturi pare, altfel unele decodoare (și Telegram)
      // nu redau clipul H.264
      val scale = maxShortSide.toDouble() / shortSide
      val outW = (Math.round(w * scale / 2.0) * 2).toInt()
      val outH = (Math.round(h * scale / 2.0) * 2).toInt()
      effects += Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT)
    }
    if (effects.isNotEmpty()) builder.setEffects(Effects(emptyList(), effects))

    // H.264 + AAC, SDR, verificat la final (vezi ShareExport): formatul redat peste tot
    val item = builder.build()
    ShareExport(context, input, output, bitrate, strictProfile = maxShortSide <= 1080, buildItem = { item }, onDone = onDone).start()
  }
}
