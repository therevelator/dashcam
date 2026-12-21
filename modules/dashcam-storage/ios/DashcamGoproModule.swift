import ExpoModulesCore

/// GoPro (Hero 5 și mai noi, API neoficial) ca a doua cameră: comenzi pe Bluetooth LE, imagine și
/// comenzi de rezervă pe Wi-Fi-ul camerei. Logica (când pornește, ce trimite) e în src/lib/gopro.
public class DashcamGoproModule: Module {
  private let ble = GoproBle()
  // Bluetooth și HTTP pe cozi separate: o cerere HTTP blocată nu întârzie comanda de înregistrare
  private let bleIo = DispatchQueue(label: "dashcam.gopro.ble")
  private let httpIo = DispatchQueue(label: "dashcam.gopro.http")
  private let fileIo = DispatchQueue(label: "dashcam.gopro.file", qos: .utility)

  private func run(_ q: DispatchQueue, _ promise: Promise, _ work: @escaping () throws -> Any?) {
    q.async {
      do { promise.resolve(try work()) } catch { promise.reject("ERR_GOPRO", error.localizedDescription) }
    }
  }

  public func definition() -> ModuleDefinition {
    Name("DashcamGopro")
    Events("onGoproDisconnected", "onGoproWifi", "onGoproDownload")

    OnCreate {
      self.ble.onLost = { [weak self] why in self?.sendEvent("onGoproDisconnected", ["reason": why]) }
    }

    AsyncFunction("scan") { (ms: Int, promise: Promise) in
      self.run(self.bleIo, promise) { try self.ble.scan(ms: ms) }
    }
    AsyncFunction("connect") { (address: String, promise: Promise) in
      self.run(self.bleIo, promise) { try self.ble.connect(address) }
    }
    AsyncFunction("request") { (channel: String, bytes: [Int], timeoutMs: Int, promise: Promise) in
      self.run(self.bleIo, promise) {
        try self.ble.request(channel, bytes.map { UInt8(truncatingIfNeeded: $0) }, timeoutMs: timeoutMs).map { Int($0) }
      }
    }
    AsyncFunction("disconnect") { (promise: Promise) in
      self.run(self.bleIo, promise) {
        self.ble.close()
        return nil
      }
    }

    /// Pe iPhone legarea automată cere un drept special (Hotspot Configuration) în profilul de semnare;
    /// fără el, utilizatorul alege rețeaua camerei din Setări → Wi-Fi.
    Function("canJoinWifi") { () -> Bool in false }
    Function("wifiReady") { () -> Bool in GoproNet.interfaceIndex() != nil }
    AsyncFunction("joinWifi") { (_: String, _: String, _: Int) -> Bool in GoproNet.interfaceIndex() != nil }
    Function("leaveWifi") { () -> Void in }
    AsyncFunction("httpGet") { (path: String, timeoutMs: Int, promise: Promise) in
      self.run(self.httpIo, promise) { try GoproNet.get(path, timeoutMs: timeoutMs) }
    }
    AsyncFunction("download") { (path: String, dest: String, promise: Promise) in
      GoproNet.cancelled = false
      self.run(self.fileIo, promise) {
        let size = try GoproNet.download(path, to: dest) { [weak self] done, total in
          self?.sendEvent("onGoproDownload", ["done": Double(done), "total": Double(total)])
        }
        return Double(size)
      }
    }
    Function("cancelDownload") { () -> Void in GoproNet.cancelled = true }

    View(GoproPreviewView.self) {
      Events("onPreviewState")
      Prop("running") { (view: GoproPreviewView, on: Bool) in view.setRunning(on) }
    }

    OnDestroy {
      GoproNet.cancelled = true
      self.ble.close()
    }
  }
}
