import type { Vec } from './vehicleFrame'

/**
 * Tangajul și ruliul TELEFONULUI față de gravitație, din accelerometru + giroscop.
 *
 * Giroscopul spune pe loc cât s-a rotit telefonul; accelerometrul trage încet rezultatul spre
 * verticala adevărată și învață eroarea giroscopului. Așa valoarea se schimbă imediat când miști
 * telefonul, dar nu „se înclină” la o frână sau într-un viraj (accelerometrul singur nu poate
 * deosebi o frână de 0,3 g de o înclinare de 17°).
 *
 * Coordonatele sunt ale telefonului, ca pe Android: x spre dreapta, y spre marginea de sus,
 * z din ecran spre tine; în repaus accelerometrul arată în sus (pe iOS semnul se întoarce înainte).
 * Fără dependențe de React Native: se poate testa în Node.
 */

export interface Tilt {
  /** unde privește camera din spate: + în sus, − în jos, grade față de orizontală */
  pitch: number
  /** cât e rotit telefonul în jurul axei camerei: + spre dreapta, − spre stânga; null = culcat (nu are sens) */
  roll: number | null
  /** poziția de bază față de care se măsoară ruliul: 0 portret, ±90 landscape, 180 invers */
  base: number
}

const DEG = 180 / Math.PI
/** ruliul rămâne raportat la aceeași poziție până trece de atât (altfel ar sări la 45°) */
const BASE_SWITCH_DEG = 60
/** sub atât din gravitație în planul ecranului telefonul e practic culcat */
const FLAT = 0.2

const len = (a: Vec) => Math.hypot(a[0], a[1], a[2])
const norm = (a: Vec): Vec => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const wrap180 = (d: number) => d - 360 * Math.round(d / 360)

/** Unghiurile pentru verticala `up` (în coordonatele telefonului); `prevBase` = baza de dinainte. */
export function tilt(up: Vec, prevBase?: number): Tilt {
  const [x, y, z] = norm(up)
  const pitch = Math.asin(Math.max(-1, Math.min(1, -z))) * DEG
  if (Math.hypot(x, y) < FLAT) return { pitch, roll: null, base: prevBase ?? 0 }
  const abs = Math.atan2(-x, y) * DEG
  const base = prevBase != null && Math.abs(wrap180(abs - prevBase)) <= BASE_SWITCH_DEG ? prevBase : wrap180(90 * Math.round(abs / 90))
  return { pitch, roll: wrap180(abs - base), base }
}

/** pauză mai lungă între probe (aplicația în fundal): o luăm de la capăt */
const GAP_S = 1
const SETTLE_S = 1.5
const SETTLE_TAU = 0.3
/** cât de repede trage accelerometrul spre el: mers liniștit / la frână, accelerare, viraj */
const TAU = 4
const TAU_DISTURBED = 120
/** fără giroscop accelerometrul e singura sursă */
const TAU_NO_GYRO = 1
const TAU_NO_GYRO_DISTURBED = 8
/** accelerometrul arată altă verticală, dar giroscopul nu a simțit nicio rotire = forță, nu înclinare */
const INNOVATION_DEG = 4
const INNOVATION_MAX_S = 20
/** m/s²: peste atât mașina accelerează / frânează / virează */
const LON_MS2 = 0.5
const LAT_MS2 = 0.7
const HOLD_S = 1.5
/** eroarea maximă credibilă a giroscopului, rad/s */
const BIAS_MAX = 0.05

/** Timpii sunt în secunde, de la ceasul senzorului (corecți și dacă probele vin în pachete). */
export class AttitudeFilter {
  up: Vec | null = null
  private bias: Vec = [0, 0, 0]
  /** accelerometrul netezit pe ~0,5 s */
  private low: Vec | null = null
  private ta = 0
  private tg = 0
  private settleUntil = 0
  private lastGyro = -Infinity
  private offSince = 0
  private spin = 0
  private speed: number | null = null
  private gpsAt = -Infinity
  private lonUntil = -Infinity

  /** Viteza de rotire, rad/s. `now` = ceas comun tuturor surselor, secunde. */
  gyro(w: Vec, t: number, now = t) {
    const dt = t - this.tg
    this.tg = t
    this.lastGyro = now
    if (!this.up || dt <= 0 || dt > GAP_S) return
    const r: Vec = [w[0] - this.bias[0], w[1] - this.bias[1], w[2] - this.bias[2]]
    this.spin = dot(r, this.up)
    const d = cross(r, this.up)
    this.up = norm([this.up[0] - d[0] * dt, this.up[1] - d[1] * dt, this.up[2] - d[2] * dt])
  }

  /** Accelerometrul în g, cu semnul Android. */
  accel(a: Vec, t: number, now = t) {
    const l = len(a)
    if (!(l > 0.3)) return
    const dt = t - this.ta
    this.ta = t
    if (!this.up || !this.low || dt > GAP_S || dt < 0) {
      this.up = norm(a)
      this.low = [...a] as Vec
      this.settleUntil = now + SETTLE_S
      this.offSince = 0
      return
    }
    const kl = 1 - Math.exp(-dt / 0.5)
    this.low = [this.low[0] + (a[0] - this.low[0]) * kl, this.low[1] + (a[1] - this.low[1]) * kl, this.low[2] + (a[2] - this.low[2]) * kl]
    const settling = now < this.settleUntil
    const gyroOk = now - this.lastGyro < 0.5
    const v = this.speed != null && now - this.gpsAt < 3 ? this.speed : 0
    let disturbed = now < this.lonUntil || (gyroOk && Math.abs(this.spin) * v > LAT_MS2)
    if (gyroOk && !settling) {
      const off = Math.acos(Math.max(-1, Math.min(1, dot(norm(this.low), this.up)))) * DEG > INNOVATION_DEG
      if (!off) this.offSince = 0
      else if (!this.offSince) this.offSince = now
      // dacă ține prea mult, greșim noi, nu accelerometrul
      if (off && now - this.offSince < INNOVATION_MAX_S) disturbed = true
    }
    const tau = settling ? SETTLE_TAU : gyroOk ? (disturbed ? TAU_DISTURBED : TAU) : disturbed ? TAU_NO_GYRO_DISTURBED : TAU_NO_GYRO
    // departe de 1 g (groapă, șoc) proba spune puțin despre verticală
    const trust = settling ? 1 : Math.max(0.1, 1 - Math.max(0, Math.abs(l - 1) - 0.1) / 0.3)
    const m = norm(a)
    const u = this.up
    const k = (1 - Math.exp(-dt / tau)) * trust
    if (gyroOk && !settling && !disturbed) {
      const e = cross(u, m)
      const ki = (trust * dt) / (4 * TAU * TAU)
      this.bias = this.bias.map((b, i) => Math.max(-BIAS_MAX, Math.min(BIAS_MAX, b + e[i] * ki))) as Vec
    }
    this.up = norm([u[0] + (m[0] - u[0]) * k, u[1] + (m[1] - u[1]) * k, u[2] + (m[2] - u[2]) * k])
  }

  /** Viteza GPS (m/s): arată când mașina accelerează sau frânează. */
  gps(v: number | null, now: number) {
    if (v == null || v < 0) {
      this.speed = null
      return
    }
    const dt = now - this.gpsAt
    if (this.speed != null && dt > 0.3 && dt < 3 && Math.abs(v - this.speed) / dt > LON_MS2) this.lonUntil = now + HOLD_S
    if (dt > 0.3 || this.speed == null) {
      this.speed = v
      this.gpsAt = now
    }
  }
}
