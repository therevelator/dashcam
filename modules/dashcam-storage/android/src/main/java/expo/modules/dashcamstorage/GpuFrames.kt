package expo.modules.dashcamstorage

import android.graphics.SurfaceTexture
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private const val TAG = "DashcamGpuFrames"

/**
 * Cadrele unui clip pentru detector, fără conversie YUV→RGB pe procesor la rezoluție mare.
 *
 * Decodorul hardware scrie direct într-o textură (SurfaceTexture, GL_TEXTURE_EXTERNAL_OES); GPU-ul o
 * rotește și o micșorează într-un FBO de `longSide` px, iar procesorul citește doar imaginea mică
 * (960×540 RGBA ≈ 2 MB). Cadrul 4K nu ajunge niciodată în memoria procesorului.
 *
 * `onFrame(timpUs, imagine?)`: timpul relativ la primul cadru; imaginea e null pentru cadrele pe care
 * `want(index)` le-a sărit (decodate, dar necitite: detectorul nu rulează pe ele). Întoarce false ca să oprească.
 * Orice eroare înainte de primul cadru = excepție, iar apelantul cade pe [VideoFrames] (calea veche, pe CPU).
 */
class GpuFrames(private val path: String, private val longSide: Int) {
  var durationUs = 0L
    private set
  var frameCount = 0
    private set
  var method = ""
    private set

  private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
  private var context: EGLContext = EGL14.EGL_NO_CONTEXT
  private var surface: EGLSurface = EGL14.EGL_NO_SURFACE

