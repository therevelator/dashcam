import AVFoundation
import CoreImage
import ExpoModulesCore
import OSLog
import Security
import UIKit

struct TrimOptions: Record {
  @Field var startMs: Double = 0
  @Field var endMs: Double = 0
  @Field var maxShortSide: Int = 720
  @Field var bitrate: Int = 3_500_000
}

struct ZipEntryRecord: Record {
  @Field var path: String = ""
  @Field var name: String = ""
}

struct StampOptions: Record {
  @Field var startMs: Double = 0
  @Field var times: [Double] = []
  @Field var lats: [Double] = []
  @Field var lons: [Double] = []
  @Field var speeds: [Double] = []
  @Field var mph: Bool = false
  @Field var label: String = ""
  @Field var signTimes: [Double] = []
  @Field var signLabels: [String] = []
  /// overlay-ul complet, calculat în JS câte unul pe secundă (gol = ștampila simplă)
  @Field var frameLines: [String] = []
  @Field var frameLimits: [Int] = []
  @Field var frameOver: [Bool] = []
}

/// Textul ștampilei pentru un moment din clip.
final class StampText {
  let opts: StampOptions
  private let formatter: DateFormatter

  init(_ opts: StampOptions) {
    self.opts = opts
    formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "dd.MM.yyyy  HH:mm:ss"
  }

  private func at<T>(_ arr: [T], _ sec: Int) -> T? {
    arr.isEmpty ? nil : arr[min(max(sec, 0), arr.count - 1)]
  }

  /// limita de viteză de desenat ca semn rotund la secunda dată (0 = niciuna)
  func limit(atSecond sec: Int) -> Int { at(opts.frameLimits, sec) ?? 0 }

  /// viteza e peste limită la secunda dată
  func over(atSecond sec: Int) -> Bool { at(opts.frameOver, sec) ?? false }

  func text(atSecond sec: Int) -> String { at(opts.frameLines, sec) ?? line(atSecond: sec) }

  func line(atSecond sec: Int) -> String {
    let t = opts.startMs + Double(sec) * 1000
    var parts: [String] = []
    if !opts.label.isEmpty { parts.append(opts.label) }
    parts.append(formatter.string(from: Date(timeIntervalSince1970: t / 1000)))
    var idx = -1
    for (k, time) in opts.times.enumerated() {
      if time <= t + 500 { idx = k } else { break }
    }
    if idx >= 0, t - opts.times[idx] < 10_000 {
      let spd = opts.speeds[idx]
      if spd >= 0 {
        let v = opts.mph ? spd * 2.23694 : spd * 3.6
        parts.append("\(Int(v.rounded())) \(opts.mph ? "mph" : "km/h")")
      }
      let lat = opts.lats[idx]
      let lon = opts.lons[idx]
      parts.append(String(format: "%.5f%@ %.5f%@", abs(lat), lat >= 0 ? "N" : "S", abs(lon), lon >= 0 ? "E" : "W"))
    } else {
      parts.append("GPS --")
    }
    // ultimul semn de circulație văzut, cât timp e proaspăt (20 s)
    var sidx = -1
    for (k, time) in opts.signTimes.enumerated() {
      if time <= t + 500 { sidx = k } else { break }
    }
    if sidx >= 0, sidx < opts.signLabels.count, t - opts.signTimes[sidx] < 20_000 {
      parts.append("[\(opts.signLabels[sidx])]")
    }
    return parts.joined(separator: "   ")
  }
}

/// Imaginea ștampilei pentru secunda curentă; handler-ul Core Image rulează pe alt thread, deci cu lock.
final class StampCache: @unchecked Sendable {
  private let text: StampText
  private let lock = NSLock()
  private var sec = Int.min
  private var cached: CIImage?

  init(_ text: StampText) {
    self.text = text
  }

  func image(atSecond s: Int, frameHeight: CGFloat) -> CIImage? {
    lock.lock()
    defer { lock.unlock() }
    if s != sec || cached == nil {
      sec = s
      cached = StampRenderer.renderStamp(
        text.text(atSecond: s), limit: text.limit(atSecond: s), over: text.over(atSecond: s), frameHeight: frameHeight)
    }
    return cached
  }
}

