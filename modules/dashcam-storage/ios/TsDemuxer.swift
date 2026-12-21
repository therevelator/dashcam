import Foundation

/// Scoate imaginea H.264 din fluxul MPEG-TS trimis de GoPro prin UDP (perechea lui TsDemuxer.kt).
/// O unitate = un cadru întreg, în format Annex-B. Sunetul se ignoră. La un pachet pierdut, cadrul
/// atins se aruncă întreg.
final class TsDemuxer {
  private let onFrame: ([UInt8]) -> Void
  private var pmtPid = -1
  private var videoPid = -1
  private var lastCc = -1
  private var broken = true
  private var pes: [UInt8] = []

  private static let sync: UInt8 = 0x47
  private static let h264 = 0x1B
  private static let maxFrame = 4 * 1024 * 1024

  init(onFrame: @escaping ([UInt8]) -> Void) {
    self.onFrame = onFrame
    pes.reserveCapacity(64 * 1024)
  }

  func reset() {
    pmtPid = -1
    videoPid = -1
    lastCc = -1
    broken = true
    pes.removeAll(keepingCapacity: true)
  }

  /// O datagramă: unul sau mai multe pachete de 188 de octeți (eventual cu un antet scurt în față).
  func feed(_ b: [UInt8], _ len: Int) {
    var i = syncOffset(b, len)
    if i < 0 { return }
    while i + 188 <= len {
      if b[i] == TsDemuxer.sync { packet(b, i) }
      i += 188
    }
  }

  private func syncOffset(_ b: [UInt8], _ len: Int) -> Int {
    for o in 0..<min(188, len) {
      if b[o] != TsDemuxer.sync || o + 188 > len { continue }
      var ok = true
      var k = o + 188
      while k < len {
        if b[k] != TsDemuxer.sync { ok = false; break }
        k += 188
      }
      if ok { return o }
    }
    return -1
  }

  private func packet(_ b: [UInt8], _ p: Int) {
    let end = p + 188
    let error = b[p + 1] & 0x80 != 0
    let start = b[p + 1] & 0x40 != 0
    let pid = (Int(b[p + 1] & 0x1F) << 8) | Int(b[p + 2])
    let afc = (b[p + 3] >> 4) & 3
    let cc = Int(b[p + 3] & 0x0F)
    if afc & 1 == 0 { return }
    var i = p + 4
    if afc == 3 { i += 1 + Int(b[i]) }
    if i >= end { return }
    if pid == 0 {
      pat(b, i, end, start)
    } else if pid == pmtPid {
      pmt(b, i, end, start)
    } else if pid == videoPid {
      video(b, i, end, start, cc, error)
    }
  }

  private func pat(_ b: [UInt8], _ from: Int, _ end: Int, _ start: Bool) {
    if !start { return }
    let s = from + 1 + Int(b[from])
    if s + 12 > end || b[s] != 0 { return }
    let stop = min(end, s + 3 + ((Int(b[s + 1] & 0x0F) << 8) | Int(b[s + 2])) - 4)
    var i = s + 8
    while i + 4 <= stop {
      let program = (Int(b[i]) << 8) | Int(b[i + 1])
      if program != 0 {
        pmtPid = (Int(b[i + 2] & 0x1F) << 8) | Int(b[i + 3])
        return
      }
      i += 4
    }
  }

  private func pmt(_ b: [UInt8], _ from: Int, _ end: Int, _ start: Bool) {
    if !start { return }
    let s = from + 1 + Int(b[from])
    if s + 12 > end || b[s] != 2 { return }
    let stop = min(end, s + 3 + ((Int(b[s + 1] & 0x0F) << 8) | Int(b[s + 2])) - 4)
    var i = s + 12 + ((Int(b[s + 10] & 0x0F) << 8) | Int(b[s + 11]))
    while i + 5 <= stop {
      if Int(b[i]) == TsDemuxer.h264 {
        let pid = (Int(b[i + 1] & 0x1F) << 8) | Int(b[i + 2])
        if pid != videoPid {
          videoPid = pid
          lastCc = -1
          broken = true
          pes.removeAll(keepingCapacity: true)
        }
        return
      }
      i += 5 + ((Int(b[i + 3] & 0x0F) << 8) | Int(b[i + 4]))
    }
  }

  private func video(_ b: [UInt8], _ from: Int, _ end: Int, _ start: Bool, _ cc: Int, _ error: Bool) {
    if cc == lastCc { return } // pachet repetat
    let lost = lastCc >= 0 && cc != ((lastCc + 1) & 0x0F)
    lastCc = cc
    if lost || error { broken = true }
    if start {
      flush()
      // antetul PES: 00 00 01 E0 .. .. flags flags lungime
      if from + 9 > end || b[from] != 0 || b[from + 1] != 0 || b[from + 2] != 1 { return }
      let data = from + 9 + Int(b[from + 8])
      broken = error
      if data < end { pes.append(contentsOf: b[data..<end]) }
    } else if !broken {
      pes.append(contentsOf: b[from..<end])
      if pes.count > TsDemuxer.maxFrame { broken = true }
    }
  }

  private func flush() {
    if !broken && pes.count > 4 { onFrame(pes) }
    pes.removeAll(keepingCapacity: true)
    broken = true
  }

  /// NAL-urile dintr-un cadru Annex-B, fără codul de start.
  static func nals(_ f: [UInt8]) -> [Range<Int>] {
    var out: [Range<Int>] = []
    var start = -1
    var i = 0
    func close(_ to: Int) {
      if start < 0 { return }
      var e = to
      while e > start && f[e - 1] == 0 { e -= 1 }
      if e > start { out.append(start..<e) }
    }
    while i + 2 < f.count {
      if f[i + 2] > 1 {
        i += 3
      } else if f[i] == 0 && f[i + 1] == 0 && f[i + 2] == 1 {
        close(i)
        start = i + 3
        i += 3
      } else {
        i += 1
      }
    }
    close(f.count)
    return out
  }
}
