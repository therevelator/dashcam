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
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Legătura Bluetooth LE cu un GoPro (Hero 5 și mai noi): împerechere, numele și parola Wi-Fi-ului
 * camerei, comenzi. Aici e doar „cablul”: cererile și răspunsurile sunt octeți, protocolul e în JS
 * (src/lib/gopro/protocol.ts). Toate metodele blochează; se cheamă de pe un singur fir.
 */
@SuppressLint("MissingPermission")
class GoproBle(private val ctx: Context, private val onLost: (String) -> Unit) {
  private class Reply(val channel: String, val data: ByteArray)

  @Volatile private var gatt: BluetoothGatt? = null
  @Volatile var connected = false
    private set
  @Volatile private var ready = false
  @Volatile private var connLatch: CountDownLatch? = null
  @Volatile private var opLatch: CountDownLatch? = null
  @Volatile private var opOk = false
  @Volatile private var readValue: ByteArray? = null
  private val packets = LinkedBlockingQueue<Reply>()

  private val cb = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
      if (gatt != null && g !== gatt) return
      if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
        connected = true
        connLatch?.countDown()
      } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        val was = ready
        connected = false
        ready = false
        connLatch?.countDown()
        opLatch?.countDown()
        if (was) onLost("GATT $status")
      }
    }

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) = done(status)
    override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) = done(status)
    override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) = done(status)

    override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
      readValue = value.copyOf()
      done(status)
    }

    @Deprecated("Deprecated in Java")
    override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
      if (Build.VERSION.SDK_INT >= 33) return
      @Suppress("DEPRECATION")
      readValue = c.value?.copyOf()
      done(status)
    }

    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
      packets.offer(Reply(c.uuid.toString(), value.copyOf()))
    }

    @Deprecated("Deprecated in Java")
    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
      if (Build.VERSION.SDK_INT >= 33) return
      @Suppress("DEPRECATION")
      val v = c.value ?: return
      packets.offer(Reply(c.uuid.toString(), v.copyOf()))
    }

    private fun done(status: Int) {
      opOk = status == BluetoothGatt.GATT_SUCCESS
      opLatch?.countDown()
    }
  }

  private fun adapter(): BluetoothAdapter {
    val a = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
      ?: throw IOException(L.tr("Telefonul nu are Bluetooth", "This phone has no Bluetooth"))
    if (!a.isEnabled) throw IOException(L.tr("Bluetooth-ul e oprit", "Bluetooth is off"))
    return a
  }

  private fun granted(p: String) = ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

  private fun requirePermission(scan: Boolean) {
    val ok = if (Build.VERSION.SDK_INT >= 31)
      granted(Manifest.permission.BLUETOOTH_CONNECT) && (!scan || granted(Manifest.permission.BLUETOOTH_SCAN))
    else !scan || granted(Manifest.permission.ACCESS_FINE_LOCATION)
    if (!ok) throw IOException(L.tr("Lipsește permisiunea Bluetooth (Dispozitive din apropiere)", "Bluetooth permission missing (Nearby devices)"))
  }

  /** Camerele GoPro din jur. Cu `only`, se oprește imediat ce vede adresa aceea. */
  fun scan(ms: Long, only: String? = null): List<Map<String, Any>> {
    requirePermission(true)
    val scanner = adapter().bluetoothLeScanner
      ?: throw IOException(L.tr("Căutarea BLE nu e disponibilă", "BLE scanning is not available"))
    val found = LinkedHashMap<String, Map<String, Any>>()
    val seen = CountDownLatch(1)
    val sc = object : ScanCallback() {
      override fun onScanResult(type: Int, r: ScanResult) {
        val name = r.scanRecord?.deviceName ?: (try { r.device.name } catch (_: Exception) { null }) ?: ""
        val gopro = r.scanRecord?.serviceUuids?.any { it.uuid == SERVICE } == true || name.startsWith("GoPro", true)
        if (!gopro) return
        synchronized(found) {
          val prev = found[r.device.address]?.get("name") as? String
          found[r.device.address] = mapOf("name" to name.ifBlank { prev ?: "GoPro" }, "address" to r.device.address, "rssi" to r.rssi)
        }
        if (only != null && r.device.address.equals(only, true)) seen.countDown()
      }
    }
    try {
      scanner.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), sc)
      seen.await(ms, TimeUnit.MILLISECONDS)
    } finally {
      try { scanner.stopScan(sc) } catch (_: Exception) {}
    }
    return synchronized(found) { found.values.sortedByDescending { it["rssi"] as Int } }
  }

  /** Conectare; prima dată și împerechere (Android arată dialogul lui). Conectarea trezește camera adormită. */
  fun connect(address: String): Map<String, Any?> {
    requirePermission(false)
    val ad = adapter()
    close()
    val dev = ad.getRemoteDevice(address)
    if (!open(dev, 8)) {
      val visible = try { scan(8000, address).any { (it["address"] as String).equals(address, true) } } catch (_: Exception) { false }
      if (!visible || !open(dev, 15)) {
        close()
        throw IOException(L.tr("Camera GoPro nu răspunde pe Bluetooth (e aproape, încărcată, cu Wireless Connections pornit?)", "The GoPro is not responding over Bluetooth (is it nearby, charged, with Wireless Connections on?)"))
      }
    }
    bond(dev)
    val g = gatt ?: throw IOException(LOST())
    Thread.sleep(300)
    if (!op(10_000) { g.discoverServices() } || chr(COMMAND) == null) {
      close()
      throw IOException(L.tr("Camera nu își arată serviciile Bluetooth. Pune-o în Connect New Device → GoPro App și încearcă din nou.", "The camera is not exposing its Bluetooth services. Set it to Connect New Device → GoPro App and try again."))
    }
    for (u in listOf(COMMAND_RSP, SETTING_RSP, QUERY_RSP, NETWORK_RSP)) {
      val ok = subscribe(u)
      if (!ok && u == COMMAND_RSP) {
        close()
        throw IOException(PAIR_AGAIN())
      }
    }
    packets.clear()
    ready = true
    return mapOf(
      "name" to ((try { dev.name } catch (_: Exception) { null }) ?: "GoPro"),
      "ssid" to readText(WIFI_SSID),
      "password" to readText(WIFI_PASS),
    )
  }

  private fun open(dev: BluetoothDevice, seconds: Long): Boolean {
    close()
    val l = CountDownLatch(1)
    connLatch = l
    gatt = dev.connectGatt(ctx, false, cb, BluetoothDevice.TRANSPORT_LE) ?: return false
    if (l.await(seconds, TimeUnit.SECONDS) && connected) return true
    close()
    return false
  }

  private fun bond(dev: BluetoothDevice) {
    if (dev.bondState == BluetoothDevice.BOND_BONDED) return
    val asked = dev.bondState == BluetoothDevice.BOND_BONDING || dev.createBond()
    // cât stă dialogul de împerechere pe ecran; după refuz starea revine la „neîmperecheat”
    val end = System.currentTimeMillis() + 45_000
    var bonding = false
    while (asked && connected && System.currentTimeMillis() < end) {
      val st = dev.bondState
      if (st == BluetoothDevice.BOND_BONDED) return
      if (st == BluetoothDevice.BOND_BONDING) bonding = true
      if (st == BluetoothDevice.BOND_NONE && bonding) break
      Thread.sleep(200)
    }
    if (dev.bondState != BluetoothDevice.BOND_BONDED) {
      close()
      throw IOException(PAIR_AGAIN())
    }
  }

  private fun chr(u: UUID): BluetoothGattCharacteristic? =
    gatt?.services?.firstNotNullOfOrNull { it.getCharacteristic(u) }

  private fun op(ms: Long, start: () -> Boolean): Boolean {
    val l = CountDownLatch(1)
    opLatch = l
    opOk = false
    if (!start()) return false
    return l.await(ms, TimeUnit.MILLISECONDS) && opOk && connected
  }

  private fun subscribe(u: UUID): Boolean {
    val g = gatt ?: return false
    val c = chr(u) ?: return false
    g.setCharacteristicNotification(c, true)
    val d = c.getDescriptor(CCCD) ?: return false
    val v = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
    return op(5000) {
      if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(d, v) == 0
      else {
        @Suppress("DEPRECATION")
        d.value = v
        @Suppress("DEPRECATION")
        g.writeDescriptor(d)
      }
    }
  }

  private fun readText(u: UUID): String? {
    val g = gatt ?: return null
    val c = chr(u) ?: return null
    readValue = null
    if (!op(5000) { g.readCharacteristic(c) }) return null
    return readValue?.toString(Charsets.UTF_8)?.trim { it <= ' ' }?.ifEmpty { null }
  }

  private fun write(c: BluetoothGattCharacteristic, bytes: ByteArray): Boolean {
    val g = gatt ?: return false
    val type = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
    return op(4000) {
      if (Build.VERSION.SDK_INT >= 33) g.writeCharacteristic(c, bytes, type) == 0
      else {
        @Suppress("DEPRECATION")
        c.writeType = type
        @Suppress("DEPRECATION")
        c.value = bytes
        @Suppress("DEPRECATION")
        g.writeCharacteristic(c)
      }
    }
  }

  /**
   * Trimite o cerere (primul octet = lungimea, al doilea = codul) și întoarce răspunsul fără lungime:
   * [cod, stare, date…]. Răspunsurile lungi vin în bucăți: prima cu lungimea, restul cu bitul 7 pus.
   */
  fun request(channel: String, bytes: ByteArray, timeoutMs: Long): ByteArray {
    if (!ready) throw IOException(LOST())
    val (req, rsp) = when (channel) {
      "query" -> QUERY to QUERY_RSP
      "setting" -> SETTING to SETTING_RSP
      "network" -> NETWORK to NETWORK_RSP
      else -> COMMAND to COMMAND_RSP
    }
    val c = chr(req) ?: throw IOException(LOST())
    packets.clear()
    if (!write(c, bytes)) throw IOException(L.tr("Comanda nu a ajuns la cameră", "The command did not reach the camera"))
    val end = System.currentTimeMillis() + timeoutMs
    val acc = ByteArrayOutputStream()
    var want = -1
    while (true) {
      val left = end - System.currentTimeMillis()
      if (left <= 0) throw IOException(L.tr("Camera nu a confirmat comanda", "The camera did not confirm the command"))
      val r = packets.poll(left.coerceAtMost(100), TimeUnit.MILLISECONDS)
      if (r == null) {
        if (!connected) throw IOException(LOST())
        continue
      }
      if (r.channel != rsp.toString() || r.data.isEmpty()) continue
      val b0 = r.data[0].toInt() and 0xFF
      var off = 1
      if (b0 and 0x80 == 0) {
        acc.reset()
        want = when ((b0 shr 5) and 3) {
          0 -> b0 and 0x1F
          1 -> { off = 2; ((b0 and 0x1F) shl 8) or (r.data.getOrElse(1) { 0 }.toInt() and 0xFF) }
          else -> { off = 3; ((r.data.getOrElse(1) { 0 }.toInt() and 0xFF) shl 8) or (r.data.getOrElse(2) { 0 }.toInt() and 0xFF) }
        }
      } else if (want < 0) continue
      if (off < r.data.size) acc.write(r.data, off, r.data.size - off)
      if (acc.size() < want) continue
      val full = acc.toByteArray().copyOf(want)
      // notificările trimise de cameră din proprie inițiativă au alt cod
      if (full.isNotEmpty() && bytes.size > 1 && full[0] == bytes[1]) return full
      want = -1
    }
  }

  fun close() {
    ready = false
    connected = false
    val g = gatt
    gatt = null
    if (g != null) {
      try { g.disconnect() } catch (_: Exception) {}
      try { g.close() } catch (_: Exception) {}
    }
    packets.clear()
  }

  companion object {
    private fun gp(n: String) = UUID.fromString("b5f9$n-aa8d-11e3-9046-0002a5d5c51b")
    private val SERVICE = UUID.fromString("0000fea6-0000-1000-8000-00805f9b34fb")
    private val CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    private val WIFI_SSID = gp("0002")
    private val WIFI_PASS = gp("0003")
    private val COMMAND = gp("0072")
    private val COMMAND_RSP = gp("0073")
    private val SETTING = gp("0074")
    private val SETTING_RSP = gp("0075")
    private val QUERY = gp("0076")
    private val QUERY_RSP = gp("0077")
    private val NETWORK = gp("0091")
    private val NETWORK_RSP = gp("0092")
    private fun LOST() = L.tr("Legătura Bluetooth cu camera s-a pierdut", "Lost the Bluetooth connection to the camera")
    private fun PAIR_AGAIN() = L.tr("Împerecherea nu s-a făcut. Pe GoPro: Connect New Device → GoPro App. Dacă nu merge, șterge camera din Setările Bluetooth ale telefonului și încearcă din nou.", "Pairing did not complete. On the GoPro: Connect New Device → GoPro App. If it still fails, remove the camera from the phone's Bluetooth settings and try again.")
  }
}
