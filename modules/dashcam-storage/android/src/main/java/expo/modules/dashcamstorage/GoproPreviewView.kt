package expo.modules.dashcamstorage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaFormat
import android.os.SystemClock
import android.view.Surface
import android.view.TextureView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.nio.ByteBuffer

/**
 * Imaginea live de la GoPro: primește fluxul UDP, scoate H.264 și îl decodează pe un TextureView.
 * Pornirea fluxului pe cameră (HTTP) o face JS-ul; aici se trimit doar semnalele „încă mă uit”,
 * fără de care camera se oprește.
 */
class GoproPreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext), TextureView.SurfaceTextureListener {
  private val onPreviewState by EventDispatcher()
  private val texture = TextureView(context)
  private var surface: Surface? = null
  private var worker: Worker? = null
  private var running = false
  private var videoW = 16
  private var videoH = 9
  /** ultimul cadru afișat; mai vechi de 2 s = imagine înghețată */
  private var updatedAt = 0L

  init {
    texture.surfaceTextureListener = this
    addView(texture)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    texture.layout(0, 0, r - l, b - t)
    applyCrop()
  }

  fun setRunning(on: Boolean) {
    running = on
    update()
  }

  private fun update() {
    val s = surface
    if (running && s != null) {
      if (worker == null) worker = Worker(s).also { it.start() }
    } else {
      worker?.finish()
      worker = null
    }
  }

  fun destroy() {
    if (current === this) current = null
    running = false
    update()
  }

