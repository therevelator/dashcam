package expo.modules.dashcamstorage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.io.File
import java.io.FileOutputStream

/**
 * Hotspot „doar local” (Android 8+): rețea Wi‑Fi făcută de telefon, fără internet, cu nume și
 * parolă alese de sistem. Laptopul / alt telefon se conectează la ea (QR Wi‑Fi) și deschide
 * pagina serverului local. Pe Android 7 nu există API-ul: hotspot-ul se pornește manual.
 */
object Hotspot {
  private var reservation: WifiManager.LocalOnlyHotspotReservation? = null

  val active: Boolean get() = reservation != null

  @SuppressLint("MissingPermission")
  fun start(ctx: Context, done: (ssid: String?, pass: String?, error: String?) -> Unit) {
    if (Build.VERSION.SDK_INT < 26) return done(null, null, "Android 7 nu poate porni singur hotspot-ul local; pornește-l din setările telefonului.")
    reservation?.let { r ->
      val (s, p) = creds(r)
      return done(s, p, null)
    }
    val wm = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      ?: return done(null, null, "Wi‑Fi indisponibil")
    try {
      wm.startLocalOnlyHotspot(object : WifiManager.LocalOnlyHotspotCallback() {
        override fun onStarted(r: WifiManager.LocalOnlyHotspotReservation) {
          reservation = r
          val (s, p) = creds(r)
          done(s, p, null)
        }

        override fun onStopped() {
          reservation = null
        }

        override fun onFailed(reason: Int) {
          reservation = null
          done(null, null, when (reason) {
            ERROR_INCOMPATIBLE_MODE -> "Telefonul are deja hotspot-ul obișnuit pornit (sau nu suportă ambele). Folosește-l pe acela."
            ERROR_TETHERING_DISALLOWED -> "Hotspot-ul e blocat pe acest telefon."
            ERROR_NO_CHANNEL -> "Nu e niciun canal Wi‑Fi liber."
            else -> "Hotspot-ul nu a pornit (cod $reason)."
          })
        }
      }, Handler(Looper.getMainLooper()))
    } catch (e: SecurityException) {
      done(null, null, "Lipsește permisiunea (locație / dispozitive Wi‑Fi din apropiere) sau locația e oprită.")
    } catch (e: Exception) {
      done(null, null, e.message ?: e.toString())
    }
  }

  @Suppress("DEPRECATION")
  private fun creds(r: WifiManager.LocalOnlyHotspotReservation): Pair<String?, String?> =
    if (Build.VERSION.SDK_INT >= 30) {
      val c = r.softApConfiguration
      val ssid = if (Build.VERSION.SDK_INT >= 33) c.wifiSsid?.toString()?.trim('"') else c.ssid
      ssid to c.passphrase
    } else {
      val c = r.wifiConfiguration
      c?.SSID?.trim('"') to c?.preSharedKey?.trim('"')
    }

  fun stop() {
    try { reservation?.close() } catch (_: Exception) {}
    reservation = null
  }

  /** cod QR ca PNG (alb-negru, margine mică); întoarce calea fișierului */
  fun qrPng(text: String, out: File, size: Int = 640): String {
    val hints = mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 2, EncodeHintType.CHARACTER_SET to "UTF-8")
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, hints)
    val px = IntArray(m.width * m.height)
    for (y in 0 until m.height) for (x in 0 until m.width) px[y * m.width + x] = if (m.get(x, y)) Color.BLACK else Color.WHITE
    val bmp = Bitmap.createBitmap(px, m.width, m.height, Bitmap.Config.ARGB_8888)
    out.parentFile?.mkdirs()
    FileOutputStream(out).use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    bmp.recycle()
    return out.absolutePath
  }

  /** text QR pentru conectare la Wi‑Fi (Android/iOS îl recunosc din camera foto) */
  fun wifiQrText(ssid: String, pass: String?): String {
    fun esc(s: String) = s.replace(Regex("([\\\\;,:\"])"), "\\\\$1")
    return if (pass.isNullOrEmpty()) "WIFI:T:nopass;S:${esc(ssid)};;" else "WIFI:T:WPA;S:${esc(ssid)};P:${esc(pass)};;"
  }
}
