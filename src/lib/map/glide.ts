import type { LatLon } from './geo'

/**
 * Mersul fluent al hărții. GPS-ul dă o poziție pe secundă; între două poziții harta continuă cu viteza
 * dintre ele, altfel stă pe loc, sare, iar stă. Fără importuri la rulare: se verifică în Node.
 */

/** cât continuă fără o poziție nouă, ms; după atât semnalul lipsește și harta se oprește */
const REACH_MS = 2500
/** sub viteza asta (m/s) mașina stă, iar GPS-ul doar tremură */
const STILL = 1
/** peste atât nu e mers, e o poziție greșită sau un gol de semnal */
const JUMP = 90
/** cât durează o mutare a camerei: în mers acoperă pasul GPS-ului, pe loc ține pasul busolei */
const MOVING_MS = 1000
const STILL_MS = 300
/** metri pe grad de latitudine */
const DEG_M = 111_195

export class Glide {
  private p: LatLon | null = null
  private t = 0
  /** m/s spre nord și spre est */
  private n = 0
  private e = 0

  /** o poziție nouă de la GPS; aceeași poziție de două ori nu schimbă nimic */
  fix(p: LatLon, t: number) {
    const old = this.p
    if (old && old.lat === p.lat && old.lon === p.lon) return
    const dt = (t - this.t) / 1000
    this.p = p
    this.t = t
    if (!old || dt > 5) {
      this.n = this.e = 0
      return
    }
    const s = Math.max(dt, 0.2)
    const n = ((p.lat - old.lat) * DEG_M) / s
    const e = ((p.lon - old.lon) * DEG_M * Math.cos((p.lat * Math.PI) / 180)) / s
    const v = Math.hypot(n, e)
    if (v < STILL || v > JUMP) this.n = this.e = 0
    else {
      // de pe loc pleacă direct cu viteza nouă; în mers, tremurul GPS-ului se netezește
      const k = this.moving ? 0.6 : 1
      this.n += (n - this.n) * k
      this.e += (e - this.e) * k
    }
  }

  get moving() {
    return this.n !== 0 || this.e !== 0
  }

  /** mai are rost să mutăm camera la momentul t? */
  live(t: number) {
    return this.moving && t - this.t < REACH_MS
  }

  /** cât să dureze mutarea pornită la momentul t */
  span(t: number) {
    return this.live(t) ? MOVING_MS : STILL_MS
  }

  /** unde e mașina la momentul t */
  at(t: number): LatLon | null {
    const p = this.p
    if (!p || !this.moving) return p
    const age = t - this.t
    // aproape oprită și fără poziții noi: a oprit exact unde a zis GPS-ul
    if (age > REACH_MS && Math.hypot(this.n, this.e) < 4) return p
    const s = Math.max(0, Math.min(REACH_MS, age)) / 1000
    return { lat: p.lat + (this.n * s) / DEG_M, lon: p.lon + (this.e * s) / (DEG_M * Math.cos((p.lat * Math.PI) / 180)) }
  }
}

/** distanța camerei până la mașină, în înălțimi de hartă (câmpul vizual din MapLibre) */
export const EYE = 1.5
const deg = (r: number) => (r * 180) / Math.PI

/** Înclinarea la care orizontul cade la `sky` din înălțime, cu mașina la `car` (0 = sus, 1 = jos). */
export const pitchFor = (car: number, sky: number) => Math.max(66, Math.min(77, 90 - deg(Math.atan((car - sky) / EYE))))

/** Unde e orizontul, din înălțimea hărții; zero sau mai puțin = deasupra ecranului. */
export const horizonAt = (car: number, pitch: number) => (pitch <= 0 ? -1 : car - EYE * Math.tan(((90 - pitch) * Math.PI) / 180))
