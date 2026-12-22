import AVFoundation
import CoreImage
import ExpoModulesCore
import ImageIO
import Vision

/// Blur pe numerele de înmatriculare cu Vision (recunoaștere text locală). Ce pare număr
/// (litere + cifre, 4–10 caractere, fără punctuație, mai lat decât înalt) se pixelează.
enum PlateBlur {
  private static let plateRe = try! NSRegularExpression(pattern: "^(?=.*[0-9])(?=.*[A-Z])[A-Z0-9]{4,10}$")
  private static let punct = CharacterSet(charactersIn: ".:,/%°'\"()")

  static func looksLikePlate(_ text: String) -> Bool {
    let up = text.uppercased()
    if up.rangeOfCharacter(from: punct) != nil { return false }
    let compact = up.components(separatedBy: CharacterSet(charactersIn: " -·•\t")).joined()
    return plateRe.firstMatch(in: compact, range: NSRange(compact.startIndex..., in: compact)) != nil
  }

  /// Dreptunghiurile numerelor, normalizate 0..1, cu originea jos-stânga (ca Vision și Core Image).
  static func detect(_ image: CIImage) -> [CGRect] {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    let handler = VNImageRequestHandler(ciImage: image, options: [:])
    do {
      try handler.perform([req])
    } catch {
      return []
    }
    let w = image.extent.width
    let h = image.extent.height
    var out: [CGRect] = []
    for obs in req.results ?? [] {
      guard let cand = obs.topCandidates(1).first else { continue }
      let b = obs.boundingBox
      if b.width * w < b.height * h * 1.3 { continue }
      if looksLikePlate(cand.string) { out.append(b) }
    }
    return out
  }

  /// Textul numerelor din cadru (majuscule, fără spații / cratime).
  static func texts(_ image: CIImage) -> [String] {
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    let handler = VNImageRequestHandler(ciImage: image, options: [:])
    do {
      try handler.perform([req])
    } catch {
      return []
    }
    let w = image.extent.width
    let h = image.extent.height
    var out: [String] = []
    for obs in req.results ?? [] {
      guard let cand = obs.topCandidates(1).first else { continue }
      let b = obs.boundingBox
      if b.width * w < b.height * h * 1.3 { continue }
      if looksLikePlate(cand.string) {
        let compact = cand.string.uppercased().components(separatedBy: CharacterSet(charactersIn: " -·•\t")).joined()
        if !out.contains(compact) { out.append(compact) }
      }
    }
    return out
  }

  static func grow(_ r: CGRect) -> CGRect {
    let g = r.insetBy(dx: -r.width * 0.18, dy: -r.height * 0.35)
    return g.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
  }

  /// Pixelare grosieră (~8 pătrate pe lățime) peste fiecare număr.
  static func pixelate(_ image: CIImage, boxes: [CGRect]) -> CIImage {
    let e = image.extent
    var out = image
    for n in boxes {
      let g = grow(n)
      let r = CGRect(x: e.minX + g.minX * e.width, y: e.minY + g.minY * e.height,
                     width: g.width * e.width, height: g.height * e.height).integral.intersection(e)
      if r.isEmpty || r.width < 2 || r.height < 2 { continue }
      let scale = max(4, max(r.width / 8, r.height / 3))
      let pix = image.clampedToExtent()
        .applyingFilter("CIPixellate", parameters: [
          kCIInputScaleKey: scale,
          kCIInputCenterKey: CIVector(x: r.minX, y: r.minY),
        ])
        .cropped(to: r)
      out = pix.composited(over: out)
    }
    return out.cropped(to: e)
  }

  /// Poză: blur și JPEG nou (fără metadate, deci și fără GPS-ul din EXIF).
  static func photo(input: String, output: String) throws -> Int {
    guard let src = CIImage(contentsOf: URL(fileURLWithPath: input), options: [.applyOrientationProperty: true]) else {
      throw NSError(domain: "PlateBlur", code: 1, userInfo: [NSLocalizedDescriptionKey: L.tr("Nu pot citi poza", "Can't read the photo")])
    }
    let boxes = detect(src)
    let result = pixelate(src, boxes: boxes)
    let ctx = CIContext()
    let outURL = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: outURL)
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    try ctx.writeJPEGRepresentation(
      of: result, to: outURL, colorSpace: cs,
      options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.92])
    return boxes.count
  }
}

/// Numerele găsite până acum în clip; handler-ul Core Image poate rula pe alt thread.
final class PlateTracker: @unchecked Sendable {
  private let lock = NSLock()
  private var lastDetect = -Double.infinity
  private var current: [CGRect] = []
  private var previous: [CGRect] = []
  private(set) var found = 0
  /// ~4 analize pe secundă; între ele ținem și numerele din analiza de dinainte (acoperă mișcarea)
  private let interval = 0.25

