import AVFoundation
import CoreImage
import CoreML
import ExpoModulesCore
import ImageIO

/// O detecție: coordonate 0..1 în imaginea dreaptă, origine sus-stânga (ca pe Android).
struct PlateBox {
  var x1: CGFloat, y1: CGFloat, x2: CGFloat, y2: CGFloat
  var score: Float
  var w: CGFloat { x2 - x1 }
  var h: CGFloat { y2 - y1 }
  var cx: CGFloat { (x1 + x2) / 2 }
  var cy: CGFloat { (y1 + y2) / 2 }

  func iou(_ o: PlateBox) -> CGFloat {
    let ix = max(0, min(x2, o.x2) - max(x1, o.x1))
    let iy = max(0, min(y2, o.y2) - max(y1, o.y1))
    let inter = ix * iy
    let uni = w * h + o.w * o.h - inter
    return uni > 0 ? inter / uni : 0
  }

  static func nms(_ list: [PlateBox], _ iouMax: CGFloat) -> [PlateBox] {
    var keep: [PlateBox] = []
    for d in list.sorted(by: { $0.score > $1.score }) {
      if !keep.contains(where: { $0.iou(d) > iouMax }) { keep.append(d) }
      if keep.count >= 32 { break }
    }
    return keep
  }
}

/// Un context Core Image pe Metal, comun (crearea lui costă).
enum GPU {
  static let ci: CIContext = {
    if let dev = MTLCreateSystemDefaultDevice() {
      return CIContext(mtlDevice: dev, options: [.cacheIntermediates: false])
    }
    return CIContext(options: [.useSoftwareRenderer: false])
  }()
}

/// Detectorul de numere (același YOLOv8n ca pe Android), convertit în Core ML: rulează pe Neural Engine / GPU.
/// Imaginea pentru detector e făcută pe GPU (Core Image pe Metal): rotită, micșorată, cu benzi gri 114.
final class PlateCoreML {
  private let model: MLModel
  private let inputName: String
  let inW: Int
  let inH: Int
  private var pool: CVPixelBufferPool?
  private let gray = CIImage(color: CIColor(red: 114 / 255, green: 114 / 255, blue: 114 / 255))

  private static let lock = NSLock()
  private static var cached: (path: String, model: PlateCoreML)?

  /// Modelul compilat o dată (lângă .mlpackage, ca .mlmodelc) și ținut în memorie.
  static func load(path: String) throws -> PlateCoreML {
    lock.lock()
    defer { lock.unlock() }
    if let c = cached, c.path == path { return c.model }
    let src = URL(fileURLWithPath: path)
    let compiled = src.deletingPathExtension().appendingPathExtension("mlmodelc")
    let fm = FileManager.default
    if !fm.fileExists(atPath: compiled.path) {
      let tmp = try MLModel.compileModel(at: src)
      try? fm.removeItem(at: compiled)
      try fm.moveItem(at: tmp, to: compiled)
    }
    let cfg = MLModelConfiguration()
    cfg.computeUnits = .all
    let m = try PlateCoreML(model: MLModel(contentsOf: compiled, configuration: cfg))
    cached = (path, m)
    return m
  }

  private init(model: MLModel) throws {
    self.model = model
    guard let entry = model.modelDescription.inputDescriptionsByName.first(where: { $0.value.type == .image }),
          let c = entry.value.imageConstraint else {
      throw NSError(domain: "PlateBlur", code: 10, userInfo: [NSLocalizedDescriptionKey: L.tr("Modelul de numere nu are intrare de imagine", "The plate model has no image input")])
    }
    inputName = entry.key
    inW = c.pixelsWide
    inH = c.pixelsHigh
  }

