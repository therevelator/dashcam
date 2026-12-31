package expo.modules.dashcamstorage

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings

/**
 * Ecranul „Stare sistem”: ce setări Android pot opri înregistrarea în fundal și cum se deschide
 * direct pagina de sistem care le schimbă.
 */
object SystemStatus {
  fun read(ctx: Context): Map<String, Any?> {
    val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
    val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    val gps = try {
      lm?.isProviderEnabled(LocationManager.GPS_PROVIDER)
    } catch (_: Exception) {
      null
    }
    return mapOf(
      "sdk" to Build.VERSION.SDK_INT,
      "manufacturer" to Build.MANUFACTURER,
      // sub Android 6 nu există optimizarea bateriei: e ca și cum ar fi exclusă
      "ignoringBatteryOptimizations" to
        if (Build.VERSION.SDK_INT >= 23) pm?.isIgnoringBatteryOptimizations(ctx.packageName) else true,
      "powerSaveMode" to pm?.isPowerSaveMode,
      // „Restricționat” din Utilizare baterie (Android 9+): aplicația nu are voie deloc în fundal
      "backgroundRestricted" to if (Build.VERSION.SDK_INT >= 28) am?.isBackgroundRestricted else false,
      "canDrawOverlays" to if (Build.VERSION.SDK_INT >= 23) Settings.canDrawOverlays(ctx) else true,
      "gpsEnabled" to gps,
      // de când merge telefonul: spune dacă a repornit între timp
      "uptimeMs" to SystemClock.elapsedRealtime().toDouble(),
    )
  }

  /** Deschide pagina de sistem pentru `kind`; întoarce false dacă telefonul nu are niciuna potrivită. */
  fun open(ctx: Context, activity: Activity?, kind: String): Boolean {
    val pkg = Uri.parse("package:${ctx.packageName}")
    val candidates: List<Intent> = when (kind) {
      "battery" -> listOf(
        // lista telefonului, nu dialogul direct: acela cere o permisiune pe care Google Play o dă doar
        // aplicațiilor care nu pot merge altfel, iar noi avem serviciul de prim-plan
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg),
      )
      "overlay" -> listOf(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg),
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg),
      )
      "powerSave" -> listOf(
        Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS),
        Intent(Intent.ACTION_POWER_USAGE_SUMMARY),
      )
      "location" -> listOf(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
      "notifications" -> listOf(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg),
      )
      "storage" -> listOf(Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS))
      else -> listOf(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
    }
    for (intent in candidates) {
      if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        (activity ?: ctx).startActivity(intent)
        return true
      } catch (_: Exception) {
      }
    }
    return false
  }
}
