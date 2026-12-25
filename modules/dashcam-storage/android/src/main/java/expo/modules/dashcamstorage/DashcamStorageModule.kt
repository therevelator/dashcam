package expo.modules.dashcamstorage

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class TrimOptions : Record {
  @Field val startMs: Double = 0.0
  @Field val endMs: Double = 0.0
  @Field val maxShortSide: Int = 720
  @Field val bitrate: Int = 3_500_000
}

class StampOptions : Record {
  @Field val startMs: Double = 0.0
  @Field val times: List<Double> = emptyList()
  @Field val lats: List<Double> = emptyList()
  @Field val lons: List<Double> = emptyList()
  @Field val speeds: List<Double> = emptyList()
  @Field val mph: Boolean = false
  @Field val label: String = ""
  @Field val signTimes: List<Double> = emptyList()
  @Field val signLabels: List<String> = emptyList()
  @Field val frameLines: List<String> = emptyList()
  @Field val frameLimits: List<Int> = emptyList()
  @Field val frameOver: List<Boolean> = emptyList()
  @Field val frameSigns: List<Int> = emptyList()
  @Field val extraSigns: List<String> = emptyList()
}

/**
 * Modul nativ al aplicației:
 * - volumele pe care putem scrie fără permisiuni (intern + card SD), cu folderele lor;
 * - ștampila arsă în video (Media3 Transformer);
 * - dispozitivele audio Bluetooth conectate (mașina), pentru pornire automată;
 * - widget-ul și scurtăturile de pe ecranul principal.
 */
class ZipEntryRecord : Record {
  @Field val path: String = ""
  @Field val name: String = ""
}

class DashcamStorageModule : Module() {
  private var audioCallback: AudioDeviceCallback? = null
  /** exporturile în curs (blur / zip), după id, ca să le putem anula */
  private val jobs = java.util.concurrent.ConcurrentHashMap<String, () -> Unit>()

  private fun progress(jobId: String, value: Double) {
    sendEvent("onExportProgress", mapOf("jobId" to jobId, "progress" to value.coerceIn(0.0, 1.0)))
  }
  private val main = Handler(Looper.getMainLooper())

  private val context: Context?
    get() = appContext.reactContext

  private fun bluetoothDevices(): List<String> {
    val am = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return emptyList()
    val bt = mutableSetOf(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO)
    if (Build.VERSION.SDK_INT >= 31) {
      bt.add(AudioDeviceInfo.TYPE_BLE_HEADSET)
      bt.add(AudioDeviceInfo.TYPE_BLE_SPEAKER)
    }
    return am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      .filter { it.type in bt }
      .map { it.productName?.toString()?.trim().orEmpty().ifEmpty { "Bluetooth" } }
      .distinct()
  }

  @androidx.annotation.RequiresApi(30)
  private fun concurrentLimit(ctx: Context, cameraId: String): Map<String, Int>? {
    val cm = ctx.getSystemService(android.hardware.camera2.CameraManager::class.java) ?: return null
    val combos = try {
      cm.getCameraCharacteristics(cameraId)
        .get(android.hardware.camera2.CameraCharacteristics.SCALER_MANDATORY_CONCURRENT_STREAM_COMBINATIONS)
    } catch (_: Exception) {
      null
    } ?: return null
    var best: android.util.Size? = null
    for (combo in combos) {
      val streams = combo.streamsInformation
      if (streams.size < 2) continue
      for (st in streams) {
        val s = st.availableSizes.maxByOrNull { it.width.toLong() * it.height } ?: continue
        val b = best
        if (b == null || s.width.toLong() * s.height > b.width.toLong() * b.height) best = s
      }
    }
    val b = best ?: return null
    return mapOf("width" to minOf(b.width, b.height), "height" to maxOf(b.width, b.height))
  }

