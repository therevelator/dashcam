package expo.modules.dashcamstorage

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Choreographer

/**
 * Cât de fluid se desenează ecranul: numără cadrele firului UI și timpul în care a stat înțepenit.
 * Se folosește doar cât rulează recunoașterea semnelor (useSignsLoad), ca să se vadă când
 * telefonul nu mai ține pasul. Costul e un apel gol pe cadru.
 */
object UiFrames : Choreographer.FrameCallback {
  /** o pauză mai lungă de atât între două cadre se vede ca blocaj, oricare ar fi rata ecranului */
  private const val STUCK_MS = 120L

  private val main = Handler(Looper.getMainLooper())
  private var on = false
  private var frames = 0
  private var stuckMs = 0L
  private var lastFrame = 0L
  private var since = 0L

  override fun doFrame(frameTimeNanos: Long) {
    synchronized(this) {
      if (!on) return
      val now = SystemClock.uptimeMillis()
      val gap = now - lastFrame
      if (gap > STUCK_MS) stuckMs += gap
      lastFrame = now
      frames++
    }
    Choreographer.getInstance().postFrameCallback(this)
  }

  fun set(enabled: Boolean) {
    main.post {
      synchronized(this) {
        if (on == enabled) return@post
        on = enabled
        reset(SystemClock.uptimeMillis())
      }
      val c = Choreographer.getInstance()
      c.removeFrameCallback(this)
      if (enabled) c.postFrameCallback(this)
    }
  }

  private fun reset(now: Long) {
    frames = 0
    stuckMs = 0
    lastFrame = now
    since = now
  }

  /** De la citirea trecută: durata, cadrele și timpul înțepenit (inclusiv blocajul în curs). */
  fun read(): Map<String, Double>? {
    synchronized(this) {
      if (!on) return null
      val now = SystemClock.uptimeMillis()
      val open = now - lastFrame
      val out = mapOf(
        "ms" to (now - since).toDouble(),
        "frames" to frames.toDouble(),
        "stuckMs" to (stuckMs + if (open > STUCK_MS) open else 0L).toDouble(),
      )
      reset(now)
      return out
    }
  }
}
