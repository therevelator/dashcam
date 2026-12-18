package expo.modules.dashcamstorage

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Looper
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/**
 * Bipurile de alarmă (problemă gravă la motor): `count` tonuri lipite (pauză scurtă între ele),
 * generate aici, pe fluxul de ALARMĂ, cu volumul alarmei pus temporar la maxim. Se aud deci și
 * cu volumul media dat la zero; muzica din mașină (Bluetooth) e coborâtă cât țin. La final
 * volumul alarmei revine la ce era.
 */
object AlarmBeeps {
  private const val RATE = 44100
  private val main = Handler(Looper.getMainLooper())
  private var track: AudioTrack? = null
  private var restore: Runnable? = null

  fun play(ctx: Context, count: Int, toneMs: Int, gapMs: Int, maxVolume: Boolean): Boolean {
    val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
    // o secvență nouă o înlocuiește pe cea în curs (volumul se repune întâi)
    restore?.let { main.removeCallbacks(it); it.run() }

    val n = count.coerceIn(1, 20)
    val tone = toneMs.coerceIn(50, 2000) * RATE / 1000
    val gap = gapMs.coerceIn(0, 2000) * RATE / 1000
    val total = n * tone + (n - 1) * gap
    val pcm = ShortArray(total)
    val fade = min(RATE * 6 / 1000, tone / 4) // 6 ms rampă: fără pocnituri
    for (b in 0 until n) {
      val off = b * (tone + gap)
      for (i in 0 until tone) {
        val t = i.toDouble() / RATE
        // ~2,9 kHz e zona în care difuzoarele de telefon sunt cele mai tari; armonica a 3-a îl face strident
        var v = 0.8 * sin(2 * PI * 2900 * t) + 0.2 * sin(2 * PI * 8700 * t)
        val env = when {
          i < fade -> i.toDouble() / fade
          i > tone - fade -> (tone - i).toDouble() / fade
          else -> 1.0
        }
        v *= env * 0.98
        pcm[off + i] = (v * Short.MAX_VALUE).toInt().toShort()
      }
    }

    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    val t = try {
      AudioTrack(
        attrs,
        AudioFormat.Builder()
          .setSampleRate(RATE)
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build(),
        total * 2,
        AudioTrack.MODE_STATIC,
        AudioManager.AUDIO_SESSION_ID_GENERATE,
      )
    } catch (_: Exception) { return false }
    if (t.write(pcm, 0, total) <= 0 || t.state != AudioTrack.STATE_INITIALIZED) {
      t.release()
      return false
    }

    val stream = AudioManager.STREAM_ALARM
    val before = am.getStreamVolume(stream)
    if (maxVolume) {
      // cu „Nu deranja” pornit, Android poate refuza schimbarea volumului: bipăim la volumul curent
      try { am.setStreamVolume(stream, am.getStreamMaxVolume(stream), 0) } catch (_: Exception) {}
    }
    val focus: Any? = try {
      if (Build.VERSION.SDK_INT >= 26) {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
          .setAudioAttributes(attrs)
          .build()
          .also { am.requestAudioFocus(it) }
      } else {
        @Suppress("DEPRECATION")
        am.requestAudioFocus(null, stream, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        null
      }
    } catch (_: Exception) { null }

    track = t
    t.setVolume(1f)
    t.play()

    val done = object : Runnable {
      override fun run() {
        if (restore === this) restore = null
        try { t.stop() } catch (_: Exception) {}
        t.release()
        if (track === t) track = null
        if (maxVolume) try { am.setStreamVolume(stream, before, 0) } catch (_: Exception) {}
        try {
          if (Build.VERSION.SDK_INT >= 26 && focus is AudioFocusRequest) am.abandonAudioFocusRequest(focus)
          else @Suppress("DEPRECATION") am.abandonAudioFocus(null)
        } catch (_: Exception) {}
      }
    }
    restore = done
    main.postDelayed(done, total * 1000L / RATE + 250)
    return true
  }
}