  private fun installShortcuts(ctx: Context) {
    if (Build.VERSION.SDK_INT < 25) return
    val sm = ctx.getSystemService(ShortcutManager::class.java) ?: return
    fun shortcut(id: String, label: String, action: String, icon: Int): ShortcutInfo =
      ShortcutInfo.Builder(ctx, id)
        .setShortLabel(label)
        .setIcon(Icon.createWithResource(ctx, icon))
        .setIntent(
          Intent(Intent.ACTION_VIEW, Uri.parse("dashcam://action/$action")).setPackage(ctx.packageName)
        )
        .build()
    try {
      sm.dynamicShortcuts = listOf(
        shortcut("toggle", ctx.getString(R.string.dashcam_shortcut_toggle), "toggle", android.R.drawable.ic_media_play),
        shortcut("save", ctx.getString(R.string.dashcam_shortcut_save), "save", android.R.drawable.ic_menu_save),
        shortcut("parking", ctx.getString(R.string.dashcam_shortcut_parking), "parking", android.R.drawable.ic_lock_idle_lock)
      )
    } catch (_: Exception) {
    }
  }

  override fun definition() = ModuleDefinition {
    Name("DashcamStorage")

    Events("onAudioDevicesChanged", "onExportProgress", "onQuickAction")

    OnCreate {
      context?.let { installShortcuts(it) }
      KeepAliveService.onQuit = { sendEvent("onQuickAction", mapOf("action" to "quit")) }
    }

    // ---- mersul în fundal (KeepAliveService) ----
    Function("keepAliveStart") { title: String, text: String, stopLabel: String? ->
      (appContext.reactContext as? com.facebook.react.bridge.ReactContext)?.let { KeepAliveService.start(it, title, text, stopLabel) }
    }
    Function("keepAliveStop") { context?.let { KeepAliveService.stop(it) } }
    Function("keepAliveRunning") { KeepAliveService.running }

    /** Google Drive: token de acces prin „Conectează cu Google” (vezi GoogleAuth.kt) */
    AsyncFunction("googleAuthorize") { interactive: Boolean, promise: Promise ->
      val ctx = appContext.reactContext ?: return@AsyncFunction promise.reject("ERR_GOOGLE_AUTH", L.tr("Fără context", "No context"), null)
      GoogleAuth.authorize(appContext.currentActivity, ctx, interactive, promise)
    }

    OnActivityResult { activity, payload ->
      GoogleAuth.onActivityResult(activity, payload.requestCode, payload.resultCode, payload.data)
    }

    Function("getVolumes") {
      val context = appContext.reactContext ?: return@Function emptyList<Map<String, Any>>()
      listVolumes(context)
    }

    AsyncFunction("stampVideo") { input: String, output: String, opts: StampOptions, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", L.tr("Aplicația nu este pornită", "The app is not running"), null)
        return@AsyncFunction
      }
      val data = StampData(
        opts.startMs,
        opts.times.toDoubleArray(),
        opts.lats.toDoubleArray(),
        opts.lons.toDoubleArray(),
        opts.speeds.toDoubleArray(),
        opts.mph,
        opts.label,
        opts.signTimes.toDoubleArray(),
        opts.signLabels,
        opts.frameLines,
        opts.frameLimits.toIntArray(),
        opts.frameOver.toBooleanArray(),
        opts.frameSigns.toIntArray(),
        opts.extraSigns
      )
      main.post {
        try {
          VideoStamper(ctx, input, output, data) { error ->
            if (error == null) promise.resolve(output)
            else promise.reject("ERR_STAMP", exportError(error), error)
          }.start()
        } catch (e: Throwable) {
          promise.reject("ERR_STAMP", exportError(e), e)
        }
      }
    }

