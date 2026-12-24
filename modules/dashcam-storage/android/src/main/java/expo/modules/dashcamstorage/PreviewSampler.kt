package expo.modules.dashcamstorage

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.util.Log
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

  /** textura citită, mică, plus transformarea cu care ajunge dreaptă, ca pe ecran */
  class Shot(val texture: Bitmap, val outW: Int, val outH: Int, private val matrix: Matrix) {
    /** pe orice fir */
    fun drawTo(out: Bitmap) {
      val c = Canvas(out)
      c.drawColor(Color.BLACK)
      c.concat(matrix)
      c.drawBitmap(texture, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG))
    }
  }

  /**
   * Doar pe firul UI. Citește preview-ul, micșorat la cel mult [maxW] lățime.
   * [front] = false: preview-ul cel mai mare vizibil (camera principală); true: cel mai mic (PiP-ul
   * camerei din față în modul Spate + Față). [reuse]: un bitmap mai vechi, folosit dacă are mărimea bună.
   */
  fun grab(activity: Activity?, maxW: Int, front: Boolean = false, reuse: Bitmap? = null): Shot? {
    val root = activity?.window?.decorView ?: return null
    val previews = mutableListOf<ViewGroup>()
    findPreviews(root, previews)
    val shown = previews.filter { it.isShown && it.width > 0 && it.height > 0 }
    val pv = (if (front) shown.minByOrNull { it.width * it.height } else shown.maxByOrNull { it.width * it.height })
      ?: return null
    val tv = findTexture(pv) ?: return null
    if (!tv.isAvailable || tv.width <= 0 || tv.height <= 0) return null

    val s = min(1f, maxW.toFloat() / pv.width)
    // textura citită cam la mărimea la care ajunge pe ecran în bitmap-ul mic
    val texW = max(1, (tv.width * s).roundToInt())
    val texH = max(1, (tv.height * s).roundToInt())
    val same = reuse != null && !reuse.isRecycled && reuse.width == texW && reuse.height == texH
    if (reuse != null && !same) reuse.recycle()
    val small = tv.getBitmap(if (same) reuse!! else Bitmap.createBitmap(texW, texH, Bitmap.Config.ARGB_8888)) ?: return null

    // conținutul texturii (texW×texH) -> coordonatele TextureView -> transformarea ei (setTransform)
    // -> proprietățile view-ului (scale/rotation/translation) -> poziția în PreviewView -> scara s
    val m = Matrix()
    m.preScale(s, s)
    var p: View = tv
    val chain = mutableListOf<View>()
    while (p !== pv) {
      chain.add(p)
      p = (p.parent as? View) ?: break
    }
    for (v in chain.asReversed()) {
      m.preTranslate(v.left.toFloat(), v.top.toFloat())
      if (!v.matrix.isIdentity) m.preConcat(v.matrix)
    }
    m.preConcat(tv.getTransform(Matrix()))
    m.preScale(tv.width.toFloat() / texW, tv.height.toFloat() / texH)
    return Shot(small, max(1, (pv.width * s).roundToInt()), max(1, (pv.height * s).roundToInt()), m)
  }

  /** Doar pe firul UI. Imaginea preview-ului, dreaptă, gata desenată. */
  private fun sampleBitmap(activity: Activity?, maxW: Int): Bitmap? {
    val shot = grab(activity, maxW) ?: return null
    val out = Bitmap.createBitmap(shot.outW, shot.outH, Bitmap.Config.ARGB_8888)
    shot.drawTo(out)
    shot.texture.recycle()
    return out
  }

  private val pixelWorker = java.util.concurrent.Executors.newSingleThreadExecutor()

  /**
   * Doar pe firul UI. Pixelii RGBA ai preview-ului, pentru recunoașterea semnelor. Firul UI doar
   * citește textura micșorată; desenarea și copierea merg pe alt fir. [done] primește null fără preview.
   */
  fun pixels(activity: Activity?, maxSide: Int, done: (Map<String, Any>?) -> Unit) {
    // lățimea la care latura lungă ajunge la cel mult maxSide
    val d = activity?.window?.decorView
    val w = if (d != null && d.height > d.width && d.width > 0) maxSide * d.width / d.height else maxSide
    val shot = grab(activity, w)
    if (shot == null) {
      done(null)
      return
    }
    pixelWorker.execute {
      val r = try {
        val out = Bitmap.createBitmap(shot.outW, shot.outH, Bitmap.Config.ARGB_8888)
        shot.drawTo(out)
        val rgba = ByteArray(out.byteCount)
        out.copyPixelsToBuffer(java.nio.ByteBuffer.wrap(rgba))
        out.recycle()
        mapOf("width" to shot.outW, "height" to shot.outH, "rgba" to rgba)
      } catch (_: Throwable) {
        null
      } finally {
        shot.texture.recycle()
      }
      done(r)
    }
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

/**
 * Live: cadrele preview-ului, în ritm constant, făcute nativ.
 *
 * Înainte, fiecare cadru era cerut din JS după ce se termina cel de dinainte. Pe un telefon lent firul
 * JS e ocupat (HUD, senzori, semne), deci cadrele plecau rar și neregulat: imaginea sacada. În plus,
 * rotirea imaginii se făcea pe firul UI, același care desenează preview-ul de pe ecran.
 * Acum firul UI doar citește textura, restul merge pe alt fir, iar ritmul nu depinde de JS.
 */
object LivePreviewFrames {
  private const val TAG = "DashcamLive"
  /** fără semn de la JS atât timp, ne oprim (ecran închis, aplicație repornită) */
  private const val LEASE_MS = 5_000L
  /** cel mult a patra parte din timpul firului UI; restul e al ecranului și al înregistrării */
  private const val UI_SHARE = 4
  /** citirea texturii mai lungă de atât sare cadre pe ecran: micșorăm imaginea */
  private const val SLOW_READ_MS = 22.0
  private const val FAST_READ_MS = 9.0

  private val worker = java.util.concurrent.Executors.newSingleThreadExecutor()
  private val ui = android.os.Handler(android.os.Looper.getMainLooper())
  private val step = Runnable { tick() }

  // configurarea, scrisă din JS
  @Volatile private var activity: () -> Activity? = { null }
  @Volatile private var maxW = 1280
  @Volatile private var quality = 72
  @Volatile private var front = false
  @Volatile private var fps = 15.0
  @Volatile private var leaseUntil = 0L

  // doar pe firul UI
  private var ticking = false
  private var dueAt = 0L
  private var readMs = 0.0
  private var fit = 1f
  private var fitAt = 0L

  @Volatile private var encoding = false
  /** cadre la rând fără preview */
  @Volatile private var missed = 0
  /** bitmap-ul texturii citite, refolosit: altfel ~100 MB/s de memorie aruncată la 15 cadre/s */
  private var spare: Bitmap? = null
  private var drawn: Bitmap? = null

  /** JS o cheamă de câteva ori pe secundă cât se uită cineva. false = preview-ul nu se găsește. */
  fun run(act: () -> Activity?, maxW: Int, quality: Int, front: Boolean, fps: Double): Boolean {
    activity = act
    this.maxW = maxW
    this.quality = quality
    this.front = front
    this.fps = fps.coerceIn(0.5, 60.0)
    leaseUntil = android.os.SystemClock.uptimeMillis() + LEASE_MS
    ui.post {
      if (!ticking) {
        ticking = true
        missed = 0
        dueAt = 0
        tick()
      }
    }
    return missed < 5
  }

  fun stop() {
    leaseUntil = 0
  }

  private fun tick() {
    val now = android.os.SystemClock.uptimeMillis()
    if (now >= leaseUntil) {
      ticking = false
      return
    }
    val gap = (1000 / fps).toLong()
    // cadrul de dinainte încă se comprimă: nu adunăm, încercăm imediat după
    if (encoding) {
      ui.postDelayed(step, 8)
      return
    }
    val t0 = System.nanoTime()
    val shot = try {
      PreviewSampler.grab(activity(), (maxW * fit).toInt().coerceAtLeast(320), front, spare)
    } catch (e: Throwable) {
      Log.d(TAG, "cadru: ${e.message}")
      null
    }
    val ms = (System.nanoTime() - t0) / 1e6
    if (shot == null) {
      missed++
    } else {
      missed = 0
      spare = null
      readMs = if (readMs == 0.0) ms else readMs * 0.8 + ms * 0.2
      adapt(now)
      encoding = true
      worker.execute { encode(shot) }
    }
    // ritm constant: următorul cadru se numără de la ora la care trebuia acesta, nu de la sfârșitul lui
    dueAt = if (dueAt == 0L || now - dueAt > gap) now + gap else dueAt + gap
    val rest = android.os.SystemClock.uptimeMillis() + (ms * (UI_SHARE - 1)).toLong()
    ui.postAtTime(step, maxOf(dueAt, rest, if (shot == null) now + 200 else 0L))
  }

  private fun adapt(now: Long) {
    if (now - fitAt < 2_000) return
    if (readMs > SLOW_READ_MS && fit > 0.4f) fit *= 0.75f
    else if (readMs < FAST_READ_MS && fit < 1f) fit = min(1f, fit / 0.75f)
    else return
    fitAt = now
    readMs = 0.0
  }

  private fun encode(shot: PreviewSampler.Shot) {
    try {
      val old = drawn
      val out = if (old != null && old.width == shot.outW && old.height == shot.outH) old else {
        old?.recycle()
        Bitmap.createBitmap(shot.outW, shot.outH, Bitmap.Config.ARGB_8888)
      }
      drawn = out
      shot.drawTo(out)
      if (!LivePlateBlur.process(out)) return
      val bos = java.io.ByteArrayOutputStream(128 * 1024)
      out.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(30, 95), bos)
      if (android.os.SystemClock.uptimeMillis() < leaseUntil) LiveServer.pushFrame(bos.toByteArray())
    } catch (e: Throwable) {
      Log.d(TAG, "cadru: ${e.message}")
    } finally {
      ui.post { spare = shot.texture }
      encoding = false
    }
  }

  /** un bitmap gata făcut (GoPro), comprimat pe firul de lucru */
  fun send(bmp: Bitmap?, quality: Int, done: (Boolean) -> Unit) {
    if (bmp == null) {
      done(false)
      return
    }
    worker.execute {
      try {
        // numerele de înmatriculare pixelate înainte să plece cadrul (dacă e pornit)
        if (!LivePlateBlur.process(bmp)) {
          done(true)
          return@execute
        }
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
