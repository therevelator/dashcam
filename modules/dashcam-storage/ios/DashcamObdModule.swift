import CoreBluetooth
import ExpoModulesCore

/// Legătura cu adaptorul OBD-II BLE (ELM327 „BLE” / „4.0”: Vgate iCar Pro BLE, Veepeak BLE,
/// OBDLink CX, clone FFF0 / FFE0). Pe iPhone nu există Bluetooth clasic pentru aplicații
/// (doar MFi), așa că aici e doar BLE. Ca pe Android, aici e doar „cablul”: conectare, trimis
/// o comandă, citit până la promptul `>`. Protocolul e în JS.
public class DashcamObdModule: Module {
  private let ble = ObdBleLink()

  public func definition() -> ModuleDefinition {
    Name("DashcamObd")
    Events("onObdDisconnected")

    OnCreate {
      self.ble.onLost = { [weak self] reason in
        self?.sendEvent("onObdDisconnected", ["reason": reason])
      }
    }

    Function("isSupported") { () -> Bool in true }

    Function("isEnabled") { () -> Bool in self.ble.isEnabled() }

    Function("hasPermission") { () -> Bool in
      if #available(iOS 13.1, *) {
        return CBManager.authorization != .denied && CBManager.authorization != .restricted
      }
      return true
    }

    Function("hasScanPermission") { () -> Bool in
      if #available(iOS 13.1, *) {
        return CBManager.authorization != .denied && CBManager.authorization != .restricted
      }
      return true
    }

    Function("bondedDevices") { () -> [[String: Any]] in [] }

    AsyncFunction("scanBle") { (ms: Int, promise: Promise) in
      self.ble.io.async {
        do {
          promise.resolve(try self.ble.scan(ms: ms))
        } catch {
          promise.reject("ERR_OBD_SCAN", error.localizedDescription)
        }
      }
    }

    AsyncFunction("connectBle") { (address: String, promise: Promise) in
      self.ble.io.async {
        do {
          promise.resolve(try self.ble.connect(address))
        } catch {
          promise.reject("ERR_OBD_CONNECT", error.localizedDescription)
        }
      }
    }

    AsyncFunction("connect") { (address: String, promise: Promise) in
      self.ble.io.async {
        do {
          promise.resolve(try self.ble.connect(address))
        } catch {
          promise.reject("ERR_OBD_CONNECT", error.localizedDescription)
        }
      }
    }

    AsyncFunction("send") { (cmd: String, timeoutMs: Int, promise: Promise) in
      self.ble.io.async {
        do {
          promise.resolve(try self.ble.exchange(cmd, timeoutMs: max(200, min(timeoutMs, 30_000))))
        } catch {
          promise.reject("ERR_OBD_IO", error.localizedDescription)
        }
      }
    }

    Function("isConnected") { () -> Bool in self.ble.connected }

    AsyncFunction("disconnect") { (promise: Promise) in
      self.ble.io.async {
        self.ble.disconnect()
        promise.resolve(nil)
      }
    }

    OnDestroy {
      self.ble.disconnect()
    }
  }
}

struct ObdError: LocalizedError {
  let message: String
  init(_ m: String) { message = m }
  var errorDescription: String? { message }
}

