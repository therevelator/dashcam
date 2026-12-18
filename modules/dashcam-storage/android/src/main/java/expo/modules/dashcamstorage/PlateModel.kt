package expo.modules.dashcamstorage

import android.graphics.RectF
import org.tensorflow.lite.Interpreter
import org.tensorflow.lite.gpu.CompatibilityList
import org.tensorflow.lite.gpu.GpuDelegate
import java.io.Closeable
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** O detecție: coordonate 0..1 în imaginea întreagă (dreaptă), scorul detectorului. */
class PlateDet(val x1: Float, val y1: Float, val x2: Float, val y2: Float, val score: Float) {
  val w get() = x2 - x1
  val h get() = y2 - y1
  val cx get() = (x1 + x2) / 2
  val cy get() = (y1 + y2) / 2

  fun iou(o: PlateDet): Float {
    val ix = max(0f, min(x2, o.x2) - max(x1, o.x1))
    val iy = max(0f, min(y2, o.y2) - max(y1, o.y1))
    val inter = ix * iy
    val uni = w * h + o.w * o.h - inter
    return if (uni > 0f) inter / uni else 0f
  }
}

/**
 * Imaginea analizată: RGB împachetat (0xRRGGBB) în IntArray, deja dreaptă (rotația aplicată).
 * Latura lungă e ~1280 px: destul pentru numere, ieftin de citit.
 */
class RgbFrame(val width: Int, val height: Int) {
  val px = IntArray(width * height)
}

/**
 * Detectorul de numere de înmatriculare (YOLOv8n, o clasă, TFLite) din release-ul plates-model-v1.
 * Intrare [1,3,S,S] sau [1,S,S,3] float 0..1 (letterbox gri 114), ieșire [1,5,N] sau [1,N,5]
 * cu cx, cy, w, h (normalizate sau în pixeli ai pătratului) și scorul.
 * Rulează pe GPU dacă se poate, altfel pe CPU (XNNPACK, 4 fire), pe firul celui care îl creează.
 */
class PlateModel(path: String) : Closeable {
  private val interpreter: Interpreter
  private val gpuDelegate: GpuDelegate?
  /** pe ce rulează: „GPU” sau „CPU” */
  val backend: String
  /** intrarea modelului: lățime × înălțime (pătrat la v1, 960×544 la v2) */
  val inW: Int
  val inH: Int
  /** latura mai mare a intrării (pentru bucăți și pentru mărimea cadrelor citite) */
  val size: Int get() = max(inW, inH)
  /** model dreptunghiular 16:9: cadrul întreg dintr-o singură trecere, fără bucăți */
  val wide: Boolean get() = inW >= inH * 3 / 2
  private val nchw: Boolean
  private val chFirst: Boolean
  private val channels: Int
  private val count: Int
  private val input: ByteBuffer
  private val output: ByteBuffer
  private val lut = FloatArray(256) { it / 255f }
  /** intrarea pregătită în memorie obișnuită și copiată dintr-o bucată (put pe FloatBuffer, element cu element, era lent) */
  private val staging: FloatArray
  private var stagingKey = ""

  init {
    val file = File(path)
    if (!file.exists()) throw IllegalStateException(L.tr("Modelul de numere lipsește ($path)", "The plate model is missing ($path)"))
    // Modelul INT8 (v2) merge cel mai repede pe CPU (XNNPACK, 4 fire): pe GPU s-ar decuantiza și ar
    // concura cu re-encodarea, care folosește și ea GPU-ul. Modelul float (v1): GPU-ul (fp32, aceleași
    // scoruri ca pe CPU) dacă telefonul e pe lista compatibilă și pornește; altfel CPU.
    val quantized = file.name.contains("int8")
    var gpu: GpuDelegate? = null
    var interp: Interpreter? = null
    try {
      val compat = CompatibilityList()
      if (!quantized && compat.isDelegateSupportedOnThisDevice) {
        val g = GpuDelegate(compat.bestOptionsForThisDevice.setPrecisionLossAllowed(false))
        gpu = g
        val it = Interpreter(file, Interpreter.Options().addDelegate(g))
        interp = it
        // o rulare de probă: unele drivere pică abia la prima inferență
        val inT = it.getInputTensor(0)
        val outT = it.getOutputTensor(0)
        val tin = ByteBuffer.allocateDirect(inT.numBytes()).order(ByteOrder.nativeOrder())
        val tout = ByteBuffer.allocateDirect(outT.numBytes()).order(ByteOrder.nativeOrder())
        it.run(tin, tout)
      }
    } catch (e: Throwable) {
      android.util.Log.w("DashcamPlateModel", "GPU indisponibil, merg pe CPU: $e")
      try { interp?.close() } catch (_: Throwable) {}
      try { gpu?.close() } catch (_: Throwable) {}
      interp = null
      gpu = null
    }
    if (interp == null) interp = Interpreter(file, Interpreter.Options().setNumThreads(4))
    interpreter = interp
    gpuDelegate = gpu
    backend = if (gpu != null) "GPU" else if (quantized) "CPU INT8" else "CPU"
    val inShape = interpreter.getInputTensor(0).shape()
    val outShape = interpreter.getOutputTensor(0).shape()
    nchw = inShape.size == 4 && inShape[1] == 3
    inH = if (nchw) inShape[2] else inShape[1]
    inW = if (nchw) inShape[3] else inShape[2]
    chFirst = outShape[1] < outShape[2]
    channels = if (chFirst) outShape[1] else outShape[2]
    count = if (chFirst) outShape[2] else outShape[1]
    input = ByteBuffer.allocateDirect(inW * inH * 3 * 4).order(ByteOrder.nativeOrder())
    staging = FloatArray(inW * inH * 3)
    output = ByteBuffer.allocateDirect(channels * count * 4).order(ByteOrder.nativeOrder())
  }

