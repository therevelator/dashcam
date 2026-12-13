package expo.modules.dashcamstorage

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Legătura cu adaptorul OBD-II (ELM327 și clonele lui) pe Bluetooth clasic (SPP / RFCOMM).
 * Aici e doar „cablul”: conectare, trimis o comandă, citit până la promptul `>`. Protocolul
 * (ATZ, PID-uri, decodare) e în JS, ca să-l putem schimba fără cod nativ.
 *
 * Clonele ieftine („v1.5”, „v2.1”) au câteva năravuri pe care le ocolim aici:
 * - unele nu răspund la conectarea standard după UUID: încercăm și varianta nesecurizată și
 *   canalul 1 direct (createRfcommSocket prin reflecție);
 * - unele trimit ecouri / gunoaie după reset: golim intrarea înainte de fiecare comandă;
 * - unele se blochează fără `>`: fiecare comandă are timeout, iar socketul rămâne folosibil.
 * Toate operațiile merg pe un singur fir, una după alta (adaptorul nu suportă cereri în paralel).
 */
@SuppressLint("MissingPermission")
class DashcamObdModule : Module() {
  private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "dashcam-obd").apply { isDaemon = true } }
  @Volatile private var socket: BluetoothSocket? = null
  @Volatile private var input: InputStream? = null
  @Volatile private var output: OutputStream? = null
  @Volatile private var deviceName: String = ""

  private val context: Context?
    get() = appContext.reactContext

  private val spp: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

  private fun adapter(): BluetoothAdapter? {
    val ctx = context ?: return null
    val bm = ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    return bm?.adapter
  }

  private fun hasConnectPermission(): Boolean {
    val ctx = context ?: return false
    if (Build.VERSION.SDK_INT < 31) return true
    return ctx.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
  }

  private fun closeQuietly() {
    try { input?.close() } catch (_: Exception) {}
    try { output?.close() } catch (_: Exception) {}
    try { socket?.close() } catch (_: Exception) {}
    input = null
    output = null
    socket = null
  }

  private fun lost(reason: String) {
    val had = socket != null
    closeQuietly()
    if (had) sendEvent("onObdDisconnected", mapOf("reason" to reason))
  }

  private fun openSocket(dev: BluetoothDevice): BluetoothSocket {
    val errors = mutableListOf<String>()
    val attempts: List<() -> BluetoothSocket> = listOf(
      { dev.createRfcommSocketToServiceRecord(spp) },
      { dev.createInsecureRfcommSocketToServiceRecord(spp) },
      {
        // canalul 1 direct: ocolește SDP-ul, pe care unele clone îl au stricat
        val m = dev.javaClass.getMethod("createRfcommSocket", Int::class.javaPrimitiveType)
        m.invoke(dev, 1) as BluetoothSocket
      },
    )
    for (make in attempts) {
      var s: BluetoothSocket? = null
      try {
        s = make()
        s.connect()
        return s
      } catch (e: Exception) {
        errors.add(e.message ?: e.javaClass.simpleName)
        try { s?.close() } catch (_: Exception) {}
        Thread.sleep(300)
      }
    }
    throw IOException("Conectarea la adaptor a eșuat: ${errors.joinToString(" / ")}")
  }

  private fun drain(inp: InputStream) {
    try {
      while (inp.available() > 0) inp.read(ByteArray(inp.available().coerceAtMost(1024)))
    } catch (_: Exception) {}
  }

  /** Trimite comanda și citește până la `>` sau timeout. Întoarce textul brut (fără `>`). */
  private fun exchange(cmd: String, timeoutMs: Long): String {
    val inp = input ?: throw IOException("Adaptorul nu e conectat")
    val out = output ?: throw IOException("Adaptorul nu e conectat")
    drain(inp)
    try {
      out.write((cmd + "\r").toByteArray(Charsets.US_ASCII))
      out.flush()
    } catch (e: IOException) {
      lost("scriere: ${e.message}")
      throw e
    }
    val sb = StringBuilder()
    val deadline = System.currentTimeMillis() + timeoutMs
    val buf = ByteArray(256)
    while (System.currentTimeMillis() < deadline) {
      val n = try {
        if (inp.available() > 0) inp.read(buf) else 0
      } catch (e: IOException) {
        lost("citire: ${e.message}")
        throw e
      }
      if (n > 0) {
        for (i in 0 until n) {
          val c = (buf[i].toInt() and 0xFF).toChar()
          if (c == '>') return sb.toString()
          if (c != '\u0000') sb.append(c)
        }
      } else Thread.sleep(10)
    }
    // fără prompt: întoarcem ce a venit, marcat, ca JS-ul să decidă (reîncercare / reinițializare)
    return "TIMEOUT|" + sb.toString()
  }

  override fun definition() = ModuleDefinition {
    Name("DashcamObd")
    Events("onObdDisconnected")

    Function("isSupported") { adapter() != null }

    Function("isEnabled") {
      try { adapter()?.isEnabled == true } catch (_: Exception) { false }
    }

    Function("hasPermission") { hasConnectPermission() }

    /** Dispozitivele împerecheate (adaptorul se împerechează o dată din Setările Bluetooth, PIN 1234 / 0000). */
    Function("bondedDevices") {
      if (!hasConnectPermission()) return@Function emptyList<Map<String, Any>>()
      try {
        val list = adapter()?.bondedDevices?.toList() ?: emptyList()
        val mapped = list.map { d ->
          val type = try { d.type } catch (_: Exception) { 0 }
          mapOf(
            "name" to (try { d.name } catch (_: Exception) { null } ?: d.address),
            "address" to d.address,
            // 1 = clasic, 2 = doar BLE, 3 = dual
            "type" to type,
          )
        }
        mapped
      } catch (_: Exception) {
        emptyList<Map<String, Any>>()
      }
    }

    AsyncFunction("connect") { address: String, promise: Promise ->
      io.execute {
        try {
          if (!hasConnectPermission()) throw IOException("Lipsește permisiunea Bluetooth (Dispozitive din apropiere)")
          val ad = adapter() ?: throw IOException("Telefonul nu are Bluetooth")
          if (!ad.isEnabled) throw IOException("Bluetooth-ul e oprit")
          closeQuietly()
            val dev = ad.getRemoteDevice(address)
          // căutarea de dispozitive încetinește / strică RFCOMM
          try {
                val x = ad.cancelDiscovery()
          } catch (_: Exception) {}
          val s = openSocket(dev)
          socket = s
          input = s.inputStream
          output = s.outputStream
            val n = try { dev.name } catch (_: Exception) { null }
          deviceName = n ?: address
          Thread.sleep(200)
          drain(s.inputStream)
          promise.resolve(deviceName)
        } catch (e: Exception) {
          closeQuietly()
          promise.reject("ERR_OBD_CONNECT", e.message ?: "conectare eșuată", e)
        }
      }
    }

    AsyncFunction("send") { cmd: String, timeoutMs: Int, promise: Promise ->
      io.execute {
        try {
          promise.resolve(exchange(cmd, timeoutMs.toLong().coerceIn(200, 30_000)))
        } catch (e: Exception) {
          promise.reject("ERR_OBD_IO", e.message ?: "legătura cu adaptorul s-a pierdut", e)
        }
      }
    }

    Function("isConnected") { socket?.isConnected == true }

    AsyncFunction("disconnect") { promise: Promise ->
      io.execute {
        closeQuietly()
        promise.resolve(null)
      }
    }

    OnDestroy {
      closeQuietly()
      io.shutdownNow()
    }
  }
}