public class DashcamStorageModule: Module {
  private var routeObserver: NSObjectProtocol?
  private var actionObserver: NSObjectProtocol?

  private func bluetoothDevices() -> [String] {
    let bt: Set<AVAudioSession.Port> = [.bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .carAudio]
    let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
    return Array(Set(outputs.filter { bt.contains($0.portType) }.map { $0.portName }))
  }

  public func definition() -> ModuleDefinition {
    Name("DashcamStorage")

    Events("onAudioDevicesChanged", "onQuickAction", "onExportProgress", "onBackgroundLocation")

    // ---- telemetria în fundal (BackgroundKeeper); textele notificării sunt doar pentru Android ----
    Function("keepAliveStart") { (_: String, _: String, _: String?) in
      DispatchQueue.main.async { [weak self] in
        BackgroundKeeper.shared.onLocation = { self?.sendEvent("onBackgroundLocation", $0) }
        BackgroundKeeper.shared.start()
      }
    }
    Function("keepAliveRest") { DispatchQueue.main.async { BackgroundKeeper.shared.rest() } }
    Function("keepAliveStop") { DispatchQueue.main.async { BackgroundKeeper.shared.stop() } }
    Function("keepAliveRunning") { () -> Bool in BackgroundKeeper.shared.running }

    Function("setLanguage") { (lang: String) in L.en = lang != "ro" }

    Function("getVolumes") { () -> [[String: Any]] in
      return []
    }

    Function("getBluetoothAudioDevices") { () -> [String] in
      return self.bluetoothDevices()
    }

    Function("setWidgetRecording") { (_: Bool) in
    }

    Function("takePendingAction") { () -> String? in
      let a = DashcamAppDelegate.pendingAction
      DashcamAppDelegate.pendingAction = nil
      return a
    }

    OnStartObserving {
      if self.routeObserver == nil {
        self.routeObserver = NotificationCenter.default.addObserver(
          forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
          guard let self else { return }
          self.sendEvent("onAudioDevicesChanged", ["devices": self.bluetoothDevices()])
        }
      }
      if self.actionObserver == nil {
        self.actionObserver = NotificationCenter.default.addObserver(
          forName: DashcamAppDelegate.actionNotification, object: nil, queue: .main
        ) { [weak self] note in
          guard let self, let action = note.object as? String else { return }
          DashcamAppDelegate.pendingAction = nil
          self.sendEvent("onQuickAction", ["action": action])
        }
      }
    }

    OnStopObserving {
      if let o = self.routeObserver { NotificationCenter.default.removeObserver(o) }
      if let o = self.actionObserver { NotificationCenter.default.removeObserver(o) }
      self.routeObserver = nil
      self.actionObserver = nil
    }

    // orientarea REALĂ a interfeței (scena ferestrei), după rotire. expo-screen-orientation o
    // deduce din orientarea telefonului (UIDevice), care e „unknown” / „face up” cu telefonul
    // în suport sau culcat, și atunci landscape-ul ieșea ghicit, uneori invers (imagine cu susul în jos).
    AsyncFunction("interfaceOrientation") { (promise: Promise) in
      DispatchQueue.main.async {
        // SceneGeometry (ExpoModulesCore) citește effectiveGeometry (interfaceOrientation e depreciat din iOS 26)
        switch SceneGeometry.interfaceOrientation() {
        case .portrait: promise.resolve("portrait")
        case .portraitUpsideDown: promise.resolve("portraitUpsideDown")
        case .landscapeLeft: promise.resolve("landscapeLeft")
        case .landscapeRight: promise.resolve("landscapeRight")
        default: promise.resolve("unknown")
        }
      }
    }

    // imaginea mică a camerei (luminanță), pentru expunerea Auto; vezi LumaRequest
    AsyncFunction("previewLuma") { (maxW: Int, promise: Promise) in
      LumaRequest.run(maxW: min(640, max(16, maxW))) { promise.resolve($0) }
    }

    // jurnalul sistemului pentru aplicația noastră; iOS îl dă doar de la pornirea curentă
    AsyncFunction("debugNativeLog") { (maxLines: Int, level: String) -> String in
      let store = try OSLogStore(scope: .currentProcessIdentifier)
      let from = store.position(date: Date().addingTimeInterval(-3600))
      let fmt = DateFormatter()
      fmt.locale = Locale(identifier: "en_US_POSIX")
      fmt.dateFormat = "MM-dd HH:mm:ss.SSS"
      var lines: [String] = []
      for case let e as OSLogEntryLog in try store.getEntries(at: from) {
        if level == "W" && e.level.rawValue < OSLogEntryLog.Level.error.rawValue { continue }
        lines.append("\(fmt.string(from: e.date)) \(e.level.rawValue) \(e.subsystem) \(e.composedMessage)")
      }
      return lines.suffix(maxLines).joined(separator: "\n")
    }

    // captura ecranului cu tot overlay-ul (dublu tap); vezi ScreenCapture.swift
    AsyncFunction("captureScreen") { (output: String, quality: Int, cameraImage: String?, promise: Promise) in
      DispatchQueue.main.async {
        do {
          promise.resolve(try ScreenCapture.capture(output: output, quality: quality, cameraImage: cameraImage))
        } catch {
          promise.reject("ERR_SCREENSHOT", error.localizedDescription)
        }
      }
    }

    Function("blurVideoSupported") { () -> Bool in
      return true
    }

    /// Overlay pe poză: rândurile de text jos în stânga (+ limita de viteză ca semn).
    AsyncFunction("stampPhoto") { (input: String, output: String, lines: [String], limit: Int, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          promise.resolve(try PhotoStamp.run(input: input, output: output, lines: lines, limit: limit))
        } catch {
          promise.reject("ERR_STAMP_PHOTO", error.localizedDescription)
        }
      }
    }

