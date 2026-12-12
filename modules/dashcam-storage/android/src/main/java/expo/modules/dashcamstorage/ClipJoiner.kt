package expo.modules.dashcamstorage

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/**
 * Clipul de incident din segmentele buclei: ia din fiecare fișier bucata [startMs, endMs] și le
 * lipește într-un singur MP4, FĂRĂ re-encodare (copie de eșantioane cu MediaExtractor/MediaMuxer).
 * Rapid și fără pierdere de calitate (4K/HDR rămân cum au fost filmate). Începutul fiecărei bucăți
 * cade pe cadrul-cheie de dinainte (CameraX pune unul pe secundă), deci clipul poate avea cu
 * până la ~1 s mai mult înainte. Segmentele cu format diferit (altă cameră / rezoluție) nu se pot
 * lipi: aruncă FORMAT_MISMATCH și JS-ul le păstrează separat.
 */
object ClipJoiner {
  class Part(val path: String, val startMs: Long, val endMs: Long)

  class Result(val durationMs: Long, val firstStartMs: Long)

  private fun trackOf(ex: MediaExtractor, prefix: String): Int {
    for (i in 0 until ex.trackCount) {
      val mime = ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
      if (mime.startsWith(prefix)) return i
    }
    return -1
  }

  private fun sameVideo(a: MediaFormat, b: MediaFormat): Boolean =
    a.getString(MediaFormat.KEY_MIME) == b.getString(MediaFormat.KEY_MIME) &&
      a.getInteger(MediaFormat.KEY_WIDTH) == b.getInteger(MediaFormat.KEY_WIDTH) &&
      a.getInteger(MediaFormat.KEY_HEIGHT) == b.getInteger(MediaFormat.KEY_HEIGHT)

  private fun rotationOf(path: String): Int {
    val mmr = MediaMetadataRetriever()
    return try {
      mmr.setDataSource(path)
      mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    } catch (_: Exception) {
      0
    } finally {
      try { mmr.release() } catch (_: Exception) {}
    }
  }

  fun join(parts: List<Part>, output: String): Result {
    require(parts.isNotEmpty()) { "Nicio bucată de lipit" }
    val out = File(output)
    out.delete()
    out.parentFile?.mkdirs()

    // formatele din primul fișier; restul trebuie să fie la fel
    var videoFmt: MediaFormat? = null
    var audioFmt: MediaFormat? = null
    for (p in parts) {
      val ex = MediaExtractor()
      try {
        ex.setDataSource(p.path)
        val v = trackOf(ex, "video/")
        if (v < 0) throw IllegalStateException("Fără video: ${File(p.path).name}")
        val vf = ex.getTrackFormat(v)
        val a = trackOf(ex, "audio/")
        val af = if (a >= 0) ex.getTrackFormat(a) else null
        if (videoFmt == null) {
          videoFmt = vf
          audioFmt = af
        } else {
          if (!sameVideo(videoFmt!!, vf)) throw IllegalStateException("FORMAT_MISMATCH")
          if ((audioFmt == null) != (af == null)) throw IllegalStateException("FORMAT_MISMATCH")
          if (af != null && audioFmt!!.getString(MediaFormat.KEY_MIME) != af.getString(MediaFormat.KEY_MIME)) {
            throw IllegalStateException("FORMAT_MISMATCH")
          }
        }
      } finally {
        ex.release()
      }
    }

    val muxer = MediaMuxer(output, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    var ok = false
    try {
      muxer.setOrientationHint(rotationOf(parts[0].path))
      val outVideo = muxer.addTrack(videoFmt!!)
      val outAudio = audioFmt?.let { muxer.addTrack(it) } ?: -1
      muxer.start()

      val maxIn = maxOf(
        if (videoFmt!!.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) videoFmt!!.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE) else 0,
        12 * 1024 * 1024,
      )
      val buf = ByteBuffer.allocateDirect(maxIn)
      val info = MediaCodec.BufferInfo()
      var offsetUs = 0L
      var firstStartMs = 0L
      var lastVideoUs = 0L

      parts.forEachIndexed { idx, p ->
        val ex = MediaExtractor()
        try {
          ex.setDataSource(p.path)
          val v = trackOf(ex, "video/")
          val a = if (outAudio >= 0) trackOf(ex, "audio/") else -1
          val startUs = p.startMs.coerceAtLeast(0) * 1000
          val endUs = if (p.endMs > p.startMs) p.endMs * 1000 else Long.MAX_VALUE

          // cadrul-cheie de la care pornim (videoul nu poate începe din mijlocul unui GOP)
          ex.selectTrack(v)
          ex.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
          val kfUs = ex.sampleTime.coerceAtLeast(0)
          if (idx == 0) firstStartMs = kfUs / 1000
          if (a >= 0) ex.selectTrack(a)
          ex.seekTo(kfUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

          var partEndUs = kfUs
          var frameUs = 33_333L
          var prevV = -1L
          while (true) {
            val t = ex.sampleTime
            if (t < 0) break
            val track = ex.sampleTrackIndex
            if (t > endUs && track == v) break
            if (t < kfUs || t > endUs) {
              ex.advance(); continue
            }
            buf.clear()
            val size = ex.readSampleData(buf, 0)
            if (size < 0) break
            info.offset = 0
            info.size = size
            info.presentationTimeUs = offsetUs + (t - kfUs)
            info.flags = if ((ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC) != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
            if (track == v) {
              if (prevV >= 0 && t > prevV) frameUs = t - prevV
              prevV = t
              lastVideoUs = info.presentationTimeUs
              muxer.writeSampleData(outVideo, buf, info)
              partEndUs = maxOf(partEndUs, t)
            } else if (track == a) {
              // audio-ul nu trece de video (altfel bucata următoare ar suprapune sunetul)
              muxer.writeSampleData(outAudio, buf, info)
            }
            ex.advance()
          }
          // bucata următoare continuă după ultimul cadru (+ un cadru); golul real dintre segmente se sare
          offsetUs += (partEndUs - kfUs) + frameUs
        } finally {
          ex.release()
        }
      }
      muxer.stop()
      ok = true
      return Result(lastVideoUs / 1000, firstStartMs)
    } finally {
      try { muxer.release() } catch (_: Exception) {}
      if (!ok) out.delete()
    }
  }
}
