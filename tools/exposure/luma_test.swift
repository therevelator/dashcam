// Verifică pe un Mac LumaSampler.swift (patch-ul VisionCamera): citește și cadrele în format comprimat, cum
// le dau unele iPhone-uri, nu doar YUV simplu. Fără cameră: cadrele sunt făcute aici, jumătate negre, jumătate albe.
// swiftc -parse-as-library <LumaSampler.swift> tools/exposure/luma_test.swift -o luma && ./luma
import AVFoundation
import VideoToolbox

@main
struct LumaTest {
  static func buffer(_ format: OSType, _ w: Int, _ h: Int) -> CVPixelBuffer? {
    var out: CVPixelBuffer?
    let options = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
    CVPixelBufferCreate(nil, w, h, format, options, &out)
    return out
  }

  static func main() {
    let (w, h) = (1920, 1088)
    let plain = buffer(kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, w, h)!
    CVPixelBufferLockBaseAddress(plain, [])
    for plane in 0..<2 {
      let base = CVPixelBufferGetBaseAddressOfPlane(plain, plane)!
      let stride = CVPixelBufferGetBytesPerRowOfPlane(plain, plane)
      for y in 0..<CVPixelBufferGetHeightOfPlane(plain, plane) {
        memset(base + y * stride, plane == 1 ? 128 : y < h / 2 ? 250 : 20, stride)
      }
    }
    CVPixelBufferUnlockBaseAddress(plain, [])

    let formats: [(String, OSType)] = [
      ("420f", kCVPixelFormatType_420YpCbCr8BiPlanarFullRange),
      ("420v", kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange),
      ("x420", kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange),
      ("BGRA", kCVPixelFormatType_32BGRA),
      ("&8f0", kCVPixelFormatType_Lossless_420YpCbCr8BiPlanarFullRange),
      ("&8v0", kCVPixelFormatType_Lossless_420YpCbCr8BiPlanarVideoRange),
      ("&xv0", kCVPixelFormatType_Lossless_420YpCbCr10PackedBiPlanarVideoRange),
    ]
    var session: VTPixelTransferSession?
    VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &session)
    var got: [String: Any]?
    let token = NotificationCenter.default.addObserver(forName: Notification.Name("DashcamLuma"), object: nil, queue: nil) { got = $0.userInfo as? [String: Any] }
    defer { NotificationCenter.default.removeObserver(token) }
    var bad = 0
    for (name, format) in formats {
      guard let pixels = buffer(format, w, h), VTPixelTransferSessionTransferImage(session!, from: plain, to: pixels) == noErr else {
        print("sărit \(name): Mac-ul acesta nu poate face cadrul")
        continue
      }
      var info: CMVideoFormatDescription?
      CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: pixels, formatDescriptionOut: &info)
      var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: .zero, decodeTimeStamp: .invalid)
      var sample: CMSampleBuffer?
      CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: pixels, formatDescription: info!, sampleTiming: &timing, sampleBufferOut: &sample)
      got = nil
      _ = LumaSampler.shared
      NotificationCenter.default.post(name: Notification.Name("DashcamLumaWant"), object: nil, userInfo: ["maxW": 160])
      LumaSampler.shared.onFrame(sample!, isFront: false)
      let luma = got?["luma"] as? Data ?? Data()
      let width = got?["width"] as? Int ?? 0
      let ok = width == 160 && luma.count > 160 * 80 && abs(Int(luma[160 * 10 + 80]) - 250) < 8 && abs(Int(luma[luma.count - 160 * 10]) - 20) < 8
      if !ok { bad += 1 }
      print(ok ? "ok " : "RĂU", name, width, got?["error"] ?? "")
    }
    exit(bad == 0 ? 0 : 1)
  }
}
