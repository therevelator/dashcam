import CoreBluetooth
import Foundation

/// Legătura Bluetooth LE cu un GoPro (Hero 5 și mai noi), perechea lui GoproBle.kt. Aici e doar
/// „cablul”; protocolul e în JS (src/lib/gopro/protocol.ts). Metodele blochează și se cheamă de pe
/// o singură coadă; callback-urile CoreBluetooth vin pe `cbq`.
final class GoproBle: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  private let cbq = DispatchQueue(label: "dashcam.gopro.cb")
  private var central: CBCentralManager?
  private var known: [UUID: CBPeripheral] = [:]
  private var found: [UUID: (name: String, rssi: Int)] = [:]
  private var peripheral: CBPeripheral?
  private var chars: [CBUUID: CBCharacteristic] = [:]
  private var ready = false
  var onLost: ((String) -> Void)?

  private let stateSem = DispatchSemaphore(value: 0)
  private var opSem = DispatchSemaphore(value: 0)
  private var opError: Error?
  private let lock = NSLock()
  private var packets: [(CBUUID, [UInt8])] = []
  private var rxSem = DispatchSemaphore(value: 0)

  private static func gp(_ n: String) -> CBUUID { CBUUID(string: "B5F9\(n)-AA8D-11E3-9046-0002A5D5C51B") }
  private static let service = CBUUID(string: "FEA6")
  private static let wifiSsid = gp("0002")
  private static let wifiPass = gp("0003")
  private static let command = gp("0072")
  private static let commandRsp = gp("0073")
  private static let setting = gp("0074")
  private static let settingRsp = gp("0075")
  private static let query = gp("0076")
  private static let queryRsp = gp("0077")
  private static let network = gp("0091")
  private static let networkRsp = gp("0092")

  private static func lost() -> GoproError {
    GoproError(L.tr("Legătura Bluetooth cu camera s-a pierdut", "Lost the Bluetooth connection to the camera"))
  }
  private static func pairAgain() -> GoproError {
    GoproError(L.tr("Împerecherea nu s-a făcut. Pe GoPro: Connect New Device → GoPro App. Dacă nu merge, șterge camera din Setările Bluetooth ale telefonului și încearcă din nou.", "Pairing did not complete. On the GoPro: Connect New Device → GoPro App. If it still fails, remove the camera from the phone's Bluetooth settings and try again."))
  }

  private func powered() throws -> CBCentralManager {
    let c: CBCentralManager
    if let have = central {
      c = have
    } else {
      // la prima creare iOS întreabă de permisiunea Bluetooth
      c = CBCentralManager(delegate: self, queue: cbq, options: [CBCentralManagerOptionShowPowerAlertKey: false])
      central = c
    }
    let end = Date().addingTimeInterval(8)
    while c.state != .poweredOn {
      switch c.state {
      case .poweredOff: throw GoproError(L.tr("Bluetooth-ul e oprit", "Bluetooth is off"))
      case .unauthorized: throw GoproError(L.tr("Lipsește permisiunea Bluetooth (Setări → IronGate Drive → Bluetooth)", "Bluetooth permission missing (Settings → IronGate Drive → Bluetooth)"))
      case .unsupported: throw GoproError(L.tr("Telefonul nu suportă Bluetooth LE", "This phone doesn't support Bluetooth LE"))
      default: break
      }
      if Date() > end { throw GoproError(L.tr("Bluetooth-ul nu e pregătit", "Bluetooth is not ready")) }
      _ = stateSem.wait(timeout: .now() + 0.2)
    }
    return c
  }

  func scan(ms: Int) throws -> [[String: Any]] {
    let c = try powered()
    cbq.sync {
      found.removeAll()
      c.scanForPeripherals(withServices: nil, options: nil)
    }
    Thread.sleep(forTimeInterval: Double(max(1000, min(ms, 30_000))) / 1000)
    return cbq.sync {
      c.stopScan()
      return found.sorted { $0.value.rssi > $1.value.rssi }
        .map { ["name": $0.value.name, "address": $0.key.uuidString, "rssi": $0.value.rssi] }
    }
  }

  /// Conectare; prima dată iOS cere singur împerecherea, la prima caracteristică protejată.
  func connect(_ address: String) throws -> [String: Any] {
    let c = try powered()
    close()
    guard let id = UUID(uuidString: address) else { throw GoproError(L.tr("Identificator de cameră invalid", "Invalid camera identifier")) }
    var p: CBPeripheral? = cbq.sync { known[id] ?? c.retrievePeripherals(withIdentifiers: [id]).first }
    if p == nil {
      _ = try? scan(ms: 6000)
      p = cbq.sync { known[id] }
    }
    let silent = GoproError(L.tr("Camera GoPro nu răspunde pe Bluetooth (e aproape, încărcată, cu Wireless Connections pornit?)", "The GoPro is not responding over Bluetooth (is it nearby, charged, with Wireless Connections on?)"))
    guard let per = p else { throw silent }
    do {
      try op(20) {
        self.peripheral = per
        per.delegate = self
        c.connect(per, options: nil)
      }
      try op(10) { per.discoverServices(nil) }
    } catch {
      close()
      throw silent
    }
    for s in per.services ?? [] {
      try? op(5) { per.discoverCharacteristics(nil, for: s) }
      for ch in s.characteristics ?? [] { chars[ch.uuid] = ch }
    }
    guard chars[GoproBle.command] != nil, let rsp = chars[GoproBle.commandRsp] else {
      close()
      throw GoproError(L.tr("Camera nu își arată serviciile Bluetooth. Pune-o în Connect New Device → GoPro App și încearcă din nou.", "The camera is not exposing its Bluetooth services. Set it to Connect New Device → GoPro App and try again."))
    }
    // întâi numele Wi-Fi: citirea protejată aduce dialogul de împerechere, cu timp pentru răspuns
    let ssid = readText(GoproBle.wifiSsid, per, seconds: 45)
    do {
      try op(45) { per.setNotifyValue(true, for: rsp) }
    } catch {
      close()
      throw GoproBle.pairAgain()
    }
    for u in [GoproBle.settingRsp, GoproBle.queryRsp, GoproBle.networkRsp] {
      if let ch = chars[u] { try? op(5) { per.setNotifyValue(true, for: ch) } }
    }
    let pass = readText(GoproBle.wifiPass, per, seconds: 5)
    ready = true
    return ["name": per.name ?? "GoPro", "ssid": ssid ?? "", "password": pass ?? ""]
  }

  private func readText(_ u: CBUUID, _ p: CBPeripheral, seconds: Double) -> String? {
    guard let ch = chars[u] else { return nil }
    do { try op(seconds) { p.readValue(for: ch) } } catch { return nil }
    let bad = CharacterSet.whitespacesAndNewlines.union(.controlCharacters)
    return ch.value.map { String(decoding: $0, as: UTF8.self).trimmingCharacters(in: bad) }
  }

  private func op(_ seconds: Double, _ start: @escaping () -> Void) throws {
    cbq.sync {
      opSem = DispatchSemaphore(value: 0)
      opError = nil
      start()
    }
    if opSem.wait(timeout: .now() + seconds) == .timedOut { throw GoproBle.lost() }
    if let e = opError { throw e }
  }

  /// Trimite o cerere (primul octet = lungimea, al doilea = codul) și întoarce răspunsul fără lungime:
  /// [cod, stare, date…]. Răspunsurile lungi vin în bucăți: prima cu lungimea, restul cu bitul 7 pus.
  func request(_ channel: String, _ bytes: [UInt8], timeoutMs: Int) throws -> [UInt8] {
    let (req, rsp): (CBUUID, CBUUID)
    switch channel {
    case "query": (req, rsp) = (GoproBle.query, GoproBle.queryRsp)
    case "setting": (req, rsp) = (GoproBle.setting, GoproBle.settingRsp)
    case "network": (req, rsp) = (GoproBle.network, GoproBle.networkRsp)
    default: (req, rsp) = (GoproBle.command, GoproBle.commandRsp)
    }
    guard ready, let p = peripheral, let ch = chars[req] else { throw GoproBle.lost() }
    lock.lock(); packets.removeAll(); lock.unlock()
    do {
      try op(4) { p.writeValue(Data(bytes), for: ch, type: .withResponse) }
    } catch {
      throw GoproError(L.tr("Comanda nu a ajuns la cameră", "The command did not reach the camera"))
    }
    let end = Date().addingTimeInterval(Double(timeoutMs) / 1000)
    var acc: [UInt8] = []
    var want = -1
    while Date() < end {
      lock.lock()
      let next = packets.isEmpty ? nil : packets.removeFirst()
      lock.unlock()
      guard let (from, d) = next else {
        if !ready { throw GoproBle.lost() }
        _ = rxSem.wait(timeout: .now() + 0.1)
        continue
      }
      if from != rsp || d.isEmpty { continue }
      let b0 = Int(d[0])
      func at(_ i: Int) -> Int { i < d.count ? Int(d[i]) : 0 }
      var off = 1
      if b0 & 0x80 == 0 {
        acc.removeAll()
        switch (b0 >> 5) & 3 {
        case 0: want = b0 & 0x1F
        case 1: want = ((b0 & 0x1F) << 8) | at(1); off = 2
        default: want = (at(1) << 8) | at(2); off = 3
        }
      } else if want < 0 {
        continue
      }
      if off < d.count { acc.append(contentsOf: d[off...]) }
      if acc.count < want { continue }
      let full = Array(acc.prefix(want))
      // notificările trimise de cameră din proprie inițiativă au alt cod
      if let first = full.first, bytes.count > 1, first == bytes[1] { return full }
      want = -1
    }
    throw GoproError(L.tr("Camera nu a confirmat comanda", "The camera did not confirm the command"))
  }

  func close() {
    ready = false
    guard let c = central else { return }
    cbq.sync {
      let p = peripheral
      peripheral = nil
      chars.removeAll()
      if let p = p { c.cancelPeripheralConnection(p) }
    }
  }

  // MARK: CBCentralManagerDelegate

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    stateSem.signal()
    if central.state != .poweredOn && ready {
      ready = false
      onLost?(L.tr("Bluetooth-ul e oprit", "Bluetooth is off"))
    }
  }

  func centralManager(_ central: CBCentralManager, didDiscover p: CBPeripheral, advertisementData ad: [String: Any], rssi: NSNumber) {
    let name = (ad[CBAdvertisementDataLocalNameKey] as? String) ?? p.name ?? ""
    let services = ad[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
    guard services.contains(GoproBle.service) || name.lowercased().hasPrefix("gopro") else { return }
    known[p.identifier] = p
    found[p.identifier] = (name: name.isEmpty ? (found[p.identifier]?.name ?? "GoPro") : name, rssi: rssi.intValue)
  }

  func centralManager(_ central: CBCentralManager, didConnect p: CBPeripheral) { opSem.signal() }

  func centralManager(_ central: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
    opError = error ?? GoproBle.lost()
    opSem.signal()
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
    guard p === peripheral else { return }
    let was = ready
    ready = false
    peripheral = nil
    chars.removeAll()
    opError = error ?? GoproBle.lost()
    opSem.signal()
    rxSem.signal()
    if was { onLost?(error?.localizedDescription ?? "BLE") }
  }

  // MARK: CBPeripheralDelegate

  private func done(_ error: Error?) {
    opError = error
    opSem.signal()
  }

  func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) { done(error) }
  func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) { done(error) }
  func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) { done(error) }
  func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) { done(error) }

  func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
    // numele și parola Wi-Fi se citesc; restul vine ca notificare
    if c.uuid == GoproBle.wifiSsid || c.uuid == GoproBle.wifiPass { return done(error) }
    guard let v = c.value, !v.isEmpty else { return }
    lock.lock()
    packets.append((c.uuid, [UInt8](v)))
    lock.unlock()
    rxSem.signal()
  }
}
