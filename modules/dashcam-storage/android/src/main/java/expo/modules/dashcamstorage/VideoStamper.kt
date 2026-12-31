package expo.modules.dashcamstorage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.common.OverlaySettings
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.effect.TextureOverlay
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Datele pentru ștampilă: momentul de start al clipului și probele GPS (timp absolut, ms). */
class StampData(
  val startMs: Double,
  val times: DoubleArray,
  val lats: DoubleArray,
  val lons: DoubleArray,
  /** m/s, < 0 = necunoscută */
  val speeds: DoubleArray,
  val mph: Boolean,
  val label: String,
  /** semnele de circulație recunoscute: timp absolut (ms) și textul lor */
  val signTimes: DoubleArray = DoubleArray(0),
  val signLabels: List<String> = emptyList(),
  /**
   * Overlay-ul complet, calculat în JS câte unul pe secundă de clip: textul (rânduri despărțite
   * de \n), limita de viteză de desenat ca semn rotund (0 = niciuna) și dacă viteza e peste limită.
   * Gol = ștampila simplă de mai jos (lineFor).
   */
  val frameLines: List<String> = emptyList(),
  val frameLimits: IntArray = IntArray(0),
  val frameOver: BooleanArray = BooleanArray(0),
  /** pictograma ultimului semn pe secundă (clasa GTSRB, -1 = niciunul) */
  val frameSigns: IntArray = IntArray(0),
  /** clasele 74+ fără pictogramă: „tip\ttext”, indicele 0 = clasa 74 */
  val extraSigns: List<String> = emptyList()
) {
  fun signFor(sec: Long): Int =
    if (frameSigns.isNotEmpty()) frameSigns[sec.toInt().coerceIn(0, frameSigns.size - 1)] else -1

  fun textFor(sec: Long): String =
    if (frameLines.isNotEmpty()) frameLines[sec.toInt().coerceIn(0, frameLines.size - 1)]
    else lineFor(sec * 1_000_000)

  fun limitFor(sec: Long): Int =
    if (frameLimits.isNotEmpty()) frameLimits[sec.toInt().coerceIn(0, frameLimits.size - 1)] else 0

  fun overFor(sec: Long): Boolean =
    if (frameOver.isNotEmpty()) frameOver[sec.toInt().coerceIn(0, frameOver.size - 1)] else false

  private val dateFmt = SimpleDateFormat("dd.MM.yyyy  HH:mm:ss", Locale.US)

  fun lineFor(presentationTimeUs: Long): String {
    val t = startMs + presentationTimeUs / 1000.0
    val sb = StringBuilder()
    if (label.isNotEmpty()) sb.append(label).append("   ")
    sb.append(dateFmt.format(Date(t.toLong())))
    var i = -1
    for (k in times.indices) {
      if (times[k] <= t + 500) i = k else break
    }
    // probă mai veche de 10 s = nu mai avem GPS, nu afișăm o poziție greșită
    if (i >= 0 && t - times[i] < 10_000) {
      val spd = speeds[i]
      if (spd >= 0) {
        val v = if (mph) spd * 2.23694 else spd * 3.6
        sb.append("   ").append(v.roundToInt()).append(if (mph) " mph" else " km/h")
      }
      val lat = lats[i]
      val lon = lons[i]
      sb.append("   ")
        .append(String.format(Locale.US, "%.5f%s %.5f%s", abs(lat), if (lat >= 0) "N" else "S", abs(lon), if (lon >= 0) "E" else "W"))
    } else {
      sb.append("   GPS --")
    }
    // ultimul semn văzut, cât timp e proaspăt (20 s)
    var j = -1
    for (k in signTimes.indices) {
      if (signTimes[k] <= t + 500) j = k else break
    }
    if (j >= 0 && j < signLabels.size && t - signTimes[j] < SIGN_HOLD_MS) {
      sb.append("   [").append(signLabels[j]).append("]")
    }
    return sb.toString()
  }
}

private const val SIGN_HOLD_MS = 20_000

/** limita de viteză -> clasa GTSRB a semnului (pentru pictogramă) */
private val LIMIT_CLASS = mapOf(10 to 54, 20 to 0, 30 to 1, 40 to 44, 50 to 2, 60 to 3, 70 to 4, 80 to 5, 90 to 45, 100 to 7, 110 to 55, 120 to 8, 130 to 46)

