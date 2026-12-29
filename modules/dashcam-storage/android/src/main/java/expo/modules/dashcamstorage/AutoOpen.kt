package expo.modules.dashcamstorage

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Log

/**
 * Telefonul lăsat în mașină: când primește curent (sau repornește la încărcat), aplicația se deschide singură.
 * Filmarea tot la plecare pornește (Auto-record); de aici doar se deschide ecranul, fiindcă Android nu dă
 * camera unei aplicații din fundal. Deschiderea din fundal cere „Afișare peste alte aplicații”.
 *
 * Trei căi: repornirea telefonului; curentul conectat cât procesul încă trăiește; o lucrare de sistem cu
 * condiția „la încărcat” pentru când nu mai trăiește. Dacă omul o închide, rămâne închisă două ore.
 */
object AutoOpen {
  private const val TAG = "DashcamOpen"
  private const val PREFS = "dashcam_auto_open"
  private const val JOB = 4203
  /** după o rulare, următoarea abia peste atât: cât telefonul rămâne în priză nu se cheamă la nesfârșit */
  private const val AGAIN_MS = 10 * 60_000L
  private const val CLOSED_MS = 2 * 3600_000L

  /** ecranul aplicației există (chiar dacă e acoperit): lucrarea de sistem n-are ce deschide */
  @Volatile var hasScreen = false
  @Volatile var onTop = false
  private var plug: BroadcastReceiver? = null

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun on(ctx: Context) = prefs(ctx).getBoolean("on", false)

  fun set(ctx: Context, on: Boolean) {
    prefs(ctx).edit().putBoolean("on", on).apply()
    if (on) {
      schedule(ctx, 0)
      listen(ctx.applicationContext)
    } else {
      (ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).cancel(JOB)
      plug?.let { r -> try { ctx.applicationContext.unregisterReceiver(r) } catch (_: Exception) {} }
      plug = null
    }
  }

  /** aplicația ștearsă din lista de recente: omul nu o vrea deschisă acum */
  fun closedByUser(ctx: Context) = prefs(ctx).edit().putLong("closedAt", System.currentTimeMillis()).apply()
  fun shown(ctx: Context) {
    hasScreen = true
    onTop = true
    prefs(ctx).edit().remove("closedAt").putLong("shownAt", System.currentTimeMillis()).apply()
  }

  private fun listen(ctx: Context) {
    if (plug != null) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(c: Context, i: Intent) {
        if (!onTop) open(ctx, "power")
      }
    }
    val f = IntentFilter(Intent.ACTION_POWER_CONNECTED)
    if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(r, f, Context.RECEIVER_EXPORTED) else ctx.registerReceiver(r, f)
    plug = r
  }

  private fun schedule(ctx: Context, latency: Long) {
    val job = JobInfo.Builder(JOB, ComponentName(ctx, AutoOpenJob::class.java))
      .setRequiresCharging(true)
      .setPersisted(true)
      .setMinimumLatency(latency)
      .build()
    try {
      (ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).schedule(job)
    } catch (e: Exception) {
      Log.w(TAG, "lucrarea nu s-a putut programa", e)
    }
  }

  private fun plugged(ctx: Context): Boolean {
    val i = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    return (i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
  }

  /** închisă de om în ultimele două ore (și după ultima deschidere) */
  private fun closed(ctx: Context): Boolean {
    val p = prefs(ctx)
    var at = p.getLong("closedAt", 0)
    if (Build.VERSION.SDK_INT >= 30) {
      try {
        val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        am.getHistoricalProcessExitReasons(ctx.packageName, 0, 3)
          .firstOrNull { it.reason == ApplicationExitInfo.REASON_USER_REQUESTED && it.timestamp > p.getLong("shownAt", 0) }
          ?.let { at = maxOf(at, it.timestamp) }
      } catch (_: Exception) {}
    }
    return System.currentTimeMillis() - at in 0 until CLOSED_MS
  }

  fun open(ctx: Context, why: String, boot: Boolean = false) {
    if (!on(ctx) || !plugged(ctx) || KeepAliveService.running) return
    if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(ctx)) return
    // repornirea telefonului nu e o închidere din mâna omului
    if (!boot && closed(ctx)) return
    val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return
    try {
      // ecranul stins ar lăsa aplicația oprită sub el
      @Suppress("DEPRECATION")
      (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "DashCam:Open")
        .acquire(15_000)
      ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      Log.i(TAG, "deschisă: $why")
    } catch (e: Exception) {
      Log.w(TAG, "nu s-a putut deschide", e)
    }
  }

  fun jobRan(ctx: Context) {
    if (!on(ctx)) return
    if (!hasScreen) open(ctx, "job")
    schedule(ctx, AGAIN_MS)
  }
}

class AutoOpenJob : JobService() {
  override fun onStartJob(params: JobParameters?): Boolean {
    AutoOpen.jobRan(this)
    return false
  }

  override fun onStopJob(params: JobParameters?) = false
}

class AutoOpenBoot : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) AutoOpen.open(ctx, "boot", boot = true)
  }
}