/// Toate apelurile CoreBluetooth merg pe `cbq`; așteptările (semafoare) pe `io`, care e serial,
/// deci comenzile către adaptor se execută una după alta.
final class ObdBleLink: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  let io = DispatchQueue(label: "dashcam.obd.io")
  private let cbq = DispatchQueue(label: "dashcam.obd.cb")
  private var central: CBCentralManager?
  private var known: [UUID: CBPeripheral] = [:]
  private var found: [UUID: (name: String, rssi: Int)] = [:]
  private var peripheral: CBPeripheral?
  private var writeChar: CBCharacteristic?
  private var notifyChar: CBCharacteristic?
  private var writeType: CBCharacteristicWriteType = .withResponse
  private(set) var connected = false
  var onLost: ((String) -> Void)?

  private let lock = NSLock()
  private var rx = Data()
  private var rxSem = DispatchSemaphore(value: 0)
  private var opSem = DispatchSemaphore(value: 0)
  private var opError: Error?
  private var stateSem = DispatchSemaphore(value: 0)

  private func ensureCentral() -> CBCentralManager {
    if let c = central { return c }
    // la prima creare iOS întreabă de permisiunea Bluetooth
    let c = CBCentralManager(delegate: self, queue: cbq, options: [CBCentralManagerOptionShowPowerAlertKey: false])
    central = c
    return c
  }

  func isEnabled() -> Bool {
    // starea e „necunoscută” până răspunde sistemul: o considerăm pornită, conectarea verifică din nou
    guard let c = central else { return true }
    return c.state == .poweredOn || c.state == .unknown || c.state == .resetting
  }

  /// Așteaptă ca Bluetooth-ul să fie pornit (după crearea managerului durează puțin).
  private func waitPowered(_ seconds: Double) throws {
    let c = ensureCentral()
    let deadline = Date().addingTimeInterval(seconds)
    while c.state != .poweredOn {
      switch c.state {
      case .poweredOff: throw ObdError(L.tr("Bluetooth-ul telefonului e oprit", "The phone's Bluetooth is off"))
      case .unauthorized: throw ObdError(L.tr("Lipsește permisiunea Bluetooth (Setări → IronGate Drive → Bluetooth)", "Bluetooth permission missing (Settings → IronGate Drive → Bluetooth)"))
      case .unsupported: throw ObdError(L.tr("Telefonul nu suportă Bluetooth LE", "This phone doesn't support Bluetooth LE"))
      default: break
      }
      if Date() > deadline { throw ObdError(L.tr("Bluetooth-ul nu e pregătit", "Bluetooth is not ready")) }
      _ = stateSem.wait(timeout: .now() + 0.2)
    }
  }

  func scan(ms: Int) throws -> [[String: Any]] {
    try waitPowered(5)
    let c = ensureCentral()
    cbq.sync {
      found.removeAll()
      c.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
    }
    Thread.sleep(forTimeInterval: Double(max(1000, min(ms, 30_000))) / 1000)
    var out: [[String: Any]] = []
    cbq.sync {
      c.stopScan()
      let named = found.filter { !$0.value.name.isEmpty }
      out = named.map { (e) -> [String: Any] in ["name": e.value.name, "address": e.key.uuidString, "rssi": e.value.rssi] }
    }
    return out
  }

  func connect(_ address: String) throws -> String {
    try waitPowered(5)
    let c = ensureCentral()
    disconnect()
    guard let uuid = UUID(uuidString: address) else { throw ObdError(L.tr("Identificator de adaptor invalid", "Invalid adapter identifier")) }
    var p: CBPeripheral? = cbq.sync { known[uuid] ?? c.retrievePeripherals(withIdentifiers: [uuid]).first }
    if p == nil {
      // nu l-am văzut în sesiunea asta: o căutare scurtă
      _ = try? scan(ms: 4000)
      p = cbq.sync { known[uuid] }
    }
    guard let per = p else { throw ObdError(L.tr("Adaptorul nu a fost găsit (e în priza OBD, cu contactul pus?)", "Adapter not found (is it in the OBD port, with the ignition on?)")) }
    opSem = DispatchSemaphore(value: 0)
    opError = nil
    cbq.sync {
      peripheral = per
      per.delegate = self
      c.connect(per, options: nil)
    }
    if opSem.wait(timeout: .now() + 15) == .timedOut || opError != nil {
      let msg = opError?.localizedDescription
      cbq.sync { c.cancelPeripheralConnection(per) }
      peripheral = nil
      throw ObdError(msg ?? L.tr("Adaptorul BLE nu răspunde (e aproape și neconectat la altă aplicație?)", "The BLE adapter is not responding (is it nearby and not connected to another app?)"))
    }
    // serviciile și caracteristicile
    try op(8) { per.discoverServices(nil) }
    let skip: Set<String> = ["1800", "1801", "180A", "180F", "1805", "180D"]
    let preferred = ["FFF0", "FFE0", "18F0", "E7810A71-73AE-499D-8C15-FAA9AEF0C3F2", "FFB0"]
    let services = (per.services ?? [])
      .filter { !skip.contains($0.uuid.uuidString.uppercased()) }
      .sorted { (preferred.firstIndex(of: $0.uuid.uuidString.uppercased()) ?? 99) < (preferred.firstIndex(of: $1.uuid.uuidString.uppercased()) ?? 99) }
    var pick: (CBCharacteristic, CBCharacteristic)?
    for svc in services {
      try? op(5) { per.discoverCharacteristics(nil, for: svc) }
      let chars = svc.characteristics ?? []
      guard let n = chars.first(where: { $0.properties.contains(.notify) || $0.properties.contains(.indicate) }) else { continue }
      let writable = { (ch: CBCharacteristic) in ch.properties.contains(.write) || ch.properties.contains(.writeWithoutResponse) }
      guard let w = chars.first(where: { $0 !== n && writable($0) }) ?? (writable(n) ? n : nil) else { continue }
      pick = (n, w)
      break
    }
    guard let pair = pick else {
      disconnect()
      throw ObdError(L.tr("Dispozitivul nu pare un adaptor OBD (fără serviciu serial BLE)", "The device doesn't look like an OBD adapter (no BLE serial service)"))
    }
    let (n, w) = pair
    do {
      try op(4) { per.setNotifyValue(true, for: n) }
    } catch {
      disconnect()
      throw ObdError(L.tr("Notificările adaptorului BLE nu au putut fi pornite", "Couldn't enable the BLE adapter's notifications"))
    }
    notifyChar = n
    writeChar = w
    writeType = w.properties.contains(.write) ? .withResponse : .withoutResponse
    lock.lock(); rx = Data(); lock.unlock()
    connected = true
    return per.name ?? address
  }

  /// Pornește o operație pe `cbq` și așteaptă callback-ul ei.
  private func op(_ seconds: Double, _ start: @escaping () -> Void) throws {
    opSem = DispatchSemaphore(value: 0)
    opError = nil
    cbq.sync { start() }
    if opSem.wait(timeout: .now() + seconds) == .timedOut { throw ObdError(L.tr("Adaptorul BLE nu răspunde", "The BLE adapter is not responding")) }
    if let e = opError { throw e }
  }

  func exchange(_ cmd: String, timeoutMs: Int) throws -> String {
    guard connected, let p = peripheral, let w = writeChar else { throw ObdError(L.tr("Adaptorul nu e conectat", "The adapter is not connected")) }
    lock.lock(); rx = Data(); lock.unlock()
    rxSem = DispatchSemaphore(value: 0)
    let data = Data((cmd + "\r").utf8)
    let chunk = max(20, min(180, p.maximumWriteValueLength(for: writeType)))
    var i = 0
    while i < data.count {
      let part = data.subdata(in: i..<min(data.count, i + chunk))
      i += part.count
      if writeType == .withResponse {
        try op(2) { p.writeValue(part, for: w, type: .withResponse) }
      } else {
        cbq.sync { p.writeValue(part, for: w, type: .withoutResponse) }
      }
    }
    let deadline = Date().addingTimeInterval(Double(timeoutMs) / 1000)
    while Date() < deadline {
      lock.lock()
      let text = String(decoding: rx, as: UTF8.self)
      lock.unlock()
      if let gt = text.firstIndex(of: ">") {
        return String(text[..<gt]).replacingOccurrences(of: "\0", with: "")
      }
      if !connected { throw ObdError(L.tr("BLE: legătura s-a pierdut", "BLE: connection lost")) }
      _ = rxSem.wait(timeout: .now() + 0.05)
    }
    lock.lock()
    let partial = String(decoding: rx, as: UTF8.self)
    lock.unlock()
    return "TIMEOUT|" + partial.replacingOccurrences(of: "\0", with: "")
  }

  func disconnect() {
    let p = peripheral
    connected = false
    peripheral = nil
    writeChar = nil
    notifyChar = nil
    if let p = p, let c = central {
      cbq.sync { c.cancelPeripheralConnection(p) }
    }
  }

  // MARK: CBCentralManagerDelegate

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    stateSem.signal()
    if central.state != .poweredOn && connected {
      connected = false
      onLost?(L.tr("Bluetooth oprit", "Bluetooth off"))
    }
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
    known[peripheral.identifier] = peripheral
    let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
    let prev = found[peripheral.identifier]
    found[peripheral.identifier] = (name: name.isEmpty ? (prev?.name ?? "") : name, rssi: RSSI.intValue)
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    opSem.signal()
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    opError = error ?? ObdError(L.tr("Conectarea a eșuat", "Connection failed"))
    opSem.signal()
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    guard peripheral === self.peripheral else { return }
    let was = connected
    connected = false
    self.peripheral = nil
    opError = error ?? ObdError(L.tr("Legătura s-a pierdut", "Connection lost"))
    opSem.signal()
    rxSem.signal()
    if was { onLost?("BLE: " + (error?.localizedDescription ?? L.tr("legătura s-a pierdut", "connection lost"))) }
  }

  // MARK: CBPeripheralDelegate

  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    opError = error
    opSem.signal()
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    opError = error
    opSem.signal()
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
    opError = error
    opSem.signal()
  }

  func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
    opError = error
    opSem.signal()
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let v = characteristic.value, !v.isEmpty else { return }
    lock.lock()
    rx.append(v)
    lock.unlock()
    rxSem.signal()
  }
}
