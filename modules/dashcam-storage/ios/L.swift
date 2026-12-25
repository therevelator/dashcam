import Foundation

/// Limba mesajelor native (erori), setată din JS cu setLanguage(). Engleza e implicită.
enum L {
  static var en = true
  static func tr(_ ro: String, _ en: String) -> String { L.en ? en : ro }
}

/// numele aplicației instalate: din același cod ies IronGate Drive și IronGate Moto
var appName: String {
  let info = Bundle.main
  return (info.object(forInfoDictionaryKey: "CFBundleDisplayName") ?? info.object(forInfoDictionaryKey: "CFBundleName")) as? String ?? "IronGate Drive"
}