  func boxes(at t: Double, image: CIImage) -> [CGRect] {
    lock.lock()
    defer { lock.unlock() }
    if t - lastDetect >= interval || t < lastDetect {
      lastDetect = t
      previous = current
      current = PlateBlur.detect(image)
      found += current.count
    }
    return current + previous
  }
}

/// Exporturile video în curs, după id, ca să le putem anula.
final class ExportJobs: @unchecked Sendable {
  static let shared = ExportJobs()
  private let lock = NSLock()
  private var cancels: [String: () -> Void] = [:]

  func add(_ id: String, _ cancel: @escaping () -> Void) {
    lock.lock(); cancels[id] = cancel; lock.unlock()
  }

  func remove(_ id: String) {
    lock.lock(); cancels[id] = nil; lock.unlock()
  }

  func cancel(_ id: String) {
    lock.lock(); let c = cancels.removeValue(forKey: id); lock.unlock()
    c?()
  }
}

/// Numerele dintr-un clip, cu momentul apariției: un cadru pe secundă (cel mult ~600).
final class CancelFlag: @unchecked Sendable {
  private let lock = NSLock()
  private var value = false
  var isSet: Bool { lock.lock(); defer { lock.unlock() }; return value }
  func set() { lock.lock(); value = true; lock.unlock() }
}

enum PlateScan {
  static func run(input: String, jobId: String, onProgress: @escaping (Double) -> Void, promise: Promise) {
    let flag = CancelFlag()
    ExportJobs.shared.add(jobId) { flag.set() }
    DispatchQueue.global(qos: .userInitiated).async {
      defer { ExportJobs.shared.remove(jobId) }
      let asset = AVURLAsset(url: URL(fileURLWithPath: input))
      let gen = AVAssetImageGenerator(asset: asset)
      gen.appliesPreferredTrackTransform = true
      gen.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 2)
      gen.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 2)
      let dur = CMTimeGetSeconds(asset.duration)
      guard dur > 0 else {
        promise.reject("ERR_SCAN", L.tr("Clipul nu are durată", "The clip has no duration"))
        return
      }
      let step = max(1.0, dur / 600)
      var out: [[String: Any]] = []
      var lastSeen: [String: Double] = [:]
      var t = 0.0
      while t <= dur {
        if flag.isSet {
          promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"))
          return
        }
        if let cg = try? gen.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) {
          for p in PlateBlur.texts(CIImage(cgImage: cg)) {
            let prev = lastSeen[p]
            lastSeen[p] = t
            if let prev, t - prev < 5 { continue }
            out.append(["ms": t * 1000, "text": p])
          }
        }
        onProgress(t / dur)
        t += step
      }
      onProgress(1)
      promise.resolve(out)
    }
  }
}

enum VideoPlateBlur {
  static func run(input: String, output: String, jobId: String,
                  onProgress: @escaping (Double) -> Void, promise: Promise) {
    let asset = AVURLAsset(url: URL(fileURLWithPath: input))
    let tracker = PlateTracker()
    let composition = AVMutableVideoComposition(asset: asset) { request in
      let src = request.sourceImage
      let t = CMTimeGetSeconds(request.compositionTime)
      let boxes = tracker.boxes(at: t, image: src)
      request.finish(with: boxes.isEmpty ? src : PlateBlur.pixelate(src, boxes: boxes), context: nil)
    }
    let outURL = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: outURL)
    guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
      promise.reject("ERR_BLUR", L.tr("Nu pot crea exportul", "Can't create the export"))
      return
    }
    export.videoComposition = composition
    export.outputURL = outURL
    export.outputFileType = .mp4
    ExportJobs.shared.add(jobId) { export.cancelExport() }
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + 0.4, repeating: 0.4)
    timer.setEventHandler { onProgress(Double(export.progress)) }
    timer.resume()
    export.exportAsynchronously {
      timer.cancel()
      ExportJobs.shared.remove(jobId)
      switch export.status {
      case .completed:
        onProgress(1)
        promise.resolve(tracker.found)
      case .cancelled:
        promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"))
      default:
        promise.reject("ERR_BLUR", export.error?.localizedDescription ?? L.tr("Blur-ul a eșuat", "Blurring failed"))
      }
    }
  }
}

/// ZIP minimal, fără compresie (clipurile sunt deja comprimate). Suportă fișiere sub 4 GB.
enum ZipStore {
  private static let table: [UInt32] = (0..<256).map { i -> UInt32 in
    var c = UInt32(i)
    for _ in 0..<8 { c = (c & 1) != 0 ? 0xEDB8_8320 ^ (c >> 1) : c >> 1 }
    return c
  }

