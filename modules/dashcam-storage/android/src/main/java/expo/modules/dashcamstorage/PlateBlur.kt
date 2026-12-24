package expo.modules.dashcamstorage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import androidx.media3.common.MediaItem
import androidx.media3.common.OverlaySettings
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.effect.TextureOverlay
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.min

/**
 * Blur pe numerele de înmatriculare, cu recunoaștere de text locală (ML Kit, fără internet).
 * Ce pare număr de înmatriculare (litere + cifre, 4–10 caractere, fără punctuație, mai lat
 * decât înalt) se pixelează. Un număr pe care OCR-ul nu-l poate citi e de regulă prea mic
 * ca să-l citească și un om, deci ăsta e și criteriul de „lizibil”.
 */
object PlateDetector {
  private val plateRe = Regex("^(?=.*[0-9])(?=.*[A-Z])[A-Z0-9]{4,10}$")
  private val separators = Regex("[\\s\\-·•]")
  private const val PUNCT = ".:,/%°'\"()"

  @Volatile private var recognizer: TextRecognizer? = null

  private fun client(): TextRecognizer =
    recognizer ?: synchronized(this) {
      recognizer ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also { recognizer = it }
    }

  fun looksLikePlate(text: String): Boolean {
    val up = text.uppercase()
    if (up.any { it in PUNCT }) return false
    return plateRe.matches(up.replace(separators, ""))
  }

  /** După o eroare internă ML Kit, următoarea detecție pornește cu un client nou. */
  fun resetClient() {
    synchronized(this) {
      try { recognizer?.close() } catch (_: Exception) {}
      recognizer = null
    }
  }

  /**
   * ML Kit vrea bitmap software ARGB_8888. MediaMetadataRetriever.getFrameAtTime dă cadre RGB_565
   * (sau HARDWARE pe unele telefoane), iar pe acelea OCR-ul crăpa în interior cu
   * „Attempt to read from field … on a null object reference”.
   */
  fun ocrReady(src: Bitmap): Bitmap =
    if (src.config == Bitmap.Config.ARGB_8888) src
    else src.copy(Bitmap.Config.ARGB_8888, false) ?: throw IllegalStateException(L.tr("Nu pot converti cadrul", "Can't convert the frame"))

  /** Dreptunghiurile numerelor, normalizate la 0..1 față de imagine. Rulează pe un thread de fundal. */
  fun detect(input: Bitmap): List<RectF> {
    val bmp = ocrReady(input)
    try {
      return detectIn(bmp)
    } finally {
      if (bmp !== input) bmp.recycle()
    }
  }

  private fun detectIn(bmp: Bitmap): List<RectF> {
    val result = Tasks.await(client().process(InputImage.fromBitmap(bmp, 0)))
    val w = bmp.width.toFloat()
    val h = bmp.height.toFloat()
    val out = mutableListOf<RectF>()
    for (block in result.textBlocks) {
      for (line in block.lines) {
        val box = line.boundingBox ?: continue
        if (box.width() < box.height() * 1.3f) continue
        if (looksLikePlate(line.text)) {
          out.add(RectF(box.left / w, box.top / h, box.right / w, box.bottom / h))
          continue
        }
        // uneori linia are și altceva lipit (ex. „RO B 123 ABC”): ne uităm și la bucăți alăturate
        val els = line.elements
        for (i in els.indices) {
          var text = ""
          var r: Rect? = null
          for (j in i until min(els.size, i + 3)) {
            text += els[j].text
            val b = els[j].boundingBox ?: break
            r = if (r == null) Rect(b) else Rect(r).apply { union(b) }
            if (j > i && looksLikePlate(text) && r.width() >= r.height() * 1.3f) {
              out.add(RectF(r.left / w, r.top / h, r.right / w, r.bottom / h))
              break
            }
          }
        }
      }
    }
    return out
  }

