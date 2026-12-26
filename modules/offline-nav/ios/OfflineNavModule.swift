import ExpoModulesCore

/// Rutele fără internet. Ce se cere și cum se citește răspunsul e în src/lib/nav.
public class OfflineNavModule: Module {
  // o cerere pe rând: motorul nu suportă două fire, iar o rută lungă nu ține pe loc aplicația
  private let io = DispatchQueue(label: "offline-nav", qos: .userInitiated)
  private var engine: NavEngine?

  private struct NavError: LocalizedError {
    let errorDescription: String?
  }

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

  /// Scoate plăcile grafului din .tar în `dir`, de la ultima la prima, și taie fișierul după fiecare: nu cere loc dublu,
  /// iar dacă aplicația se închide, data viitoare continuă. Textele de la început rămân în el.
  private func unpack(_ path: String, _ dir: URL) throws {
    let file = try FileHandle(forUpdating: URL(fileURLWithPath: path))
    defer { try? file.close() }
    var found: [(name: String, at: UInt64, size: Int)] = []
    let end = try file.seekToEnd()
    var at: UInt64 = 0
    while at + 512 <= end {
      try file.seek(toOffset: at)
      guard let read = try file.read(upToCount: 512), read.count == 512 else { break }
      let head = [UInt8](read)
      if head[0] == 0 { break }
      let name = String(decoding: head[0..<100].prefix { $0 != 0 }, as: UTF8.self)
      let digits = String(decoding: head[124..<136].filter { $0 >= 48 && $0 <= 55 }, as: UTF8.self)
      guard let size = Int(digits, radix: 8) else { throw NavError(errorDescription: name) }
      if name.hasSuffix(".gph.gz") && !name.contains("..") { found.append((name, at, size)) }
      at += UInt64(512 + (size + 511) / 512 * 512)
    }
    for tile in found.reversed() {
      // șters între timp din listă
      guard FileManager.default.fileExists(atPath: path) else { throw NavError(errorDescription: "deleted") }
      try autoreleasepool {
        let out = dir.appendingPathComponent(tile.name)
        try FileManager.default.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
        try file.seek(toOffset: tile.at + 512)
        guard let data = try file.read(upToCount: tile.size), data.count == tile.size else { throw NavError(errorDescription: tile.name) }
        try data.write(to: out, options: .atomic)
        try file.truncate(atOffset: tile.at)
      }
    }
  }

  public func definition() -> ModuleDefinition {
    Name("OfflineNav")

    AsyncFunction("open") { (config: String, promise: Promise) in
      self.run(promise) {
        self.engine = nil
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
        try self.unpack(path, URL(fileURLWithPath: dir))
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
