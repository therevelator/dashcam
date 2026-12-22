package expo.modules.dashcamstorage

import android.graphics.Bitmap
import android.graphics.ImageFormat
import android.media.Image
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.util.Log
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val TAG = "DashcamFrames"

/**
 * Toate cadrele unui clip, pe rând, ca imagini RGB mici (latura lungă `longSide`), drepte.
 * Decodare hardware (MediaCodec, ieșire YUV citită direct, fără Bitmap-uri 4K); dacă telefonul
 * nu dă imaginile YUV ale decodorului, cade pe MediaMetadataRetriever (mai lent, dar merge oriunde).
 *
 * `onFrame(timpUs, imagine)` primește timpul cadrului relativ la primul cadru; întoarce false ca să oprească.
 */
class VideoFrames(private val path: String, private val longSide: Int = 1280) {
  var durationUs = 0L
    private set
  var frameCount = 0
    private set
  /** ce cale s-a folosit (pentru jurnal / erori) */
  var method = ""
    private set

  fun read(onFrame: (Long, RgbFrame) -> Boolean) {
    try {
      readWithCodec(onFrame)
      return
    } catch (e: InterruptedException) {
      throw e
    } catch (e: Throwable) {
      Log.w(TAG, "decodarea directă a eșuat după $frameCount cadre, trec pe MediaMetadataRetriever", e)
      if (frameCount > 0) throw e
    }
    readWithRetriever(onFrame)
  }

  private fun readWithCodec(onFrame: (Long, RgbFrame) -> Boolean) {
    val ex = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      ex.setDataSource(path)
      var track = -1
      var format: MediaFormat? = null
      for (i in 0 until ex.trackCount) {
        val f = ex.getTrackFormat(i)
        if (f.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true) {
          track = i
          format = f
          break
        }
      }
      if (track < 0 || format == null) throw IllegalStateException(L.tr("Clipul nu are pistă video", "The clip has no video track"))
      ex.selectTrack(track)
      val mime = format.getString(MediaFormat.KEY_MIME)!!
      durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
      val rotation = if (format.containsKey(MediaFormat.KEY_ROTATION)) format.getInteger(MediaFormat.KEY_ROTATION) else 0
      format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible)
      // rotația o aplicăm noi la citire; decodorul fără suprafață n-o folosește oricum
      if (format.containsKey(MediaFormat.KEY_ROTATION)) format.setInteger(MediaFormat.KEY_ROTATION, 0)
      val c = MediaCodec.createDecoderByType(mime)
      codec = c
      c.configure(format, null, null, 0)
      c.start()
      method = "MediaCodec ${c.name}"
      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var firstPts = Long.MIN_VALUE
      var mapper: YuvMapper? = null
      while (true) {
        if (Thread.interrupted()) throw InterruptedException(L.tr("Anulat", "Cancelled"))
        if (!inputDone) {
          val inIdx = c.dequeueInputBuffer(10_000)
          if (inIdx >= 0) {
            val buf = c.getInputBuffer(inIdx)!!
            val n = ex.readSampleData(buf, 0)
            if (n < 0) {
              c.queueInputBuffer(inIdx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              c.queueInputBuffer(inIdx, 0, n, ex.sampleTime, 0)
              ex.advance()
            }
          }
        }
        val outIdx = c.dequeueOutputBuffer(info, 10_000)
        if (outIdx >= 0) {
          val eos = (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
          if (info.size > 0 || !eos) {
            val image = c.getOutputImage(outIdx)
            if (image == null) {
              c.releaseOutputBuffer(outIdx, false)
              throw IllegalStateException(L.tr("Decodorul nu furnizează imaginile cadrelor", "The decoder doesn't provide frame images"))
            }
            try {
              val m = mapper ?: YuvMapper(image, rotation, longSide).also { mapper = it }
              val frame = m.convert(image)
              if (firstPts == Long.MIN_VALUE) firstPts = info.presentationTimeUs
              frameCount++
              if (!onFrame(info.presentationTimeUs - firstPts, frame)) {
                image.close()
                c.releaseOutputBuffer(outIdx, false)
                return
              }
            } finally {
              try { image.close() } catch (_: Exception) {}
            }
          }
          c.releaseOutputBuffer(outIdx, false)
          if (eos) break
        }
      }
    } finally {
      try { codec?.stop() } catch (_: Exception) {}
      try { codec?.release() } catch (_: Exception) {}
      try { ex.release() } catch (_: Exception) {}
    }
  }

