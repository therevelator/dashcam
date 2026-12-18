import Foundation

/// Limba mesajelor native (erori), setată din JS cu setLanguage(). Engleza e implicită.
enum L {
  static var en = true
  static func tr(_ ro: String, _ en: String) -> String { L.en ? en : ro }
}
