import AVFoundation

/// Copie a clipului fără pista de sunet. Imaginea se copiază ca atare, fără re-encodare.
enum VideoMute {
  static func run(input: String, output: String, done: @escaping (Error?) -> Void) {
    let fail = { (m: String) in done(NSError(domain: "VideoMute", code: 1, userInfo: [NSLocalizedDescriptionKey: m])) }
    let asset = AVURLAsset(url: URL(fileURLWithPath: input))
    let comp = AVMutableComposition()
    guard let src = asset.tracks(withMediaType: .video).first,
      let dst = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { return fail(L.tr("clipul nu are imagine", "the clip has no video")) }
    do {
      try dst.insertTimeRange(src.timeRange, of: src, at: .zero)
    } catch {
      return done(error)
    }
    dst.preferredTransform = src.preferredTransform
    guard let export = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else {
      return fail(L.tr("Nu pot crea exportul", "Can't create the export"))
    }
    let url = URL(fileURLWithPath: output)
    try? FileManager.default.removeItem(at: url)
    export.outputURL = url
    export.outputFileType = .mp4
    export.exportAsynchronously {
      export.status == .completed ? done(nil) : done(export.error ?? NSError(domain: "VideoMute", code: 2))
    }
  }
}