  private fun readWithRetriever(onFrame: (Long, RgbFrame) -> Boolean) {
    val mmr = MediaMetadataRetriever()
    try {
      mmr.setDataSource(path)
      method = "MediaMetadataRetriever"
      durationUs = (mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) * 1000
      val fps = probeFps(path)
      val step = (1_000_000.0 / fps).toLong().coerceAtLeast(1)
      var t = 0L
      frameCount = 0
      while (t <= durationUs) {
        if (Thread.interrupted()) throw InterruptedException(L.tr("Anulat", "Cancelled"))
        val bmp = mmr.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST)
        if (bmp != null) {
          val frame = fromBitmap(bmp, longSide)
          bmp.recycle()
          frameCount++
          if (!onFrame(t, frame)) return
        }
        t += step
      }
    } finally {
      try { mmr.release() } catch (_: Exception) {}
    }
  }

  companion object {
    fun probeFps(path: String): Double {
      val ex = MediaExtractor()
      try {
        ex.setDataSource(path)
        for (i in 0 until ex.trackCount) {
          val f = ex.getTrackFormat(i)
          if (f.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true && f.containsKey(MediaFormat.KEY_FRAME_RATE)) {
            val r = try { f.getInteger(MediaFormat.KEY_FRAME_RATE).toDouble() } catch (_: ClassCastException) {
              f.getFloat(MediaFormat.KEY_FRAME_RATE).toDouble()
            }
            if (r in 1.0..240.0) return r
          }
        }
      } catch (_: Exception) {
      } finally {
        try { ex.release() } catch (_: Exception) {}
      }
      return 30.0
    }

    fun fromBitmap(src: Bitmap, longSide: Int): RgbFrame {
      val k = min(1f, longSide.toFloat() / max(src.width, src.height))
      val w = max(2, (src.width * k).roundToInt())
      val h = max(2, (src.height * k).roundToInt())
      val scaled = if (w != src.width || h != src.height) Bitmap.createScaledBitmap(src, w, h, true) else src
      val frame = RgbFrame(w, h)
      scaled.getPixels(frame.px, 0, w, 0, 0, w, h)
      for (i in frame.px.indices) frame.px[i] = frame.px[i] and 0xffffff
      if (scaled !== src) scaled.recycle()
      return frame
    }
  }
}

/**
 * YUV 4:2:0 (8 biți sau P010 pe 10 biți) -> RGB mic și drept. Tabelele de eșantionare se
 * calculează o dată (aceeași mărime și rotație pentru tot clipul).
 */
private class YuvMapper(first: Image, rotation: Int, longSide: Int) {
  private val crop = first.cropRect
  private val srcW = crop.width()
  private val srcH = crop.height()
  private val rot = ((rotation % 360) + 360) % 360
  private val upW = if (rot == 90 || rot == 270) srcH else srcW
  private val upH = if (rot == 90 || rot == 270) srcW else srcH
  private val k = min(1f, longSide.toFloat() / max(upW, upH))
  val outW = max(2, (upW * k).roundToInt())
  val outH = max(2, (upH * k).roundToInt())
  /** pentru fiecare pixel de ieșire: x și y în cadrul decodat */
  private val sx = IntArray(outW * outH)
  private val sy = IntArray(outW * outH)
  /** 10 biți (P010): luăm octetul de sus al fiecărui eșantion */
  private val hiByte = first.format == 0x36 // ImageFormat.YCBCR_P010

  init {
    var n = 0
    for (oy in 0 until outH) {
      val uy = min(upH - 1, ((oy + 0.5f) / k).toInt())
      for (ox in 0 until outW) {
        val ux = min(upW - 1, ((ox + 0.5f) / k).toInt())
        // cadrul afișat = cadrul decodat rotit în sensul acelor de ceas cu `rot`
        val (x, y) = when (rot) {
          90 -> Pair(uy, srcH - 1 - ux)
          180 -> Pair(srcW - 1 - ux, srcH - 1 - uy)
          270 -> Pair(srcW - 1 - uy, ux)
          else -> Pair(ux, uy)
        }
        sx[n] = x + crop.left
        sy[n] = y + crop.top
        n++
      }
    }
    if (first.format != ImageFormat.YUV_420_888 && !hiByte) {
      Log.w(TAG, "format YUV neașteptat ${first.format}, încerc ca YUV_420_888")
    }
  }

  fun convert(image: Image): RgbFrame {
    val planes = image.planes
    val yP = planes[0]
    val uP = planes[1]
    val vP = planes[2]
    val yB = yP.buffer
    val uB = uP.buffer
    val vB = vP.buffer
    val yRow = yP.rowStride
    val yPix = yP.pixelStride
    val uRow = uP.rowStride
    val uPix = uP.pixelStride
    val vRow = vP.rowStride
    val vPix = vP.pixelStride
    val off = if (hiByte) 1 else 0
    val frame = RgbFrame(outW, outH)
    val px = frame.px
    val yLim = yB.limit() - 1
    val uLim = uB.limit() - 1
    val vLim = vB.limit() - 1
    for (i in px.indices) {
      val x = sx[i]
      val y = sy[i]
      val yi = min(yLim, y * yRow + x * yPix + off)
      val cx = x shr 1
      val cy = y shr 1
      val ui = min(uLim, cy * uRow + cx * uPix + off)
      val vi = min(vLim, cy * vRow + cx * vPix + off)
      val yy = (yB.get(yi).toInt() and 0xff)
      val u = (uB.get(ui).toInt() and 0xff) - 128
      val v = (vB.get(vi).toInt() and 0xff) - 128
      var r = yy + ((v * 359) shr 8)
      var g = yy - ((u * 88 + v * 183) shr 8)
      var b = yy + ((u * 454) shr 8)
      r = if (r < 0) 0 else if (r > 255) 255 else r
      g = if (g < 0) 0 else if (g > 255) 255 else g
      b = if (b < 0) 0 else if (b > 255) 255 else b
      px[i] = (r shl 16) or (g shl 8) or b
    }
    return frame
  }
}
