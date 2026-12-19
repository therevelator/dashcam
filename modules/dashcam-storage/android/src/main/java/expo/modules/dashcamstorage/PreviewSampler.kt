package expo.modules.dashcamstorage

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * O imagine MICĂ a preview-ului camerei (cum se vede pe ecran, dreaptă), pentru măsurători (cerul ars).
 *
 * De ce nu PreviewView.takeSnapshot() din VisionCamera: în modul „compatible” (TextureView) acela
 * face pe firul UI TextureView.getBitmap() la rezoluția fluxului + încă un bitmap cât ecranul (Fold:
 * ~2200×2000, 17 MB citiți din GPU) la fiecare 2 s. Citirea blochează GPU-ul și firul UI exact cât
 * CameraX copiază cadrele în encoder -> cadre pierdute în înregistrare. Aici GPU-ul desenează textura
 * direct într-un bitmap de ~160 px (TextureView.getBitmap(w, h)), iar transformarea (rotire, scalare)
 * se aplică pe bitmap-ul mic.
 */
object PreviewSampler {
  private const val PREVIEW_VIEW = "androidx.camera.view.PreviewView"

  private fun findPreviews(v: View, out: MutableList<ViewGroup>) {
    if (v is ViewGroup) {
      if (v.javaClass.name == PREVIEW_VIEW) {
        out.add(v)
        return
      }
      for (i in 0 until v.childCount) findPreviews(v.getChildAt(i), out)
    }
  }

  private fun findTexture(v: View): TextureView? {
    if (v is TextureView) return v
    if (v is ViewGroup) for (i in 0 until v.childCount) findTexture(v.getChildAt(i))?.let { return it }
    return null
  }

  /**
   * Doar pe firul UI. Imaginea preview-ului, dreaptă, micșorată la cel mult [maxW] lățime.
   * [front] = false: preview-ul cel mai mare vizibil (camera principală); true: cel mai mic (PiP-ul
   * camerei din față în modul Spate + Față).
   */
  fun sampleBitmap(activity: Activity?, maxW: Int, front: Boolean = false): Bitmap? {
    val root = activity?.window?.decorView ?: return null
    val previews = mutableListOf<ViewGroup>()
    findPreviews(root, previews)
    val shown = previews.filter { it.isShown && it.width > 0 && it.height > 0 }
    val pv = (if (front) shown.minByOrNull { it.width * it.height } else shown.maxByOrNull { it.width * it.height })
      ?: return null
    val tv = findTexture(pv) ?: return null
    if (!tv.isAvailable || tv.width <= 0 || tv.height <= 0) return null

    val s = min(1f, maxW.toFloat() / pv.width)
    val outW = max(1, (pv.width * s).roundToInt())
    val outH = max(1, (pv.height * s).roundToInt())
    // textura citită cam la mărimea la care ajunge pe ecran în bitmap-ul mic
    val texW = max(1, (tv.width * s).roundToInt())
    val texH = max(1, (tv.height * s).roundToInt())
    val small = tv.getBitmap(texW, texH) ?: return null

    val out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
    val c = Canvas(out)
    c.drawColor(Color.BLACK)
    // conținutul texturii (texW×texH) -> coordonatele TextureView -> transformarea ei (setTransform)
    // -> proprietățile view-ului (scale/rotation/translation) -> poziția în PreviewView -> scara s
    c.scale(s, s)
    var p: View = tv
    val chain = mutableListOf<View>()
    while (p !== pv) {
      chain.add(p)
      p = (p.parent as? View) ?: break
    }
    for (v in chain.asReversed()) {
      c.translate(v.left.toFloat(), v.top.toFloat())
      if (!v.matrix.isIdentity) c.concat(v.matrix)
    }
    c.concat(tv.getTransform(Matrix()))
    c.scale(tv.width.toFloat() / texW, tv.height.toFloat() / texH)
    c.drawBitmap(small, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG))
    small.recycle()
    return out
  }

  /** Doar pe firul UI. Luminanța (un octet / pixel, rând după rând), pentru protecția cerului. */
  fun sampleLuma(activity: Activity?, maxW: Int): Map<String, Any>? {
    val out = sampleBitmap(activity, maxW) ?: return null
    val outW = out.width
    val outH = out.height
    val px = IntArray(outW * outH)
    out.getPixels(px, 0, outW, 0, 0, outW, outH)
    out.recycle()
    val luma = ByteArray(px.size)
    for (i in px.indices) {
      val v = px[i]
      val r = (v shr 16) and 0xff
      val g = (v shr 8) and 0xff
      val b = v and 0xff
      luma[i] = ((r * 54 + g * 183 + b * 19) shr 8).toByte()
    }
    return mapOf(
      "width" to outW,
      "height" to outH,
      "luma" to android.util.Base64.encodeToString(luma, android.util.Base64.NO_WRAP),
    )
  }
}

/** Live: cadrul JPEG făcut din bitmap-ul mic, comprimat pe un fir separat, nu pe cel UI. */
object LivePreviewFrames {
  private val worker = java.util.concurrent.Executors.newSingleThreadExecutor()

  /** Doar pe firul UI. false = preview indisponibil. */
  fun push(activity: Activity?, maxW: Int, quality: Int, front: Boolean, done: (Boolean) -> Unit) {
    val bmp = PreviewSampler.sampleBitmap(activity, maxW, front)
    if (bmp == null) {
      done(false)
      return
    }
    worker.execute {
      try {
        // numerele de înmatriculare pixelate înainte să plece cadrul (dacă e pornit)
        try { LivePlateBlur.process(bmp) } catch (_: Throwable) {}
        val bos = java.io.ByteArrayOutputStream(64 * 1024)
        bmp.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(30, 95), bos)
        LiveServer.pushFrame(bos.toByteArray())
        done(true)
      } catch (_: Throwable) {
        done(false)
      } finally {
        bmp.recycle()
      }
    }
  }
}
