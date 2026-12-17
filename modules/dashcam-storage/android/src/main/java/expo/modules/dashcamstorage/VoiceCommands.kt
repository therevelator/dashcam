package expo.modules.dashcamstorage

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import android.util.Log
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import java.io.File

/**
 * Comenzi vocale offline: „hey dashcam” (cuvântul de activare), apoi în câteva secunde
 * „capture photo” / „capture video”. Recunoaștere de cuvinte-cheie cu sherpa-onnx (zipformer de
 * 3,3 M parametri, INT8) pe microfon la 16 kHz: nu e recunoaștere de vorbire, modelul caută doar
 * frazele din keywords.txt, deci nimic din ce se vorbește în mașină nu e transcris sau păstrat.
 * Fără cuvântul de activare, „capture …” e ignorat.
 *
 * Un singur fir de lucru; citește câte 100 ms de sunet și decodează (câteva ms pe un nucleu).
 */
object VoiceCommands {
  private const val TAG = "DashcamVoice"
  private const val RATE = 16000

  /** ce s-a auzit: „wake” (cuvântul de activare), „photo”, „video”; „error” cu mesaj */
  fun interface Listener {
    fun onEvent(type: String, detail: String)
  }

  @Volatile private var thread: Thread? = null
  @Volatile private var running = false

  val isRunning: Boolean get() = running

  /**
   * Pornește ascultarea. `modelDir` = folderul cu encoder.onnx, decoder.onnx, joiner.onnx,
   * tokens.txt, keywords.txt (descărcate de aplicație). `windowMs` = cât timp după „hey dashcam”
   * e acceptată o comandă.
   */
  @SuppressLint("MissingPermission")
  @Synchronized
  fun start(modelDir: String, windowMs: Long, listener: Listener) {
    stop()
    val dir = File(modelDir)
    val need = listOf("encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt", "keywords.txt")
    val missing = need.filter { !File(dir, it).exists() }
    if (missing.isNotEmpty()) throw IllegalStateException("modelul vocal e incomplet (lipsește ${missing.joinToString()})")

    val config = KeywordSpotterConfig(
      featConfig = FeatureConfig(sampleRate = RATE, featureDim = 80),
      modelConfig = OnlineModelConfig(
        transducer = OnlineTransducerModelConfig(
          encoder = File(dir, "encoder.onnx").absolutePath,
          decoder = File(dir, "decoder.onnx").absolutePath,
          joiner = File(dir, "joiner.onnx").absolutePath,
        ),
        tokens = File(dir, "tokens.txt").absolutePath,
        numThreads = 1,
        provider = "cpu",
        modelType = "zipformer2",
      ),
      keywordsFile = File(dir, "keywords.txt").absolutePath,
    )
    val spotter = KeywordSpotter(config = config)

    val minBuf = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val chunk = RATE / 10
    val record = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(minBuf, chunk * 2 * 4),
      )
    } catch (e: Throwable) {
      spotter.release()
      throw IllegalStateException("microfonul nu se poate deschide: ${e.message}")
    }
    if (record.state != AudioRecord.STATE_INITIALIZED) {
      record.release()
      spotter.release()
      throw IllegalStateException("microfonul nu se poate deschide (fără permisiune sau ocupat)")
    }

    running = true
    val t = Thread({
      val stream = spotter.createStream()
      val pcm = ShortArray(chunk)
      val samples = FloatArray(chunk)
      var wakeUntil = 0L
      var lastCmd = 0L
      try {
        record.startRecording()
        if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
          throw IllegalStateException("microfonul e ocupat de altă aplicație")
        }
        listener.onEvent("ready", "")
        while (running) {
          val n = record.read(pcm, 0, chunk)
          if (n <= 0) {
            if (n < 0) throw IllegalStateException("citirea microfonului a eșuat ($n)")
            continue
          }
          for (i in 0 until n) samples[i] = pcm[i] / 32768f
          stream.acceptWaveform(if (n == chunk) samples else samples.copyOf(n), RATE)
          while (spotter.isReady(stream)) {
            spotter.decode(stream)
            val kw = spotter.getResult(stream).keyword
            if (kw.isBlank()) continue
            // după o potrivire, fluxul o ia de la capăt (altfel aceeași frază se raportează din nou)
            spotter.reset(stream)
            val now = SystemClock.elapsedRealtime()
            when (val kind = classify(kw)) {
              "wake" -> {
                wakeUntil = now + windowMs
                listener.onEvent("wake", kw)
              }
              else -> {
                // comanda contează doar imediat după „hey dashcam”; o dată pe activare
                if (now <= wakeUntil && now - lastCmd > 1500) {
                  lastCmd = now
                  wakeUntil = 0L
                  listener.onEvent(kind, kw)
                } else {
                  Log.i(TAG, "comandă fără activare, ignorată: $kw")
                }
              }
            }
          }
        }
      } catch (e: Throwable) {
        Log.w(TAG, "ascultarea s-a oprit", e)
        if (running) listener.onEvent("error", e.message ?: e.toString())
      } finally {
        running = false
        try {
          record.stop()
        } catch (_: Throwable) {}
        record.release()
        stream.release()
        spotter.release()
      }
    }, "dashcam-voice")
    t.priority = Thread.NORM_PRIORITY - 1
    thread = t
    t.start()
  }

  @Synchronized
  fun stop() {
    running = false
    val t = thread ?: return
    thread = null
    try {
      t.join(1500)
    } catch (_: InterruptedException) {}
  }

  /** frazele din keywords.txt au eticheta @HEY_DASHCAM / @CAPTURE_PHOTO / @CAPTURE_VIDEO */
  internal fun classify(keyword: String): String {
    val k = keyword.uppercase()
    return when {
      "PHOTO" in k || "PICTURE" in k -> "photo"
      "VIDEO" in k -> "video"
      else -> "wake"
    }
  }
}
