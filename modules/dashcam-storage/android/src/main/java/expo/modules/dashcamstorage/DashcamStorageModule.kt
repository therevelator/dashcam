package expo.modules.dashcamstorage

import android.os.Environment
import android.os.StatFs
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Volumele pe care aplicația poate scrie fără permisiuni: directoarele app-specific
 * de pe stocarea internă partajată și de pe cardul SD (Android/data/<pachet>/files).
 * Creăm și subfolderele `loop` și `saved`, pentru că expo-file-system nu poate crea directoare
 * în afara sandbox-ului intern.
 */
class DashcamStorageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DashcamStorage")

    Function("getVolumes") {
      val context = appContext.reactContext ?: return@Function emptyList<Map<String, Any>>()
      context.getExternalFilesDirs(null).filterNotNull().mapIndexedNotNull { index, dir ->
        try {
          val loop = File(dir, "loop")
          if (!loop.exists()) loop.mkdirs()
          val saved = File(dir, "saved")
          if (!saved.exists()) saved.mkdirs()
          val stat = StatFs(dir.path)
          mapOf(
            "path" to loop.absolutePath,
            "savedPath" to saved.absolutePath,
            "removable" to Environment.isExternalStorageRemovable(dir),
            "primary" to (index == 0),
            "freeBytes" to stat.availableBytes.toDouble(),
            "totalBytes" to stat.totalBytes.toDouble(),
            "writable" to loop.canWrite()
          )
        } catch (e: Exception) {
          null
        }
      }
    }
  }
}
