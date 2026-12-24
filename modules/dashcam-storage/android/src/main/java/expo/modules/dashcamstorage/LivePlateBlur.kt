package expo.modules.dashcamstorage

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import android.os.SystemClock
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Blur „live-fast” pe cadrele paginii Live (și ale relay-ului / Supravegherii, care iau aceleași cadre).
 *
 * - Cadrul vine deja mic din GPU (PreviewSampler: TextureView.getBitmap(w, h)), deci rezoluția
 *   întreagă a camerei nu trece prin procesor.
 * - Detectorul (același model ca la export) rulează pe un fir separat, la cel mult ~8 cadre/s, pe
 *   ultimul cadru disponibil: trimiterea cadrelor nu-l așteaptă niciodată (latență adăugată ≈ 0).
 * - Între detecții, un tracker cauzal (viteză constantă) mută cutiile la momentul cadrului trimis,
 *   cu margine de siguranță 25 % + viteza × timpul de la ultima detecție. O pistă ține 0,7 s fără
 *   detecție: mai bine un petic pixelat gol decât un număr vizibil.
 * - Android 9 și mai vechi (ex. Note 8): oprit, pagina scrie că numerele nu sunt ascunse.
 */
object LivePlateBlur {
  /** pe telefoanele vechi detectorul ar lua prea mult din puterea folosită de înregistrare */
  val supported: Boolean get() = Build.VERSION.SDK_INT >= 29

  private const val MIN_DETECT_MS = 120L
  private const val KEEP_MS = 700L
  /** de atât timp fără detector, cadrele nu mai pleacă */
  private const val STALE_MS = 1500L
  private const val MAX_ERRORS = 3

  @Volatile private var enabled = false
  @Volatile private var modelPath: String? = null
  private val busy = AtomicBoolean(false)
  @Volatile private var lastSubmit = 0L
  /** când a fost făcut ultimul cadru pe care s-a uitat detectorul */
  @Volatile private var seenAt = -STALE_MS - 1
  private var lastFrame = 0L
  @Volatile private var broken = false
  private var errors = 0
  private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "live-plate-detect") }
  /** folosit doar pe firul detectorului */
  private var model: PlateModel? = null
  private var modelFor: String? = null
  private val tracker = LiveTracker(KEEP_MS)
  private val nearest = Paint().apply { isFilterBitmap = false; isAntiAlias = false }

  /** Din JS. Întoarce starea: on / off / unsupported / nomodel. */
  fun configure(on: Boolean, path: String?): String {
    modelPath = path
    enabled = on
    broken = false
    if (!on) {
      tracker.clear()
      worker.execute { closeModel() }
    }
    return status()
  }

  fun status(): String = when {
    !enabled -> "off"
    !supported || broken -> "unsupported"
    modelPath == null || !File(modelPath!!).exists() -> "nomodel"
    else -> "on"
  }

  private fun closeModel() {
    try { model?.close() } catch (_: Throwable) {}
    model = null
    modelFor = null
  }

  /** cadrul gata comprimat (calea de rezervă, din JS); null = nu pleacă încă */
  fun jpeg(bytes: ByteArray): ByteArray? {
    if (status() != "on") return bytes
    val opts = android.graphics.BitmapFactory.Options().apply { inMutable = true }
    val bmp = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
    try {
      if (!process(bmp)) return null
      val bos = java.io.ByteArrayOutputStream(bytes.size)
      bmp.compress(Bitmap.CompressFormat.JPEG, 75, bos)
      return bos.toByteArray()
    } finally {
      bmp.recycle()
    }
  }

  /**
   * Pe firul de comprimare JPEG: pixelează numerele în bitmap-ul mic (mutabil) al cadrului. false = cadrul
   * nu pleacă: detectorul nu s-a uitat încă la imagine (pornire, sau a rămas mult în urmă).
   */
  @Synchronized
  fun process(bmp: Bitmap): Boolean {
    if (status() != "on") return true
    val now = SystemClock.elapsedRealtime()
    if (now - lastSubmit >= MIN_DETECT_MS && busy.compareAndSet(false, true)) {
      lastSubmit = now
      // copia mică pentru detector (bitmap-ul cadrului pleacă imediat la comprimare)
      val longSide = model?.size ?: 960
      val frame = try { VideoFrames.fromBitmap(bmp, longSide) } catch (_: Throwable) { null }
      if (frame == null) busy.set(false)
      else worker.execute {
        try {
          val path = modelPath
          if (path != null && modelFor != path) {
            closeModel()
            model = PlateModel(path)
            modelFor = path
          }
          val m = model
          if (m != null) {
            tracker.update(m.detect(frame, 0, 0, frame.width, frame.height, 0.15f), now)
            seenAt = now
            errors = 0
          }
        } catch (e: Throwable) {
          android.util.Log.w("DashcamLiveBlur", "detectorul a eșuat pe cadrul Live", e)
          // nu merge pe telefonul ăsta: pagina spune că numerele nu sunt ascunse, iar imaginea curge
          if (++errors >= MAX_ERRORS) broken = true
        } finally {
          busy.set(false)
        }
      }
    }
    // la 1 cadru/s (telefon încins) detectorul e mereu cu un cadru în urmă: nu e o întârziere
    val gap = now - lastFrame
    lastFrame = now
    if (now - seenAt > if (gap < 5000) max(STALE_MS, gap * 2 + 300) else STALE_MS) return false
    val boxes = tracker.boxes(now)
    if (boxes.isEmpty()) return true
    val c = Canvas(bmp)
    for (b in boxes) {
      val r = Rect(
        (b.left * bmp.width).toInt(), (b.top * bmp.height).toInt(),
        (b.right * bmp.width).toInt() + 1, (b.bottom * bmp.height).toInt() + 1
      )
      if (!r.intersect(0, 0, bmp.width, bmp.height) || r.width() < 2 || r.height() < 2) continue
      // mozaic 6×2, ca la export
      val crop = Bitmap.createBitmap(bmp, r.left, r.top, r.width(), r.height())
      val small = Bitmap.createScaledBitmap(crop, 6, 2, true)
      if (crop !== bmp) crop.recycle()
      c.drawBitmap(small, null, r, nearest)
      small.recycle()
    }
    return true
  }
}