  private static func crc(_ data: Data, _ start: UInt32) -> UInt32 {
    var c = start
    data.withUnsafeBytes { (buf: UnsafeRawBufferPointer) in
      for b in buf { c = table[Int((c ^ UInt32(b)) & 0xFF)] ^ (c >> 8) }
    }
    return c
  }

  private static func le16(_ v: Int) -> Data { var x = UInt16(truncatingIfNeeded: v).littleEndian; return Data(bytes: &x, count: 2) }
  private static func le32(_ v: UInt32) -> Data { var x = v.littleEndian; return Data(bytes: &x, count: 4) }

  static func write(entries: [(path: String, name: String)], output: String, jobId: String,
                    onProgress: @escaping (Double) -> Void) throws {
    var cancelled = false
    let lock = NSLock()
    ExportJobs.shared.add(jobId) { lock.lock(); cancelled = true; lock.unlock() }
    defer { ExportJobs.shared.remove(jobId) }
    let isCancelled = { () -> Bool in lock.lock(); defer { lock.unlock() }; return cancelled }

    let fm = FileManager.default
    var sizes: [UInt64] = []
    for e in entries {
      let s = (try fm.attributesOfItem(atPath: e.path)[.size] as? NSNumber)?.uint64Value ?? 0
      if s >= 0xFFFF_FFFF { throw NSError(domain: "Zip", code: 1, userInfo: [NSLocalizedDescriptionKey: L.tr("Fișier prea mare pentru ZIP", "File too large for ZIP")]) }
      sizes.append(s)
    }
    let total = Double(max(1, sizes.reduce(0, +) * 2))
    var done: UInt64 = 0
    let chunk = 1 << 20

    try? fm.removeItem(atPath: output)
    fm.createFile(atPath: output, contents: nil)
    guard let out = FileHandle(forWritingAtPath: output) else {
      throw NSError(domain: "Zip", code: 2, userInfo: [NSLocalizedDescriptionKey: L.tr("Nu pot scrie arhiva", "Can't write the archive")])
    }
    var central = Data()
    var offset: UInt64 = 0
    do {
      for (i, e) in entries.enumerated() {
        // 1) CRC
        var c: UInt32 = 0xFFFF_FFFF
        guard let inp = FileHandle(forReadingAtPath: e.path) else {
          throw NSError(domain: "Zip", code: 3, userInfo: [NSLocalizedDescriptionKey: L.tr("Lipsește \(e.name)", "Missing \(e.name)")])
        }
        while true {
          if isCancelled() { throw CancellationError() }
          let d = inp.readData(ofLength: chunk)
          if d.isEmpty { break }
          c = crc(d, c)
          done += UInt64(d.count)
          onProgress(Double(done) / total)
        }
        inp.closeFile()
        c ^= 0xFFFF_FFFF
        let name = Data(e.name.utf8)
        let size = UInt32(sizes[i])
        if offset >= 0xFFFF_FFFF { throw NSError(domain: "Zip", code: 1, userInfo: [NSLocalizedDescriptionKey: L.tr("Arhivă prea mare", "Archive too large")]) }
        // 2) antetul local + datele
        var local = Data()
        local += le32(0x0403_4B50) + le16(20) + le16(0x0800) + le16(0) + le16(0) + le16(0x21)
        local += le32(c) + le32(size) + le32(size) + le16(name.count) + le16(0) + name
        out.write(local)
        guard let inp2 = FileHandle(forReadingAtPath: e.path) else {
          throw NSError(domain: "Zip", code: 3, userInfo: [NSLocalizedDescriptionKey: L.tr("Lipsește \(e.name)", "Missing \(e.name)")])
        }
        while true {
          if isCancelled() { throw CancellationError() }
          let d = inp2.readData(ofLength: chunk)
          if d.isEmpty { break }
          out.write(d)
          done += UInt64(d.count)
          onProgress(Double(done) / total)
        }
        inp2.closeFile()
        var cd = Data()
        cd += le32(0x0201_4B50) + le16(20) + le16(20) + le16(0x0800) + le16(0) + le16(0) + le16(0x21)
        cd += le32(c) + le32(size) + le32(size) + le16(name.count) + le16(0) + le16(0) + le16(0) + le16(0)
        cd += le32(0) + le32(UInt32(offset)) + name
        central += cd
        offset += UInt64(local.count) + UInt64(size)
      }
      let cdOffset = offset
      out.write(central)
      var end = Data()
      end += le32(0x0605_4B50) + le16(0) + le16(0) + le16(entries.count) + le16(entries.count)
      end += le32(UInt32(central.count)) + le32(UInt32(truncatingIfNeeded: cdOffset)) + le16(0)
      out.write(end)
      out.closeFile()
      onProgress(1)
    } catch {
      out.closeFile()
      try? fm.removeItem(atPath: output)
      throw error
    }
  }
}