/** Overlay-ul desenat cu Canvas: un bitmap nou doar când se schimbă secunda. */
@UnstableApi
private class StampOverlay(
  private val context: Context,
  private val data: StampData,
  private val frameH: Int
) : BitmapOverlay() {
  /** pictogramele semnelor (res/drawable-nodpi/dashcam_sign_<clasă>.png), încărcate o dată */
  private val icons = HashMap<Int, Bitmap?>()

  private fun drawable(name: String): Bitmap? =
    try {
      val id = context.resources.getIdentifier(name, "drawable", context.packageName)
      if (id == 0) null
      else BitmapFactory.decodeResource(context.resources, id, BitmapFactory.Options().apply { inScaled = false })
    } catch (_: Throwable) {
      null
    }

  private fun icon(cls: Int): Bitmap? {
    if (cls < 0) return null
    return icons.getOrPut(cls) { drawable("dashcam_sign_$cls") ?: generic(cls) }
  }

  /** semn fără pictogramă (din Mapillary): forma după tip, cu textul scris în ea */
  private fun generic(cls: Int): Bitmap? {
    val meta = data.extraSigns.getOrNull(cls - 74) ?: return null
    val kind = meta.substringBefore('\t')
    val text = meta.substringAfter('\t')
    val base = drawable("dashcam_sign_generic_$kind") ?: drawable("dashcam_sign_generic_info") ?: return null
    val bmp = base.copy(Bitmap.Config.ARGB_8888, true)
    val c = Canvas(bmp)
    val s = bmp.width.toFloat()
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = if (kind == "info") Color.WHITE else Color.BLACK
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
      textAlign = Paint.Align.CENTER
    }
    val num = text.removePrefix("Limită ").removePrefix("Limit ").toIntOrNull() // i18n-ignore
    if (num != null) {
      p.textSize = s * 0.32f
      c.drawText(num.toString(), s / 2f, s / 2f - (p.descent() + p.ascent()) / 2f, p)
      return bmp
    }
    // textul pe cel mult 3 rânduri, cât încape în formă
    p.textSize = s * 0.11f
    val maxW = s * 0.56f
    val lines = mutableListOf<String>()
    var cur = ""
    for (w in text.split(' ')) {
      val t = if (cur.isEmpty()) w else "$cur $w"
      if (p.measureText(t) <= maxW || cur.isEmpty()) cur = t else { lines.add(cur); cur = w }
    }
    if (cur.isNotEmpty()) lines.add(cur)
    val shown = lines.take(3)
    val lh = p.textSize * 1.1f
    val cy = if (kind == "warn") s * 0.62f else s / 2f
    val top = cy - lh * shown.size / 2f
    shown.forEachIndexed { i, l -> c.drawText(l, s / 2f, top + lh * (i + 0.8f), p) }
    return bmp
  }

  private var lastSec = Long.MIN_VALUE
  private var bitmap: Bitmap? = null
  private val textSize = max(16f, frameH / 30f)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    this.textSize = this@StampOverlay.textSize
    typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
    setShadowLayer(textSize / 8f, 0f, 0f, Color.BLACK)
  }
  private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(140, 0, 0, 0) }
  private val iconPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val overPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(190, 200, 0, 20) }
  private val signWhite = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private val signRed = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.rgb(208, 2, 27)
    style = Paint.Style.STROKE
  }
  private val signText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.BLACK
    typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
    textAlign = Paint.Align.CENTER
  }
  private val settings: OverlaySettings = StaticOverlaySettings.Builder()
    .setBackgroundFrameAnchor(-0.98f, -0.96f)
    .setOverlayFrameAnchor(-1f, -1f)
    .build()

  override fun getBitmap(presentationTimeUs: Long): Bitmap {
    val sec = presentationTimeUs / 1_000_000
    val cached = bitmap
    if (cached != null && sec == lastSec) return cached
    lastSec = sec
    val lines = data.textFor(sec).split('\n').filter { it.isNotEmpty() }.ifEmpty { listOf(" ") }
    val limit = data.limitFor(sec)
    val over = data.overFor(sec)
    val pad = textSize * 0.45f
    val lineH = textSize * 1.25f
    val boxW = lines.maxOf { paint.measureText(it) } + pad * 2
    val boxH = lineH * lines.size + pad * 2
    // limita de viteză curentă și ultimul alt semn: pictograme în stânga ștampilei
    val limitIcon = if (limit > 0) LIMIT_CLASS[limit]?.let { icon(it) } else null
    val signIcon = icon(data.signFor(sec))
    val d = min(boxH, frameH / 9f)
    val limitW = if (limit > 0) d + pad else 0f
    val signW = if (signIcon != null) d + pad else 0f
    val w = (limitW + signW + boxW).toInt().coerceAtLeast(2)
    val h = max(if (limitW + signW > 0f) d else 0f, boxH).toInt().coerceAtLeast(2)
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    if (limit > 0 && limitIcon != null) {
      // peste limită: halou roșu în spatele semnului
      if (over) canvas.drawCircle(d / 2f, h - d / 2f, d / 2f, overPaint)
      val inset = if (over) d * 0.06f else 0f
      canvas.drawBitmap(limitIcon, null, RectF(inset, h - d + inset, d - inset, h - inset), iconPaint)
    } else if (limit > 0) {
      val r = d / 2f
      val ring = d * 0.12f
      canvas.drawCircle(r, h - r, r, if (over) overPaint else signWhite)
      signRed.strokeWidth = ring
      canvas.drawCircle(r, h - r, r - ring / 2f, signRed)
      signText.textSize = d * (if (limit >= 100) 0.36f else 0.44f)
      canvas.drawText(limit.toString(), r, h - r - (signText.descent() + signText.ascent()) / 2f, signText)
    }
    if (signIcon != null) {
      canvas.drawBitmap(signIcon, null, RectF(limitW, h - d, limitW + d, h.toFloat()), iconPaint)
    }
    val left = limitW + signW
    val top = h - boxH
    // peste limită: fundalul ștampilei devine roșu
    canvas.drawRoundRect(RectF(left, top, left + boxW, h.toFloat()), pad, pad, if (over) overPaint else bgPaint)
    lines.forEachIndexed { i, line -> canvas.drawText(line, left + pad, top + pad + textSize + i * lineH, paint) }
    bitmap = bmp
    return bmp
  }

  override fun getOverlaySettings(presentationTimeUs: Long): OverlaySettings = settings
}

