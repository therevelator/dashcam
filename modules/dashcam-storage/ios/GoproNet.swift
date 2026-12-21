import Darwin
import Foundation

struct GoproError: LocalizedError {
  let message: String
  init(_ m: String) { message = m }
  var errorDescription: String? { message }
}

/// Rețeaua camerei (10.5.5.x). Pe iPhone utilizatorul se leagă din Setări → Wi-Fi; socketurile de
/// aici sunt fixate pe interfața Wi-Fi (IP_BOUND_IF), deci merg și când iOS ține internetul pe date
/// mobile. Socketuri simple, ca să nu depindă de regulile pentru http necriptat.
enum GoproNet {
  static let host = "10.5.5.9"
  static let previewPort: UInt16 = 8554

  /// Indexul interfeței cu adresă 10.5.5.x, sau nil dacă telefonul nu e pe Wi-Fi-ul camerei.
  static func interfaceIndex() -> UInt32? {
    var list: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&list) == 0 else { return nil }
    defer { freeifaddrs(list) }
    var cur = list
    while let p = cur {
      cur = p.pointee.ifa_next
      guard let sa = p.pointee.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET) else { continue }
      let raw = sa.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee.sin_addr.s_addr }
      let ip = UInt32(bigEndian: raw)
      if ip >> 8 == 0x0A0505 { return if_nametoindex(p.pointee.ifa_name) }
    }
    return nil
  }

  private static func address(_ ip: String?, _ port: UInt16) -> sockaddr_in {
    var a = sockaddr_in()
    a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    a.sin_family = sa_family_t(AF_INET)
    a.sin_port = port.bigEndian
    a.sin_addr.s_addr = ip.map { inet_addr($0) } ?? INADDR_ANY.bigEndian
    return a
  }

  private static func option<T>(_ fd: Int32, _ level: Int32, _ name: Int32, _ value: T) {
    var v = value
    setsockopt(fd, level, name, &v, socklen_t(MemoryLayout<T>.size))
  }

  private static func timeouts(_ fd: Int32, ms: Int) {
    let tv = timeval(tv_sec: ms / 1000, tv_usec: Int32((ms % 1000) * 1000))
    option(fd, SOL_SOCKET, SO_RCVTIMEO, tv)
    option(fd, SOL_SOCKET, SO_SNDTIMEO, tv)
  }

  private static func offWifi() -> GoproError {
    GoproError(L.tr("Telefonul nu e pe Wi-Fi-ul camerei", "The phone is not on the camera's Wi-Fi"))
  }

  static func get(_ path: String, timeoutMs: Int) throws -> String {
    guard let ifx = interfaceIndex() else { throw offWifi() }
    let silent = GoproError(L.tr("Camera nu a răspuns", "The camera did not answer"))
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    guard fd >= 0 else { throw silent }
    defer { close(fd) }
    option(fd, IPPROTO_IP, IP_BOUND_IF, ifx)
    option(fd, SOL_SOCKET, SO_NOSIGPIPE, Int32(1))
    timeouts(fd, ms: timeoutMs)
    // conectare cu limită de timp: pe un socket blocant, connect() poate ține un minut
    let flags = fcntl(fd, F_GETFL, 0)
    _ = fcntl(fd, F_SETFL, flags | O_NONBLOCK)
    var a = address(host, 80)
    let r = withUnsafePointer(to: &a) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    if r != 0 {
      guard errno == EINPROGRESS else { throw silent }
      var p = pollfd(fd: fd, events: Int16(POLLOUT), revents: 0)
      guard poll(&p, 1, Int32(timeoutMs)) > 0 else { throw silent }
      var err: Int32 = 0
      var n = socklen_t(MemoryLayout<Int32>.size)
      getsockopt(fd, SOL_SOCKET, SO_ERROR, &err, &n)
      guard err == 0 else { throw silent }
    }
    _ = fcntl(fd, F_SETFL, flags)

    let req = Array("GET \(path) HTTP/1.0\r\nHost: \(host)\r\nConnection: close\r\n\r\n".utf8)
    guard send(fd, req, req.count, 0) == req.count else { throw silent }
    var data = Data()
    var buf = [UInt8](repeating: 0, count: 8192)
    let end = Date().addingTimeInterval(Double(timeoutMs) / 1000)
    let gap = Data("\r\n\r\n".utf8)
    var head = ""
    var bodyAt = -1
    var length: Int?
    while data.count < 2 * 1024 * 1024 && Date() < end {
      let k = recv(fd, &buf, buf.count, 0)
      if k <= 0 { break }
      data.append(contentsOf: buf[0..<k])
      if bodyAt < 0, let g = data.range(of: gap) {
        head = String(decoding: data[..<g.lowerBound], as: UTF8.self)
        bodyAt = g.upperBound
        for line in head.components(separatedBy: "\r\n") where line.lowercased().hasPrefix("content-length:") {
          length = Int(line.dropFirst(15).trimmingCharacters(in: .whitespaces))
        }
      }
      // unele servere țin conexiunea deschisă: ne oprim la Content-Length
      if bodyAt >= 0, let l = length, data.count - bodyAt >= l { break }
    }
    guard bodyAt >= 0 else { throw silent }
    let parts = head.split(separator: " ")
    let code = parts.count > 1 ? Int(parts[1].prefix(3)) ?? 0 : 0
    guard (200...299).contains(code) else { throw GoproError("HTTP \(code)") }
    return String(decoding: data[bodyAt...], as: UTF8.self)
  }

  /// Socketul pentru imagine: camera trimite pe portul 8554 al telefonului.
  static func previewSocket() throws -> Int32 {
    guard let ifx = interfaceIndex() else { throw offWifi() }
    let fd = socket(AF_INET, SOCK_DGRAM, 0)
    guard fd >= 0 else { throw GoproError("socket \(errno)") }
    option(fd, SOL_SOCKET, SO_REUSEADDR, Int32(1))
    option(fd, SOL_SOCKET, SO_RCVBUF, Int32(1024 * 1024))
    option(fd, IPPROTO_IP, IP_BOUND_IF, ifx)
    timeouts(fd, ms: 150)
    var a = address(nil, previewPort)
    let r = withUnsafePointer(to: &a) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    if r != 0 {
      let e = errno
      close(fd)
      throw GoproError("bind \(e)")
    }
    return fd
  }

  static func sendToCamera(_ fd: Int32, _ bytes: [UInt8]) {
    var a = address(host, previewPort)
    withUnsafePointer(to: &a) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        _ = sendto(fd, bytes, bytes.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
      }
    }
  }
}
