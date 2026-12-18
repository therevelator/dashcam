import AVFoundation
import UIKit

/// Captura ecranului cu tot overlay-ul (dublu tap pe imagine).
/// iOS nu poate citi stratul camerei (AVCaptureVideoPreviewLayer iese negru în drawHierarchy),
/// așa că imaginea se compune: fundal negru -> poza camerei (făcută din JS chiar înainte) în locul
/// preview-ului, la fel ca pe ecran (aspect fit) -> tot ce stă deasupra preview-ului (HUD, semne, OBD).
enum ScreenCapture {
  private static func hasPreviewLayer(_ layer: CALayer, depth: Int = 0) -> Bool {
    if layer is AVCaptureVideoPreviewLayer { return true }
    if depth > 3 { return false }
    return layer.sublayers?.contains { hasPreviewLayer($0, depth: depth + 1) } ?? false
  }

  /// cel mai mare view vizibil care ține preview-ul camerei
  private static func findPreview(_ v: UIView, _ out: inout [UIView]) {
    if v.isHidden || v.alpha < 0.01 { return }
    if v.layer is AVCaptureVideoPreviewLayer || (v.subviews.isEmpty && hasPreviewLayer(v.layer)) {
      out.append(v)
      return
    }
    if hasPreviewLayer(v.layer) && !v.subviews.contains(where: { hasPreviewLayer($0.layer) }) {
      out.append(v)
      return
    }
    for s in v.subviews { findPreview(s, &out) }
  }

  static func capture(output: String, quality: Int, cameraImage: String?) throws -> [String: Any] {
    guard let window = UIApplication.shared.connectedScenes
      .compactMap({ $0 as? UIWindowScene })
      .flatMap({ $0.windows })
      .first(where: { $0.isKeyWindow }) ?? UIApplication.shared.connectedScenes
      .compactMap({ $0 as? UIWindowScene }).flatMap({ $0.windows }).first
    else { throw NSError(domain: "DashCam", code: 1, userInfo: [NSLocalizedDescriptionKey: L.tr("Fereastra aplicației nu e disponibilă", "App window not available")]) }

    var previews: [UIView] = []
    findPreview(window, &previews)
    let preview = previews.max(by: { $0.bounds.width * $0.bounds.height < $1.bounds.width * $1.bounds.height })

    let format = UIGraphicsImageRendererFormat()
    format.scale = window.screen.scale
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(bounds: window.bounds, format: format)
    let img = renderer.image { ctx in
      UIColor.black.setFill()
      ctx.fill(window.bounds)
      guard let pv = preview else {
        window.drawHierarchy(in: window.bounds, afterScreenUpdates: false)
        return
      }
      // 1) imaginea camerei în locul preview-ului (aspect fit, ca resizeMode="contain")
      let frame = pv.convert(pv.bounds, to: window)
      if let path = cameraImage, let photo = UIImage(contentsOfFile: path.replacingOccurrences(of: "file://", with: "")) {
        let s = min(frame.width / photo.size.width, frame.height / photo.size.height)
        let w = photo.size.width * s
        let h = photo.size.height * s
        photo.draw(in: CGRect(x: frame.midX - w / 2, y: frame.midY - h / 2, width: w, height: h))
      }
      // 2) tot ce e deasupra preview-ului, de la nivelul cel mai adânc spre fereastră
      var child: UIView = pv
      while let parent = child.superview {
        if let idx = parent.subviews.firstIndex(of: child) {
          for sib in parent.subviews[(idx + 1)...] where !sib.isHidden && sib.alpha > 0.01 {
            sib.drawHierarchy(in: sib.convert(sib.bounds, to: window), afterScreenUpdates: false)
          }
        }
        child = parent
      }
    }
    guard let data = img.jpegData(compressionQuality: CGFloat(max(50, min(100, quality))) / 100) else {
      throw NSError(domain: "DashCam", code: 2, userInfo: [NSLocalizedDescriptionKey: L.tr("Captura ecranului a eșuat", "Screen capture failed")])
    }
    let url = URL(fileURLWithPath: output.replacingOccurrences(of: "file://", with: ""))
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try data.write(to: url)
    return ["path": url.path, "width": Int(img.size.width * img.scale), "height": Int(img.size.height * img.scale)]
  }
}
