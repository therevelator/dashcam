package expo.modules.dashcamstorage

import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.Build

/** Ce codecuri video știe să scrie cipul telefonului; cele software sacadează la 4K, deci nu contează. */
object VideoEncoders {
  private val MIMES = listOf(MediaFormat.MIMETYPE_VIDEO_HEVC, "video/av01", MediaFormat.MIMETYPE_VIDEO_AVC)
  private val SIZES = listOf(7680 to 4320, 3840 to 2160, 2560 to 1440, 1920 to 1080, 1280 to 720)

  fun hardware(): List<Map<String, Any>> {
    val infos = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { it.isEncoder && isHardware(it) }
    // AV1 în MP4 abia de la Android 14 (tot acolo îl admite și CameraX)
    val mimes = if (Build.VERSION.SDK_INT >= 34) MIMES else MIMES - "video/av01"
    return mimes.mapNotNull { mime ->
      val best = infos.maxOfOrNull { maxShortSide(it, mime, 30.0) } ?: 0
      val best60 = infos.maxOfOrNull { maxShortSide(it, mime, 60.0) } ?: 0
      if (best > 0) mapOf("mime" to mime, "maxShortSide" to best, "maxShortSide60" to best60) else null
    }
  }

  private fun maxShortSide(info: MediaCodecInfo, mime: String, fps: Double): Int {
    if (info.supportedTypes.none { it.equals(mime, ignoreCase = true) }) return 0
    val video = try { info.getCapabilitiesForType(mime).videoCapabilities } catch (_: Exception) { null } ?: return 0
    return SIZES.firstOrNull { (w, h) ->
      try { video.areSizeAndRateSupported(w, h, fps) } catch (_: Exception) { false }
    }?.second ?: 0
  }

  private fun isHardware(info: MediaCodecInfo): Boolean {
    if (Build.VERSION.SDK_INT >= 29) return info.isHardwareAccelerated
    // înainte de Android 10 se vede doar după nume
    val n = info.name.lowercase()
    return !(n.startsWith("omx.google.") || n.startsWith("c2.android.") || n.startsWith("omx.ffmpeg.") || !(n.startsWith("omx.") || n.startsWith("c2.")) || n.contains(".sw.") || n.contains("software"))
  }
}
