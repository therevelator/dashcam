package expo.modules.dashcamstorage

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

/** Partea nativă a jurnalului de debug: ce a scris sistemul despre aplicație și de ce s-a închis. */
object DebugNative {
  fun logcat(maxLines: Int, level: String): String {
    val lvl = level.take(1).uppercase().ifEmpty { "D" }
    val p = ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", maxLines.toString(), "*:$lvl")
      .redirectErrorStream(true)
      .start()
    // citirea se termină când se închide procesul; dacă rămâne agățat, îl oprim noi
    val guard = Thread {
      try {
        if (!p.waitFor(10, TimeUnit.SECONDS)) p.destroy()
      } catch (_: InterruptedException) {}
    }
    guard.isDaemon = true
    guard.start()
    return try {
      p.inputStream.bufferedReader().use { it.readText() }
    } finally {
      p.destroy()
    }
  }

  fun exitReasons(ctx: Context): List<String> {
    if (Build.VERSION.SDK_INT < 30) return emptyList()
    return try {
      val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)
      am.getHistoricalProcessExitReasons(ctx.packageName, 0, 5).map { e ->
        val why = when (e.reason) {
          ApplicationExitInfo.REASON_ANR -> "ANR"
          ApplicationExitInfo.REASON_CRASH -> "CRASH"
          ApplicationExitInfo.REASON_CRASH_NATIVE -> "CRASH_NATIVE"
          ApplicationExitInfo.REASON_LOW_MEMORY -> "LOW_MEMORY"
          ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "EXCESSIVE_RESOURCE_USAGE"
          ApplicationExitInfo.REASON_USER_REQUESTED -> "USER_REQUESTED"
          ApplicationExitInfo.REASON_SIGNALED -> "SIGNALED"
          else -> "reason ${e.reason}"
        }
        "${fmt.format(Date(e.timestamp))} $why status=${e.status} importance=${e.importance} pss=${e.pss / 1024}MB ${e.description ?: ""}"
      }
    } catch (_: Exception) {
      emptyList()
    }
  }
}