  /** Textul numerelor din cadru (majuscule, fără spații / cratime). Rulează pe un thread de fundal. */
  fun texts(input: Bitmap): List<String> {
    val bmp = ocrReady(input)
    try {
      val result = Tasks.await(client().process(InputImage.fromBitmap(bmp, 0)))
      val out = mutableListOf<String>()
      for (block in result.textBlocks) {
        for (line in block.lines) {
          val box = line.boundingBox ?: continue
          if (box.width() < box.height() * 1.3f) continue
          val compact = line.text.uppercase().replace(separators, "")
          if (looksLikePlate(line.text)) {
            out.add(compact)
            continue
          }
          val els = line.elements
          for (i in els.indices) {
            var text = ""
            for (j in i until min(els.size, i + 3)) {
              text += els[j].text
              if (j > i && looksLikePlate(text)) {
                out.add(text.uppercase().replace(separators, ""))
                break
              }
            }
          }
        }
      }
      return out.distinct()
    } finally {
      if (bmp !== input) bmp.recycle()
    }
  }

  /** Mărim dreptunghiul (ramă, caractere tăiate de OCR) și îl ținem în imagine. */
  fun grow(r: RectF, fx: Float = 0.18f, fy: Float = 0.35f): RectF {
    val dx = r.width() * fx
    val dy = r.height() * fy
    return RectF(max(0f, r.left - dx), max(0f, r.top - dy), min(1f, r.right + dx), min(1f, r.bottom + dy))
  }

  /** Pixelare grosieră: ~8 pătrate pe lățime, 3 pe înălțime. */
  fun pixelate(src: Bitmap, r: Rect): Bitmap? {
    val rr = Rect(r)
    if (!rr.intersect(0, 0, src.width, src.height) || rr.width() < 2 || rr.height() < 2) return null
    val crop = Bitmap.createBitmap(src, rr.left, rr.top, rr.width(), rr.height())
    val cols = 8
    val rows = 3
    val small = Bitmap.createScaledBitmap(crop, cols, rows, true)
    if (crop !== src) crop.recycle()
    return small
  }
}

private val nearest = Paint().apply { isFilterBitmap = false; isAntiAlias = false }

/** Poză: blur pe numere și scrie JPEG. Merge pe orice versiune de Android. */
object PhotoBlur {
  fun run(input: String, output: String, modelPath: String? = null): Int {
    var bmp = BitmapFactory.decodeFile(input) ?: throw IllegalArgumentException(L.tr("Nu pot citi poza", "Can't read the photo"))
    val rot = try {
      when (ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90
        ExifInterface.ORIENTATION_ROTATE_180 -> 180
        ExifInterface.ORIENTATION_ROTATE_270 -> 270
        else -> 0
      }
    } catch (_: Exception) {
      0
    }
    if (rot != 0) {
      val m = Matrix().apply { postRotate(rot.toFloat()) }
      val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
      if (r !== bmp) bmp.recycle()
      bmp = r
    }
    if (!bmp.isMutable) {
      val c = bmp.copy(Bitmap.Config.ARGB_8888, true)
      bmp.recycle()
      bmp = c
    }
    // detectorul de numere (dacă e descărcat), pe toată poza și pe bucăți; OCR-ul doar ca rezervă
    val fromModel: List<RectF>? = if (modelPath != null && File(modelPath).exists()) {
      try {
        PlateModel(modelPath).use { m ->
          val frame = VideoFrames.fromBitmap(bmp, 1920)
          m.detectFrame(frame, tiles = true, threshold = 0.25f).map { RectF(it.x1, it.y1, it.x2, it.y2) }
        }
      } catch (e: Throwable) {
        android.util.Log.e("DashcamPlateBlur", "detectorul de numere a eșuat pe imagine", e)
        null
      }
    } else null
    val boxes = fromModel ?: try {
      PlateDetector.detect(bmp)
    } catch (e: Throwable) {
      PlateDetector.resetClient()
      android.util.Log.e("DashcamPlateBlur", "OCR a eșuat pe imagine", e)
      throw IllegalStateException(L.tr("Recunoașterea textului a eșuat: ${describe(e)}", "Text recognition failed: ${describe(e)}"), e)
    }
    val canvas = Canvas(bmp)
    for (n in boxes) {
      val g = PlateDetector.grow(n)
      val r = Rect(
        (g.left * bmp.width).toInt(), (g.top * bmp.height).toInt(),
        (g.right * bmp.width).toInt(), (g.bottom * bmp.height).toInt()
      )
      val pix = PlateDetector.pixelate(bmp, r) ?: continue
      canvas.drawBitmap(pix, null, r, nearest)
      pix.recycle()
    }
    FileOutputStream(File(output)).use { bmp.compress(Bitmap.CompressFormat.JPEG, 92, it) }
    bmp.recycle()
    return boxes.size
  }
}

