import ExpoModulesCore
import UIKit

/** Scurtăturile de pe iconița aplicației (apăsare lungă): le ținem până le citește JS-ul. */
public class DashcamAppDelegate: ExpoAppDelegateSubscriber {
  public static var pendingAction: String?
  public static let actionNotification = Notification.Name("DashcamQuickAction")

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
