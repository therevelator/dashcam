import Foundation

struct NavError: LocalizedError {
  let errorDescription: String?
}

/// Fișierele de care are nevoie motorul. Fără Expo, ca să se verifice singure în simulator (tools/nav-ios).
enum NavFiles {
  /// Scoate plăcile grafului din .tar în `dir`, de la ultima la prima, și taie fișierul după fiecare: nu cere loc dublu,
  /// iar dacă aplicația se închide, data viitoare continuă. Textele de la început rămân în el.
  static func unpack(_ path: String, _ dir: URL) throws {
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

  /// Baza de fusuri orare. Pe iPhone biblioteca o caută în Library/tzdata, iar fără ea orice rută se termină cu eroare,
  /// chiar dacă nu cerem o oră de plecare. O pune de obicei învelișul Swift al bibliotecii, pe care nu îl folosim.
  static func installZones(from source: URL) throws {
    let files = FileManager.default
    let library = try files.url(for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let dest = library.appendingPathComponent("tzdata")
    let version = try Data(contentsOf: source.appendingPathComponent("version"))
    if (try? Data(contentsOf: dest.appendingPathComponent("version"))) == version { return }
    // întreagă sau deloc: o copiere întreruptă nu lasă jumătate de bază la locul ei
    let part = library.appendingPathComponent("tzdata.part")
    try? files.removeItem(at: part)
    try files.createDirectory(at: part, withIntermediateDirectories: true)
    for name in try files.contentsOfDirectory(atPath: source.path) where name != "Info.plist" && !name.hasPrefix("_") {
      try files.copyItem(at: source.appendingPathComponent(name), to: part.appendingPathComponent(name))
    }
    try? files.removeItem(at: dest)
    try files.moveItem(at: part, to: dest)
  }
}
