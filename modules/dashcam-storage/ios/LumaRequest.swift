import Foundation

/// Cere o imagine mică (luminanță) din cadrul de acum al camerei. O face LumaSampler, din patch-ul
/// VisionCamera; cele două module nu se văd unul pe altul, deci vorbesc prin notificări.
final class LumaRequest {
  /// camera oprită: nu vine niciun răspuns
  private static let timeout: TimeInterval = 1

  private let lock = NSLock()
  private var observer: NSObjectProtocol?
  private var done: (([String: Any]?) -> Void)?

  static func run(maxW: Int, _ done: @escaping ([String: Any]?) -> Void) {
    let request = LumaRequest()
    request.done = done
    request.observer = NotificationCenter.default.addObserver(
      forName: Notification.Name("DashcamLuma"), object: nil, queue: nil
    ) { note in
      if let error = note.userInfo?["error"] as? String { return request.finish(["error": error]) }
      guard let info = note.userInfo, let width = info["width"] as? Int, let height = info["height"] as? Int,
        let luma = info["luma"] as? Data
      else { return request.finish(nil) }
      request.finish(["width": width, "height": height, "luma": luma.base64EncodedString()])
    }
    NotificationCenter.default.post(name: Notification.Name("DashcamLumaWant"), object: nil, userInfo: ["maxW": maxW])
    DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + timeout) { request.finish(nil) }
  }

  private func finish(_ value: [String: Any]?) {
    lock.lock()
    let callback = done
    let token = observer
    done = nil
    observer = nil
    lock.unlock()
    if let token { NotificationCenter.default.removeObserver(token) }
    callback?(value)
  }
}
