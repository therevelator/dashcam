package expo.modules.dashcamstorage

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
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

    val clipping = MediaItem.ClippingConfiguration.Builder()
      .setStartPositionMs(startMs.coerceAtLeast(0))
      .apply { if (endMs > startMs) setEndPositionMs(endMs) }
      .build()
    val mediaItem = MediaItem.Builder()
      .setUri(Uri.fromFile(File(input)))
      .setClippingConfiguration(clipping)
      .build()

    val builder = EditedMediaItem.Builder(mediaItem)
    val shortSide = minOf(w, h)
    if (shortSide > maxShortSide) {
      // latura scurtă devine maxShortSide; ambele laturi pare, altfel unele decodoare (și Telegram)
      // nu redau clipul H.264
      val scale = maxShortSide.toDouble() / shortSide
      val outW = (Math.round(w * scale / 2.0) * 2).toInt()
      val outH = (Math.round(h * scale / 2.0) * 2).toInt()
      builder.setEffects(
        Effects(emptyList(), listOf(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT)))
      )
    }

    val encoder = DefaultEncoderFactory.Builder(context.applicationContext)
      .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build())
      .build()

    // Clipurile HDR (HLG/HDR10, ex. Galaxy) ieșeau H.264 cu culori HDR, pe care Telegram nu le
    // redă („unsupported format”): le convertim la SDR. Secvența dintr-un singur clip își ia
    // pistele din clip (fără sunet adăugat la camera din față, care n-are audio).
    @Suppress("DEPRECATION")
    val sequence = EditedMediaItemSequence.Builder(builder.build()).build()
    val composition = Composition.Builder(sequence)
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()

    Transformer.Builder(context.applicationContext)
      // H.264 + AAC: formatul pe care Telegram îl redă peste tot (clipul original poate fi HEVC)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setEncoderFactory(encoder)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          onDone(null)
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          onDone(exportException)
        }
      })
      .build()
      .start(composition, output)
  }
}
