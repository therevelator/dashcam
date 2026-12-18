package expo.modules.dashcamstorage

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaCodecInfo
import android.net.Uri
import android.media.MediaExtractor
import android.media.MediaMetadataRetriever
import android.media.MediaFormat
import android.os.Build
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File

private const val TAG = "DashCamExport"

/** Ce e de fapt în fișier: codecul video, dacă e HDR (HLG / PQ), mărimea. */
data class VideoProbe(
  val mime: String?,
  val hdr: Boolean,
  val width: Int,
  val height: Int,
  val bitrate: Int,
  val audioMime: String?
) {
  /** H.264 SDR (+ AAC sau fără sunet): se redă în orice aplicație, inclusiv Telegram / WhatsApp. */
  val shareable: Boolean
    get() = mime == MimeTypes.VIDEO_H264 && !hdr && (audioMime == null || audioMime == MimeTypes.AUDIO_AAC)
}

fun probeVideo(path: String): VideoProbe {
  val ex = MediaExtractor()
  try {
    ex.setDataSource(path)
    var mime: String? = null
    var audio: String? = null
    var hdr = false
    var w = 0
    var h = 0
    var br = 0
    for (i in 0 until ex.trackCount) {
      val f = ex.getTrackFormat(i)
      val m = f.getString(MediaFormat.KEY_MIME) ?: continue
      if (m.startsWith("video/") && mime == null) {
        mime = m
        w = if (f.containsKey(MediaFormat.KEY_WIDTH)) f.getInteger(MediaFormat.KEY_WIDTH) else 0
        h = if (f.containsKey(MediaFormat.KEY_HEIGHT)) f.getInteger(MediaFormat.KEY_HEIGHT) else 0
        if (f.containsKey(MediaFormat.KEY_BIT_RATE)) br = f.getInteger(MediaFormat.KEY_BIT_RATE)
        if (Build.VERSION.SDK_INT >= 24 && f.containsKey(MediaFormat.KEY_COLOR_TRANSFER)) {
          val t = f.getInteger(MediaFormat.KEY_COLOR_TRANSFER)
          hdr = t == MediaFormat.COLOR_TRANSFER_ST2084 || t == MediaFormat.COLOR_TRANSFER_HLG
        }
        // Dolby Vision / profile HEVC Main10 HDR fără transfer declarat
        if (m == MimeTypes.VIDEO_DOLBY_VISION) hdr = true
      } else if (m.startsWith("audio/") && audio == null) {
        audio = m
      }
    }
    return VideoProbe(mime, hdr, w, h, br, audio)
  } finally {
    try { ex.release() } catch (_: Exception) {}
  }
}

/**
 * Eroarea reală dintr-un export Media3, pe limba omului: codul ExportException (ex.
 * ERROR_CODE_DECODING_FORMAT_UNSUPPORTED), mesajul și lanțul de cauze. Se și loghează cu stack.
 */
fun exportError(e: Throwable?): String {
  if (e == null) return L.tr("eroare necunoscută", "unknown error")
  Log.e(TAG, "export eșuat", e)
  val parts = mutableListOf<String>()
  var c: Throwable? = e
  var n = 0
  while (c != null && n < 5) {
    val name = if (c is ExportException) c.errorCodeName else c.javaClass.simpleName
    val msg = c.message.orEmpty()
    if (parts.none { it.endsWith(msg) && msg.isNotEmpty() }) parts += if (msg.isEmpty()) name else "$name: $msg"
    if (c.cause === c) break
    c = c.cause
    n++
  }
  return parts.joinToString(" ← ")
}

/**
 * Exportul comun pentru tot ce iese din telefon (Telegram, partajare, overlay, blur): mereu
 * H.264 + AAC, SDR. Originalele 4K sunt HEVC (enableHigherResolutionCodecs) și pe Galaxy des HDR;
 * aplicațiile de mesagerie arătau „unsupported format” la ele, iar Transformer-ul lăsat pe implicit
 * păstra HEVC/HDR la ieșire.
 *
 * HDR -> SDR se încearcă întâi cu OpenGL, apoi cu MediaCodec (unele telefoane suportă doar una
 * dintre ele). La final verificăm că fișierul chiar e H.264 SDR. Trebuie pornit pe main.
 */