  private func buffer() -> CVPixelBuffer? {
    if pool == nil {
      let attrs: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: inW,
        kCVPixelBufferHeightKey as String: inH,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
      ]
      CVPixelBufferPoolCreate(nil, nil, attrs as CFDictionary, &pool)
    }
    guard let pool else { return nil }
    var pb: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pb)
    return pb
  }

  /// Numerele din imaginea dreaptă `image` (extent cu originea în 0,0).
  func detect(_ image: CIImage, threshold: Float) -> [PlateBox] {
    let iw = image.extent.width
    let ih = image.extent.height
    guard iw > 1, ih > 1, let pb = buffer() else { return [] }
    let scale = min(CGFloat(inW) / iw, CGFloat(inH) / ih)
    let padX = (CGFloat(inW) - iw * scale) / 2
    let padY = (CGFloat(inH) - ih * scale) / 2
    let fitted = image
      .transformed(by: CGAffineTransform(scaleX: scale, y: scale))
      .transformed(by: CGAffineTransform(translationX: padX, y: padY))
      .composited(over: gray)
      .cropped(to: CGRect(x: 0, y: 0, width: inW, height: inH))
    GPU.ci.render(fitted, to: pb, bounds: CGRect(x: 0, y: 0, width: inW, height: inH), colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
    guard let input = try? MLDictionaryFeatureProvider(dictionary: [inputName: MLFeatureValue(pixelBuffer: pb)]),
          let out = try? model.prediction(from: input) else { return [] }
    var arr: MLMultiArray?
    for name in out.featureNames {
      if let a = out.featureValue(for: name)?.multiArrayValue { arr = a; break }
    }
    guard let a = arr, a.shape.count == 3 else { return [] }
    let d1 = a.shape[1].intValue
    let d2 = a.shape[2].intValue
    let chFirst = d1 < d2
    let channels = chFirst ? d1 : d2
    let count = chFirst ? d2 : d1
    guard channels >= 5 else { return [] }
    let s1 = a.strides[1].intValue
    let s2 = a.strides[2].intValue
    let value: (Int) -> Float
    switch a.dataType {
    case .float32:
      let p = a.dataPointer.bindMemory(to: Float32.self, capacity: a.count)
      value = { p[$0] }
    case .float16:
      let p = a.dataPointer.bindMemory(to: Float16.self, capacity: a.count)
      value = { Float(p[$0]) }
    case .double:
      let p = a.dataPointer.bindMemory(to: Double.self, capacity: a.count)
      value = { Float(p[$0]) }
    default:
      return []
    }
    func at(_ c: Int, _ k: Int) -> Float { chFirst ? value(c * s1 + k * s2) : value(k * s1 + c * s2) }
    var found: [PlateBox] = []
    for k in 0..<count {
      var score: Float = 0
      for c in 4..<channels { score = max(score, at(c, k)) }
      if score < threshold { continue }
      var cx = CGFloat(at(0, k)), cy = CGFloat(at(1, k)), bw = CGFloat(at(2, k)), bh = CGFloat(at(3, k))
      if cx <= 2, cy <= 2, bw <= 2, bh <= 2 {
        cx *= CGFloat(inW); cy *= CGFloat(inH); bw *= CGFloat(inW); bh *= CGFloat(inH)
      }
      // intrarea are rândul 0 sus; benzile gri sunt egale sus/jos și stânga/dreapta
      let x1 = ((cx - bw / 2 - padX) / scale) / iw
      let y1 = ((cy - bh / 2 - padY) / scale) / ih
      let x2 = ((cx + bw / 2 - padX) / scale) / iw
      let y2 = ((cy + bh / 2 - padY) / scale) / ih
      if x2 <= x1 || y2 <= y1 { continue }
      found.append(PlateBox(x1: max(0, x1), y1: max(0, y1), x2: min(1, x2), y2: min(1, y2), score: score))
    }
    return PlateBox.nms(found, 0.45)
  }
}

/// Urmărirea offline (avem detecțiile din tot clipul înainte de randare): același algoritm ca PlateTracker.kt.
final class PlateTrackOffline {
  private struct Obs { let frame: Int; let d: PlateBox }
  private final class Track {
    var obs: [Obs] = []
    var strongHits = 0
    var last: Obs { obs[obs.count - 1] }

    func predict(_ f: Int) -> PlateBox {
      let a = obs[obs.count - 1]
      if obs.count < 2 { return a.d }
      let b = obs[obs.count - 2]
      let dt = CGFloat(max(1, a.frame - b.frame))
      let k = CGFloat(f - a.frame) / dt
      let dx = (a.d.cx - b.d.cx) * k
      let dy = (a.d.cy - b.d.cy) * k
      return PlateBox(x1: a.d.x1 + dx, y1: a.d.y1 + dy, x2: a.d.x2 + dx, y2: a.d.y2 + dy, score: a.d.score)
    }

    func velocity() -> (CGFloat, CGFloat) {
      if obs.count < 2 { return (0, 0) }
      let a = obs[obs.count - 1]
      let b = obs[max(0, obs.count - 6)]
      let dt = CGFloat(max(1, a.frame - b.frame))
      return ((a.d.cx - b.d.cx) / dt, (a.d.cy - b.d.cy) / dt)
    }
  }

