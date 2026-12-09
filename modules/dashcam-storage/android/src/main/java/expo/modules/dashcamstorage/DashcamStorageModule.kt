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
}

/**
 * Modul nativ al aplicației:
 * - volumele pe care putem scrie fără permisiuni (intern + card SD), cu folderele lor;
 * - ștampila arsă în video (Media3 Transformer);
 * - dispozitivele audio Bluetooth conectate (mașina), pentru pornire automată;
 * - widget-ul și scurtăturile de pe ecranul principal.
 */
class DashcamStorageModule : Module() {
  private var audioCallback: AudioDeviceCallback? = null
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

    Events("onAudioDevicesChanged")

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
        opts.label
      )
      main.post {
        try {
          VideoStamper(ctx, input, output, data) { error ->
            if (error == null) promise.resolve(output)
            else promise.reject("ERR_STAMP", error.message ?: "Ștampila a eșuat", error)
          }.start()
        } catch (e: Throwable) {
          promise.reject("ERR_STAMP", e.message ?: "Ștampila a eșuat", e)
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
            else promise.reject("ERR_TRIM", error.message ?: "Tăierea a eșuat", error)
          }.start()
        } catch (e: Throwable) {
          promise.reject("ERR_TRIM", e.message ?: "Tăierea a eșuat", e)
        }
      }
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
