package expo.modules.dashcamstorage

import android.content.Context
import android.opengl.GLES20
import androidx.media3.common.VideoFrameProcessingException
import androidx.media3.common.util.GlProgram
import androidx.media3.common.util.GlUtil
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BaseGlShaderProgram
import androidx.media3.effect.GlEffect
import androidx.media3.effect.GlShaderProgram
import kotlin.math.abs
import kotlin.math.min

/** cel mult atâtea numere acoperite într-un cadru (uniform-urile shader-ului au mărime fixă) */
private const val MAX_BOXES = 24

/**
 * Cutiile fiecărui cadru, după timp. `timesUs` = timpii cadrelor relativi la primul cadru,
 * crescători; `boxes[i]` = x1, y1, x2, y2 (0..1, origine sus-stânga) pentru cadrul i.
 */
/** de unde ia shader-ul cutiile unui cadru */
interface BoxSource {
  fun at(tUs: Long): FloatArray
}

class PlateBoxes(private val timesUs: LongArray, private val boxes: Array<FloatArray>) : BoxSource {
  /** cutiile cadrului cel mai apropiat de `tUs` (relativ la primul cadru) */
  override fun at(tUs: Long): FloatArray {
    if (timesUs.isEmpty()) return FloatArray(0)
    var lo = 0
    var hi = timesUs.size - 1
    while (lo < hi) {
      val mid = (lo + hi) ushr 1
      if (timesUs[mid] < tUs) lo = mid + 1 else hi = mid
    }
    // lo = primul cadru cu timpul >= tUs; comparăm și cu cel dinainte
    val i = if (lo > 0 && abs(timesUs[lo - 1] - tUs) <= abs(timesUs[lo] - tUs)) lo - 1 else lo
    // cadrele vecine se adună: dacă potrivirea timpului e la un cadru distanță, tot e acoperit
    val near = ArrayList<Float>()
    for (j in maxOf(0, i - 1)..minOf(timesUs.size - 1, i + 1)) {
      if (j != i && abs(timesUs[j] - tUs) > 50_000) continue
      for (v in boxes[j]) near.add(v)
    }
    return near.toFloatArray()
  }

  val framesWithPlates get() = boxes.count { it.isNotEmpty() }
}

/**
 * Cutiile publicate din mers de analiză, ca re-encodarea să ruleze în paralel cu ea.
 * Urmărirea e offline (umple golurile din detecțiile de după), așa că un cadru e „gata” abia
 * când analiza a trecut cu `PlateTracker.STABLE_LAG` cadre de el. Shader-ul așteaptă până atunci.
 */
class LivePlateBoxes : BoxSource {
  private val lock = Object()
  private var cur = PlateBoxes(LongArray(0), emptyArray())
  private var readyUs = Long.MIN_VALUE
  private var done = false
  @Volatile private var failed = false

  /** analiza: cutiile de până acum; `readyUs` = ultimul timp care nu se mai schimbă */
  fun publish(boxes: PlateBoxes, readyUs: Long, done: Boolean) {
    synchronized(lock) {
      cur = boxes
      this.readyUs = readyUs
      this.done = done
      lock.notifyAll()
    }
  }

  /** analiza a picat / s-a anulat: nu mai ține re-encodarea pe loc */
  fun fail() {
    failed = true
    synchronized(lock) { lock.notifyAll() }
  }

  override fun at(tUs: Long): FloatArray {
    val b: PlateBoxes
    synchronized(lock) {
      while (!done && !failed && tUs > readyUs) lock.wait(250)
      b = cur
    }
    return b.at(tUs)
  }
}

/**
 * Pixelarea numerelor direct pe GPU, în lanțul de efecte Media3: fiecare cadru primește
 * cutiile lui (fără bitmap-uri pe CPU, fără încărcări de texturi). În interiorul unei cutii,
 * imaginea devine un mozaic de 6×2 pătrate, fiecare cu media culorilor din el și puțin zgomot.
 */
@UnstableApi
class PlateBlurEffect(private val plates: BoxSource) : GlEffect {
  override fun toGlShaderProgram(context: Context, useHdr: Boolean): GlShaderProgram =
    PlateBlurShaderProgram(plates, useHdr)
}

