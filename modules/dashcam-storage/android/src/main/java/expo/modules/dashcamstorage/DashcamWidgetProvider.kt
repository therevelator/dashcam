package expo.modules.dashcamstorage

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

/**
 * Widget-ul de pe ecranul principal: două butoane care deschid aplicația cu un link
 * `dashcam://action/<toggle|save>`. Camera nu poate porni din fundal, deci aplicația
 * trebuie adusă în față oricum; JS-ul primește link-ul și execută acțiunea.
 */
class DashcamWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    render(context, manager, ids, recording)
  }

  companion object {
    /** ultima stare trimisă din aplicație (doar pentru textul butonului) */
    @Volatile var recording = false

    private fun actionIntent(context: Context, action: String, requestCode: Int): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("dashcam://action/$action")).apply {
        setPackage(context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      return PendingIntent.getActivity(
        context,
        requestCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    fun render(context: Context, manager: AppWidgetManager, ids: IntArray, isRecording: Boolean) {
      for (id in ids) {
        val views = RemoteViews(context.packageName, R.layout.dashcam_widget)
        views.setTextViewText(R.id.dashcam_widget_toggle, if (isRecording) "■ Stop" else "● Start")
        views.setOnClickPendingIntent(R.id.dashcam_widget_toggle, actionIntent(context, "toggle", 1))
        views.setOnClickPendingIntent(R.id.dashcam_widget_save, actionIntent(context, "save", 2))
        manager.updateAppWidget(id, views)
      }
    }

    fun refresh(context: Context, isRecording: Boolean) {
      recording = isRecording
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, DashcamWidgetProvider::class.java))
      if (ids.isNotEmpty()) render(context, manager, ids, isRecording)
    }
  }
}
