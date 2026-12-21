package expo.modules.dashcamstorage

import java.io.ByteArrayOutputStream

/**
 * Scoate imaginea H.264 din fluxul MPEG-TS trimis de GoPro prin UDP. Fără clase Android, ca să se
 * poată proba și pe calculator. O unitate = un cadru întreg, în format Annex-B (00 00 00 01 + NAL).
 * Sunetul (AAC) se ignoră. La un pachet pierdut, cadrul atins se aruncă întreg.
 */
class TsDemuxer(private val onFrame: (ByteArray) -> Unit) {
  private var pmtPid = -1
  private var videoPid = -1
  private var lastCc = -1
  private var broken = true
  private val pes = ByteArrayOutputStream(64 * 1024)

  fun reset() {
    pmtPid = -1
    videoPid = -1
    lastCc = -1
    broken = true
    pes.reset()
  }

  /** O datagramă: unul sau mai multe pachete de 188 de octeți (eventual cu un antet scurt în față). */
  fun feed(buf: ByteArray, len: Int) {
    var i = syncOffset(buf, len)
    if (i < 0) return
    while (i + 188 <= len) {
      if (buf[i] == SYNC) packet(buf, i)
      i += 188
    }
  }

  private fun syncOffset(b: ByteArray, len: Int): Int {
    for (o in 0 until minOf(188, len)) {
      if (b[o] != SYNC || o + 188 > len) continue
      var ok = true
      var k = o + 188
      while (k < len) {
        if (b[k] != SYNC) { ok = false; break }
        k += 188
      }
      if (ok) return o
    }
    return -1
  }

  private fun u(b: ByteArray, i: Int) = b[i].toInt() and 0xFF

  private fun packet(b: ByteArray, p: Int) {
    val end = p + 188
    val error = u(b, p + 1) and 0x80 != 0
    val start = u(b, p + 1) and 0x40 != 0
    val pid = ((u(b, p + 1) and 0x1F) shl 8) or u(b, p + 2)
    val afc = (u(b, p + 3) shr 4) and 3
    val cc = u(b, p + 3) and 0x0F
    if (afc and 1 == 0) return
    var i = p + 4
    if (afc == 3) i += 1 + u(b, i)
    if (i >= end) return
    when (pid) {
      0 -> pat(b, i, end, start)
      pmtPid -> pmt(b, i, end, start)
      videoPid -> video(b, i, end, start, cc, error)
    }
  }

  private fun pat(b: ByteArray, from: Int, end: Int, start: Boolean) {
    if (!start) return
    val s = from + 1 + u(b, from)
    if (s + 12 > end || u(b, s) != 0) return
    val stop = minOf(end, s + 3 + (((u(b, s + 1) and 0x0F) shl 8) or u(b, s + 2)) - 4)
    var i = s + 8
    while (i + 4 <= stop) {
      val program = (u(b, i) shl 8) or u(b, i + 1)
      if (program != 0) {
        pmtPid = ((u(b, i + 2) and 0x1F) shl 8) or u(b, i + 3)
        return
      }
      i += 4
    }
  }

  private fun pmt(b: ByteArray, from: Int, end: Int, start: Boolean) {
    if (!start) return
    val s = from + 1 + u(b, from)
    if (s + 12 > end || u(b, s) != 2) return
    val stop = minOf(end, s + 3 + (((u(b, s + 1) and 0x0F) shl 8) or u(b, s + 2)) - 4)
    var i = s + 12 + (((u(b, s + 10) and 0x0F) shl 8) or u(b, s + 11))
    while (i + 5 <= stop) {
      if (u(b, i) == H264) {
        val pid = ((u(b, i + 1) and 0x1F) shl 8) or u(b, i + 2)
        if (pid != videoPid) {
          videoPid = pid
          lastCc = -1
          broken = true
          pes.reset()
        }
        return
      }
      i += 5 + (((u(b, i + 3) and 0x0F) shl 8) or u(b, i + 4))
    }
  }

  private fun video(b: ByteArray, from: Int, end: Int, start: Boolean, cc: Int, error: Boolean) {
    if (cc == lastCc) return // pachet repetat
    val lost = lastCc >= 0 && cc != ((lastCc + 1) and 0x0F)
    lastCc = cc
    if (lost || error) broken = true
    if (start) {
      flush()
      // antetul PES: 00 00 01 E0 .. .. flags flags lungime
      if (from + 9 > end || u(b, from) != 0 || u(b, from + 1) != 0 || u(b, from + 2) != 1) return
      val data = from + 9 + u(b, from + 8)
      broken = error
      if (data < end) pes.write(b, data, end - data)
    } else if (!broken) {
      pes.write(b, from, end - from)
      if (pes.size() > MAX_FRAME) broken = true
    }
  }

  private fun flush() {
    if (!broken && pes.size() > 4) onFrame(pes.toByteArray())
    pes.reset()
    broken = true
  }

  companion object {
    private const val SYNC: Byte = 0x47
    private const val H264 = 0x1B
    private const val MAX_FRAME = 4 * 1024 * 1024

    /** NAL-urile dintr-un cadru Annex-B, ca perechi [început, sfârșit) fără codul de start. */
    fun nals(f: ByteArray): List<IntArray> {
      val out = ArrayList<IntArray>()
      var start = -1
      var i = 0
      while (i + 2 < f.size) {
        if (f[i + 2] > 1) { i += 3; continue }
        if (f[i].toInt() == 0 && f[i + 1].toInt() == 0 && f[i + 2].toInt() == 1) {
          if (start >= 0) out.add(intArrayOf(start, trim(f, start, i)))
          start = i + 3
          i += 3
        } else i++
      }
      if (start >= 0) out.add(intArrayOf(start, trim(f, start, f.size)))
      return out.filter { it[1] > it[0] }
    }

    private fun trim(f: ByteArray, from: Int, to: Int): Int {
      var e = to
      while (e > from && f[e - 1].toInt() == 0) e--
      return e
    }
  }
}