@UnstableApi
private class PlateBlurShaderProgram(private val plates: BoxSource, useHdr: Boolean) :
  BaseGlShaderProgram(useHdr, 1) {

  private val program: GlProgram
  private var width = 0
  private var height = 0
  private var firstPts = Long.MIN_VALUE
  private val uniformBoxes = FloatArray(MAX_BOXES * 4)

  init {
    try {
      program = GlProgram(VERTEX, FRAGMENT)
      program.setBufferAttribute(
        "aFramePosition",
        GlUtil.getNormalizedCoordinateBounds(),
        GlUtil.HOMOGENEOUS_COORDINATE_VECTOR_SIZE
      )
    } catch (e: GlUtil.GlException) {
      throw VideoFrameProcessingException(e)
    }
  }

  override fun configure(inputWidth: Int, inputHeight: Int): Size {
    width = inputWidth
    height = inputHeight
    return Size(inputWidth, inputHeight)
  }

  override fun drawFrame(inputTexId: Int, presentationTimeUs: Long) {
    if (firstPts == Long.MIN_VALUE) firstPts = presentationTimeUs
    val b = plates.at(presentationTimeUs - firstPts)
    val n = min(MAX_BOXES, b.size / 4)
    for (i in 0 until n) {
      // GL: originea texturii e jos-stânga; cutiile noastre au originea sus-stânga
      uniformBoxes[i * 4] = b[i * 4]
      uniformBoxes[i * 4 + 1] = 1f - b[i * 4 + 3]
      uniformBoxes[i * 4 + 2] = b[i * 4 + 2]
      uniformBoxes[i * 4 + 3] = 1f - b[i * 4 + 1]
    }
    try {
      program.use()
      program.setSamplerTexIdUniform("uTexSampler", inputTexId, 0)
      program.bindAttributesAndUniforms()
      // vectorii nu trec prin GlProgram (acolo un uniform e o singură valoare)
      val ids = IntArray(1)
      GLES20.glGetIntegerv(GLES20.GL_CURRENT_PROGRAM, ids, 0)
      val pid = ids[0]
      GLES20.glUniform1f(GLES20.glGetUniformLocation(pid, "uCount"), n.toFloat())
      if (n > 0) GLES20.glUniform4fv(GLES20.glGetUniformLocation(pid, "uBoxes"), n, uniformBoxes, 0)
      GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
      GlUtil.checkGlError()
    } catch (e: GlUtil.GlException) {
      throw VideoFrameProcessingException(e, presentationTimeUs)
    }
  }

  override fun release() {
    super.release()
    try {
      program.delete()
    } catch (e: GlUtil.GlException) {
      throw VideoFrameProcessingException(e)
    }
  }

  companion object {
    private val VERTEX = """
attribute vec4 aFramePosition;
varying vec2 vTexSamplingCoord;
void main() {
  gl_Position = aFramePosition;
  vTexSamplingCoord = vec2(aFramePosition.x * 0.5 + 0.5, aFramePosition.y * 0.5 + 0.5);
}
"""

    private val FRAGMENT = """
precision highp float;
uniform sampler2D uTexSampler;
uniform float uCount;
uniform vec4 uBoxes[$MAX_BOXES];
varying vec2 vTexSamplingCoord;

void main() {
  vec2 uv = vTexSamplingCoord;
  for (int i = 0; i < $MAX_BOXES; i++) {
    if (float(i) >= uCount) break;
    vec4 b = uBoxes[i];
    if (uv.x >= b.x && uv.x <= b.z && uv.y >= b.y && uv.y <= b.w) {
      // mozaic puternic: 6 coloane × 2 rânduri pe cutie (~1 pătrat la 1,5 caractere, nu se poate
      // „de-pixela”), fiecare pătrat = media a 16 puncte din el + un zgomot mic de luminozitate pe pătrat
      vec2 cell = vec2((b.z - b.x) / 6.0, (b.w - b.y) / 2.0);
      vec2 idx = floor((uv - b.xy) / cell);
      vec2 origin = b.xy + (idx + 0.5) * cell;
      vec4 sum = vec4(0.0);
      for (int dy = 0; dy < 4; dy++) {
        for (int dx = 0; dx < 4; dx++) {
          sum += texture2D(uTexSampler, origin + (vec2(float(dx), float(dy)) - 1.5) * cell * 0.25);
        }
      }
      float n = fract(sin(dot(idx + vec2(float(i) * 7.0, 3.0), vec2(12.9898, 78.233))) * 43758.5453);
      vec4 c = sum / 16.0;
      gl_FragColor = vec4(clamp(c.rgb * (0.9 + 0.2 * n), 0.0, 1.0), c.a);
      return;
    }
  }
  gl_FragColor = texture2D(uTexSampler, uv);
}
"""
  }
}