  private let strong: Float
  private let maxGap: Int
  private let pad: Int
  private let marginX: CGFloat
  private let marginY: CGFloat
  private var active: [Track] = []
  private var done: [Track] = []
  private var frames = 0

  init(strong: Float = 0.25, maxGap: Int = 30, pad: Int = 8, marginX: CGFloat = 0.30, marginY: CGFloat = 0.60) {
    self.strong = strong
    self.maxGap = maxGap
    self.pad = pad
    self.marginX = marginX
    self.marginY = marginY
  }

  func add(_ frame: Int, _ dets: [PlateBox]) {
    frames = max(frames, frame + 1)
    active.removeAll { t in
      if frame - t.last.frame > maxGap { done.append(t); return true }
      return false
    }
    var cands: [(t: Track, i: Int, cost: CGFloat)] = []
    for t in active {
      let p = t.predict(frame)
      for (i, d) in dets.enumerated() {
        let iou = p.iou(d)
        let dist = max(abs(p.cx - d.cx) / max(p.w, d.w), abs(p.cy - d.cy) / max(p.h, d.h))
        let ratio = max(p.w, d.w) / max(1e-6, min(p.w, d.w))
        if ratio > 2.5 { continue }
        let gap = frame - t.last.frame
        let maxDist = 1.5 + 0.1 * CGFloat(gap)
        if iou >= 0.1 || dist <= maxDist { cands.append((t, i, iou > 0 ? 1 - iou : 1 + dist)) }
      }
    }
    cands.sort { $0.cost < $1.cost }
    var usedT = Set<ObjectIdentifier>()
    var usedD = Set<Int>()
    for c in cands {
      let id = ObjectIdentifier(c.t)
      if usedT.contains(id) || usedD.contains(c.i) { continue }
      usedT.insert(id)
      usedD.insert(c.i)
      c.t.obs.append(Obs(frame: frame, d: dets[c.i]))
      if dets[c.i].score >= strong { c.t.strongHits += 1 }
    }
    for (i, d) in dets.enumerated() where !usedD.contains(i) && d.score >= strong {
      let t = Track()
      t.obs.append(Obs(frame: frame, d: d))
      t.strongHits = 1
      active.append(t)
    }
  }

  var trackCount: Int { (done + active).filter { $0.strongHits >= 1 }.count }

  /// Cutiile de acoperit pentru fiecare cadru (0..1, sus-stânga), cu marginea de siguranță.
  func result(_ total: Int) -> [[PlateBox]] {
    let n = max(total, frames)
    var lists = [[PlateBox]](repeating: [], count: n)
    func put(_ f: Int, _ d: PlateBox) {
      if f < 0 || f >= n { return }
      let mx = d.w * marginX / 2
      let my = d.h * marginY / 2
      lists[f].append(PlateBox(x1: max(0, d.x1 - mx), y1: max(0, d.y1 - my), x2: min(1, d.x2 + mx), y2: min(1, d.y2 + my), score: d.score))
    }
    func lerp(_ a: PlateBox, _ b: PlateBox, _ k: CGFloat) -> PlateBox {
      PlateBox(x1: a.x1 + (b.x1 - a.x1) * k, y1: a.y1 + (b.y1 - a.y1) * k, x2: a.x2 + (b.x2 - a.x2) * k, y2: a.y2 + (b.y2 - a.y2) * k, score: min(a.score, b.score))
    }
    for t in done + active where t.strongHits >= 1 {
      let first = t.obs[0]
      for f in (first.frame - pad)..<first.frame { put(f, first.d) }
      for i in t.obs.indices {
        let a = t.obs[i]
        put(a.frame, a.d)
        if i + 1 < t.obs.count {
          let b = t.obs[i + 1]
          let gap = b.frame - a.frame
          if gap > 1 {
            for f in (a.frame + 1)..<b.frame { put(f, lerp(a.d, b.d, CGFloat(f - a.frame) / CGFloat(gap))) }
          }
        }
      }
      let last = t.last
      let (vx, vy) = t.velocity()
      if pad > 0 {
        for j in 1...pad {
          let d = last.d
          let k = CGFloat(j)
          put(last.frame + j, PlateBox(x1: d.x1 + vx * k, y1: d.y1 + vy * k, x2: d.x2 + vx * k, y2: d.y2 + vy * k, score: d.score))
        }
      }
    }
    return lists
  }
}

