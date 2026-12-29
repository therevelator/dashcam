package expo.modules.dashcamstorage

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.common.UIManagerType
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicInteger

/**
 * Cât filmăm, în Parcare, pe un traseu Offroad sau cât așteptăm plecarea după o oprire, aplicația merge și cu altă aplicație în față sau cu
 * ecranul stins. Pornește doar cu aplicația pe ecran: Android nu dă camera unui serviciu pornit din fundal.
 *
 * Android oprește patru lucruri când aplicația iese de pe ecran; le ținem pe toate:
 *  - camera, microfonul și GPS-ul: tipurile serviciului de prim-plan;
 *  - ceasurile din JavaScript (segmentele, călătoria): React Native le lasă doar cât are o sarcină „headless”;
 *  - GPS-ul și senzorii din Expo: citesc proprietatea KEEP din patch-urile expo-location / expo-sensors;
 *  - desenarea: React Native ar aduna toate schimbările de pe ecran până la revenire (ore în șir = memorie).
 */
class KeepAliveService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_QUIT) {
      onQuit?.invoke("quit")
      return START_NOT_STICKY
    }
    try {
      channel(this)
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, notification(this), types()) else startForeground(NOTIF_ID, notification(this))
    } catch (e: Exception) {
      Log.w(TAG, "serviciul de înregistrare nu a pornit", e)
      pending.updateAndGet { maxOf(0, it - 1) }
      stopSelf(startId)
      return START_NOT_STICKY
    }
    pending.updateAndGet { maxOf(0, it - 1) }
    // oprit înainte să apuce să pornească (vezi LiveForegroundService.stop)
    if (!wanted) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (wakeLock == null) {
      // fără limită de timp: ținut exact cât serviciul, care are notificare și buton de oprire
      wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DashCam:Rec")
        .apply {
          setReferenceCounted(false)
          @Suppress("WakelockTimeout")
          acquire()
        }
    }
    holdJs()
    running = true
    Log.i(TAG, "pornit")
    return START_NOT_STICKY
  }

  /** doar tipurile pentru care avem permisiunea: pentru celelalte Android 14+ aruncă excepție */
  private fun types(): Int {
    fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    var t = 0
    if (has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
    if (Build.VERSION.SDK_INT >= 30) {
      if (has(Manifest.permission.CAMERA)) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
      if (has(Manifest.permission.RECORD_AUDIO)) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    }
    return t
  }

  /** aplicația ștearsă din lista de aplicații recente = închisă: clipul și călătoria se încheie, apoi ne oprim */
  override fun onTaskRemoved(rootIntent: Intent?) {
    AutoOpen.closedByUser(this)
    onQuit?.invoke("closed")
    main.postDelayed(closing, 20_000)
  }

  private val closing = Runnable { stopSelf() }

  override fun onDestroy() {
    running = false
    main.removeCallbacks(closing)
    releaseJs()
    try {
      wakeLock?.let { if (it.isHeld) it.release() }
    } catch (_: Exception) {}
    wakeLock = null
    Log.i(TAG, "oprit")
    super.onDestroy()
  }

  companion object {
    private const val TAG = "DashcamKeep"
    private const val CHANNEL = "dashcam-rec"
    private const val NOTIF_ID = 4202
    private const val ACTION_QUIT = "dashcam.keep.QUIT"
    /** citită și în patches/expo-location și patches/expo-sensors */
    private const val KEEP = "dashcam.keepAlive"
    /** înregistrată în index.ts */
    private const val JS_TASK = "DashcamKeepAlive"

    @Volatile var running = false
      private set
    @Volatile private var wanted = false
    private val pending = AtomicInteger(0)
    private val main = Handler(Looper.getMainLooper())

    private var title = "IronGate Drive"
    private var text = ""
    /** null = fără buton (traseul Offroad se încheie doar din aplicație) */
    private var stopLabel: String? = null

    /** "quit" = „Oprește” din notificare, "closed" = aplicația închisă din lista de recente */
    @Volatile var onQuit: ((String) -> Unit)? = null

    private var react = WeakReference<ReactContext>(null)
    private var taskId = 0

    fun start(ctx: ReactContext, title: String, text: String, stopLabel: String?) {
      this.title = title
      this.text = text
      this.stopLabel = stopLabel
      react = WeakReference(ctx)
      if (wanted && running) {
        // doar textul: o nouă startForeground din fundal ar cere iar dreptul la cameră
        (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIF_ID, notification(ctx))
        return
      }
      if (wanted && pending.get() > 0) return
      wanted = true
      pending.incrementAndGet()
      try {
        val i = Intent(ctx, KeepAliveService::class.java)
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
      } catch (e: Exception) {
        // Android 12+ nu lasă pornirea din fundal: totul merge ca înainte, doar pe ecran
        pending.decrementAndGet()
        wanted = false
        Log.w(TAG, "serviciul de înregistrare nu poate porni acum", e)
      }
    }

    fun stop(ctx: Context) {
      wanted = false
      if (pending.get() > 0) return
      try {
        ctx.stopService(Intent(ctx, KeepAliveService::class.java))
      } catch (_: Exception) {}
    }

    // ---- JavaScript-ul în fundal (toate pe firul principal) ----

    /** după ce React Native și-a oprit desenarea la ieșirea de pe ecran, o pornim la loc */
    private val lifecycle = object : LifecycleEventListener {
      override fun onHostResume() {}
      override fun onHostPause() {
        main.post { if (running) mounting(true) }
      }
      override fun onHostDestroy() {}
    }

    private fun mounting(on: Boolean) {
      val ctx = react.get() ?: return
      val ui = UIManagerHelper.getUIManager(ctx, UIManagerType.FABRIC) as? LifecycleEventListener ?: return
      if (on) ui.onHostResume() else ui.onHostPause()
    }

    private fun holdJs() {
      System.setProperty(KEEP, "1")
      val ctx = react.get() ?: return
      if (taskId != 0) return
      try {
        taskId = HeadlessJsTaskContext.getInstance(ctx).startTask(HeadlessJsTaskConfig(JS_TASK, Arguments.createMap(), 0, true))
        ctx.addLifecycleEventListener(lifecycle)
      } catch (e: Exception) {
        Log.w(TAG, "ceasurile din JavaScript nu pot fi ținute în fundal", e)
      }
    }

    private fun releaseJs() {
      System.clearProperty(KEEP)
      val ctx = react.get() ?: return
      if (taskId == 0) return
      ctx.removeLifecycleEventListener(lifecycle)
      HeadlessJsTaskContext.getInstance(ctx).finishTask(taskId)
      taskId = 0
      if (ctx.lifecycleState != LifecycleState.RESUMED) mounting(false)
    }

    // ---- notificarea ----

    private fun channel(ctx: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val ch = NotificationChannel(CHANNEL, L.tr("Înregistrare în fundal", "Background recording"), NotificationManager.IMPORTANCE_LOW)
      ch.setShowBadge(false)
      (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(ch)
    }

    private fun notification(ctx: Context): Notification {
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(ctx)
      b.setContentTitle(title)
        .setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text))
        .setSmallIcon(ctx.applicationInfo.icon)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
      // Android 12+ ar amâna-o 10 s; aici trebuie să se vadă imediat că filmăm
      if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
        b.setContentIntent(PendingIntent.getActivity(ctx, 0, it, flags))
      }
      stopLabel?.let {
        val quit = PendingIntent.getService(ctx, 1, Intent(ctx, KeepAliveService::class.java).setAction(ACTION_QUIT), flags)
        @Suppress("DEPRECATION")
        b.addAction(Notification.Action.Builder(0, it, quit).build())
      }
      return b.build()
    }
  }
}
