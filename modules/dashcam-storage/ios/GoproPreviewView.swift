import AVFoundation
import ExpoModulesCore

/// Imaginea live de la GoPro: primește fluxul UDP, scoate H.264 și îl afișează cu
/// AVSampleBufferDisplayLayer. Pornirea fluxului pe cameră (HTTP) o face JS-ul.
final class GoproPreviewView: ExpoView {
  let onPreviewState = EventDispatcher()
  private let video = AVSampleBufferDisplayLayer()
  private var worker: GoproPreviewWorker?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    video.videoGravity = .resizeAspectFill
    layer.addSublayer(video)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    video.frame = bounds
    CATransaction.commit()
  }

  func setRunning(_ on: Bool) {
    if on {
      if worker != nil { return }
      let w = GoproPreviewWorker(layer: video) { [weak self] state, error in
        DispatchQueue.main.async { self?.onPreviewState(["state": state, "error": error]) }
      }
      worker = w
      w.start()
    } else {
      worker?.stop()
      worker = nil
      video.flushAndRemoveImage()
    }
  }

  deinit { worker?.stop() }
}

final class GoproPreviewWorker {
  private let layer: AVSampleBufferDisplayLayer
  private let report: (String, String) -> Void
  private let lock = NSLock()
  private var stopped = false
  private var sps: [UInt8] = []
  private var pps: [UInt8] = []
  private var format: CMVideoFormatDescription?
  private var needKey = true
  private var playing = false

  init(layer: AVSampleBufferDisplayLayer, report: @escaping (String, String) -> Void) {
    self.layer = layer
    self.report = report
  }

  private var isStopped: Bool {
    lock.lock()
    defer { lock.unlock() }
    return stopped
  }

  func stop() {
    lock.lock()
    stopped = true
    lock.unlock()
  }

  func start() {
    // firul ține o referință tare la self cât rulează; stop() îl încheie în cel mult 150 ms
    let t = Thread { self.loop() }
    t.name = "gopro-preview"
    t.start()
  }

  private func say(_ state: String, _ error: String = "") {
    if !isStopped { report(state, error) }
  }

  private func openSocket() throws -> Int32 {
    // la oprire / pornire rapidă, socketul vechi mai ține portul câteva zeci de ms
    var last: Error = GoproError("socket")
    for _ in 0..<5 {
      do { return try GoproNet.previewSocket() } catch { last = error }
      Thread.sleep(forTimeInterval: 0.1)
    }
    throw last
  }

  private func loop() {
    let fd: Int32
    do { fd = try openSocket() } catch {
      say("error", error.localizedDescription)
      return
    }
    defer { close(fd) }
    let demux = TsDemuxer { [weak self] in self?.frame($0) }
    let hello = Array("_GPHD_:0:0:2:0.000000\n".utf8)
    var buf = [UInt8](repeating: 0, count: 65_536)
    var sentAt = Date.distantPast
    var gotAt = Date()
    while !isStopped {
      let now = Date()
      if now.timeIntervalSince(sentAt) >= 2.5 {
        sentAt = now
        GoproNet.sendToCamera(fd, hello)
      }
      let n = recv(fd, &buf, buf.count, 0)
      if n > 0 {
        gotAt = Date()
        autoreleasepool { demux.feed(buf, n) }
      } else {
        // o eroare imediată (Wi-Fi pierdut) nu trebuie să țină procesorul ocupat
        if n < 0 && errno != EAGAIN && errno != EWOULDBLOCK { Thread.sleep(forTimeInterval: 0.15) }
        if now.timeIntervalSince(gotAt) > 4 {
          gotAt = now
          playing = false
          needKey = true
          demux.reset()
          say("stalled")
        }
      }
    }
  }

  private func frame(_ f: [UInt8]) {
    let nals = TsDemuxer.nals(f)
    var key = false
    var changed = false
    var avcc = Data(capacity: f.count + 16)
    for r in nals {
      switch f[r.lowerBound] & 0x1F {
      case 7:
        let v = Array(f[r])
        if v != sps { sps = v; changed = true }
      case 8:
        let v = Array(f[r])
        if v != pps { pps = v; changed = true }
      case 9: break
      case let t:
        if t == 5 { key = true }
        var len = UInt32(r.count).bigEndian
        avcc.append(Data(bytes: &len, count: 4))
        avcc.append(contentsOf: f[r])
      }
    }
    if changed || format == nil { makeFormat() }
    guard let fmt = format, !avcc.isEmpty else { return }
    if layer.status == .failed {
      layer.flush()
      needKey = true
    }
    if needKey && !key { return }
    needKey = false
    guard let sample = GoproPreviewWorker.sample(avcc, fmt) else { return }
    layer.enqueue(sample)
    if !playing {
      playing = true
      say("playing")
    }
  }

  private func makeFormat() {
    if sps.isEmpty || pps.isEmpty { return }
    var out: CMVideoFormatDescription?
    sps.withUnsafeBufferPointer { s in
      pps.withUnsafeBufferPointer { p in
        let sets = [s.baseAddress!, p.baseAddress!]
        let sizes = [s.count, p.count]
        CMVideoFormatDescriptionCreateFromH264ParameterSets(
          allocator: kCFAllocatorDefault, parameterSetCount: 2, parameterSetPointers: sets,
          parameterSetSizes: sizes, nalUnitHeaderLength: 4, formatDescriptionOut: &out)
      }
    }
    if let o = out { format = o }
  }

  private static func sample(_ d: Data, _ fmt: CMVideoFormatDescription) -> CMSampleBuffer? {
    var block: CMBlockBuffer?
    guard CMBlockBufferCreateWithMemoryBlock(
      allocator: kCFAllocatorDefault, memoryBlock: nil, blockLength: d.count, blockAllocator: kCFAllocatorDefault,
      customBlockSource: nil, offsetToData: 0, dataLength: d.count, flags: kCMBlockBufferAssureMemoryNowFlag,
      blockBufferOut: &block) == noErr, let bb = block else { return nil }
    let ok = d.withUnsafeBytes {
      CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: bb, offsetIntoDestination: 0, dataLength: d.count)
    }
    guard ok == noErr else { return nil }
    var out: CMSampleBuffer?
    var size = d.count
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    guard CMSampleBufferCreateReady(
      allocator: kCFAllocatorDefault, dataBuffer: bb, formatDescription: fmt, sampleCount: 1,
      sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleSizeEntryCount: 1, sampleSizeArray: &size,
      sampleBufferOut: &out) == noErr, let sb = out else { return nil }
    // se arată imediat ce vine, fără ceas de redare: întârziere cât mai mică
    if let list = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: true), CFArrayGetCount(list) > 0 {
      let dict = unsafeBitCast(CFArrayGetValueAtIndex(list, 0), to: CFMutableDictionary.self)
      CFDictionarySetValue(
        dict, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
        Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
    }
    return sb
  }
}
