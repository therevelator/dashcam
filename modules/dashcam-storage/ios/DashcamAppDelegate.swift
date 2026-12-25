import ExpoModulesCore
import UIKit

/** Scurtăturile de pe iconița aplicației (apăsare lungă): le ținem până le citește JS-ul. */
public class DashcamAppDelegate: ExpoAppDelegateSubscriber {
  public static var pendingAction: String?
  public static let actionNotification = Notification.Name("DashcamQuickAction")

  private var closing: UIBackgroundTaskIdentifier = .invalid

  /** Câteva secunde în plus la ieșirea din aplicație: clipul în curs și călătoria apucă să se scrie. */
  public func applicationDidEnterBackground(_ application: UIApplication) {
    endClosing()
    closing = application.beginBackgroundTask(withName: "DashcamClose") { [weak self] in self?.endClosing() }
    DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self, closing] in
      // între timp poate a mai fost o ieșire, cu cererea ei
      if self?.closing == closing { self?.endClosing() }
    }
  }

  private func endClosing() {
    guard closing != .invalid else { return }
    UIApplication.shared.endBackgroundTask(closing)
    closing = .invalid
  }

  public func application(
    _ application: UIApplication,
    performActionFor shortcutItem: UIApplicationShortcutItem,
    completionHandler: @escaping (Bool) -> Void
  ) {
    let action = shortcutItem.type.replacingOccurrences(of: "dashcam.", with: "")
    DashcamAppDelegate.pendingAction = action
    NotificationCenter.default.post(name: DashcamAppDelegate.actionNotification, object: action)
    completionHandler(true)
  }
}
