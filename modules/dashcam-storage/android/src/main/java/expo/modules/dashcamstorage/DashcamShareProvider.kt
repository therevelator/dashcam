package expo.modules.dashcamstorage

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File

/**
 * FileProvider-ul nostru pentru partajare. Cel din expo-sharing acoperă doar files/, cache/ și
 * rădăcina memoriei externe principale, deci clipurile de pe cardul SD (Android/data/… pe volumul
 * secundar) picau cu „Failed to find configured root”. Aici sunt declarate toate locurile în care
 * scrie aplicația, plus root-path ca plasă de siguranță.
 */
class DashcamShareProvider : FileProvider()

object ShareFile {
  /**
   * Deschide foaia de partajare pentru un fișier local, fără copie (clipurile au sute de MB).
   * Spre deosebire de expo-sharing nu așteptăm rezultatul activității: acolo, dacă rezultatul nu
   * mai venea (activitatea recreată, aplicația omorâtă în fundal), orice partajare ulterioară pica
   * cu „Another share request is being processed now” până la repornirea aplicației.
   */
  fun share(ctx: Context, activity: Activity?, path: String, mimeType: String?, title: String?) {
    val clean = if (path.startsWith("file://")) Uri.parse(path).path ?: path else path
    val file = File(clean)
    if (!file.exists()) throw IllegalArgumentException(L.tr("Fișierul nu mai există", "The file no longer exists") + ": ${file.name}")
    if (!file.canRead()) throw IllegalArgumentException(L.tr("Fișierul nu poate fi citit", "The file can't be read") + ": ${file.name}")
    val authority = ctx.packageName + ".DashcamShareProvider"
    val uri = try {
      FileProvider.getUriForFile(ctx, authority, file)
    } catch (e: IllegalArgumentException) {
      throw IllegalArgumentException(L.tr("Locația fișierului nu poate fi partajată", "This file location can't be shared") + " (${file.parent}): ${e.message}", e)
    }
    val mime = mimeType ?: java.net.URLConnection.guessContentTypeFromName(file.name) ?: "*/*"
    val send = Intent(Intent.ACTION_SEND).apply {
      type = mime
      putExtra(Intent.EXTRA_STREAM, uri)
      // ClipData: permisiunea de citire ajunge și la aplicația aleasă din chooser (Android 7+)
      clipData = ClipData.newRawUri(file.name, uri)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    val chooser = Intent.createChooser(send, title).apply {
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    // pe unele versiuni chooser-ul nu transmite permisiunea mai departe: o dăm explicit
    @Suppress("DEPRECATION")
    val targets = ctx.packageManager.queryIntentActivities(send, 0)
    for (r in targets) {
      try {
        ctx.grantUriPermission(r.activityInfo.packageName, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } catch (_: Exception) {}
    }
    (activity ?: ctx).startActivity(chooser)
  }
}
