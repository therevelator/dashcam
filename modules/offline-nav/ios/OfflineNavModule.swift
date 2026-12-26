import ExpoModulesCore

/// Rutele fără internet. Ce se cere și cum se citește răspunsul e în src/lib/nav.
public class OfflineNavModule: Module {
  // o cerere pe rând: motorul nu suportă două fire, iar o rută lungă nu ține pe loc aplicația
  private let io = DispatchQueue(label: "offline-nav", qos: .userInitiated)
  private var engine: NavEngine?

  private func ready() throws -> NavEngine {
    guard let engine else { throw NavError(errorDescription: "not open") }
    return engine
  }

  private func run(_ promise: Promise, _ work: @escaping () throws -> Any?) {
    io.async {
      do {
        promise.resolve(try work())
      } catch {
        promise.reject("ERR_NAV", error.localizedDescription)
      }
    }
  }

  public func definition() -> ModuleDefinition {
    Name("OfflineNav")

    AsyncFunction("open") { (config: String, promise: Promise) in
      self.run(promise) {
        self.engine = nil
        guard let zones = Bundle.main.url(forResource: "OfflineNavZones", withExtension: "bundle") else { throw NavError(errorDescription: "tzdata") }
        try NavFiles.installZones(from: zones)
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("valhalla.json")
        try config.write(to: file, atomically: true, encoding: .utf8)
        guard let engine = NavEngine(configPath: file.path) else { throw NavError(errorDescription: "Valhalla") }
        self.engine = engine
        return nil
      }
    }
    AsyncFunction("route") { (request: String, promise: Promise) in
      self.run(promise) { try self.ready().route(request) }
    }
    AsyncFunction("attributes") { (request: String, promise: Promise) in
      self.run(promise) { try self.ready().attributes(request) }
    }
    // textele mari se citesc aici: în JavaScript decodarea lor ar ține ecranul pe loc
    AsyncFunction("readText") { (path: String, offset: Double, length: Int, promise: Promise) in
      self.run(promise) {
        let file = try FileHandle(forReadingFrom: URL(fileURLWithPath: path))
        defer { try? file.close() }
        try file.seek(toOffset: UInt64(offset))
        return String(decoding: try file.read(upToCount: length) ?? Data(), as: UTF8.self)
      }
    }
    AsyncFunction("unpack") { (path: String, dir: String, promise: Promise) in
      self.run(promise) {
        try NavFiles.unpack(path, URL(fileURLWithPath: dir))
        return nil
      }
    }
    AsyncFunction("close") { (promise: Promise) in
      self.run(promise) {
        self.engine = nil
        return nil
      }
    }
  }
}
