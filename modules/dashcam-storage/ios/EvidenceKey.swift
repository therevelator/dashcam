import CryptoKit
import Foundation
import Security

/// Cheia cu care telefonul semnează lanțul de amprente și pachetul de probă: ECDSA P-256 în Secure
/// Enclave. Partea privată nu poate ieși din telefon și nu ajunge în copiile de rezervă.
enum EvidenceKey {
  private static let tag = Data("ro.irongate.dashcam.evidence.v1".utf8)
  private static let lock = NSLock()

  private static func fail(_ e: Unmanaged<CFError>?, _ what: String) -> Error {
    if let e { return e.takeRetainedValue() as Error }
    return NSError(domain: "EvidenceKey", code: 1, userInfo: [NSLocalizedDescriptionKey: what])
  }

  private static func find() -> SecKey? {
    let q: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrApplicationTag as String: tag,
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecReturnRef as String: true,
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let item else { return nil }
    return (item as! SecKey)
  }

  private static func make(enclave: Bool) throws -> SecKey {
    var err: Unmanaged<CFError>?
    var priv: [String: Any] = [kSecAttrIsPermanent as String: true, kSecAttrApplicationTag as String: tag]
    if enclave {
      guard let ac = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, .privateKeyUsage, &err) else {
        throw fail(err, "access control")
      }
      priv[kSecAttrAccessControl as String] = ac
    } else {
      priv[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    }
    var attrs: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrKeySizeInBits as String: 256,
      kSecPrivateKeyAttrs as String: priv,
    ]
    if enclave { attrs[kSecAttrTokenID as String] = kSecAttrTokenIDSecureEnclave }
    guard let k = SecKeyCreateRandomKey(attrs as CFDictionary, &err) else { throw fail(err, "key") }
    return k
  }

  private static func key() throws -> SecKey {
    lock.lock()
    defer { lock.unlock() }
    if let k = find() { return k }
    // simulatorul nu are Secure Enclave: cheia stă în Keychain, iar `hardware` spune asta
    if let k = try? make(enclave: true) { return k }
    return try make(enclave: false)
  }

  static func info() throws -> [String: Any] {
    let k = try key()
    var err: Unmanaged<CFError>?
    guard let pub = SecKeyCopyPublicKey(k), let raw = SecKeyCopyExternalRepresentation(pub, &err) as Data? else { throw fail(err, "public key") }
    // antetul X.509 SubjectPublicKeyInfo pentru P-256, urmat de punctul necomprimat (65 octeți)
    let head: [UInt8] = [
      0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01, 0x06, 0x08, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07,
      0x03, 0x42, 0x00,
    ]
    let spki = Data(head) + raw
    let id = SHA256.hash(data: spki).map { String(format: "%02x", $0) }.joined().prefix(16)
    let attrs = SecKeyCopyAttributes(k) as? [String: Any]
    let token = attrs?[kSecAttrTokenID as String] as? String
    return [
      "id": String(id),
      "publicKey": spki.base64EncodedString(),
      "hardware": token == (kSecAttrTokenIDSecureEnclave as String),
      "certs": [String](),
    ]
  }

  /// Semnătura (DER, base64) peste textul UTF-8.
  static func sign(_ text: String) throws -> String {
    var err: Unmanaged<CFError>?
    guard let sig = SecKeyCreateSignature(try key(), .ecdsaSignatureMessageX962SHA256, Data(text.utf8) as CFData, &err) as Data? else {
      throw fail(err, "sign")
    }
    return sig.base64EncodedString()
  }
}