/** Un număr găsit într-un cadru: unde (0..1) și pixelii lui deja pixelați (8x3). */
private class FoundPlate(val box: RectF, val patch: Bitmap)

private class Sample(val timeUs: Long, val plates: List<FoundPlate>)

/**
 * Overlay-ul cu numerele pixelate: un bitmap transparent la jumătate din rezoluție, scalat x2.
 * Pentru un moment din clip desenăm numerele din probele din jur (±1,5 intervale), deci și
 * pozițiile dintre două probe sunt acoperite cât timp mașina se mișcă.
 */
@UnstableApi
private class PlateOverlay(
  private val samples: List<Sample>,
  private val intervalUs: Long,
  frameW: Int,
  frameH: Int
) : BitmapOverlay() {
  private val w = max(2, frameW / 2)
  private val h = max(2, frameH / 2)
  private var lastKey = Long.MIN_VALUE
  private var bitmap: Bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
  private val settings: OverlaySettings = StaticOverlaySettings.Builder().setScale(2f, 2f).build()

  override fun getBitmap(presentationTimeUs: Long): Bitmap {
    val window = intervalUs * 3 / 2
    var first = -1
    var last = -1
    for (i in samples.indices) {
      val t = samples[i].timeUs
      if (t < presentationTimeUs - window) continue
      if (t > presentationTimeUs + window) break
      if (first < 0) first = i
      last = i
    }
    val key = if (first < 0) -1L else first.toLong() * 100_000 + last
    if (key == lastKey) return bitmap
    lastKey = key
    // bitmap nou de fiecare dată: overlay-ul îl reîncarcă pe GPU doar dacă se schimbă obiectul
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    if (first >= 0) {
      val c = Canvas(bmp)
      for (i in first..last) {
        for (p in samples[i].plates) {
          val g = PlateDetector.grow(p.box)
          c.drawBitmap(p.patch, null, RectF(g.left * w, g.top * h, g.right * w, g.bottom * h), nearest)
        }
      }
    }
    bitmap = bmp
    return bmp
  }

  override fun getOverlaySettings(presentationTimeUs: Long): OverlaySettings = settings
}

/**
 * Clip: întâi căutăm numerele în fiecare cadru (detector pe GPU dacă se poate), apoi re-encodăm clipul cu
 * pătratele pixelate peste ele (Media3 Transformer). Doar Android 10+ (decodarea cadrelor
 * și re-encodarea sunt prea grele pe telefoanele vechi).
 * Progres: 0..0,5 analiza, 0,5..1 re-encodarea.
 */
