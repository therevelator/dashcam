/**
 * Detecția gropilor, separată de React ca să se poată testa în Node
 * (node --experimental-strip-types tools/impact/check_potholes.mts).
 *
 * Înainte: orice vârf vertical peste 0,4–0,9 g. Pe 80 km de drum nou au ieșit 64 de „gropi” între
 * 0,40 și 0,95 g, aproape toate doar asfalt obișnuit. Acum o groapă trebuie să fie:
 * - peste un prag realist (în datele drumului de atunci e un gol între 0,68 și 0,83 g);
 * - mult peste vibrația de fond a drumului din ultimele secunde (piatră cubică, macadam);
 * - un șoc scurt: denivelările lungi (limitatoare de viteză, valuri în asfalt) nu trec.
 */

/** vârful vertical minim, în g, pentru sensibilitate oprită / mică / medie / mare */
export const POTHOLE_THRESHOLDS = [0, 1.2, 0.9, 0.75]
/** sub atât nu e groapă la nicio sensibilitate; gropile vechi mai slabe rămân salvate, dar nu se arată */
export const POTHOLE_MIN_G = POTHOLE_THRESHOLDS[3]
export const POTHOLE_MIN_KMH = 20

const MIN_SPEED = POTHOLE_MIN_KMH / 3.6
/** de câte ori peste vibrația medie (RMS) a drumului */
const OVER_ROAD = 4
const ROAD_MS = 3000
/** cât istoric ne trebuie ca să știm cum vibrează drumul */
const ROAD_MIN_MS = 2000
/** cât dinaintea vârfului ține tot de șoc */
const BEFORE_MS = 100
const WINDOW_MS = 250
/** cât poate sta șocul peste jumătate din vârf: 3 probe la 20 Hz, cu puțină toleranță */
const MAX_WIDTH_MS = 180
const COOLDOWN_MS = 2000
/** după un șoc respins, coada lui nu se judecă drept alt șoc */
const REJECT_MS = 500
/** de la atât în sus e groapă doar dacă e mai mult vertical; altfel e impact */
const IMPACT_G = 2.5

interface Probe {
  t: number
  /** vertical, în mărime */
  v: number
  h: number
  /** cât ține proba, ms */
  dt: number
}

export class PotholeDetector {
  private readonly thr: number
  private probes: Probe[] = []
  /** începutul șocului care se judecă acum; 0 = niciunul */
  private at = 0
  private quietUntil = 0

  constructor(thr: number) {
    this.thr = thr
  }

  /** O probă: accelerația verticală și orizontală fără gravitație (g), viteza (m/s). Întoarce vârful unei gropi. */
  push(t: number, vert: number, horiz: number, speed: number | null): number | null {
    const v = Math.abs(vert)
    const last = this.probes[this.probes.length - 1]
    this.probes.push({ t, v, h: horiz, dt: last ? Math.min(100, t - last.t) : 0 })
    while (this.probes[0].t < t - ROAD_MS - BEFORE_MS - WINDOW_MS) this.probes.shift()

    if (speed == null || speed < MIN_SPEED) {
      this.at = 0
      return null
    }
    if (!this.at) {
      if (v >= this.thr && t >= this.quietUntil) this.at = t
      return null
    }
    if (t - this.at < WINDOW_MS) return null

    const from = this.at - BEFORE_MS
    this.at = 0
    const road = this.probes.filter((p) => p.t < from)
    const shock = this.probes.filter((p) => p.t >= from)
    const peak = Math.max(...shock.map((p) => p.v))
    const side = Math.max(...shock.map((p) => p.h))
    const width = shock.reduce((a, p) => a + (p.v >= peak / 2 ? p.dt : 0), 0)
    const rms = Math.sqrt(road.reduce((a, p) => a + p.v * p.v, 0) / (road.length || 1))
    const known = road.length > 0 && from - road[0].t >= ROAD_MIN_MS
    const hole = known && peak >= OVER_ROAD * rms && width <= MAX_WIDTH_MS && (peak < IMPACT_G || peak > side)
    if (!hole) {
      this.quietUntil = t + REJECT_MS
      return null
    }
    this.quietUntil = t + COOLDOWN_MS
    // groapa nu face parte din vibrația drumului, altfel ar ascunde-o pe următoarea
    for (const p of shock) p.v = Math.min(p.v, rms)
    return peak
  }
}