  override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) {
    surface = Surface(st)
    update()
  }

  override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) = applyCrop()
  override fun onSurfaceTextureUpdated(st: SurfaceTexture) {
    updatedAt = SystemClock.elapsedRealtime()
    current = this
  }

  override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
    worker?.finish()
    worker = null
    surface?.release()
    surface = null
    return true
  }

  /** Umple chenarul păstrând proporțiile (taie marginile), ca la camera din față. */
  private fun applyCrop() {
    val w = texture.width.toFloat()
    val h = texture.height.toFloat()
    if (w <= 0 || h <= 0) return
    val k = maxOf(w / videoW, h / videoH)
    texture.setTransform(Matrix().apply { setScale(videoW * k / w, videoH * k / h, w / 2, h / 2) })
  }

  private inner class Worker(private val out: Surface) : Thread("gopro-preview") {
    @Volatile private var stop = false
    private var codec: MediaCodec? = null
    private var sps: ByteArray? = null
    private var pps: ByteArray? = null
    private var playing = false

    fun finish() {
      stop = true
      // suprafața dispare imediat după: decodorul trebuie oprit înainte
      try { join(1500) } catch (_: InterruptedException) {}
    }

    private fun report(state: String, error: String? = null) {
      if (stop) return
      this@GoproPreviewView.post { onPreviewState(mapOf("state" to state, "error" to (error ?: ""))) }
    }

    override fun run() {
      try {
        loop()
      } catch (e: Exception) {
        report("error", e.message ?: e.javaClass.simpleName)
      } finally {
        closeCodec()
      }
    }

    private fun loop() {
      val wifi = GoproLink.wifi ?: return
      val demux = TsDemuxer { frame(it) }
      val host = InetAddress.getByName(GoproWifi.HOST)
      val hello = KEEP_ALIVE.toByteArray(Charsets.US_ASCII)
      val buf = ByteArray(65_536)
      wifi.previewSocket().use { sock ->
        sock.soTimeout = 150
        var sentAt = 0L
        var gotAt = System.currentTimeMillis()
        while (!stop) {
          val now = System.currentTimeMillis()
          if (now - sentAt >= KEEP_ALIVE_MS) {
            sentAt = now
            sock.send(DatagramPacket(hello, hello.size, host, GoproWifi.PREVIEW_PORT))
          }
          try {
            val p = DatagramPacket(buf, buf.size)
            sock.receive(p)
            gotAt = System.currentTimeMillis()
            demux.feed(buf, p.length)
          } catch (_: SocketTimeoutException) {
            if (now - gotAt > STALL_MS) {
              // repetat cât lipsește imaginea: JS-ul cere din nou fluxul
              gotAt = now
              playing = false
              demux.reset()
              report("stalled")
            }
          }
          drain()
        }
      }
    }

    private fun frame(f: ByteArray) {
      for (n in TsDemuxer.nals(f)) {
        when (f[n[0]].toInt() and 0x1F) {
          7 -> f.copyOfRange(n[0], n[1]).let {
            // altă rezoluție a fluxului: decodor nou
            if (sps != null && !it.contentEquals(sps)) closeCodec()
            sps = it
          }
          8 -> pps = f.copyOfRange(n[0], n[1])
        }
      }
      val c = codec ?: openCodec() ?: return
      try {
        val i = c.dequeueInputBuffer(10_000)
        if (i < 0) return
        val b = c.getInputBuffer(i) ?: return
        b.clear()
        if (f.size > b.capacity()) {
          c.queueInputBuffer(i, 0, 0, 0, 0)
          return
        }
        b.put(f)
        c.queueInputBuffer(i, 0, f.size, System.nanoTime() / 1000, 0)
      } catch (_: IllegalStateException) {
        // decodor căzut (flux stricat): unul nou de la următorul cadru
        closeCodec()
      }
    }

    private fun openCodec(): MediaCodec? {
      val s = sps ?: return null
      val p = pps ?: return null
      val fmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, 1280, 720)
      fmt.setByteBuffer("csd-0", ByteBuffer.wrap(START + s))
      fmt.setByteBuffer("csd-1", ByteBuffer.wrap(START + p))
      fmt.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 1024 * 1024)
      val c = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
      try {
        c.configure(fmt, out, null, 0)
        c.start()
      } catch (e: Exception) {
        c.release()
        throw e
      }
      codec = c
      return c
    }

    private fun drain() {
      val c = codec ?: return
      val info = MediaCodec.BufferInfo()
      try {
        while (true) {
          val i = c.dequeueOutputBuffer(info, 0)
          if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
            size(c.outputFormat)
          } else if (i >= 0) {
            c.releaseOutputBuffer(i, true)
            if (!playing) {
              playing = true
              report("playing")
            }
          } else if (i == MediaCodec.INFO_TRY_AGAIN_LATER) return
        }
      } catch (_: IllegalStateException) {
        closeCodec()
      }
    }

    private fun size(f: MediaFormat) {
      var w = f.getInteger(MediaFormat.KEY_WIDTH)
      var h = f.getInteger(MediaFormat.KEY_HEIGHT)
      if (f.containsKey("crop-right") && f.containsKey("crop-left")) w = f.getInteger("crop-right") - f.getInteger("crop-left") + 1
      if (f.containsKey("crop-bottom") && f.containsKey("crop-top")) h = f.getInteger("crop-bottom") - f.getInteger("crop-top") + 1
      if (w <= 0 || h <= 0) return
      this@GoproPreviewView.post {
        videoW = w
        videoH = h
        applyCrop()
      }
    }

    private fun closeCodec() {
      val c = codec ?: return
      codec = null
      try { c.stop() } catch (_: Exception) {}
      try { c.release() } catch (_: Exception) {}
    }
  }

  companion object {
    /** view-ul cu imagine, pentru pagina Live (doar pe firul UI) */
    private var current: GoproPreviewView? = null

    /** Doar pe firul UI. Tot cadrul primit de la cameră (netăiat), cel mult [maxW] lățime; null fără imagine. */
    fun snapshot(maxW: Int): Bitmap? {
      val v = current ?: return null
      if (!v.texture.isAvailable || SystemClock.elapsedRealtime() - v.updatedAt > 2000 || v.videoW < 100) return null
      val w = minOf(maxW, v.videoW)
      return v.texture.getBitmap(w, maxOf(1, w * v.videoH / v.videoW))
    }

    private const val KEEP_ALIVE = "_GPHD_:0:0:2:0.000000\n"
    private const val KEEP_ALIVE_MS = 2500L
    private const val STALL_MS = 4000L
    private val START = byteArrayOf(0, 0, 0, 1)
  }
}