/** Tracker cauzal pentru Live: cutii 0..1, viteză constantă, potrivire lacomă după IoU / distanță. */
class LiveTracker(private val keepMs: Long) {
  private class T(var cx: Float, var cy: Float, var w: Float, var h: Float, var t: Long, score: Float) {
    var vx = 0f
    var vy = 0f
    var hits = 1
    var confirmed = score >= 0.35f
  }

  private val lock = Any()
  private val tracks = ArrayList<T>()

  fun clear() { synchronized(lock) { tracks.clear() } }

  fun update(dets: List<PlateDet>, t: Long) { synchronized(lock) {
    tracks.removeAll { t - it.t > keepMs }
    data class C(val tr: T, val d: PlateDet, val cost: Float)
    val cands = ArrayList<C>()
    for (tr in tracks) {
      val dt = (t - tr.t).toFloat()
      val px = tr.cx + tr.vx * dt
      val py = tr.cy + tr.vy * dt
      val pred = PlateDet(px - tr.w / 2, py - tr.h / 2, px + tr.w / 2, py + tr.h / 2, 1f)
      for (d in dets) {
        val iou = pred.iou(d)
        val dist = max(abs(px - d.cx) / max(tr.w, d.w), abs(py - d.cy) / max(tr.h, d.h))
        if (iou >= 0.1f || dist <= 1.5f) cands.add(C(tr, d, if (iou > 0f) 1f - iou else 1f + dist))
      }
    }
    cands.sortBy { it.cost }
    val usedT = HashSet<T>()
    val usedD = HashSet<PlateDet>()
    for (c in cands) {
      if (c.tr in usedT || c.d in usedD) continue
      usedT.add(c.tr)
      usedD.add(c.d)
      val tr = c.tr
      val dt = max(1f, (t - tr.t).toFloat())
      val nvx = (c.d.cx - tr.cx) / dt
      val nvy = (c.d.cy - tr.cy) / dt
      tr.vx = if (tr.hits == 1) nvx else tr.vx * 0.5f + nvx * 0.5f
      tr.vy = if (tr.hits == 1) nvy else tr.vy * 0.5f + nvy * 0.5f
      tr.cx = c.d.cx
      tr.cy = c.d.cy
      tr.w = tr.w * 0.4f + c.d.w * 0.6f
      tr.h = tr.h * 0.4f + c.d.h * 0.6f
      tr.t = t
      tr.hits++
      // pornim după o detecție sigură (≥ 0,35) sau două slabe (≥ 0,15)
      if (tr.hits >= 2 || c.d.score >= 0.35f) tr.confirmed = true
    }
    for (d in dets) {
      if (d in usedD) continue
      tracks.add(T(d.cx, d.cy, d.w, d.h, t, d.score))
    }
  } }

  /** Cutiile de acoperit la momentul `t`, cu margine 25 % + viteza × întârzierea. */
  fun boxes(t: Long): List<RectF> = synchronized(lock) {
    val out = ArrayList<RectF>()
    for (tr in tracks) {
      if (!tr.confirmed) continue
      val dt = min(keepMs, max(0L, t - tr.t)).toFloat()
      val cx = tr.cx + tr.vx * dt
      val cy = tr.cy + tr.vy * dt
      val hw = tr.w * 0.5f * 1.25f + abs(tr.vx * dt) + tr.w * 0.05f
      val hh = tr.h * 0.5f * 1.5f + abs(tr.vy * dt) + tr.h * 0.1f
      out.add(RectF(max(0f, cx - hw), max(0f, cy - hh), min(1f, cx + hw), min(1f, cy + hh)))
    }
    out
  }
}