  override fun close() {
    try { interpreter.close() } catch (_: Exception) {}
    try { gpuDelegate?.close() } catch (_: Exception) {}
  }

  /**
   * Caută numere în zona (rx, ry, rw, rh) a imaginii, micșorată / mărită în pătratul S×S
   * (letterbox). Întoarce cutiile în coordonate 0..1 ale imaginii întregi.
   */
  fun detect(img: RgbFrame, rx: Int, ry: Int, rw: Int, rh: Int, threshold: Float): List<PlateDet> {
    val sw = inW
    val sh = inH
    val scale = min(sw.toFloat() / rw, sh.toFloat() / rh)
    val nw = min(sw, max(1, (rw * scale).roundToInt()))
    val nh = min(sh, max(1, (rh * scale).roundToInt()))
    val padX = (sw - nw) / 2
    val padY = (sh - nh) / 2
    val plane = sw * sh
    val st = staging
    // gri doar când se schimbă geometria (zona imaginii se suprascrie oricum la fiecare cadru)
    val key = "$nw:$nh"
    if (key != stagingKey) {
      java.util.Arrays.fill(st, 114f / 255f)
      stagingKey = key
    }
    val colSrc = IntArray(nw) { x -> min(rw - 1, ((x + 0.5f) / scale).toInt()) + rx }
    val px = img.px
    val lut = lut
    for (y in 0 until nh) {
      val sy = min(rh - 1, ((y + 0.5f) / scale).toInt()) + ry
      val row = sy * img.width
      var p = (y + padY) * sw + padX
      if (nchw) {
        for (x in 0 until nw) {
          val c = px[row + colSrc[x]]
          st[p] = lut[(c shr 16) and 0xff]
          st[plane + p] = lut[(c shr 8) and 0xff]
          st[2 * plane + p] = lut[c and 0xff]
          p++
        }
      } else {
        for (x in 0 until nw) {
          val c = px[row + colSrc[x]]
          val q = p * 3
          st[q] = lut[(c shr 16) and 0xff]
          st[q + 1] = lut[(c shr 8) and 0xff]
          st[q + 2] = lut[c and 0xff]
          p++
        }
      }
    }
    input.rewind()
    input.asFloatBuffer().put(st)
    input.rewind()
    output.rewind()
    interpreter.run(input, output)
    output.rewind()
    val ob = output.asFloatBuffer()
    fun at(c: Int, k: Int): Float = if (chFirst) ob.get(c * count + k) else ob.get(k * channels + c)
    val out = ArrayList<PlateDet>()
    for (k in 0 until count) {
      var score = 0f
      for (c in 4 until channels) score = max(score, at(c, k))
      if (score < threshold) continue
      var cx = at(0, k)
      var cy = at(1, k)
      var bw = at(2, k)
      var bh = at(3, k)
      if (cx <= 2f && cy <= 2f && bw <= 2f && bh <= 2f) {
        cx *= sw; cy *= sh; bw *= sw; bh *= sh
      }
      // pătrat -> pixeli ai zonei -> 0..1 în imaginea întreagă
      val x1 = ((cx - bw / 2 - padX) / scale + rx) / img.width
      val y1 = ((cy - bh / 2 - padY) / scale + ry) / img.height
      val x2 = ((cx + bw / 2 - padX) / scale + rx) / img.width
      val y2 = ((cy + bh / 2 - padY) / scale + ry) / img.height
      if (x2 <= x1 || y2 <= y1) continue
      out.add(PlateDet(clamp01(x1), clamp01(y1), clamp01(x2), clamp01(y2), score))
    }
    return nms(out, 0.45f)
  }

  /**
   * Toată imaginea + (opțional) bucăți la rezoluție întreagă, pentru numerele mici și departe.
   */
  fun detectFrame(img: RgbFrame, tiles: Boolean, threshold: Float): List<PlateDet> {
    val all = ArrayList<PlateDet>()
    all.addAll(detect(img, 0, 0, img.width, img.height, threshold))
    // bucăți de mărimea intrării modelului, la rezoluția imaginii (numerele mici, departe).
    // Modelul lat (v2) pe un cadru 16:9 citit la lățimea lui nu are nevoie de ele.
    val w = img.width
    val h = img.height
    if (tiles && max(w.toFloat() / inW, h.toFloat() / inH) > 1.25f) {
      val tw = min(inW, w)
      val th = min(inH, h)
      val nx = (w + tw - 1) / tw
      val ny = (h + th - 1) / th
      if (nx * ny <= 6) {
        for (ty in 0 until ny) {
          for (tx in 0 until nx) {
            // bucățile acoperă egal imaginea (se suprapun puțin)
            val x = if (nx == 1) (w - tw) / 2 else (tx * (w - tw)) / (nx - 1)
            val y = if (ny == 1) (h - th) / 2 else (ty * (h - th)) / (ny - 1)
            all.addAll(detect(img, x, y, tw, th, threshold))
          }
        }
      }
    }
    return nms(all, 0.4f)
  }

  companion object {
    fun clamp01(v: Float) = min(1f, max(0f, v))

    fun nms(list: List<PlateDet>, iouMax: Float): List<PlateDet> {
      val sorted = list.sortedByDescending { it.score }
      val keep = ArrayList<PlateDet>()
      for (d in sorted) {
        if (keep.none { it.iou(d) > iouMax }) keep.add(d)
        if (keep.size >= 32) break
      }
      return keep
    }
  }
}
