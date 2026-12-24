package expo.modules.dashcamstorage

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/** Copie a clipului fără pista de sunet. Imaginea se copiază bit cu bit, fără re-encodare. */
object VideoMute {
  fun run(input: String, output: String): String {
    val ex = MediaExtractor()
    var muxer: MediaMuxer? = null
    var ok = false
    try {
      ex.setDataSource(input)
      val track = (0 until ex.trackCount).firstOrNull { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
        ?: throw IllegalStateException(L.tr("clipul nu are imagine", "the clip has no video"))
      val fmt = ex.getTrackFormat(track)
      ex.selectTrack(track)
      File(output).delete()
      val m = MediaMuxer(output, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      muxer = m
      m.setOrientationHint(rotation(input))
      val out = m.addTrack(fmt)
      val w = if (fmt.containsKey(MediaFormat.KEY_WIDTH)) fmt.getInteger(MediaFormat.KEY_WIDTH) else 1920
      val h = if (fmt.containsKey(MediaFormat.KEY_HEIGHT)) fmt.getInteger(MediaFormat.KEY_HEIGHT) else 1080
      val declared = if (fmt.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) fmt.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE) else 0
      val buf = ByteBuffer.allocateDirect(maxOf(declared, w * h, 1 shl 21))
      val info = MediaCodec.BufferInfo()
      m.start()
      while (true) {
        val n = ex.readSampleData(buf, 0)
        if (n < 0) break
        val key = ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
        info.set(0, n, ex.sampleTime, if (key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
        m.writeSampleData(out, buf, info)
        ex.advance()
      }
      m.stop()
      ok = true
      return output
    } finally {
      try { muxer?.release() } catch (_: Exception) {}
      ex.release()
      if (!ok) File(output).delete()
    }
  }

  private fun rotation(input: String): Int {
    val r = MediaMetadataRetriever()
    return try {
      r.setDataSource(input)
      r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    } catch (_: Exception) {
      0
    } finally {
      try { r.release() } catch (_: Exception) {}
    }
  }
}