@UnstableApi
class ShareExport(
  private val context: Context,
  private val input: String,
  private val output: String,
  private val bitrate: Int,
  /** H.264 High @ Level 4.0: profilul pe care îl redă orice client Telegram / WhatsApp */
  private val strictProfile: Boolean = false,
  /** cadrele pot aștepta după analiză (blurul în paralel): fără limita de 10 s dintre mostre */
  private val noMuxerTimeout: Boolean = false,
  private val buildItem: () -> EditedMediaItem,
  private val onTransformer: (Transformer) -> Unit = {},
  private val onDone: (Throwable?) -> Unit
) {
  private val errors = mutableListOf<String>()

  fun start() {
    val hdr = try { probeVideo(input).hdr } catch (e: Exception) {
      Log.w(TAG, "probe $input", e)
      false
    }
    val modes = if (hdr) {
      listOf(
        Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL,
        Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_MEDIACODEC
      )
    } else {
      listOf(Composition.HDR_MODE_KEEP_HDR) // intrarea e SDR, modul n-are efect
    }
    attempt(modes, 0)
  }

  private fun attempt(modes: List<Int>, i: Int) {
    if (i >= modes.size) {
      onDone(IllegalStateException(errors.joinToString(" | ")))
      return
    }
    try { File(output).delete() } catch (_: Exception) {}
    try {
      @Suppress("DEPRECATION")
      val sequence = EditedMediaItemSequence.Builder(buildItem()).build()
      val composition = Composition.Builder(sequence).setHdrMode(modes[i]).build()
      val encoder = DefaultEncoderFactory.Builder(context.applicationContext)
        // dacă encoderul H.264 nu duce rezoluția / bitrate-ul cerut, coboară singur
        .setEnableFallback(true)
        .apply {
          val vs = VideoEncoderSettings.Builder()
          if (bitrate > 0) vs.setBitrate(bitrate)
          if (strictProfile) {
            vs.setEncodingProfileLevel(
              MediaCodecInfo.CodecProfileLevel.AVCProfileHigh,
              MediaCodecInfo.CodecProfileLevel.AVCLevel4
            )
          }
          if (bitrate > 0 || strictProfile) setRequestedVideoEncoderSettings(vs.build())
        }
        .build()
      val tr = Transformer.Builder(context.applicationContext)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .setEncoderFactory(encoder)
        .apply { if (noMuxerTimeout) setMaxDelayBetweenMuxerSamplesMs(C.TIME_UNSET) }
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) {
            val bad = verify()
            if (bad == null) {
              onDone(null)
            } else {
              errors += bad
              attempt(modes, i + 1)
            }
          }

          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
            errors += exportError(exportException)
            attempt(modes, i + 1)
          }
        })
        .build()
      onTransformer(tr)
      tr.start(composition, output)
    } catch (e: Throwable) {
      errors += exportError(e)
      attempt(modes, i + 1)
    }
  }

  /** null dacă ieșirea e bună, altfel ce e în neregulă cu ea. */
  private fun verify(): String? {
    val f = File(output)
    if (!f.exists() || f.length() < 1024) return L.tr("ieșirea este goală", "the output is empty")
    return try {
      val p = probeVideo(output)
      when {
        p.mime == null -> L.tr("ieșirea nu are pistă video", "the output has no video track")
        p.mime != MimeTypes.VIDEO_H264 -> L.tr("ieșirea este ${p.mime}, nu H.264", "the output is ${p.mime}, not H.264")
        p.hdr -> L.tr("ieșirea a rămas HDR", "the output is still HDR")
        else -> null
      }
    } catch (e: Exception) {
      L.tr("ieșirea nu poate fi citită: ${exportError(e)}", "the output can't be read: ${exportError(e)}")
    }
  }
}

/**
 * Miniatura pentru sendVideo (Bot API: JPEG, max 320 px pe latură, sub 200 kB). Cadrul de la
 * `atMs`, deja rotit corect de MediaMetadataRetriever.
 */
