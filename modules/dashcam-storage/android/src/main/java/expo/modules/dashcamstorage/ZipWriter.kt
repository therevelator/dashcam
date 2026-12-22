package expo.modules.dashcamstorage

import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * ZIP pentru pachetul de probă. Clipurile sunt deja comprimate, așa că le punem STORED
 * (doar copiere + CRC); fișierele text merg DEFLATED. Progres 0..1 după octeții citiți.
 */
object ZipWriter {
  class Entry(val path: String, val name: String)

  fun write(entries: List<Entry>, output: String, isCancelled: () -> Boolean, onProgress: (Double) -> Unit) {
    val files = entries.map { File(it.path) to it.name }
    files.forEach { (f, _) -> if (!f.exists()) throw IllegalArgumentException(L.tr("Lipsește ${f.name}", "Missing ${f.name}")) }
    val stored = files.map { (f, _) -> f.name.matches(Regex(".*\\.(mp4|mov|jpe?g|png|heic)$", RegexOption.IGNORE_CASE)) }
    // STORED cere CRC-ul înainte: o trecere în plus, doar pe fișierele mari
    val total = files.withIndex().sumOf { (i, p) -> p.first.length() * (if (stored[i]) 2 else 1) }.coerceAtLeast(1)
    var done = 0L
    val buf = ByteArray(1 shl 16)
    fun tick(n: Int) {
      done += n
      onProgress(done.toDouble() / total)
    }
    val out = File(output)
    try {
      ZipOutputStream(BufferedOutputStream(FileOutputStream(out), 1 shl 16)).use { zip ->
        for ((i, pair) in files.withIndex()) {
          val (f, name) = pair
          val entry = ZipEntry(name)
          entry.time = f.lastModified()
          if (stored[i]) {
            val crc = CRC32()
            FileInputStream(f).use { input ->
              while (true) {
                if (isCancelled()) throw InterruptedException(L.tr("Anulat", "Cancelled"))
                val n = input.read(buf)
                if (n < 0) break
                crc.update(buf, 0, n)
                tick(n)
              }
            }
            entry.method = ZipEntry.STORED
            entry.size = f.length()
            entry.compressedSize = f.length()
            entry.crc = crc.value
          } else {
            entry.method = ZipEntry.DEFLATED
          }
          zip.putNextEntry(entry)
          FileInputStream(f).use { input ->
            while (true) {
              if (isCancelled()) throw InterruptedException(L.tr("Anulat", "Cancelled"))
              val n = input.read(buf)
              if (n < 0) break
              zip.write(buf, 0, n)
              tick(n)
            }
          }
          zip.closeEntry()
        }
      }
    } catch (e: Throwable) {
      out.delete()
      throw e
    }
    onProgress(1.0)
  }
}
