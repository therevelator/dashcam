package expo.modules.dashcamstorage

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Urmărirea numerelor pe tot clipul (offline: avem detecțiile din toate cadrele înainte de randare).
 *
 * 1. Legăm detecțiile cadru cu cadru în „piste” (IoU sau distanța față de poziția prezisă).
 *    Detecțiile slabe (sub pragul tare) doar continuă o pistă existentă, nu pornesc una nouă.
 * 2. O pistă e reală dacă are măcar o detecție tare.
 * 3. Golurile dintr-o pistă (cadre în care detectorul a ratat) se umplu prin interpolare, iar
 *    pista se prelungește câteva cadre înainte și după (numărul intră / iese din cadru).
 * 4. Fiecare cutie se mărește cu o margine (detectorul taie uneori marginile plăcuței).
 *
 * Rezultatul: pentru fiecare cadru, lista dreptunghiurilor de acoperit (x1, y1, x2, y2 în 0..1).
 */
class PlateTracker(
  private val strong: Float = 0.25f,
  /** câte cadre la rând poate lipsi un număr din detecții fără să-i închidem pista (~1 s la 30 fps) */
  private val maxGap: Int = 30,
  /** prelungirea pistei înainte de prima și după ultima detecție */
  private val pad: Int = 8,
  private val marginX: Float = 0.30f,
  private val marginY: Float = 0.60f
) {
  private class Obs(val frame: Int, val d: PlateDet)

  private class Track {
    val obs = ArrayList<Obs>()
    var strongHits = 0
    val last get() = obs.last()

    /** unde ar trebui să fie la cadrul `f` (mișcare liniară din ultimele două observații) */
    fun predict(f: Int): PlateDet {
      val a = obs.last()
      if (obs.size < 2) return a.d
      val b = obs[obs.size - 2]
      val dt = (a.frame - b.frame).coerceAtLeast(1)
      val k = (f - a.frame).toFloat() / dt
      val dx = (a.d.cx - b.d.cx) * k
      val dy = (a.d.cy - b.d.cy) * k
      return PlateDet(a.d.x1 + dx, a.d.y1 + dy, a.d.x2 + dx, a.d.y2 + dy, a.d.score)
    }
  }

  private val active = ArrayList<Track>()
  private val done = ArrayList<Track>()
  private var frames = 0

  /** Detecțiile cadrului `frame` (cadrele vin în ordine, 0, 1, 2, ...). */
  fun add(frame: Int, dets: List<PlateDet>) {
    frames = max(frames, frame + 1)
    // pistele care au lipsit prea mult se închid
    val it = active.iterator()
    while (it.hasNext()) {
      val t = it.next()
      if (frame - t.last.frame > maxGap) {
        done.add(t)
        it.remove()
      }
    }
    // potrivire lacomă: perechile cele mai bune întâi
    data class Cand(val t: Track, val d: PlateDet, val cost: Float)
    val cands = ArrayList<Cand>()
    for (t in active) {
      val p = t.predict(frame)
      for (d in dets) {
        val iou = p.iou(d)
        val dist = max(abs(p.cx - d.cx) / max(p.w, d.w), abs(p.cy - d.cy) / max(p.h, d.h))
        val sizeRatio = max(p.w, d.w) / max(1e-6f, min(p.w, d.w))
        if (sizeRatio > 2.5f) continue
        // mai departe în timp = toleranță mai mare
        val gap = frame - t.last.frame
        val maxDist = 1.5f + 0.1f * gap
        if (iou >= 0.1f || dist <= maxDist) cands.add(Cand(t, d, if (iou > 0f) 1f - iou else 1f + dist))
      }
    }
    cands.sortBy { it.cost }
    val usedT = HashSet<Track>()
    val usedD = HashSet<PlateDet>()
    for (c in cands) {
      if (c.t in usedT || c.d in usedD) continue
      usedT.add(c.t)
      usedD.add(c.d)
      c.t.obs.add(Obs(frame, c.d))
      if (c.d.score >= strong) c.t.strongHits++
    }
    for (d in dets) {
      if (d in usedD || d.score < strong) continue
      val t = Track()
      t.obs.add(Obs(frame, d))
      t.strongHits = 1
      active.add(t)
    }
  }

  /** Cutiile de acoperit pentru fiecare cadru 0 until `totalFrames`. */
  fun result(totalFrames: Int): Array<FloatArray> {
    val n = max(totalFrames, frames)
    val lists = Array(n) { ArrayList<Float>() }
    val all = ArrayList<Track>(done)
    all.addAll(active)
    for (t in all) {
      if (t.strongHits < 1) continue
      val obs = t.obs
      fun put(f: Int, d: PlateDet) {
        if (f < 0 || f >= n) return
        val mx = d.w * marginX / 2
        val my = d.h * marginY / 2
        val l = lists[f]
        l.add(PlateModel.clamp01(d.x1 - mx)); l.add(PlateModel.clamp01(d.y1 - my))
        l.add(PlateModel.clamp01(d.x2 + mx)); l.add(PlateModel.clamp01(d.y2 + my))
      }
      // înainte de prima detecție: poziția primei (numărul abia intră în cadru / detectorul l-a prins târziu)
      val first = obs.first()
      for (f in first.frame - pad until first.frame) put(f, first.d)
      for (i in obs.indices) {
        val a = obs[i]
        put(a.frame, a.d)
        if (i + 1 < obs.size) {
          val b = obs[i + 1]
          val gap = b.frame - a.frame
          for (f in a.frame + 1 until b.frame) {
            val k = (f - a.frame).toFloat() / gap
            put(f, lerp(a.d, b.d, k))
          }
        }
      }
      val last = obs.last()
      val v = t.predictVelocity()
      for (j in 1..pad) {
        val d = last.d
        put(last.frame + j, PlateDet(d.x1 + v[0] * j, d.y1 + v[1] * j, d.x2 + v[0] * j, d.y2 + v[1] * j, d.score))
      }
    }
    return Array(n) { lists[it].toFloatArray() }
  }

  private fun Track.predictVelocity(): FloatArray {
    if (obs.size < 2) return floatArrayOf(0f, 0f)
    val a = obs.last()
    // viteza medie pe ultimele ~5 observații
    val b = obs[max(0, obs.size - 6)]
    val dt = (a.frame - b.frame).coerceAtLeast(1)
    return floatArrayOf((a.d.cx - b.d.cx) / dt, (a.d.cy - b.d.cy) / dt)
  }

  private fun lerp(a: PlateDet, b: PlateDet, k: Float) = PlateDet(
    a.x1 + (b.x1 - a.x1) * k,
    a.y1 + (b.y1 - a.y1) * k,
    a.x2 + (b.x2 - a.x2) * k,
    a.y2 + (b.y2 - a.y2) * k,
    min(a.score, b.score)
  )

  companion object {
    /**
     * Rezultatul unui cadru nu se mai schimbă după ce analiza a trecut cu atâtea cadre de el:
     * o detecție nouă la cadrul n atinge doar cadrele de după n - maxGap - 1 (interpolare) și
     * n - pad (pista nouă se prelungește înapoi). 30 + 1 + 8, cu rezervă.
     */
    const val STABLE_LAG = 48
  }

  /** câte piste reale (numere distincte) */
  fun trackCount(): Int = (done + active).count { it.strongHits >= 1 }
}