fun videoThumbnail(input: String, output: String, atMs: Long): Boolean {
  val mmr = MediaMetadataRetriever()
  try {
    mmr.setDataSource(input)
    val frame = mmr.getFrameAtTime(atMs * 1000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: return false
    val scale = 320.0 / maxOf(frame.width, frame.height)
    val bmp = if (scale < 1) {
      Bitmap.createScaledBitmap(frame, (frame.width * scale).toInt().coerceAtLeast(1), (frame.height * scale).toInt().coerceAtLeast(1), true)
    } else frame
    var q = 85
    while (true) {
      java.io.FileOutputStream(output).use { bmp.compress(Bitmap.CompressFormat.JPEG, q, it) }
      if (File(output).length() < 190_000 || q <= 40) break
      q -= 15
    }
    return true
  } catch (e: Exception) {
    Log.w(TAG, "miniatură $input", e)
    return false
  } finally {
    try { mmr.release() } catch (_: Exception) {}
  }
}

/**
 * Efectele care fac copia H.264 posibilă pe encoderul telefonului FĂRĂ să lăsăm Media3 să aleagă
 * singur o rezoluție mai mică. Cu fallback-ul automat, un original 4K60 HEVC ieșea la ~848×478:
 * encoderul H.264 nu ducea 4K la 60 fps, iar Media3 cobora rezoluția în pași până mergea.
 * Aici alegem noi: rezoluția originală dacă encoderul o duce, altfel 30 fps la aceeași rezoluție,
 * apoi pe rând 1440p / 1080p / 720p (latura scurtă), mereu cu laturi pare.
 */
@UnstableApi
fun encoderFitEffects(input: String, maxShortSide: Int = 4320): List<androidx.media3.common.Effect> {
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
  } catch (e: Exception) {
    Log.w(TAG, "encoderFit $input", e)
  } finally {
    try { mmr.release() } catch (_: Exception) {}
  }
  if (w <= 0 || h <= 0) return emptyList()
  val fps = VideoFrames.probeFps(input)
  val caps = try {
    android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).codecInfos
      .filter { it.isEncoder && it.supportedTypes.any { t -> t.equals(MimeTypes.VIDEO_H264, ignoreCase = true) } }
      .mapNotNull { try { it.getCapabilitiesForType(MimeTypes.VIDEO_H264).videoCapabilities } catch (_: Exception) { null } }
  } catch (e: Exception) {
    Log.w(TAG, "lista encoderelor", e)
    emptyList()
  }
  if (caps.isEmpty()) return emptyList()
  val short0 = minOf(w, h)
  fun dims(short: Int): Pair<Int, Int> {
    val s = short.toDouble() / short0
    return Pair((Math.round(w * s / 2.0) * 2).toInt(), (Math.round(h * s / 2.0) * 2).toInt())
  }
  fun supported(cw: Int, ch: Int, f: Double): Boolean = caps.any { c ->
    // encoderele declară de obicei mărimile în landscape; Media3 rotește singur cadrele portret
    val lw = maxOf(cw, ch)
    val lh = minOf(cw, ch)
    try { c.areSizeAndRateSupported(lw, lh, f) || c.areSizeAndRateSupported(cw, ch, f) } catch (_: Exception) { false }
  }
  val shorts = (listOf(short0) + listOf(2160, 1440, 1080, 720).filter { it < short0 }).filter { it <= maxShortSide }
    .ifEmpty { listOf(minOf(short0, maxShortSide)) }
  val rates = if (fps > 31) listOf(fps, 30.0) else listOf(fps)
  for (s in shorts) {
    val (cw, ch) = dims(s)
    for (f in rates) {
      if (!supported(cw, ch, f)) continue
      val out = mutableListOf<androidx.media3.common.Effect>()
      if (f < fps) out += androidx.media3.effect.FrameDropEffect.createDefaultFrameDropEffect(f.toFloat())
      if (s < short0) out += androidx.media3.effect.Presentation.createForWidthAndHeight(cw, ch, androidx.media3.effect.Presentation.LAYOUT_SCALE_TO_FIT)
      Log.i(TAG, "copie H.264: ${w}x$h @${fps.toInt()} -> ${cw}x$ch @${f.toInt()}")
      return out
    }
  }
  // nimic declarat suportat: 1080p30, care merge pe orice telefon cu encoder H.264 hardware
  val (cw, ch) = dims(minOf(1080, short0))
  val out = mutableListOf<androidx.media3.common.Effect>()
  if (fps > 31) out += androidx.media3.effect.FrameDropEffect.createDefaultFrameDropEffect(30f)
  if (ch != h || cw != w) out += androidx.media3.effect.Presentation.createForWidthAndHeight(cw, ch, androidx.media3.effect.Presentation.LAYOUT_SCALE_TO_FIT)
  return out
}

/**
 * Cadrele reale ale unui clip (Developer mode): câte sunt, durata, fps-ul mediu și golurile dintre
 * cadre. Se citesc doar timpii eșantioanelor din container (fără decodare), sortați (B-frames).
 * Un gol peste 1,5× intervalul obișnuit = cadre pierdute de encoder / cameră.
 */
fun frameStats(path: String): Map<String, Any> {
  val ex = MediaExtractor()
  try {
    ex.setDataSource(Uri.decode(path.removePrefix("file://")))
    var track = -1
    for (i in 0 until ex.trackCount) {
      val m = ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
      if (m.startsWith("video/")) { track = i; break }
    }
    if (track < 0) return mapOf("frames" to 0)
    ex.selectTrack(track)
    val ts = ArrayList<Long>(8192)
    while (true) {
      val t = ex.sampleTime
      if (t < 0) break
      ts.add(t)
      if (!ex.advance()) break
    }
    ts.sort()
    if (ts.size < 2) return mapOf("frames" to ts.size)
    val diffs = LongArray(ts.size - 1) { ts[it + 1] - ts[it] }
    val sorted = diffs.copyOf().also { it.sort() }
    val median = sorted[sorted.size / 2].coerceAtLeast(1)
    var gaps = 0
    var lost = 0L
    var maxGap = 0L
    for (d in diffs) {
      if (d > maxGap) maxGap = d
      if (d > median * 3 / 2) {
        gaps++
        lost += (d / median) - 1
      }
    }
    val durUs = ts.last() - ts.first() + median
    return mapOf(
      "frames" to ts.size,
      "durationMs" to durUs / 1000.0,
      "fps" to ts.size * 1_000_000.0 / durUs,
      "frameMs" to median / 1000.0,
      "maxGapMs" to maxGap / 1000.0,
      "gaps" to gaps,
      "lostFrames" to lost,
      "firstUs" to ts.first()
    )
  } finally {
    try { ex.release() } catch (_: Exception) {}
  }
}
