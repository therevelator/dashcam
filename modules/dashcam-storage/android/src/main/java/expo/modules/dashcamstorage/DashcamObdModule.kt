package expo.modules.dashcamstorage

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothSocket
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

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
 *
 * BLE (adaptoarele „BLE” / „4.0”: Vgate iCar Pro BLE, Veepeak BLE, OBDLink CX, clone cu FFF0/FFE0):
 * nu se împerechează din Setări; se caută cu scanBle și se leagă prin GATT. Serviciul cu o
 * caracteristică de notificare (răspunsurile) și una de scriere (comenzile) e găsit singur.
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

  // ---- BLE ----
  private val cccd: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
  @Volatile private var gatt: BluetoothGatt? = null
  @Volatile private var bleWrite: BluetoothGattCharacteristic? = null
  @Volatile private var bleWriteType: Int = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
  @Volatile private var bleConnected = false
  @Volatile private var bleChunk = 20
  private val bleRx = LinkedBlockingQueue<ByteArray>()
  @Volatile private var connLatch: CountDownLatch? = null
  @Volatile private var opLatch: CountDownLatch? = null
  @Volatile private var opOk = false
  @Volatile private var scanning: ScanCallback? = null

  private val gattCb = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
      if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
        bleConnected = true
        connLatch?.countDown()
      } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        val wasActive = bleConnected && gatt === g
        bleConnected = false
        connLatch?.countDown()
        opLatch?.countDown()
        if (wasActive) {
          closeBle()
          sendEvent("onObdDisconnected", mapOf("reason" to L.tr("BLE: legătura s-a pierdut ($status)", "BLE: connection lost ($status)")))
        } else if (gatt !== g) {
          try { g.close() } catch (_: Exception) {}
        }
      }
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) = done(status)
    override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) = done(status)
    override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) = done(status)
    override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
      if (status == BluetoothGatt.GATT_SUCCESS) bleChunk = (mtu - 3).coerceIn(20, 180)
      done(status)
    }

    // Android 13+: valoarea vine ca parametru
    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
      bleRx.offer(value.copyOf())
    }

    // Android 12 și mai vechi
    @Deprecated("Deprecated in Java")
    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
      if (Build.VERSION.SDK_INT < 33) {
        @Suppress("DEPRECATION")
        val v = c.value
        if (v != null) bleRx.offer(v.copyOf())
      }
    }

    private fun done(status: Int) {
      opOk = status == BluetoothGatt.GATT_SUCCESS
      opLatch?.countDown()
    }
  }

  /** Pornește o operație GATT și așteaptă callback-ul ei. */
  private fun gattOp(timeoutMs: Long, start: () -> Boolean): Boolean {
    val l = CountDownLatch(1)
    opLatch = l
    opOk = false
    if (!start()) return false
    return l.await(timeoutMs, TimeUnit.MILLISECONDS) && opOk
  }

  private fun closeBle() {
    val g = gatt
    gatt = null
    bleWrite = null
    bleConnected = false
    if (g != null) {
      try { g.disconnect() } catch (_: Exception) {}
      try { g.close() } catch (_: Exception) {}
    }
    bleRx.clear()
  }

  private fun hasScanPermission(): Boolean {
    val ctx = context ?: return false
    return if (Build.VERSION.SDK_INT >= 31)
      ctx.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
    else
      ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
  }

  private fun short(u: UUID): String {
    val s = u.toString().lowercase()
    return if (s.endsWith("-0000-1000-8000-00805f9b34fb") && s.startsWith("0000")) s.substring(4, 8) else s
  }

  /** Serviciul adaptorului: cele cunoscute întâi, apoi primul cu notificare + scriere. */
  private fun pickChars(g: BluetoothGatt): Pair<BluetoothGattCharacteristic, BluetoothGattCharacteristic>? {
    val skip = setOf("1800", "1801", "180a", "180f", "1805", "180d")
    val known = listOf("fff0", "ffe0", "18f0", "e7810a71-73ae-499d-8c15-faa9aef0c3f2", "ffb0")
    val services = g.services.filter { short(it.uuid) !in skip }
      .sortedBy { val i = known.indexOf(short(it.uuid)); if (i < 0) 99 else i }
    for (svc in services) {
      val chars = svc.characteristics
      val notify = chars.firstOrNull {
        it.properties and (BluetoothGattCharacteristic.PROPERTY_NOTIFY or BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0
      } ?: continue
      val writable = { c: BluetoothGattCharacteristic ->
        c.properties and (BluetoothGattCharacteristic.PROPERTY_WRITE or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0
      }
      val write = chars.firstOrNull { it !== notify && writable(it) } ?: (if (writable(notify)) notify else null) ?: continue
      return notify to write
    }
    return null
  }

  private fun connectBle(address: String): String {
    val ctx = context ?: throw IOException(L.tr("Fără context", "No context"))
    if (!hasConnectPermission()) throw IOException(L.tr("Lipsește permisiunea Bluetooth (Dispozitive din apropiere)", "Bluetooth permission missing (Nearby devices)"))
    val ad = adapter() ?: throw IOException(L.tr("Telefonul nu are Bluetooth", "This phone has no Bluetooth"))
    if (!ad.isEnabled) throw IOException(L.tr("Bluetooth-ul e oprit", "Bluetooth is off"))
    closeQuietly()
    closeBle()
    stopScan()
    val dev = ad.getRemoteDevice(address)
    // după repornirea telefonului / aplicației, Android nu „știe” încă adaptorul și conectarea
    // directă după adresă poate eșua (GATT 133): îl căutăm scurt întâi, apoi ne conectăm
    if (!tryGatt(ctx, dev, 10)) {
      if (!findBle(address, 6000) || !tryGatt(ctx, dev, 15)) {
        closeBle()
        throw IOException(L.tr("Adaptorul BLE nu răspunde (e în priză OBD, aproape, și neconectat la altă aplicație?)", "The BLE adapter is not responding (is it plugged into the OBD port, nearby, and not connected to another app?)"))
      }
    }
    val g = gatt ?: throw IOException(L.tr("connectGatt a eșuat", "connectGatt failed"))
    Thread.sleep(300)
    // pachete mai mari: răspunsurile lungi (VIN, coduri) vin în mai puține bucăți; dacă nu merge, rămânem la 20
    gattOp(3000) { g.requestMtu(185) }
    if (!gattOp(10_000) { g.discoverServices() }) {
      closeBle()
      throw IOException(L.tr("Serviciile adaptorului BLE nu au putut fi citite", "Couldn't read the BLE adapter's services"))
    }
    val (notify, write) = pickChars(g) ?: run {
      closeBle()
      throw IOException(L.tr("Dispozitivul nu pare un adaptor OBD (fără serviciu serial BLE)", "The device doesn't look like an OBD adapter (no BLE serial service)"))
    }
    g.setCharacteristicNotification(notify, true)
    val desc = notify.getDescriptor(cccd)
    if (desc != null) {
      val v = if (notify.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0)
        BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE else BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
      val ok = gattOp(3000) {
        if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(desc, v) == 0
        else {
          @Suppress("DEPRECATION")
          desc.value = v
          @Suppress("DEPRECATION")
          g.writeDescriptor(desc)
        }
      }
      if (!ok) {
        closeBle()
        throw IOException(L.tr("Notificările adaptorului BLE nu au putut fi pornite", "Couldn't enable the BLE adapter's notifications"))
      }
    }
    bleWrite = write
    bleWriteType = if (write.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0)
      BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
    bleRx.clear()
    deviceName = (try { dev.name } catch (_: Exception) { null }) ?: address
    return deviceName
  }

  /** O încercare de conectare GATT; true = conectat. */
  private fun tryGatt(ctx: Context, dev: BluetoothDevice, seconds: Long): Boolean {
    closeBle()
    val cl = CountDownLatch(1)
    connLatch = cl
    bleConnected = false
    val g = (if (Build.VERSION.SDK_INT >= 23) dev.connectGatt(ctx, false, gattCb, BluetoothDevice.TRANSPORT_LE)
      else dev.connectGatt(ctx, false, gattCb)) ?: return false
    gatt = g
    if (!cl.await(seconds, TimeUnit.SECONDS) || !bleConnected) {
      closeBle()
      return false
    }
    return true
  }

  /** Caută un singur adaptor după adresă, cel mult `ms`; true = a fost văzut. */
  private fun findBle(address: String, ms: Long): Boolean {
    if (!hasScanPermission()) return false
    val scanner = adapter()?.bluetoothLeScanner ?: return false
    val seen = CountDownLatch(1)
    val cb = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, r: ScanResult) {
        if (r.device.address.equals(address, ignoreCase = true)) seen.countDown()
      }
    }
    return try {
      val filter = ScanFilter.Builder().setDeviceAddress(address.uppercase()).build()
      val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
      scanner.startScan(listOf(filter), settings, cb)
      seen.await(ms, TimeUnit.MILLISECONDS)
    } catch (_: Exception) {
      false
    } finally {
      try { scanner.stopScan(cb) } catch (_: Exception) {}
    }
  }

  private fun writeBle(bytes: ByteArray) {
    val g = gatt ?: throw IOException(L.tr("Adaptorul nu e conectat", "The adapter is not connected"))
    val ch = bleWrite ?: throw IOException(L.tr("Adaptorul nu e conectat", "The adapter is not connected"))
    var i = 0
    while (i < bytes.size) {
      val part = bytes.copyOfRange(i, minOf(bytes.size, i + bleChunk))
      i += part.size
      val withResp = bleWriteType == BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
      var ok = false
      for (attempt in 0 until 3) {
        val start = {
          if (Build.VERSION.SDK_INT >= 33) g.writeCharacteristic(ch, part, bleWriteType) == 0
          else {
            @Suppress("DEPRECATION")
            ch.writeType = bleWriteType
            @Suppress("DEPRECATION")
            ch.value = part
            @Suppress("DEPRECATION")
            g.writeCharacteristic(ch)
          }
        }
        ok = if (withResp) gattOp(2000, start) else start()
        if (ok) break
        if (!bleConnected) throw IOException(L.tr("BLE: legătura s-a pierdut", "BLE: connection lost"))
        Thread.sleep(30)
      }
      if (!ok) throw IOException(L.tr("BLE: scrierea a eșuat", "BLE: write failed"))
    }
  }

  private fun exchangeBle(cmd: String, timeoutMs: Long): String {
    if (gatt == null || !bleConnected) throw IOException(L.tr("Adaptorul nu e conectat", "The adapter is not connected"))
    bleRx.clear()
    writeBle((cmd + "\r").toByteArray(Charsets.US_ASCII))
    val sb = StringBuilder()
    val deadline = System.currentTimeMillis() + timeoutMs
    while (true) {
      val left = deadline - System.currentTimeMillis()
      if (left <= 0) break
      val chunk = bleRx.poll(left.coerceAtMost(50), TimeUnit.MILLISECONDS)
      if (chunk == null) {
        if (!bleConnected) throw IOException(L.tr("BLE: legătura s-a pierdut", "BLE: connection lost"))
        continue
      }
      for (b in chunk) {
        val c = (b.toInt() and 0xFF).toChar()
        if (c == '>') return sb.toString()
        if (c != '\u0000') sb.append(c)
      }
    }
    return "TIMEOUT|" + sb.toString()
  }

  private fun stopScan() {
    val cb = scanning ?: return
    scanning = null
    try { adapter()?.bluetoothLeScanner?.stopScan(cb) } catch (_: Exception) {}
  }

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
    throw IOException(L.tr("Conectarea la adaptor a eșuat: ${errors.joinToString(" / ")}", "Connecting to the adapter failed: ${errors.joinToString(" / ")}"))
  }

  private fun drain(inp: InputStream) {
    try {
      while (inp.available() > 0) inp.read(ByteArray(inp.available().coerceAtMost(1024)))
    } catch (_: Exception) {}
  }

  /** Trimite comanda și citește până la `>` sau timeout. Întoarce textul brut (fără `>`). */
  private fun exchange(cmd: String, timeoutMs: Long): String {
    if (gatt != null) return exchangeBle(cmd, timeoutMs)
    val inp = input ?: throw IOException(L.tr("Adaptorul nu e conectat", "The adapter is not connected"))
    val out = output ?: throw IOException(L.tr("Adaptorul nu e conectat", "The adapter is not connected"))
    drain(inp)
    try {
      out.write((cmd + "\r").toByteArray(Charsets.US_ASCII))
      out.flush()
    } catch (e: IOException) {
      lost(L.tr("scriere: ${e.message}", "write: ${e.message}"))
      throw e
    }
    val sb = StringBuilder()
    val deadline = System.currentTimeMillis() + timeoutMs
    val buf = ByteArray(256)
    while (System.currentTimeMillis() < deadline) {
      val n = try {
        if (inp.available() > 0) inp.read(buf) else 0
      } catch (e: IOException) {
        lost(L.tr("citire: ${e.message}", "read: ${e.message}"))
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
          if (!hasConnectPermission()) throw IOException(L.tr("Lipsește permisiunea Bluetooth (Dispozitive din apropiere)", "Bluetooth permission missing (Nearby devices)"))
          val ad = adapter() ?: throw IOException(L.tr("Telefonul nu are Bluetooth", "This phone has no Bluetooth"))
          if (!ad.isEnabled) throw IOException(L.tr("Bluetooth-ul e oprit", "Bluetooth is off"))
          closeQuietly()
          closeBle()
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
          promise.reject("ERR_OBD_CONNECT", e.message ?: L.tr("conectare eșuată", "connection failed"), e)
        }
      }
    }

    AsyncFunction("send") { cmd: String, timeoutMs: Int, promise: Promise ->
      io.execute {
        try {
          promise.resolve(exchange(cmd, timeoutMs.toLong().coerceIn(200, 30_000)))
        } catch (e: Exception) {
          promise.reject("ERR_OBD_IO", e.message ?: L.tr("legătura cu adaptorul s-a pierdut", "lost the connection to the adapter"), e)
        }
      }
    }

    Function("isConnected") { socket?.isConnected == true || bleConnected }

    Function("hasScanPermission") { hasScanPermission() }

    /** Caută adaptoare BLE (fără împerechere). Întoarce [{name, address, rssi}], cele cu nume întâi. */
    AsyncFunction("scanBle") { ms: Int, promise: Promise ->
      try {
        if (!hasScanPermission()) throw IOException(L.tr("Lipsește permisiunea Bluetooth (Dispozitive din apropiere)", "Bluetooth permission missing (Nearby devices)"))
        val ad = adapter() ?: throw IOException(L.tr("Telefonul nu are Bluetooth", "This phone has no Bluetooth"))
        if (!ad.isEnabled) throw IOException(L.tr("Bluetooth-ul e oprit", "Bluetooth is off"))
        val scanner = ad.bluetoothLeScanner ?: throw IOException(L.tr("Căutarea BLE nu e disponibilă", "BLE scanning is not available"))
        stopScan()
        val found = LinkedHashMap<String, Map<String, Any>>()
        val cb = object : ScanCallback() {
          override fun onScanResult(callbackType: Int, r: ScanResult) {
            val name = r.scanRecord?.deviceName ?: (try { r.device.name } catch (_: Exception) { null })
            val prev = found[r.device.address]
            if (name.isNullOrBlank() && prev != null) return
            synchronized(found) {
              found[r.device.address] = mapOf(
                "name" to (name ?: prev?.get("name") as? String ?: ""),
                "address" to r.device.address,
                "rssi" to r.rssi,
              )
            }
          }
        }
        scanning = cb
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        scanner.startScan(null, settings, cb)
        Handler(Looper.getMainLooper()).postDelayed({
          if (scanning === cb) stopScan()
          val list = synchronized(found) { found.values.toList() }
          promise.resolve(list.filter { (it["name"] as String).isNotBlank() } + list.filter { (it["name"] as String).isBlank() }.take(10))
        }, ms.toLong().coerceIn(1000, 30_000))
      } catch (e: Exception) {
        promise.reject("ERR_OBD_SCAN", e.message ?: L.tr("căutarea a eșuat", "scan failed"), e)
      }
    }

    AsyncFunction("connectBle") { address: String, promise: Promise ->
      io.execute {
        try {
          promise.resolve(connectBle(address))
        } catch (e: Exception) {
          promise.reject("ERR_OBD_CONNECT", e.message ?: L.tr("conectare eșuată", "connection failed"), e)
        }
      }
    }

    AsyncFunction("disconnect") { promise: Promise ->
      io.execute {
        closeQuietly()
        closeBle()
        promise.resolve(null)
      }
    }

    OnDestroy {
      stopScan()
      closeBle()
      closeQuietly()
      io.shutdownNow()
    }
  }
}
