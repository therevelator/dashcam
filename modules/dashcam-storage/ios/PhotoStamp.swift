import UIKit

/// Overlay-ul pe o poză: rândurile de text (data, locația, viteza, OBD…) într-o casetă
/// semitransparentă jos în stânga, ca ștampila de pe clipuri; opțional limita de viteză ca semn.
/// UIImage aplică singur orientarea din EXIF la desenare.
enum PhotoStamp {
  static func run(input: String, output: String, lines: [String], limit: Int) throws -> String {
    guard let img = UIImage(contentsOfFile: input) else {
      throw NSError(domain: "PhotoStamp", code: 1, userInfo: [NSLocalizedDescriptionKey: L.tr("Nu pot citi poza", "Can't read the photo")])
    }
    let size = img.size
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let shown = lines.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
    let out = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
      img.draw(in: CGRect(origin: .zero, size: size))
      let short = min(size.width, size.height)
      let fontSize = max(16, short / 26)
      let font = UIFont.monospacedSystemFont(ofSize: fontSize, weight: .bold)
      let shadow = NSShadow()
      shadow.shadowColor = UIColor.black
      shadow.shadowBlurRadius = fontSize / 8
      shadow.shadowOffset = .zero
      let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: UIColor.white, .shadow: shadow]
      let pad = fontSize * 0.45
      let lineH = fontSize * 1.25
      let margin = short * 0.025
      let boxW = shown.isEmpty ? 0 : (shown.map { ($0 as NSString).size(withAttributes: attrs).width }.max() ?? 0) + pad * 2
      let boxH = shown.isEmpty ? 0 : lineH * CGFloat(shown.count) + pad * 2
      let bottom = size.height - margin
      var left = margin
      if limit > 0 {
        let d = boxH > 0 ? min(boxH, short / 9) : short / 9
        let rect = CGRect(x: left, y: bottom - d, width: d, height: d)
        UIColor.white.setFill()
        ctx.cgContext.fillEllipse(in: rect)
        let ring = d * 0.12
        UIColor(red: 208 / 255, green: 2 / 255, blue: 27 / 255, alpha: 1).setStroke()
        ctx.cgContext.setLineWidth(ring)
        ctx.cgContext.strokeEllipse(in: rect.insetBy(dx: ring / 2, dy: ring / 2))
        let txt = String(limit) as NSString
        let tattrs: [NSAttributedString.Key: Any] = [
          .font: UIFont.systemFont(ofSize: d * (limit >= 100 ? 0.36 : 0.44), weight: .bold),
          .foregroundColor: UIColor.black,
        ]
        let ts = txt.size(withAttributes: tattrs)
        txt.draw(at: CGPoint(x: rect.midX - ts.width / 2, y: rect.midY - ts.height / 2), withAttributes: tattrs)
        left += d + pad
      }
      if !shown.isEmpty {
        let box = CGRect(x: left, y: bottom - boxH, width: boxW, height: boxH)
        UIColor(white: 0, alpha: 0.55).setFill()
        UIBezierPath(roundedRect: box, cornerRadius: pad).fill()
        for (i, line) in shown.enumerated() {
          (line as NSString).draw(at: CGPoint(x: box.minX + pad, y: box.minY + pad + CGFloat(i) * lineH), withAttributes: attrs)
        }
      }
    }
    guard let data = out.jpegData(compressionQuality: 0.92) else {
      throw NSError(domain: "PhotoStamp", code: 2, userInfo: [NSLocalizedDescriptionKey: L.tr("Poza nu a putut fi salvată", "The photo could not be saved")])
    }
    let url = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: url)
    try data.write(to: url)
    return output
  }
}
