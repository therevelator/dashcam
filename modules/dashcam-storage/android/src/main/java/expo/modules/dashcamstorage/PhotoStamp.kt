package expo.modules.dashcamstorage

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.media.ExifInterface
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max

/**
 * Overlay-ul pe o poză: rândurile de text (data, locația, viteza, OBD…) într-o casetă
 * semitransparentă jos în stânga, ca ștampila de pe clipuri. Opțional, limita de viteză ca semn
 * rotund în stânga casetei. Rotirea din EXIF se aplică înainte, ca textul să stea drept.
 */
object PhotoStamp {
  fun run(input: String, output: String, lines: List<String>, limit: Int): String {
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
    val shown = lines.filter { it.isNotBlank() }
    if (shown.isNotEmpty() || limit > 0) {
      val c = Canvas(bmp)
      val short = minOf(bmp.width, bmp.height).toFloat()
      val textSize = max(16f, short / 26f)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        this.textSize = textSize
        typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
        setShadowLayer(textSize / 8f, 0f, 0f, Color.BLACK)
      }
      val bg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(140, 0, 0, 0) }
      val pad = textSize * 0.45f
      val lineH = textSize * 1.25f
      val margin = short * 0.025f
      val boxW = if (shown.isEmpty()) 0f else shown.maxOf { paint.measureText(it) } + pad * 2
      val boxH = if (shown.isEmpty()) 0f else lineH * shown.size + pad * 2
      val bottom = bmp.height - margin
      var left = margin
      if (limit > 0) {
        val d = if (boxH > 0f) minOf(boxH, short / 9f) else short / 9f
        val r = d / 2f
        val cx = left + r
        val cy = bottom - r
        c.drawCircle(cx, cy, r, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE })
        val ring = d * 0.12f
        c.drawCircle(cx, cy, r - ring / 2f, Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.rgb(208, 2, 27)
          style = Paint.Style.STROKE
          strokeWidth = ring
        })
        val tp = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.BLACK
          typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
          textAlign = Paint.Align.CENTER
          this.textSize = d * (if (limit >= 100) 0.36f else 0.44f)
        }
        c.drawText(limit.toString(), cx, cy - (tp.descent() + tp.ascent()) / 2f, tp)
        left += d + pad
      }
      if (shown.isNotEmpty()) {
        val top = bottom - boxH
        c.drawRoundRect(RectF(left, top, left + boxW, bottom), pad, pad, bg)
        shown.forEachIndexed { i, line -> c.drawText(line, left + pad, top + pad + textSize + i * lineH, paint) }
      }
    }
    File(output).parentFile?.mkdirs()
    FileOutputStream(File(output)).use { bmp.compress(Bitmap.CompressFormat.JPEG, 92, it) }
    bmp.recycle()
    return output
  }
}
