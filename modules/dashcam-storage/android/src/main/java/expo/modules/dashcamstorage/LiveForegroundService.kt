package expo.modules.dashcamstorage

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.util.concurrent.atomic.AtomicInteger

/**
 * Serviciu de prim-plan care ține procesul (deci serverul Live și tunelul SSH) viu când aplicația
 * nu mai e pe ecran — altfel Android oprește procesul și linkul „moare”. Harta, viteza și linkul
 * rămân active. (Imaginea camerei are nevoie de preview, deci de ecran aprins; aici ținem doar
 * rețeaua și poziția.)
 *
 * Notificarea e obligatorie pentru un serviciu de prim-plan și arată că IronGate Drive transmite.
 */
class LiveForegroundService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // repornit de sistem după ce procesul a murit: serverul Live nu mai există, deci notificarea ar minți
    if (intent == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    val n = buildNotification()
    // Android 10+ cere tipul la startForeground (altfel cade pe Android 14+ cu targetSdk nou)
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(NOTIF_ID, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(NOTIF_ID, n)
      }
    } catch (e: Exception) {
      // refuzat din fundal sau cu cele 6 ore folosite: Live merge mai departe cât aplicația e pe ecran
      android.util.Log.w("DashcamLive", "serviciul Live nu a pornit", e)
      started()
      stopSelf(startId)
      return START_NOT_STICKY
    }
    // abia după startForeground: până aici stop() nu are voie să-l oprească
    started()
    // oprit înainte să apuce să pornească: abia acum se poate închide (vezi stop()). Cu startId, ca o
    // pornire cerută chiar acum să nu fie oprită înainte de startForeground-ul ei.
    if (!wanted) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (wakeLock == null) {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DashCam:Live").apply {
        setReferenceCounted(false)
        acquire(6 * 3600_000L)
      }
    }
    return START_NOT_STICKY
  }

  private fun started() = pending.updateAndGet { maxOf(0, it - 1) }

  /** Android 15+: cel mult 6 ore pe zi în fundal; dacă nu ne oprim singuri, sistemul închide aplicația */
  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  override fun onDestroy() {
    try {
      wakeLock?.let { if (it.isHeld) it.release() }
    } catch (_: Exception) {}
    wakeLock = null
    super.onDestroy()
  }

  private fun buildNotification(): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val ch = NotificationChannel(CHANNEL, "${applicationInfo.loadLabel(packageManager)} Live", NotificationManager.IMPORTANCE_LOW)
      ch.setShowBadge(false)
      nm.createNotificationChannel(ch)
    }
    // apasă pe notificare -> deschide aplicația
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pi = if (launch != null)
      PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    else null
    val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
    b.setContentTitle(title)
      .setContentText(text)
      .setSmallIcon(applicationInfo.icon)
      .setOngoing(true)
    if (pi != null) b.setContentIntent(pi)
    return b.build()
  }

  companion object {
    private const val CHANNEL = "dashcam-live"
    private const val NOTIF_ID = 4201

    /** textele notificării, în limba aplicației (le trimite JS-ul înainte de pornire) */
    @Volatile var title = "IronGate Drive – Live"
    @Volatile var text = "Location and link stay active while the app is open in the background."

    @Volatile private var wanted = false
    /** porniri cerute care n-au ajuns încă la onStartCommand */
    private val pending = AtomicInteger(0)

    fun start(ctx: Context) {
      wanted = true
      val i = Intent(ctx, LiveForegroundService::class.java)
      pending.incrementAndGet()
      try {
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
      } catch (e: Exception) {
        pending.decrementAndGet()
        // Android 12+ nu lasă pornirea din fundal; serverul Live rămâne pornit și fără serviciu
        android.util.Log.w("DashcamLive", "serviciul Live nu poate porni acum", e)
      }
    }

    /**
     * După startForegroundService(), Android închide forțat aplicația dacă serviciul e oprit înainte de
     * startForeground(). Live repornește de câteva ori la prima deschidere, deci se întâmpla. Dacă încă
     * pornește, doar notăm: onStartCommand se închide singur.
     */
    fun stop(ctx: Context) {
      wanted = false
      if (pending.get() > 0) return
      try {
        ctx.stopService(Intent(ctx, LiveForegroundService::class.java))
      } catch (_: Exception) {}
    }
  }
}