  fun read(want: (Int) -> Boolean, onFrame: (Long, RgbFrame?) -> Boolean) {
    val ex = MediaExtractor()
    var codec: MediaCodec? = null
    var st: SurfaceTexture? = null
    var decoderSurface: Surface? = null
    val cb = HandlerThread("gpu-frames-cb").apply { start() }
    var gl: GlState? = null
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
      val rotation = if (format.containsKey(MediaFormat.KEY_ROTATION)) ((format.getInteger(MediaFormat.KEY_ROTATION) % 360) + 360) % 360 else 0
      // rotația o face shader-ul (pe SurfaceTexture nu e garantat că decodorul o aplică)
      if (format.containsKey(MediaFormat.KEY_ROTATION)) format.setInteger(MediaFormat.KEY_ROTATION, 0)
      val srcW = format.getInteger(MediaFormat.KEY_WIDTH)
      val srcH = format.getInteger(MediaFormat.KEY_HEIGHT)
      val upW = if (rotation == 90 || rotation == 270) srcH else srcW
      val upH = if (rotation == 90 || rotation == 270) srcW else srcH
      val k = min(1f, longSide.toFloat() / max(upW, upH))
      val outW = max(2, (upW * k).roundToInt())
      val outH = max(2, (upH * k).roundToInt())

      setupEgl()
      val g = GlState(outW, outH, rotation)
      gl = g
      val lock = Object()
      var available = false
      val tex = SurfaceTexture(g.oesTex)
      st = tex
      tex.setDefaultBufferSize(srcW, srcH)
      tex.setOnFrameAvailableListener({
        synchronized(lock) {
          available = true
          lock.notifyAll()
        }
      }, Handler(cb.looper))
      val s = Surface(tex)
      decoderSurface = s
      val c = MediaCodec.createDecoderByType(mime)
      codec = c
      c.configure(format, s, null, 0)
      c.start()
      method = "GPU ${c.name} → ${outW}×$outH"

      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var firstPts = Long.MIN_VALUE
      var index = 0
      val matrix = FloatArray(16)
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
        if (outIdx < 0) continue
        val eos = (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
        if (info.size <= 0 && eos) {
          c.releaseOutputBuffer(outIdx, false)
          break
        }
        val needed = want(index)
        if (firstPts == Long.MIN_VALUE) firstPts = info.presentationTimeUs
        val tUs = info.presentationTimeUs - firstPts
        var frame: RgbFrame? = null
        if (needed) {
          synchronized(lock) { available = false }
          // render = true: cadrul merge în textură; așteptăm să ajungă înainte de următorul
          c.releaseOutputBuffer(outIdx, true)
          val got = synchronized(lock) {
            val until = System.currentTimeMillis() + 1000
            while (!available && System.currentTimeMillis() < until) lock.wait(50)
            available
          }
          if (got) {
            tex.updateTexImage()
            tex.getTransformMatrix(matrix)
            frame = g.draw(matrix)
          } else if (frameCount == 0) {
            throw IllegalStateException(L.tr("Decodorul nu trimite cadre în textură", "The decoder doesn't render frames to the texture"))
          } else {
            Log.w(TAG, "cadrul $index n-a ajuns în textură, îl sar")
          }
        } else {
          c.releaseOutputBuffer(outIdx, false)
        }
        frameCount++
        index++
        if (!onFrame(tUs, frame)) return
        if (eos) break
      }
    } finally {
      try { codec?.stop() } catch (_: Exception) {}
      try { codec?.release() } catch (_: Exception) {}
      try { ex.release() } catch (_: Exception) {}
      try { decoderSurface?.release() } catch (_: Exception) {}
      try { st?.release() } catch (_: Exception) {}
      try { gl?.release() } catch (_: Exception) {}
      releaseEgl()
      cb.quitSafely()
    }
  }

  private fun setupEgl() {
    val d = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
    if (d == EGL14.EGL_NO_DISPLAY) throw IllegalStateException("eglGetDisplay")
    val ver = IntArray(2)
    if (!EGL14.eglInitialize(d, ver, 0, ver, 1)) throw IllegalStateException("eglInitialize")
    display = d
    val attrs = intArrayOf(
      EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
      EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
      EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
      EGL14.EGL_NONE
    )
    val configs = arrayOfNulls<EGLConfig>(1)
    val num = IntArray(1)
    if (!EGL14.eglChooseConfig(d, attrs, 0, configs, 0, 1, num, 0) || num[0] == 0) throw IllegalStateException("eglChooseConfig")
    val cfg = configs[0]!!
    val ctx = EGL14.eglCreateContext(d, cfg, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
    if (ctx == null || ctx == EGL14.EGL_NO_CONTEXT) throw IllegalStateException("eglCreateContext")
    context = ctx
    val surf = EGL14.eglCreatePbufferSurface(d, cfg, intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0)
    if (surf == null || surf == EGL14.EGL_NO_SURFACE) throw IllegalStateException("eglCreatePbufferSurface")
    surface = surf
    if (!EGL14.eglMakeCurrent(d, surf, surf, ctx)) throw IllegalStateException("eglMakeCurrent")
  }

  private fun releaseEgl() {
    val d = display
    if (d == EGL14.EGL_NO_DISPLAY) return
    try {
      EGL14.eglMakeCurrent(d, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
      if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(d, surface)
      if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(d, context)
      EGL14.eglReleaseThread()
      EGL14.eglTerminate(d)
    } catch (_: Throwable) {
    }
    display = EGL14.EGL_NO_DISPLAY
    context = EGL14.EGL_NO_CONTEXT
    surface = EGL14.EGL_NO_SURFACE
  }

  /** Textura OES, FBO-ul mic, shader-ul care rotește + micșorează și citirea imaginii mici. */
  private class GlState(private val w: Int, private val h: Int, rotation: Int) {
    val oesTex: Int
    private val fbo: Int
    private val fboTex: Int
    private val program: Int
    private val aPos: Int
    private val uTex: Int
    private val uMatrix: Int
    private val uRot: Int
    private val quad: FloatBuffer
    private val pixels: ByteBuffer = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.nativeOrder())
    private val rot = rotation
    private val bytes = ByteArray(w * h * 4)

    init {
      val ids = IntArray(1)
      GLES20.glGenTextures(1, ids, 0)
      oesTex = ids[0]
      GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTex)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
      GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)

      GLES20.glGenTextures(1, ids, 0)
      fboTex = ids[0]
      GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, fboTex)
      GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
      GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
      GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
      GLES20.glGenFramebuffers(1, ids, 0)
      fbo = ids[0]
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbo)
      GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, fboTex, 0)
      if (GLES20.glCheckFramebufferStatus(GLES20.GL_FRAMEBUFFER) != GLES20.GL_FRAMEBUFFER_COMPLETE) {
        throw IllegalStateException("FBO incomplet")
      }

      program = link(VERTEX, FRAGMENT)
      aPos = GLES20.glGetAttribLocation(program, "aPos")
      uTex = GLES20.glGetUniformLocation(program, "uTex")
      uMatrix = GLES20.glGetUniformLocation(program, "uMatrix")
      uRot = GLES20.glGetUniformLocation(program, "uRot")
      quad = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
      quad.put(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)).position(0)
    }

    /** Desenează cadrul curent din textura OES în FBO și întoarce imaginea mică, dreaptă (rândul 0 = sus). */
    fun draw(texMatrix: FloatArray): RgbFrame {
      GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbo)
      GLES20.glViewport(0, 0, w, h)
      GLES20.glUseProgram(program)
      GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
      GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTex)
      GLES20.glUniform1i(uTex, 0)
      GLES20.glUniformMatrix4fv(uMatrix, 1, false, texMatrix, 0)
      GLES20.glUniform1f(uRot, rot.toFloat())
      GLES20.glEnableVertexAttribArray(aPos)
      GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      GLES20.glDisableVertexAttribArray(aPos)
      pixels.rewind()
      GLES20.glReadPixels(0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, pixels)
      val err = GLES20.glGetError()
      if (err != GLES20.GL_NO_ERROR) throw IllegalStateException("glReadPixels: 0x${Integer.toHexString(err)}")
      val frame = RgbFrame(w, h)
      val px = frame.px
      pixels.rewind()
      // RGBA octet cu octet -> 0xRRGGBB; shader-ul a pus deja „sus”-ul imaginii pe rândul 0
      pixels.get(bytes)
      var j = 0
      for (i in px.indices) {
        px[i] = ((bytes[j].toInt() and 0xff) shl 16) or ((bytes[j + 1].toInt() and 0xff) shl 8) or (bytes[j + 2].toInt() and 0xff)
        j += 4
      }
      return frame
    }

    fun release() {
      GLES20.glDeleteProgram(program)
      GLES20.glDeleteFramebuffers(1, intArrayOf(fbo), 0)
      GLES20.glDeleteTextures(2, intArrayOf(fboTex, oesTex), 0)
    }

    private fun compile(type: Int, src: String): Int {
      val s = GLES20.glCreateShader(type)
      GLES20.glShaderSource(s, src)
      GLES20.glCompileShader(s)
      val ok = IntArray(1)
      GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
      if (ok[0] == 0) {
        val log = GLES20.glGetShaderInfoLog(s)
        GLES20.glDeleteShader(s)
        throw IllegalStateException("shader: $log")
      }
      return s
    }

    private fun link(vs: String, fs: String): Int {
      val p = GLES20.glCreateProgram()
      GLES20.glAttachShader(p, compile(GLES20.GL_VERTEX_SHADER, vs))
      GLES20.glAttachShader(p, compile(GLES20.GL_FRAGMENT_SHADER, fs))
      GLES20.glLinkProgram(p)
      val ok = IntArray(1)
      GLES20.glGetProgramiv(p, GLES20.GL_LINK_STATUS, ok, 0)
      if (ok[0] == 0) throw IllegalStateException("link: ${GLES20.glGetProgramInfoLog(p)}")
      return p
    }

    companion object {
      // vDisp = coordonatele în imaginea afișată, origine sus-stânga; rândul 0 al FBO-ului (jos în GL) = sus
      private const val VERTEX = """
attribute vec2 aPos;
varying vec2 vDisp;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vDisp = vec2(aPos.x * 0.5 + 0.5, aPos.y * 0.5 + 0.5);
}
"""

      // afișat = decodat rotit în sensul acelor de ceas cu uRot; decodat (origine sus-stânga) -> textură (jos-stânga)
      private const val FRAGMENT = """
#extension GL_OES_EGL_image_external : require
precision mediump float;
uniform samplerExternalOES uTex;
uniform mat4 uMatrix;
uniform float uRot;
varying vec2 vDisp;
void main() {
  vec2 d = vDisp;
  vec2 s;
  if (uRot > 225.0) s = vec2(1.0 - d.y, d.x);
  else if (uRot > 135.0) s = vec2(1.0 - d.x, 1.0 - d.y);
  else if (uRot > 45.0) s = vec2(d.y, 1.0 - d.x);
  else s = d;
  vec4 tc = uMatrix * vec4(s.x, 1.0 - s.y, 0.0, 1.0);
  gl_FragColor = texture2D(uTex, tc.xy);
}
"""
    }
  }
}
