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

class ServerFolderRecord : Record {
  @Field val label: String = ""
  @Field val path: String = ""
}

class DashcamStorageModule : Module() {
  private var server: LocalServer? = null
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
        shortcut("toggle", "Pornește / oprește", "toggle", android.R.drawable.ic_media_play),
        shortcut("save", "Salvează clipul", "save", android.R.drawable.ic_menu_save),
        shortcut("parking", "Mod parcare", "parking", android.R.drawable.ic_lock_idle_lock)
      )
    } catch (_: Exception) {
    }
  }

  override fun definition() = ModuleDefinition {
    Name("DashcamStorage")

    Events("onAudioDevicesChanged", "onExportProgress", "onRemoteCommand", "onServerStopped")

    OnCreate {
      context?.let { installShortcuts(it) }
    }

    Function("getVolumes") {
      val context = appContext.reactContext ?: return@Function emptyList<Map<String, Any>>()
      context.getExternalFilesDirs(null).filterNotNull().mapIndexedNotNull { index, dir ->
        try {
          val loop = File(dir, "loop")
          if (!loop.exists()) loop.mkdirs()
          val saved = File(dir, "saved")
          if (!saved.exists()) saved.mkdirs()
          val impact = File(dir, "impact")
          if (!impact.exists()) impact.mkdirs()
          val stat = StatFs(dir.path)
          mapOf(
            "path" to loop.absolutePath,
            "savedPath" to saved.absolutePath,
            "impactPath" to impact.absolutePath,
            "removable" to Environment.isExternalStorageRemovable(dir),
            "primary" to (index == 0),
            "freeBytes" to stat.availableBytes.toDouble(),
            "totalBytes" to stat.totalBytes.toDouble(),
            "writable" to loop.canWrite()
          )
        } catch (e: Exception) {
          null
        }
      }
    }

    AsyncFunction("stampVideo") { input: String, output: String, opts: StampOptions, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", "Aplicația nu e pornită", null)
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
        promise.reject("ERR_NO_CONTEXT", "Aplicația nu e pornită", null)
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

    AsyncFunction("blurPlatesImage") { input: String, output: String, modelPath: String?, promise: Promise ->
      Thread({
        try {
          promise.resolve(PhotoBlur.run(input, output, modelPath))
        } catch (e: Throwable) {
          promise.reject("ERR_BLUR", e.message ?: "Blur-ul a eșuat", e)
        }
      }, "plate-blur-photo").start()
    }

    AsyncFunction("blurPlatesVideo") { input: String, output: String, jobId: String, modelPath: String?, promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.reject("ERR_NO_CONTEXT", "Aplicația nu e pornită", null)
        return@AsyncFunction
      }
      val job = VideoPlateBlur(ctx, input, output, modelPath, { p -> progress(jobId, p) }) { count, error ->
        jobs.remove(jobId)
        if (error == null) promise.resolve(count)
        else if (error is InterruptedException) promise.reject("ERR_CANCELLED", "Anulat", error)
        else promise.reject("ERR_BLUR", exportError(error), error)
      }
      jobs[jobId] = { job.cancel() }
      job.start()
    }

    Function("lastBlurStats") { VideoPlateBlur.lastStats }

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
          promise.reject("ERR_CANCELLED", "Anulat", e)
        } catch (e: Throwable) {
          promise.reject("ERR_SCAN", e.message ?: "Căutarea numerelor a eșuat", e)
        } finally {
          jobs.remove(jobId)
        }
      }, "plate-scan").start()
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
          promise.reject("ERR_CANCELLED", "Anulat", e)
        } catch (e: Throwable) {
          promise.reject("ERR_ZIP", e.message ?: "Arhiva a eșuat", e)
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

    /** Miniatura JPEG ≤320 px pentru sendVideo pe Telegram. */
    Function("videoThumbnail") { input: String, output: String, atMs: Double ->
      videoThumbnail(input, output, atMs.toLong())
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

    Function("isPlugged") {
      val ctx = context ?: return@Function null
      val intent = ctx.registerReceiver(null, android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val plugged = intent?.getIntExtra(android.os.BatteryManager.EXTRA_PLUGGED, -1) ?: -1
      if (plugged < 0) null else plugged != 0
    }

    // ---- transfer local (server HTTP + hotspot) ----

    Function("startLocalServer") { folders: List<ServerFolderRecord>, port: Int, idleMin: Int ->
      server?.stop("restart")
      val roots = folders.filter { it.path.isNotEmpty() }.map { it.label to File(it.path) }
      val s = LocalServer(
        roots,
        idleMin.coerceIn(1, 240) * 60_000L,
        onCommand = { cmd, arg -> sendEvent("onRemoteCommand", mapOf("cmd" to cmd, "arg" to arg, "source" to "lan")) },
        onStopped = { reason ->
          main.post { if (server?.isRunning != true) Hotspot.stop() }
          sendEvent("onServerStopped", mapOf("reason" to reason))
        },
      )
      s.start(port)
      server = s
      mapOf("port" to s.port, "token" to s.token, "addresses" to LocalServer.localAddresses())
    }

    Function("stopLocalServer") {
      server?.stop("manual")
      server = null
      Hotspot.stop()
    }

    Function("localServerInfo") {
      val s = server
      if (s == null || !s.isRunning) return@Function null
      mapOf(
        "port" to s.port,
        "token" to s.token,
        "addresses" to LocalServer.localAddresses(),
        "requests" to s.requestCount,
        "hotspot" to Hotspot.active,
      )
    }

    Function("setServerStatus") { json: String ->
      server?.status = json
    }

    AsyncFunction("startHotspot") { promise: Promise ->
      val ctx = context ?: return@AsyncFunction promise.reject("E_CTX", "fără context", null)
      main.post {
        Hotspot.start(ctx) { ssid, pass, error ->
          if (error != null || ssid == null) promise.reject("E_HOTSPOT", error ?: "Hotspot-ul nu a pornit", null)
          else promise.resolve(mapOf("ssid" to ssid, "password" to pass, "addresses" to LocalServer.localAddresses()))
        }
      }
    }

    Function("stopHotspot") { Hotspot.stop() }

    Function("makeQr") { text: String, output: String ->
      Hotspot.qrPng(text, File(output))
    }

    Function("wifiQrText") { ssid: String, pass: String? -> Hotspot.wifiQrText(ssid, pass) }

    // ---- lanterna fără sesiunea camerei (când app-ul nu ține camera deschisă) ----
    Function("setTorch") { on: Boolean ->
      val ctx = context ?: return@Function false
      try {
        val cm = ctx.getSystemService(android.hardware.camera2.CameraManager::class.java) ?: return@Function false
        val id = cm.cameraIdList.firstOrNull { id ->
          val ch = cm.getCameraCharacteristics(id)
          ch.get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
            ch.get(android.hardware.camera2.CameraCharacteristics.LENS_FACING) == android.hardware.camera2.CameraCharacteristics.LENS_FACING_BACK
        } ?: return@Function false
        cm.setTorchMode(id, on)
        true
      } catch (_: Exception) {
        false
      }
    }

    // ---- urcare în Google Drive prin aplicația Drive (utilizatorul alege folderul și confirmă) ----
    Function("shareToDrive") { paths: List<String>, mime: String ->
      val ctx = context ?: return@Function "fără context"
      val pkg = "com.google.android.apps.docs"
      try {
        ctx.packageManager.getPackageInfo(pkg, 0)
      } catch (_: Exception) {
        return@Function "Aplicația Google Drive nu e instalată"
      }
      val authority = "${ctx.packageName}.SharingFileProvider"
      val uris = ArrayList<Uri>()
      for (p in paths) {
        var f = File(p)
        if (!f.isFile) continue
        val uri = try {
          androidx.core.content.FileProvider.getUriForFile(ctx, authority, f)
        } catch (_: IllegalArgumentException) {
          // card SD: în afara căilor FileProvider-ului -> copie în cache
          val c = File(File(ctx.cacheDir, "drive"), f.name)
          c.parentFile?.mkdirs()
          f.copyTo(c, overwrite = true)
          f = c
          androidx.core.content.FileProvider.getUriForFile(ctx, authority, c)
        }
        uris.add(uri)
      }
      if (uris.isEmpty()) return@Function "Niciun fișier de urcat"
      val intent = if (uris.size == 1) {
        Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
      } else {
        Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
      }
      intent.type = mime
      intent.setPackage(pkg)
      val clip = android.content.ClipData.newRawUri("", uris[0])
      for (u in uris.drop(1)) clip.addItem(android.content.ClipData.Item(u))
      intent.clipData = clip
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        (appContext.currentActivity ?: ctx).startActivity(intent)
        null
      } catch (e: Exception) {
        e.message ?: "Drive nu a pornit"
      }
    }

    OnDestroy {
      server?.stop("destroy")
      server = null
      Hotspot.stop()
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
  }
}