    AsyncFunction("blurPlatesImage") { (input: String, output: String, modelPath: String?, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let count = try PlateBlur.photo(input: input, output: output, modelPath: modelPath)
          promise.resolve(count)
        } catch {
          promise.reject("ERR_BLUR", error.localizedDescription)
        }
      }
    }

    // modelPath = detectorul Core ML (.mlpackage descărcat de platesModel.ts); null = OCR (Vision)
    AsyncFunction("blurPlatesVideo") { (input: String, output: String, jobId: String, modelPath: String?, promise: Promise) in
      VideoPlateBlur.run(input: input, output: output, jobId: jobId, modelPath: modelPath, fast: false, bitrate: 0, onProgress: { [weak self] p in
        self?.sendEvent("onExportProgress", ["jobId": jobId, "progress": min(1, max(0, p))])
      }, promise: promise)
    }

    /// fast = detectorul la fiecare al 3-lea cadru (copiile pentru Telegram); bitrate 0 = după original
    AsyncFunction("blurPlatesVideoMode") { (input: String, output: String, jobId: String, modelPath: String?, fast: Bool, bitrate: Int, promise: Promise) in
      VideoPlateBlur.run(input: input, output: output, jobId: jobId, modelPath: modelPath, fast: fast, bitrate: bitrate, onProgress: { [weak self] p in
        self?.sendEvent("onExportProgress", ["jobId": jobId, "progress": min(1, max(0, p))])
      }, promise: promise)
    }

    /// iOS nu dă temperatura bateriei; starea termică: 0 normal, 1 caldă, 3 serioasă, 4 critică (ca pe Android)
    Function("getThermal") { () -> [String: Int] in
      let map: [ProcessInfo.ThermalState: Int] = [.nominal: 0, .fair: 1, .serious: 3, .critical: 5]
      return ["status": map[ProcessInfo.processInfo.thermalState] ?? 0]
    }

    AsyncFunction("scanPlates") { (input: String, jobId: String, promise: Promise) in
      PlateScan.run(input: input, jobId: jobId, onProgress: { [weak self] p in
        self?.sendEvent("onExportProgress", ["jobId": jobId, "progress": min(1, max(0, p))])
      }, promise: promise)
    }

    AsyncFunction("muteVideo") { (input: String, output: String, promise: Promise) in
      VideoMute.run(input: input, output: output) { err in
        if let err { promise.reject("ERR_MUTE", err.localizedDescription) } else { promise.resolve(output) }
      }
    }

    // cheia de semnare a telefonului (vezi EvidenceKey)
    AsyncFunction("evidenceKey") { () -> [String: Any] in try EvidenceKey.info() }
    AsyncFunction("evidenceSign") { (text: String) -> String in try EvidenceKey.sign(text) }

    AsyncFunction("zipFiles") { (entries: [ZipEntryRecord], output: String, jobId: String, promise: Promise) in
      let list = entries.map { (path: $0.path, name: $0.name) }
      DispatchQueue.global(qos: .userInitiated).async { [weak self] in
        var last = -1.0
        do {
          try ZipStore.write(entries: list, output: output, jobId: jobId) { p in
            if p - last >= 0.01 || p >= 1 {
              last = p
              self?.sendEvent("onExportProgress", ["jobId": jobId, "progress": min(1, max(0, p))])
            }
          }
          promise.resolve(output)
        } catch is CancellationError {
          promise.reject("ERR_CANCELLED", L.tr("Anulat", "Cancelled"))
        } catch {
          promise.reject("ERR_ZIP", error.localizedDescription)
        }
      }
    }

    Function("cancelExport") { (jobId: String) in
      ExportJobs.shared.cancel(jobId)
    }

    Function("setSecureValue") { (key: String, value: String) -> Bool in
      guard let data = value.data(using: .utf8) else { return false }
      let service = "ro.irongate.dashcam.secure"
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: key,
      ]
      SecItemDelete(query as CFDictionary)
      var add = query
      add[kSecValueData as String] = data
      add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
      return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    Function("getSecureValue") { (key: String) -> String? in
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "ro.irongate.dashcam.secure",
        kSecAttrAccount as String: key,
        kSecReturnData as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne,
      ]
      var item: CFTypeRef?
      let status = SecItemCopyMatching(query as CFDictionary, &item)
      guard status == errSecSuccess, let data = item as? Data else { return nil }
      return String(data: data, encoding: .utf8)
    }

    Function("deleteSecureValue") { (key: String) -> Bool in
      let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "ro.irongate.dashcam.secure",
        kSecAttrAccount as String: key,
      ]
      let status = SecItemDelete(query as CFDictionary)
      return status == errSecSuccess || status == errSecItemNotFound
    }

    AsyncFunction("stampVideo") { (input: String, output: String, opts: StampOptions, promise: Promise) in
      StampRenderer.stamp(input: input, output: output, opts: opts, promise: promise)
    }

    // bucată din clip, micșorată (pentru Telegram); bitrate-ul îl alege presetul de 720p
    AsyncFunction("trimVideo") { (input: String, output: String, opts: TrimOptions, promise: Promise) in
      let startMs = opts.startMs
      let endMs = opts.endMs
      let maxShortSide = opts.maxShortSide
      let asset = AVURLAsset(url: URL(fileURLWithPath: input))
      let outURL = URL(fileURLWithPath: output)
      try? FileManager.default.removeItem(at: outURL)
      let preset = maxShortSide <= 540 ? AVAssetExportPreset960x540 : AVAssetExportPreset1280x720
      guard let export = AVAssetExportSession(asset: asset, presetName: preset) else {
        promise.reject("ERR_TRIM", L.tr("Nu pot crea exportul", "Can't create the export"))
        return
      }
      let start = CMTime(value: CMTimeValue(max(0, startMs)), timescale: 1000)
      let end = endMs > startMs ? CMTime(value: CMTimeValue(endMs), timescale: 1000) : asset.duration
      export.timeRange = CMTimeRange(start: start, end: end)
      export.outputURL = outURL
      export.outputFileType = .mp4
      export.shouldOptimizeForNetworkUse = true
      export.exportAsynchronously {
        switch export.status {
        case .completed:
          promise.resolve(output)
        default:
          promise.reject("ERR_TRIM", export.error?.localizedDescription ?? L.tr("Tăierea a eșuat", "Trimming failed"))
        }
      }
    }
  }
}

