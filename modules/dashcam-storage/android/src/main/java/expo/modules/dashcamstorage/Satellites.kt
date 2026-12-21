package expo.modules.dashcamstorage

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.GnssStatus
import android.location.LocationManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

/**
 * Câți sateliți se văd și câți intră în poziție. Doar ascultă starea GNSS: poziția o cere deja
 * expo-location, deci nu pornește GPS-ul și nu consumă în plus. iOS nu dă numărul de sateliți.
 */
object Satellites {
  private val main = Handler(Looper.getMainLooper())
  private var callback: GnssStatus.Callback? = null
  @Volatile private var used = 0
  @Volatile private var inView = 0
  @Volatile private var at = 0L

  fun start(ctx: Context) {
    main.post {
      if (callback != null) return@post
      if (ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return@post
      val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return@post
      val cb = object : GnssStatus.Callback() {
        override fun onSatelliteStatusChanged(status: GnssStatus) {
          var n = 0
          for (i in 0 until status.satelliteCount) if (status.usedInFix(i)) n++
          used = n
          inView = status.satelliteCount
          at = SystemClock.elapsedRealtime()
        }

        override fun onStopped() {
          at = 0L
        }
      }
      try {
        @Suppress("DEPRECATION")
        if (lm.registerGnssStatusCallback(cb)) callback = cb
      } catch (_: Exception) {
      }
    }
  }

  fun stop(ctx: Context) {
    main.post {
      val cb = callback ?: return@post
      callback = null
      at = 0L
      try {
        (ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager)?.unregisterGnssStatusCallback(cb)
      } catch (_: Exception) {
      }
    }
  }

  /** null = fără date în ultimele 10 s */
  fun get(): Map<String, Int>? =
    if (at == 0L || SystemClock.elapsedRealtime() - at > 10_000) null else mapOf("used" to used, "inView" to inView)
}