enum Mosaic {
  /// Mozaic 6×2 pe fiecare dreptunghi (pixeli Core Image, origine jos-stânga): media reală pe pătrat (Lanczos).
  static func apply(_ image: CIImage, rects: [CGRect]) -> CIImage {
    let e = image.extent
    var out = image
    for raw in rects {
      let r = raw.integral.intersection(e)
      if r.isNull || r.width < 2 || r.height < 2 { continue }
      let region = image.cropped(to: r).transformed(by: CGAffineTransform(translationX: -r.minX, y: -r.minY)).clampedToExtent()
      let small = region
        .applyingFilter("CILanczosScaleTransform", parameters: [
          kCIInputScaleKey: 2 / r.height,
          kCIInputAspectRatioKey: (6 / r.width) / (2 / r.height),
        ])
        .cropped(to: CGRect(x: 0, y: 0, width: 6, height: 2))
      let big = small.samplingNearest()
        .transformed(by: CGAffineTransform(scaleX: r.width / 6, y: r.height / 2))
        .transformed(by: CGAffineTransform(translationX: r.minX, y: r.minY))
        .cropped(to: r)
      out = big.composited(over: out)
    }
    return out.cropped(to: e)
  }

  /// cutii 0..1 sus-stânga -> dreptunghiuri în pixelii imaginii (jos-stânga)
  static func rects(_ boxes: [PlateBox], in e: CGRect) -> [CGRect] {
    boxes.map { b in
      CGRect(x: e.minX + b.x1 * e.width, y: e.minY + (1 - b.y2) * e.height, width: b.w * e.width, height: b.h * e.height)
    }
  }
}

private func orientation(of t: CGAffineTransform) -> CGImagePropertyOrientation {
  let deg = Int((atan2(t.b, t.a) * 180 / .pi).rounded())
  switch (deg + 360) % 360 {
  case 90: return .right
  case 180: return .down
  case 270: return .left
  default: return .up
  }
}

private func upright(_ pb: CVPixelBuffer, _ o: CGImagePropertyOrientation) -> CIImage {
  let img = CIImage(cvPixelBuffer: pb).oriented(o)
  return img.transformed(by: CGAffineTransform(translationX: -img.extent.minX, y: -img.extent.minY))
}

private func fail(_ message: String) -> NSError {
  NSError(domain: "PlateBlur", code: 20, userInfo: [NSLocalizedDescriptionKey: message])
}

/**
 * Clip cu numerele pixelate, în două treceri, totul pe GPU / Neural Engine:
 * 1. AVAssetReader → cadrul (IOSurface) → Core Image pe Metal îl rotește și îl micșorează la intrarea
 *    detectorului → Core ML. Fără CGImage, fără copii ale cadrului întreg pe procesor. Apoi urmărirea
 *    offline umple golurile și prelungește pistele.
 * 2. AVAssetReader → Core Image (rotire + mozaic 6×2 pe cutii) randat direct în buffer-ele encoderului →
 *    AVAssetWriter (H.264, bitrate controlat), sunetul copiat fără re-encodare.
 * „fast” (Telegram): detectorul la fiecare al 3-lea cadru. Fără model descărcat: recunoașterea de text (Vision) la ~4/s.
 */
enum VideoPlateBlur {
  static let maxShortSide: CGFloat = 1080
  static let maxBitrate = 16_000_000

  static func run(input: String, output: String, jobId: String, modelPath: String?, fast: Bool, bitrate: Int,
                  onProgress: @escaping (Double) -> Void, promise: Promise) {
    let flag = CancelFlag()
    ExportJobs.shared.add(jobId) { flag.set() }
    DispatchQueue.global(qos: .userInitiated).async {
      defer { ExportJobs.shared.remove(jobId) }
      do {
        let found = try blur(input: input, output: output, modelPath: modelPath, fast: fast, bitrate: bitrate, flag: flag, onProgress: onProgress)
        onProgress(1)
        promise.resolve(found)
      } catch {
        try? FileManager.default.removeItem(atPath: output)
        if flag.isSet {
          promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"))
        } else {
          promise.reject("ERR_BLUR", error.localizedDescription)
        }
      }
    }
  }