    AsyncFunction("trimVideo") { input: String, output: String, opts: TrimOptions, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", L.tr("Aplicația nu este pornită", "The app is not running"), null)
        return@AsyncFunction
      }
      main.post {
        try {
          File(output).delete()
          VideoTrimmer(ctx, input, output, opts.startMs.toLong(), opts.endMs.toLong(), opts.maxShortSide, opts.bitrate) { error ->
            if (error == null) promise.resolve(output)
            else promise.reject("ERR_TRIM", exportError(error), error)
          }.start()
        } catch (e: Throwable) {
          promise.reject("ERR_TRIM", exportError(e), e)
        }
      }
    }

    /**
     * Cea mai mare rezoluție pe care telefonul o GARANTEAZĂ pentru o cameră când merge în paralel
     * cu alta (SCALER_MANDATORY_CONCURRENT_STREAM_COMBINATIONS, combinațiile cu cel puțin 2 fluxuri:
     * preview + video). Peste ea poate merge sau nu; o folosim ca treaptă sigură la coborâre.
     */
    Function("concurrentStreamLimit") { cameraId: String ->
      val ctx = context
      if (Build.VERSION.SDK_INT < 30 || ctx == null) null else concurrentLimit(ctx, cameraId)
    }

    /** Blur pe numere în clipuri: pe orice versiune suportată (pe telefoanele vechi doar mai încet). */
    Function("blurVideoSupported") {
      true
    }

    /** Overlay pe poză: rândurile de text jos în stânga (+ limita de viteză ca semn). */
    AsyncFunction("stampPhoto") { input: String, output: String, lines: List<String>, limit: Int, promise: Promise ->
      Thread({
        try {
          promise.resolve(PhotoStamp.run(input, output, lines, limit))
        } catch (e: Throwable) {
          promise.reject("ERR_STAMP_PHOTO", e.message ?: L.tr("Overlay-ul pe poză a eșuat", "The photo overlay failed"), e)
        }
      }, "photo-stamp").start()
    }

    AsyncFunction("blurPlatesImage") { input: String, output: String, modelPath: String?, promise: Promise ->
      Thread({
        try {
          promise.resolve(PhotoBlur.run(input, output, modelPath))
        } catch (e: Throwable) {
          promise.reject("ERR_BLUR", e.message ?: L.tr("Blur-ul a eșuat", "Blurring failed"), e)
        }
      }, "plate-blur-photo").start()
    }

    AsyncFunction("blurPlatesVideo") { input: String, output: String, jobId: String, modelPath: String?, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", L.tr("Aplicația nu este pornită", "The app is not running"), null)
        return@AsyncFunction
      }
      val job = VideoPlateBlur(ctx, input, output, modelPath, { p -> progress(jobId, p) }, { count, error ->
        jobs.remove(jobId)
        if (error == null) promise.resolve(count)
        else if (error is InterruptedException) promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"), error)
        else promise.reject("ERR_BLUR", exportError(error), error)
      })
      jobs[jobId] = { job.cancel() }
      job.start()
    }

    /** ca blurPlatesVideo, cu modul („fast” = detector la fiecare al 3-lea cadru, pentru Telegram) și bitrate-ul copiei */
    AsyncFunction("blurPlatesVideoMode") { input: String, output: String, jobId: String, modelPath: String?, fast: Boolean, bitrate: Int, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", L.tr("Aplicația nu este pornită", "The app is not running"), null)
        return@AsyncFunction
      }
      val job = VideoPlateBlur(ctx, input, output, modelPath, { p -> progress(jobId, p) }, { count, error ->
        jobs.remove(jobId)
        if (error == null) promise.resolve(count)
        else if (error is InterruptedException) promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"), error)
        else promise.reject("ERR_BLUR", exportError(error), error)
      }, fast, bitrate)
      jobs[jobId] = { job.cancel() }
      job.start()
    }

    Function("lastBlurStats") { VideoPlateBlur.lastStats }

    /** Blur pe cadrele Live: pornit/oprit + modelul; întoarce on / off / unsupported / nomodel. */
    Function("liveBlurConfig") { enabled: Boolean, modelPath: String? -> LivePlateBlur.configure(enabled, modelPath) }

    /** Foaia de partajare pentru un fișier local (clipuri de sute de MB, inclusiv de pe cardul SD). */
    AsyncFunction("shareFile") { path: String, mimeType: String?, title: String?, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", L.tr("Aplicația nu este pornită", "The app is not running"), null)
        return@AsyncFunction
      }
      main.post {
        try {
          ShareFile.share(ctx, appContext.currentActivity, path, mimeType, title)
          promise.resolve(true)
        } catch (e: Throwable) {
          android.util.Log.e("DashcamShare", "partajarea a eșuat pentru $path", e)
          promise.reject("ERR_SHARE", e.message ?: e.javaClass.simpleName, e)
        }
      }
    }

    AsyncFunction("scanPlates") { input: String, jobId: String, promise: Promise ->
      val cancelled = java.util.concurrent.atomic.AtomicBoolean(false)
      jobs[jobId] = { cancelled.set(true) }
      Thread({
        try {
          var last = -1.0
          val found = PlateScanner.scan(input, { cancelled.get() }) { p ->
            if (p - last >= 0.02 || p >= 1.0) {
              last = p
              progress(jobId, p)
            }
          }
          promise.resolve(found)
        } catch (e: InterruptedException) {
          promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"), e)
        } catch (e: Throwable) {
          promise.reject("ERR_SCAN", e.message ?: L.tr("Căutarea numerelor a eșuat", "Plate search failed"), e)
        } finally {
          jobs.remove(jobId)
        }
      }, "plate-scan").start()
    }

    /** Copie fără sunet, imaginea neatinsă (vezi VideoMute). */
    AsyncFunction("muteVideo") { input: String, output: String, promise: Promise ->
      Thread({
        try {
          promise.resolve(VideoMute.run(input, output))
        } catch (e: Throwable) {
          promise.reject("ERR_MUTE", e.message ?: L.tr("Sunetul nu a putut fi scos", "The sound could not be removed"), e)
        }
      }, "video-mute").start()
    }

    /** Cheia de semnare a telefonului și semnătura ei (vezi EvidenceKey); pe alt fir, cipul e lent. */
    AsyncFunction("evidenceKey") { promise: Promise ->
      Thread({
        try {
          promise.resolve(EvidenceKey.info(context!!))
        } catch (e: Throwable) {
          promise.reject("ERR_SIGN", e.message ?: "keystore", e)
        }
      }, "evidence-key").start()
    }
    AsyncFunction("evidenceSign") { text: String, promise: Promise ->
      Thread({
        try {
          promise.resolve(EvidenceKey.sign(context!!, text))
        } catch (e: Throwable) {
          promise.reject("ERR_SIGN", e.message ?: "keystore", e)
        }
      }, "evidence-sign").start()
    }

    AsyncFunction("zipFiles") { entries: List<ZipEntryRecord>, output: String, jobId: String, promise: Promise ->
      val cancelled = java.util.concurrent.atomic.AtomicBoolean(false)
      jobs[jobId] = { cancelled.set(true) }
      Thread({
        try {
          var last = -1.0
          ZipWriter.write(entries.map { ZipWriter.Entry(it.path, it.name) }, output, { cancelled.get() }) { p ->
            if (p - last >= 0.01 || p >= 1.0) {
              last = p
              progress(jobId, p)
            }
          }
          promise.resolve(output)
        } catch (e: InterruptedException) {
          promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"), e)
        } catch (e: Throwable) {
          promise.reject("ERR_ZIP", e.message ?: L.tr("Arhiva a eșuat", "Creating the archive failed"), e)
        } finally {
          jobs.remove(jobId)
        }
      }, "evidence-zip").start()
    }

    Function("cancelExport") { jobId: String ->
      jobs.remove(jobId)?.invoke()
      Unit
    }

    /**
     * Temperatura bateriei (°C, din intentul sticky ACTION_BATTERY_CHANGED, merge de la Android 7)
     * și starea termică a sistemului (PowerManager, Android 10+: 0 = normal … 6 = oprire).
     */
    /** Codecul / HDR-ul real al clipului: decide dacă la partajare trebuie convertit la H.264 SDR. */
    Function("probeVideo") { input: String ->
      try {
        val p = probeVideo(input)
        mapOf(
          "mime" to p.mime,
          "audioMime" to p.audioMime,
          "hdr" to p.hdr,
          "width" to p.width,
          "height" to p.height,
          "bitrate" to p.bitrate,
          "shareable" to p.shareable
        )
      } catch (e: Exception) {
        null
      }
    }

    /** Jurnalul sistemului pentru aplicația noastră (Android nu lasă citit altceva), inclusiv de la pornirea dinainte. */
    AsyncFunction("debugNativeLog") { maxLines: Int, level: String -> DebugNative.logcat(maxLines, level) }
    /** De ce s-a închis aplicația ultimele dăți (Android 11+). */
    Function("exitReasons") { context?.let { DebugNative.exitReasons(it) } ?: emptyList<String>() }

    /** Cadrele reale ale clipului (Developer mode): fps, goluri, cadre pierdute. */
    AsyncFunction("frameStats") { input: String ->
      frameStats(input)
    }

    /** Miniatura JPEG ≤320 px pentru sendVideo pe Telegram. */
    Function("videoThumbnail") { input: String, output: String, atMs: Double ->
      videoThumbnail(input, output, atMs.toLong())
    }

    // 5 bipuri tari, lipite, pe fluxul de alarmă (problemă gravă la motor)
    Function("playAlarm") { count: Int, toneMs: Int, gapMs: Int, maxVolume: Boolean ->
      val ctx = context ?: return@Function false
      AlarmBeeps.play(ctx, count, toneMs, gapMs, maxVolume)
    }

    Function("getThermal") {
      val ctx = context ?: return@Function mapOf<String, Any?>("batteryTempC" to null, "status" to null)
      val intent = ctx.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val raw = intent?.getIntExtra(android.os.BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
      val temp = if (raw == Int.MIN_VALUE || raw <= 0) null else raw / 10.0
      val pm = ctx.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager
      val status = if (Build.VERSION.SDK_INT >= 29) pm?.currentThermalStatus else null
      // prognoza pe 10 s: 1,0 = sistemul ajunge la „sever”; NaN dacă e cerută prea des / nu e suportată
      val headroom = if (Build.VERSION.SDK_INT >= 30) {
        try { pm?.getThermalHeadroom(10)?.toDouble()?.takeIf { !it.isNaN() } } catch (_: Exception) { null }
      } else null
      mapOf("batteryTempC" to temp, "status" to status, "headroom" to headroom)
    }

    // telefonul e în priză, chiar dacă nu încarcă acum: încinse, Samsung-urile opresc încărcarea
    // („not charging”) fără să fie scos cablul, iar pornirea / oprirea automată credea că a picat curentul
    // de ce lipsește Spate + Față: ce declară producătorul (Android 11+ are API-ul, dar e opțional)
    Function("concurrentCameraInfo") {
      val ctx = context ?: return@Function null
      val feature = if (Build.VERSION.SDK_INT >= 30) {
        ctx.packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_CAMERA_CONCURRENT)
      } else false
      val sets = if (Build.VERSION.SDK_INT >= 30) {
        try {
          val cm = ctx.getSystemService(Context.CAMERA_SERVICE) as android.hardware.camera2.CameraManager
          cm.concurrentCameraIds.map { it.sorted().joinToString("+") }
        } catch (_: Exception) { emptyList() }
      } else emptyList()
      mapOf("api" to Build.VERSION.SDK_INT, "feature" to feature, "sets" to sets)
    }

    // ---- Live: server HTTP local (video MJPEG + poziție / viteză) ----
    Function("setLanguage") { lang: String -> L.en = lang != "ro" }

    Function("liveLocale") { lang: String, title: String, text: String ->
      LivePage.lang = lang
      LiveForegroundService.title = title
      LiveForegroundService.text = text
    }
    Function("liveStart") { port: Int, key: String ->
      val p = LiveServer.start(port, key)
      context?.let { LiveForegroundService.start(it) }
      p
    }
    Function("liveStop") {
      LiveServer.stop()
      context?.let { LiveForegroundService.stop(it) }
    }
    Function("liveNewKey") {
      val b = ByteArray(18)
      java.security.SecureRandom().nextBytes(b)
      android.util.Base64.encodeToString(b, android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)
    }
    Function("liveFrame") { jpeg: expo.modules.kotlin.typedarray.Uint8Array ->
      val bytes = ByteArray(jpeg.byteLength)
      jpeg.read(bytes, 0, bytes.size)
      LivePlateBlur.jpeg(bytes)?.let { LiveServer.pushFrame(it) }
    }
    Function("liveState") { json: String -> LiveServer.setState(json) }
    Function("tunnelStart") { port: Int, name: String? -> LiveTunnel.start(port, name) }
    Function("tunnelStop") { LiveTunnel.stop() }
    Function("tunnelInfo") { mapOf("url" to LiveTunnel.url, "error" to LiveTunnel.error) }
    Function("liveInfo") {
      mapOf(
        "running" to LiveServer.running,
        "port" to LiveServer.port,
        "viewers" to LiveServer.viewers(),
        "idleMs" to LiveServer.idleMs().coerceAtMost(Int.MAX_VALUE.toLong()).toDouble(),
        "addresses" to LiveServer.addresses(),
        "wantedCam" to LiveServer.wantedCam(),
        "flash" to LiveServer.flashMode(),
        "quality" to LiveServer.quality(),
        "fps" to LiveServer.fps(),
        "zoom" to LiveServer.zoom(),
        "framesSent" to LiveServer.framesSent(),
        "scale" to LiveServer.scale(),
        "autoFps" to LiveServer.autoFps(),
        "blur" to LivePlateBlur.status(),
      )
    }

    // cât de fluid se desenează ecranul, cât rulează semnele; vezi UiFrames
    Function("uiFramesWatch") { on: Boolean -> UiFrames.set(on) }
    Function("uiFrames") { UiFrames.read() }

    // imaginea mică a preview-ului (luminanță), pentru protecția cerului; vezi PreviewSampler
    AsyncFunction("previewLuma") { maxW: Int, promise: Promise ->
      Handler(Looper.getMainLooper()).post {
        try {
          promise.resolve(PreviewSampler.sampleLuma(appContext.currentActivity, maxW.coerceIn(16, 640)))
        } catch (e: Throwable) {
          promise.reject("ERR_PREVIEW_SAMPLE", e.message ?: e.toString(), e)
        }
      }
    }

    // pixelii preview-ului (RGBA) pentru recunoașterea semnelor; vezi PreviewSampler.pixels
    AsyncFunction("previewPixels") { maxSide: Int, promise: Promise ->
      Handler(Looper.getMainLooper()).post {
        try {
          PreviewSampler.pixels(appContext.currentActivity, maxSide.coerceIn(160, 1920)) { promise.resolve(it) }
        } catch (e: Throwable) {
          promise.reject("ERR_PREVIEW_SAMPLE", e.message ?: e.toString(), e)
        }
      }
    }

    // captura ecranului cu tot overlay-ul (dublu tap pe imagine); vezi ScreenCapture
    AsyncFunction("captureScreen") { output: String, quality: Int, _cameraImage: String?, promise: Promise ->
      Handler(Looper.getMainLooper()).post {
        try {
          ScreenCapture.capture(appContext.currentActivity, output, quality) { r ->
            r.fold({ promise.resolve(it) }, { promise.reject("ERR_SCREENSHOT", it.message ?: it.toString(), it) })
          }
        } catch (e: Throwable) {
          promise.reject("ERR_SCREENSHOT", e.message ?: e.toString(), e)
        }
      }
    }

    // Live: cadrele preview-ului, în ritmul cerut, fără să treacă prin JS; vezi LivePreviewFrames
    Function("livePreviewRun") { maxW: Int, quality: Int, front: Boolean, fps: Double ->
      LivePreviewFrames.run({ appContext.currentActivity }, maxW.coerceIn(160, 1920), quality, front, fps)
    }
    Function("livePreviewStop") { LivePreviewFrames.stop() }

    // Live: cadrul de la GoPro, din imaginea ei live de pe ecran; false = nu are imagine acum
    AsyncFunction("livePushGopro") { maxW: Int, quality: Int, promise: Promise ->
      Handler(Looper.getMainLooper()).post {
        try {
          LivePreviewFrames.send(GoproPreviewView.snapshot(maxW.coerceIn(160, 1920)), quality) { promise.resolve(it) }
        } catch (e: Throwable) {
          promise.reject("ERR_LIVE_PREVIEW", e.message ?: e.toString(), e)
        }
      }
    }
    Function("liveCam") { cam: String -> LiveServer.setCam(cam) }

    Function("systemStatus") {
      val ctx = context ?: return@Function null
      SystemStatus.read(ctx)
    }

    Function("openSystemSetting") { kind: String ->
      val ctx = context ?: return@Function false
      SystemStatus.open(ctx, appContext.currentActivity, kind)
    }

    Function("isPlugged") {
      val ctx = context ?: return@Function null
      val intent = ctx.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val plugged = intent?.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, -1) ?: -1
      if (plugged < 0) null else plugged != 0
    }

    Function("getBluetoothAudioDevices") {
      bluetoothDevices()
    }

    OnStartObserving {
      val am = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return@OnStartObserving
      if (audioCallback != null) return@OnStartObserving
      val cb = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
          sendEvent("onAudioDevicesChanged", mapOf("devices" to bluetoothDevices()))
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
          sendEvent("onAudioDevicesChanged", mapOf("devices" to bluetoothDevices()))
        }
      }
      am.registerAudioDeviceCallback(cb, main)
      audioCallback = cb
    }

    OnStopObserving {
      val am = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      audioCallback?.let { am?.unregisterAudioDeviceCallback(it) }
      audioCallback = null
    }

    Function("setWidgetRecording") { recording: Boolean ->
      context?.let { DashcamWidgetProvider.refresh(it, recording) }
    }

    /** Pe Android acțiunile vin ca link-uri `dashcam://action/...`; pe iOS din scurtături. */
    Function("takePendingAction") {
      null as String?
    }

    Function("setSecureValue") { key: String, value: String ->
      val ctx = context ?: return@Function false
      try {
        val secretKey = getOrCreateKeystoreKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey)
        val iv = cipher.iv
        val enc = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        val packed = Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP)
        ctx.getSharedPreferences("dashcam_secure_store", Context.MODE_PRIVATE)
          .edit()
          .putString(key, packed)
          .apply()
        true
      } catch (_: Exception) {
        false
      }
    }

    Function("getSecureValue") { key: String ->
      val ctx = context ?: return@Function null
      try {
        val packed = ctx.getSharedPreferences("dashcam_secure_store", Context.MODE_PRIVATE)
          .getString(key, null) ?: return@Function null
        val parts = packed.split(":", limit = 2)
        if (parts.size != 2) return@Function null
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val enc = Base64.decode(parts[1], Base64.NO_WRAP)
        val secretKey = getOrCreateKeystoreKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
        String(cipher.doFinal(enc), Charsets.UTF_8)
      } catch (_: Exception) {
        null
      }
    }

    // numărul de sateliți pentru ecranul camerei (doar Android); vezi Satellites
    Function("satellitesWatch") { on: Boolean ->
      val ctx = context ?: return@Function false
      if (on) Satellites.start(ctx) else Satellites.stop(ctx)
      true
    }
    Function("satellites") { Satellites.get() }

    Function("deleteSecureValue") { key: String ->
      val ctx = context ?: return@Function false
      try {
        ctx.getSharedPreferences("dashcam_secure_store", Context.MODE_PRIVATE)
          .edit()
          .remove(key)
          .apply()
        true
      } catch (_: Exception) {
        false
      }
    }
  }

  private fun getOrCreateKeystoreKey(): SecretKey {
    val alias = "dashcam_secure_prefs_v1"
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = ks.getKey(alias, null) as? SecretKey
    if (existing != null) return existing
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    gen.init(
      KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return gen.generateKey()
  }

  /**
   * Volumele pe care aplicația își poate ține clipurile: memoria internă (primară) + card SD / stick USB.
   * Înainte se lua doar getExternalFilesDirs + Environment.isExternalStorageRemovable, iar orice excepție
   * (sau null pentru card) scotea volumul din listă fără urmă: „Nu a fost detectat niciun card SD”.
   * Acum: cardurile din StorageManager se adaugă și când getExternalFilesDirs nu le dă, orice volum
   * non-primar e tratat drept card, scrierea se testează cu un fișier real, iar eroarea ajunge în UI.
   */
  private fun listVolumes(context: Context): List<Map<String, Any>> {
    val sm = context.getSystemService(Context.STORAGE_SERVICE) as? StorageManager
    val dirs = try { context.getExternalFilesDirs(null).toList() } catch (e: Exception) { emptyList<File?>() }
    data class Cand(val base: File, val primary: Boolean, val vol: StorageVolume?)
    val cands = mutableListOf<Cand>()
    dirs.forEachIndexed { i, d ->
      if (d == null) return@forEachIndexed
      val vol = if (Build.VERSION.SDK_INT >= 24) try { sm?.getStorageVolume(d) } catch (e: Exception) { null } else null
      cands.add(Cand(d, i == 0 && (vol?.isPrimary ?: true), vol))
    }
    // carduri montate pe care getExternalFilesDirs nu le-a dat (null / folder necreat încă)
    val unmounted = mutableListOf<Map<String, Any>>()
    if (Build.VERSION.SDK_INT >= 24 && sm != null) {
      try {
        for (v in sm.storageVolumes) {
          if (v.isPrimary) continue
          val root = volumeRoot(v)
          val desc = try { v.getDescription(context) } catch (e: Exception) { "" } ?: ""
          if (v.state != Environment.MEDIA_MOUNTED) {
            unmounted.add(mapOf(
              "path" to "", "savedPath" to "", "removable" to true, "primary" to false,
              "freeBytes" to 0.0, "totalBytes" to 0.0, "writable" to false, "label" to desc,
              "error" to L.tr("Cardul nu e montat (stare: ${v.state})", "The card is not mounted (state: ${v.state})")
            ))
            continue
          }
          if (root == null) continue
          if (cands.any { it.base.absolutePath.startsWith(root.absolutePath) }) continue
          cands.add(Cand(File(root, "Android/data/${context.packageName}/files"), false, v))
        }
      } catch (e: Exception) {
        // lista de volume e doar o plasă în plus
      }
    }
    val out = cands.map { c -> describeVolume(context, c.base, c.primary, c.vol) }
    return out + unmounted.filter { u -> out.none { !(it["primary"] as Boolean) } }
  }

  private fun volumeRoot(v: StorageVolume): File? =
    if (Build.VERSION.SDK_INT >= 30) v.directory
    else try { (StorageVolume::class.java.getMethod("getPath").invoke(v) as? String)?.let { File(it) } } catch (e: Exception) { null }

  private fun describeVolume(context: Context, base: File, primary: Boolean, vol: StorageVolume?): Map<String, Any> {
    val loop = File(base, "loop")
    val saved = File(base, "saved")
    val impact = File(base, "impact")
    var error = ""
    var writable = false
    try {
      for (d in listOf(loop, saved, impact)) if (!d.exists() && !d.mkdirs()) error = L.tr("Nu se poate crea folderul ${d.path}", "Can't create the folder ${d.path}")
      if (error.isEmpty()) {
        // canWrite() minte pe unele carduri (FUSE / sdcardfs): scriem de-adevăratelea
        val probe = File(loop, ".probe")
        probe.writeBytes(byteArrayOf(1))
        writable = probe.length() == 1L
        probe.delete()
        if (!writable) error = L.tr("Scrierea pe volum nu a mers", "Writing to the volume failed")
      }
    } catch (e: Exception) {
      error = e.message ?: e.javaClass.simpleName
    }
    var free = 0.0
    var total = 0.0
    try {
      val statDir = if (base.exists()) base else (vol?.let { volumeRoot(it) } ?: base)
      val stat = StatFs(statDir.path)
      free = stat.availableBytes.toDouble()
      total = stat.totalBytes.toDouble()
    } catch (e: Exception) {
      if (error.isEmpty()) error = e.message ?: "StatFs"
    }
    val envRemovable = try { Environment.isExternalStorageRemovable(base) } catch (e: Exception) { false }
    val removable = !primary || envRemovable || (vol?.isRemovable ?: false)
    val label = try { vol?.getDescription(context) } catch (e: Exception) { null } ?: ""
    return mapOf(
      "path" to loop.absolutePath,
      "savedPath" to saved.absolutePath,
      "impactPath" to impact.absolutePath,
      "removable" to removable,
      "primary" to primary,
      "freeBytes" to free,
      "totalBytes" to total,
      "writable" to writable,
      "label" to label,
      "error" to error
    )
  }

}