@UnstableApi
class VideoPlateBlur(
  private val context: Context,
  private val input: String,
  private val output: String,
  /** detectorul de numere (plates-model); null / lipsă = varianta veche cu OCR */
  private val modelPath: String?,
  private val onProgress: (Double) -> Unit,
  onDoneOnce: (Int, Throwable?) -> Unit,
  /**
   * „strict” (Trimite → Blur): detectorul pe fiecare cadru. „fast” (clipurile pentru Telegram): la
   * fiecare al 3-lea cadru, urmărirea umple cadrele dintre ele (cutiile sunt oricum mărite).
   */
  private val fast: Boolean = false,
  /** bitrate-ul copiei; 0 = după original (cel mult 16 Mbit/s) */
  private val targetBitrate: Int = 0
) {
  @Volatile private var cancelled = false
  private val doneFlag = java.util.concurrent.atomic.AtomicBoolean(false)
  private var transformer: Transformer? = null
  private val main = Handler(Looper.getMainLooper())
  private var analyzeMs = 0L
  // analiza și re-encodarea rulează în paralel (fire diferite)
  @Volatile private var analysisP = 0.0
  @Volatile private var encodeP = 0.0
  @Volatile private var encodeError: Throwable? = null
  private var frameCount = 0
  private var backend = "OCR"

  companion object {
    /** copia cu numerele acoperite: cel mult 1080p, ~16 Mbit/s (calitate bună pentru 1080p30) */
    const val BLUR_MAX_SHORT_SIDE = 1080
    const val BLUR_MAX_BITRATE = 16_000_000

    /** durata ultimului blur pe clip, pentru mesajul de la final (citit din JS) */
    @Volatile var lastStats: String = ""
    @Volatile var lastMethod: String = ""
  }

  /** rezultatul se raportează o singură dată (anularea Transformer-ului nu cheamă listener-ul) */
  private val onDone: (Int, Throwable?) -> Unit = { count, error ->
    if (doneFlag.compareAndSet(false, true)) onDoneOnce(count, error)
  }

  fun cancel() {
    cancelled = true
    main.post {
      try {
        transformer?.cancel()
      } catch (_: Exception) {
      }
      if (transformer != null) {
        try { File(output).delete() } catch (_: Exception) {}
        onDone(0, InterruptedException(L.tr("Anulat", "Cancelled")))
      }
    }
  }

  fun start() {
    val useModel = modelPath != null && File(modelPath).exists()
    Thread({ if (useModel) analyzeWithModel(modelPath!!) else analyze() }, "plate-blur").start()
  }

  /**
   * Varianta nouă: detectorul de numere pe FIECARE cadru (imagine de 1280 px + bucăți la rezoluție
   * întreagă pentru numerele mici, la fiecare al doilea cadru), urmărire cu umplerea golurilor,
   * apoi pixelare pe GPU în re-encodare. Progres: 0..0,6 analiza, 0,6..1 re-encodarea.
   */
  private fun analyzeWithModel(path: String) {
    val t0 = System.currentTimeMillis()
    val times = ArrayList<Long>()
    val tracker = PlateTracker()
    val live = LivePlateBoxes()
    var model: PlateModel? = null
    analysisP = 0.0
    encodeP = 0.0
    encodeError = null
    lastStats = ""
    var analysisDone = false
    var encodeDone = false
    var found = 0
    fun finishIfBoth() {
      // pe main: rezultatul abia când și analiza, și re-encodarea s-au terminat
      if (!analysisDone || !encodeDone) return
      val err = encodeError
      if (err != null) {
        onDone(0, if (cancelled) InterruptedException(L.tr("Anulat", "Cancelled")) else err)
        return
      }
      if (cancelled) return
      val total = System.currentTimeMillis() - t0
      lastStats = String.format(
        java.util.Locale.ROOT,
        L.tr("%d cadre în %.0f s: căutare %.0f s (%s, %.0f ms/cadru), re-encodare în paralel", "%d frames in %.0f s: search %.0f s (%s, %.0f ms/frame), re-encoding in parallel"),
        frameCount, total / 1000.0, analyzeMs / 1000.0, backend,
        if (frameCount > 0) analyzeMs.toDouble() / frameCount else 0.0
      ) + (if (lastMethod.startsWith("GPU")) L.tr(", cadre micșorate pe GPU", ", frames downscaled on GPU") else "")
      android.util.Log.i("DashcamPlateBlur", lastStats)
      onProgress(1.0)
      onDone(found, null)
    }
    try {
      model = PlateModel(path)
      val m = model
      backend = m.backend
      lastMethod = ""
      val bitrate = try { probeVideo(input).bitrate } catch (_: Exception) { 0 }
      // modelul lat (v2) vede cadrul la lățimea lui (960): citim cadrele direct la mărimea asta
      val longSide = if (m.wide) m.inW else 1280
      val fps = VideoFrames.probeFps(input)
      val stride = if (fast) 3 else 1
      // re-encodarea pornește acum și ia cutiile pe măsură ce analiza le face
      main.post { encodeLive(live, bitrate, { p -> encodeP = p; onProgress(0.5 * analysisP + 0.5 * p) }) { err ->
        encodeDone = true
        encodeError = err
        if (err != null) live.fail()
        finishIfBoth()
      } }
      var idx = 0
      var lastProgress = 0L
      var durationUs = 0L
      fun publish(done: Boolean) {
        val n = times.size
        val res = tracker.result(n)
        val ready = n - 1 - PlateTracker.STABLE_LAG
        live.publish(PlateBoxes(times.toLongArray(), res), if (ready >= 0) times[ready] else Long.MIN_VALUE, done)
      }
      fun onFrame(tUs: Long, frame: RgbFrame?): Boolean {
        if (cancelled || encodeError != null) throw InterruptedException(L.tr("Anulat", "Cancelled"))
        if (frame != null) {
          // v1 (pătrat): bucăți la rezoluție întreagă la fiecare al doilea cadru; v2 nu are nevoie
          val dets = m.detectFrame(frame, tiles = !fast && idx % 2 == 0, threshold = 0.12f)
          tracker.add(idx, dets)
        }
        times.add(tUs)
        idx++
        if (idx % 24 == 0) publish(false)
        val now = System.currentTimeMillis()
        if (now - lastProgress > 300) {
          lastProgress = now
          val p = if (durationUs > 0) tUs.toDouble() / durationUs else idx / (fps * 60.0)
          analysisP = p.coerceIn(0.0, 1.0)
          onProgress(0.5 * analysisP + 0.5 * encodeP)
        }
        return true
      }
      // calea rapidă: decodare direct în textură, micșorare pe GPU, doar imaginea mică ajunge pe CPU
      var method = ""
      try {
        // detectorul pe delegatul GPU (modelul float v1) își ține propriul context GL pe firul ăsta:
        // atunci nu-l înlocuim cu al nostru, mergem pe calea veche
        if (m.backend == "GPU") throw IllegalStateException("GPU detector")
        val g = GpuFrames(input, longSide)
        try {
          g.read({ i -> i % stride == 0 }) { tUs, f ->
            durationUs = g.durationUs
            onFrame(tUs, f)
          }
        } finally {
          method = g.method
        }
        if (g.frameCount == 0) throw IllegalStateException("0 cadre")
      } catch (e: InterruptedException) {
        throw e
      } catch (e: Throwable) {
        // doar dacă n-a ajuns niciun cadru: altfel am amesteca cadrele a două decodări
        if (times.isNotEmpty()) throw e
        android.util.Log.w("DashcamPlateBlur", "decodarea pe GPU a eșuat, trec pe conversia pe CPU", e)
        val frames = VideoFrames(input, longSide)
        frames.read { tUs, f ->
          durationUs = frames.durationUs
          onFrame(tUs, if (idx % stride == 0) f else null)
        }
        method = frames.method
      }
      if (times.isEmpty()) throw IllegalStateException(L.tr("Nu pot citi cadrele clipului ($method)", "Can't read the clip's frames ($method)"))
      analyzeMs = System.currentTimeMillis() - t0
      frameCount = times.size
      publish(true)
      found = tracker.trackCount()
      analysisP = 1.0
      lastMethod = method
      android.util.Log.i(
        "DashcamPlateBlur",
        L.tr("analiză: ${times.size} cadre ($method, ${m.inW}×${m.inH}, ${m.backend}), $found numere, $analyzeMs ms", "analysis: ${times.size} frames ($method, ${m.inW}×${m.inH}, ${m.backend}), $found plates, $analyzeMs ms")
      )
    } catch (e: Throwable) {
      try { model?.close() } catch (_: Exception) {}
      live.fail()
      main.post {
        cancelled = true
        try { transformer?.cancel() } catch (_: Exception) {}
        try { File(output).delete() } catch (_: Exception) {}
        onDone(0, if (encodeError != null) encodeError else e)
      }
      return
    }
    try { model?.close() } catch (_: Exception) {}
    main.post {
      analysisDone = true
      finishIfBoth()
    }
  }

  /** Re-encodarea cu pixelarea pe GPU, pornită pe main; cadrele așteaptă cutiile din `plates`. */
  private fun encodeLive(plates: LivePlateBoxes, bitrate: Int, onP: (Double) -> Unit, onEnd: (Throwable?) -> Unit) {
    if (cancelled) {
      onEnd(InterruptedException(L.tr("Anulat", "Cancelled")))
      return
    }
    try {
      val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(File(input))))
        // copia cu blur iese la 1080p (de 4 ori mai puțini pixeli de scris decât 4K); fără blur rămâne originală
        .setEffects(Effects(emptyList(), listOf<androidx.media3.common.Effect>(PlateBlurEffect(plates)) + encoderFitEffects(input, BLUR_MAX_SHORT_SIDE)))
        .build()
      val holder = ProgressHolder()
      var finished = false
      val br = if (targetBitrate > 0) targetBitrate else if (bitrate > 0) minOf(bitrate * 7 / 5, BLUR_MAX_BITRATE) else BLUR_MAX_BITRATE
      ShareExport(context, input, output, br, noMuxerTimeout = true, buildItem = { item }, onTransformer = { transformer = it }) { error ->
        finished = true
        onEnd(error)
      }.start()
      val poll = object : Runnable {
        override fun run() {
          if (finished || cancelled) return
          val tr = transformer
          if (tr != null && tr.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) onP(holder.progress / 100.0)
          main.postDelayed(this, 400)
        }
      }
      main.postDelayed(poll, 400)
    } catch (e: Throwable) {
      onEnd(e)
    }
  }

  private fun analyze() {
    val mmr = MediaMetadataRetriever()
    val samples = mutableListOf<Sample>()
    var frameW = 0
    var frameH = 0
    var bitrate = 0
    var intervalUs = 250_000L
    var found = 0
    try {
      mmr.setDataSource(input)
      val durUs = (mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) * 1000
      bitrate = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull() ?: 0
      if (durUs <= 0) throw IllegalStateException(L.tr("Clipul nu are durată", "The clip has no duration"))
      // clipurile lungi: cel mult ~900 de cadre analizate
      intervalUs = max(250_000L, durUs / 900)
      var t = 0L
      var ocrErrors = 0
      var lastOcrError: Throwable? = null
      var analyzed = 0
      while (t <= durUs) {
        if (cancelled) throw InterruptedException(L.tr("Anulat", "Cancelled"))
        val raw = mmr.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST)
        // o singură conversie la ARGB_8888 software, folosită și de OCR și de pixelare
        val frame = raw?.let { r -> PlateDetector.ocrReady(r).also { c -> if (c !== r) r.recycle() } }
        if (frame != null) {
          frameW = frame.width
          frameH = frame.height
          // un cadru pe care OCR-ul crapă nu strică tot exportul: îl sărim și refacem clientul
          val boxes = try {
            PlateDetector.detect(frame).also { analyzed++ }
          } catch (e: InterruptedException) {
            throw e
          } catch (e: Throwable) {
            ocrErrors++
            lastOcrError = e
            if (ocrErrors <= 3) android.util.Log.e("DashcamPlateBlur", "OCR a eșuat la t=${t}us", e)
            PlateDetector.resetClient()
            emptyList()
          }
          val plates = boxes.map { n ->
            val g = PlateDetector.grow(n)
            val r = Rect(
              (g.left * frame.width).toInt(), (g.top * frame.height).toInt(),
              (g.right * frame.width).toInt(), (g.bottom * frame.height).toInt()
            )
            PlateDetector.pixelate(frame, r)?.let { FoundPlate(n, it) }
          }.filterNotNull()
          found += plates.size
          if (plates.isNotEmpty()) samples.add(Sample(t, plates))
          frame.recycle()
        }
        onProgress(0.5 * t / durUs)
        t += intervalUs
      }
      // dacă OCR-ul n-a mers pe niciun cadru, nu dăm un clip „curățat” care de fapt nu e
      if (analyzed == 0 && ocrErrors > 0) {
        throw IllegalStateException(
          L.tr("Recunoașterea textului a eșuat: ${describe(lastOcrError)}", "Text recognition failed: ${describe(lastOcrError)}"),
          lastOcrError
        )
      }
    } catch (e: Throwable) {
      try { mmr.release() } catch (_: Exception) {}
      onDone(0, e)
      return
    }
    try { mmr.release() } catch (_: Exception) {}
    onProgress(0.5)
    if (frameW <= 0) {
      onDone(0, IllegalStateException(L.tr("Nu pot citi cadrele clipului", "Can't read the clip's frames")))
      return
    }
    val total = found
    main.post { encode(samples, intervalUs, frameW, frameH, bitrate, total) }
  }

  private fun encode(samples: List<Sample>, intervalUs: Long, w: Int, h: Int, bitrate: Int, found: Int) {
    if (cancelled) {
      onDone(0, InterruptedException(L.tr("Anulat", "Cancelled")))
      return
    }
    try {
      val overlay: TextureOverlay = PlateOverlay(samples, intervalUs, w, h)
      val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(File(input))))
        .setEffects(Effects(emptyList(), listOf<androidx.media3.common.Effect>(OverlayEffect(listOf(overlay))) + encoderFitEffects(input)))
        .build()
      val holder = ProgressHolder()
      var finished = false
      // copia pleacă din telefon: H.264 SDR (originalul 4K e HEVC/HDR, „unsupported format” la primitor)
      val br = if (bitrate > 0) minOf(bitrate * 7 / 5, 60_000_000) else 0
      ShareExport(context, input, output, br, buildItem = { item }, onTransformer = { transformer = it }) { error ->
        finished = true
        if (error == null) {
          if (!cancelled) {
            onProgress(1.0)
            onDone(found, null)
          }
        } else {
          onDone(0, if (cancelled) InterruptedException(L.tr("Anulat", "Cancelled")) else error)
        }
      }.start()
      val poll = object : Runnable {
        override fun run() {
          if (finished || cancelled) return
          val tr = transformer
          if (tr != null && tr.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) {
            onProgress(0.5 + holder.progress / 200.0)
          }
          main.postDelayed(this, 400)
        }
      }
      main.postDelayed(poll, 400)
    } catch (e: Throwable) {
      onDone(0, e)
    }
  }
}

/** Mesaj + primele cadre din stack (cauza de la bază), ca să vedem pe telefon unde crapă de fapt. */
internal fun describe(e: Throwable?): String {
  if (e == null) return L.tr("eroare necunoscută", "unknown error")
  var root: Throwable = e
  while (root.cause != null && root.cause !== root) root = root.cause!!
  val frames = root.stackTrace.take(4).joinToString(" ← ") { "${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" }
  return "${root.javaClass.simpleName}: ${root.message.orEmpty()} [$frames]"
}