  private static func blur(input: String, output: String, modelPath: String?, fast: Bool, bitrate: Int,
                           flag: CancelFlag, onProgress: @escaping (Double) -> Void) throws -> Int {
    let asset = AVURLAsset(url: URL(fileURLWithPath: input))
    guard let track = asset.tracks(withMediaType: .video).first else {
      throw fail(L.tr("Clipul nu are pistă video", "The clip has no video track"))
    }
    let dur = max(0.1, CMTimeGetSeconds(asset.duration))
    let orient = orientation(of: track.preferredTransform)
    var detector: PlateCoreML?
    if let modelPath, FileManager.default.fileExists(atPath: modelPath) {
      do {
        detector = try PlateCoreML.load(path: modelPath)
      } catch {
        NSLog("DashcamPlateBlur: modelul Core ML nu s-a încărcat, trec pe OCR: \(error)")
      }
    }
    let readSettings: [String: Any] = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
      kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
    ]

    // ---- trecerea 1: detecție + urmărire ----
    let tracker = PlateTrackOffline()
    var times: [Double] = []
    do {
      let reader = try AVAssetReader(asset: asset)
      let out = AVAssetReaderTrackOutput(track: track, outputSettings: readSettings)
      out.alwaysCopiesSampleData = false
      reader.add(out)
      guard reader.startReading() else { throw reader.error ?? fail(L.tr("Nu pot citi clipul", "Can't read the clip")) }
      let stride = detector == nil ? 8 : (fast ? 3 : 1)
      var idx = 0
      var lastP = Date.distantPast
      while let sb = out.copyNextSampleBuffer() {
        if flag.isSet { reader.cancelReading(); throw CancellationError() }
        guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
        let t = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))
        if idx % stride == 0 {
          autoreleasepool {
            let img = upright(pb, orient)
            let dets: [PlateBox]
            if let detector {
              dets = detector.detect(img, threshold: 0.12)
            } else {
              // OCR: dreptunghiuri jos-stânga -> sus-stânga, scor „sigur”
              dets = PlateBlur.detect(img).map { r in PlateBox(x1: r.minX, y1: 1 - r.maxY, x2: r.maxX, y2: 1 - r.minY, score: 1) }
            }
            tracker.add(idx, dets)
          }
        }
        times.append(t)
        idx += 1
        if Date().timeIntervalSince(lastP) > 0.3 {
          lastP = Date()
          onProgress(0.5 * min(1, max(0, t / dur)))
        }
      }
      if reader.status == .failed { throw reader.error ?? fail(L.tr("Nu pot citi clipul", "Can't read the clip")) }
    }
    if times.isEmpty { throw fail(L.tr("Nu pot citi cadrele clipului", "Can't read the clip's frames")) }
    let boxes = tracker.result(times.count)
    let found = tracker.trackCount
    onProgress(0.5)

    // ---- trecerea 2: mozaic pe GPU + encodare ----
    let reader = try AVAssetReader(asset: asset)
    let vOut = AVAssetReaderTrackOutput(track: track, outputSettings: readSettings)
    vOut.alwaysCopiesSampleData = false
    reader.add(vOut)
    var aOut: AVAssetReaderTrackOutput? = nil
    let audio = asset.tracks(withMediaType: .audio).first
    if let audio {
      let o = AVAssetReaderTrackOutput(track: audio, outputSettings: nil)
      o.alwaysCopiesSampleData = false
      if reader.canAdd(o) { reader.add(o); aOut = o }
    }

    let natural = track.naturalSize
    let rotated = orient == .right || orient == .left
    let upW = rotated ? natural.height : natural.width
    let upH = rotated ? natural.width : natural.height
    let k = min(1, maxShortSide / max(1, min(upW, upH)))
    let outW = Int((upW * k / 2).rounded()) * 2
    let outH = Int((upH * k / 2).rounded()) * 2
    let srcRate = Int(track.estimatedDataRate)
    let br = bitrate > 0 ? bitrate : (srcRate > 0 ? min(srcRate * 7 / 5, maxBitrate) : maxBitrate)

    let outURL = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: outURL)
    let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let vIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: outW,
      AVVideoHeightKey: outH,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: br,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      ] as [String: Any],
    ])
    vIn.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: vIn, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: outW,
      kCVPixelBufferHeightKey as String: outH,
      kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
    ])
    writer.add(vIn)
    var aIn: AVAssetWriterInput?
    if aOut != nil, let audio, let fmt = audio.formatDescriptions.first {
      let i = AVAssetWriterInput(mediaType: .audio, outputSettings: nil, sourceFormatHint: (fmt as! CMFormatDescription))
      i.expectsMediaDataInRealTime = false
      if writer.canAdd(i) { writer.add(i); aIn = i }
    }
    // sunet într-un format pe care MP4 nu-l primește fără re-encodare: îl citim și îl aruncăm (cititorul
    // nu trebuie lăsat cu o pistă necitită), clipul pleacă fără sunet
    guard reader.startReading() else { throw reader.error ?? fail(L.tr("Nu pot citi clipul", "Can't read the clip")) }
    guard writer.startWriting() else { throw writer.error ?? fail(L.tr("Nu pot scrie clipul", "Can't write the clip")) }

    var started = false
    var vDone = false
    var aDone = aOut == nil
    var idx = 0
    var lastP = Date.distantPast
    let cs = CGColorSpace(name: CGColorSpace.sRGB)
    let outRect = CGRect(x: 0, y: 0, width: outW, height: outH)

    func boxesAt(_ t: Double) -> [PlateBox] {
      // cadrul cu timpul cel mai apropiat + vecinii lui la cel mult 50 ms (ca PlateBoxes.at pe Android)
      var lo = 0, hi = times.count - 1
      while lo < hi {
        let mid = (lo + hi) / 2
        if times[mid] < t { lo = mid + 1 } else { hi = mid }
      }
      let i = (lo > 0 && abs(times[lo - 1] - t) <= abs(times[lo] - t)) ? lo - 1 : lo
      var near: [PlateBox] = []
      for j in max(0, i - 1)...min(times.count - 1, i + 1) {
        if j != i && abs(times[j] - t) > 0.05 { continue }
        near += boxes[j]
      }
      return near
    }

    func nearFrame(_ i: Int) -> [PlateBox] {
      var near = boxes[i]
      if i > 0, abs(times[i - 1] - times[i]) <= 0.05 { near += boxes[i - 1] }
      if i + 1 < boxes.count, abs(times[i + 1] - times[i]) <= 0.05 { near += boxes[i + 1] }
      return near
    }

    while !vDone || !aDone {
      if flag.isSet {
        reader.cancelReading()
        writer.cancelWriting()
        throw CancellationError()
      }
      var progressed = false
      if !vDone && vIn.isReadyForMoreMediaData {
        if let sb = vOut.copyNextSampleBuffer() {
          progressed = true
          let pts = CMSampleBufferGetPresentationTimeStamp(sb)
          if !started {
            writer.startSession(atSourceTime: pts)
            started = true
          }
          if let pb = CMSampleBufferGetImageBuffer(sb), let pool = adaptor.pixelBufferPool {
            var dst: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &dst)
            if let dst {
              autoreleasepool {
                let t = CMTimeGetSeconds(pts)
                var img = upright(pb, orient)
                if k < 1 { img = img.transformed(by: CGAffineTransform(scaleX: CGFloat(outW) / img.extent.width, y: CGFloat(outH) / img.extent.height)) }
                let b = idx < boxes.count && times.indices.contains(idx) && abs(times[idx] - t) < 0.001 ? nearFrame(idx) : boxesAt(t)
                if !b.isEmpty { img = Mosaic.apply(img, rects: Mosaic.rects(b, in: img.extent)) }
                GPU.ci.render(img, to: dst, bounds: outRect, colorSpace: cs)
              }
              if !adaptor.append(dst, withPresentationTime: pts) {
                throw writer.error ?? fail(L.tr("Encodarea a eșuat", "Encoding failed"))
              }
            }
          }
          idx += 1
          let t = CMTimeGetSeconds(pts)
          if Date().timeIntervalSince(lastP) > 0.3 {
            lastP = Date()
            onProgress(0.5 + 0.5 * min(1, max(0, t / dur)))
          }
        } else {
          vDone = true
          vIn.markAsFinished()
          progressed = true
        }
      }
      if !aDone, let aOut, aIn?.isReadyForMoreMediaData ?? true {
        if let sb = aOut.copyNextSampleBuffer() {
          if started, let aIn { aIn.append(sb) }
        } else {
          aDone = true
          aIn?.markAsFinished()
        }
        progressed = true
      }
      if !progressed { usleep(1000) }
    }

    if reader.status == .failed { throw reader.error ?? fail(L.tr("Nu pot citi clipul", "Can't read the clip")) }
    let sem = DispatchSemaphore(value: 0)
    writer.finishWriting { sem.signal() }
    sem.wait()
    if writer.status != .completed { throw writer.error ?? fail(L.tr("Encodarea a eșuat", "Encoding failed")) }
    return found
  }
}