/// Re-encodarea cu ștampilă, separat de modul (nu ține de thread-ul principal).
enum StampRenderer {
  /// Re-encodează clipul cu ștampila desenată peste fiecare cadru (Core Image).
  static func stamp(input: String, output: String, opts: StampOptions, promise: Promise) {
    let asset = AVURLAsset(url: URL(fileURLWithPath: input))
    let cache = StampCache(StampText(opts))

    let composition = AVMutableVideoComposition(asset: asset) { request in
      let source = request.sourceImage
      let extent = source.extent
      let sec = Int(CMTimeGetSeconds(request.compositionTime))
      let stamp = cache.image(atSecond: sec, frameHeight: min(extent.width, extent.height))
      guard let stamp else {
        request.finish(with: source, context: nil)
        return
      }
      let margin = min(extent.width, extent.height) * 0.03
      let placed = stamp.transformed(by: CGAffineTransform(translationX: extent.minX + margin, y: extent.minY + margin))
      request.finish(with: placed.composited(over: source).cropped(to: extent), context: nil)
    }

    let outURL = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: outURL)
    guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
      promise.reject("ERR_STAMP", L.tr("Nu pot crea exportul", "Can't create the export"))
      return
    }
    export.videoComposition = composition
    export.outputURL = outURL
    export.outputFileType = .mp4
    export.shouldOptimizeForNetworkUse = false
    export.exportAsynchronously {
      switch export.status {
      case .completed:
        promise.resolve(output)
      default:
        promise.reject("ERR_STAMP", export.error?.localizedDescription ?? L.tr("Ștampila a eșuat", "Stamping failed"))
      }
    }
  }

  /// Text alb pe fundal negru semi-transparent, ca imagine Core Image.
  static func renderStamp(_ line: String, limit: Int = 0, over: Bool = false, frameHeight: CGFloat) -> CIImage? {
    let fontSize = max(16, frameHeight / 30)
    let font = UIFont.monospacedSystemFont(ofSize: fontSize, weight: .bold)
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: UIColor.white]
    let str = NSAttributedString(string: line, attributes: attrs)
    let textSize = str.size()
    let pad = fontSize * 0.45
    let box = CGSize(width: ceil(textSize.width + pad * 2), height: ceil(textSize.height + pad * 2))
    // limita de viteză curentă: semn rotund (alb, cerc roșu) în stânga ștampilei
    let d: CGFloat = limit > 0 ? ceil(min(box.height, frameHeight / 9)) : 0
    let gap: CGFloat = limit > 0 ? pad : 0
    let size = CGSize(width: d + gap + box.width, height: max(d, box.height))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    let img = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
      if limit > 0 {
        let ring = d * 0.12
        let circle = CGRect(x: 0, y: size.height - d, width: d, height: d)
        (over ? UIColor(red: 200 / 255, green: 0, blue: 20 / 255, alpha: 0.75) : UIColor.white).setFill()
        UIBezierPath(ovalIn: circle).fill()
        let ringPath = UIBezierPath(ovalIn: circle.insetBy(dx: ring / 2, dy: ring / 2))
        ringPath.lineWidth = ring
        UIColor(red: 208 / 255, green: 2 / 255, blue: 27 / 255, alpha: 1).setStroke()
        ringPath.stroke()
        let num = NSAttributedString(
          string: String(limit),
          attributes: [
            .font: UIFont.systemFont(ofSize: d * (limit >= 100 ? 0.36 : 0.44), weight: .heavy),
            .foregroundColor: UIColor.black,
          ])
        let ns = num.size()
        num.draw(at: CGPoint(x: circle.midX - ns.width / 2, y: circle.midY - ns.height / 2))
      }
      let boxRect = CGRect(x: d + gap, y: size.height - box.height, width: box.width, height: box.height)
      // peste limită: fundalul ștampilei devine roșu
      (over ? UIColor(red: 200 / 255, green: 0, blue: 20 / 255, alpha: 0.75) : UIColor(white: 0, alpha: 0.55)).setFill()
      UIBezierPath(roundedRect: boxRect, cornerRadius: pad).fill()
      str.draw(at: CGPoint(x: boxRect.minX + pad, y: boxRect.minY + pad))
    }
    guard let cg = img.cgImage else { return nil }
    return CIImage(cgImage: cg)
  }
}