/**
 * Re-encodează clipul cu ștampila arsă în imagine. Sunetul trece neatins.
 * Trebuie pornit pe un thread cu Looper (main).
 */
@UnstableApi
class VideoStamper(
  private val context: Context,
  private val input: String,
  private val output: String,
  private val data: StampData,
  private val onDone: (Throwable?) -> Unit
) {
  fun start() {
    val mmr = MediaMetadataRetriever()
    var w = 1920
    var h = 1080
    var bitrate = 0
    try {
      mmr.setDataSource(input)
      w = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: w
      h = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: h
      val rot = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      if (rot == 90 || rot == 270) {
        val t = w; w = h; h = t
      }
      bitrate = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull() ?: 0
    } catch (_: Exception) {
    } finally {
      try { mmr.release() } catch (_: Exception) {}
    }

    val overlay: TextureOverlay = StampOverlay(context, data, minOf(w, h))
    val effects = Effects(emptyList(), listOf<androidx.media3.common.Effect>(OverlayEffect(listOf(overlay))) + encoderFitEffects(input))
    val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(File(input))))
      .setEffects(effects)
      .build()

    // ieșirea pleacă din telefon (export / Telegram): H.264 SDR, nu HEVC/HDR ca originalul 4K;
    // H.264 cere ~1,4× bitrate-ul HEVC pentru aceeași calitate, ~1,9× pe cel AV1
    val av1 = try { probeVideo(input).mime == "video/av01" } catch (_: Exception) { false }
    val br = if (bitrate > 0) minOf(if (av1) bitrate / 10 * 19 else bitrate * 7 / 5, 60_000_000) else 0
    ShareExport(context, input, output, br, buildItem = { item }, onDone = onDone).start()
  }
}
