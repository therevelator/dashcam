/**
 * Axele mașinii în coordonatele telefonului, ca forța g să se poată despărți în
 * față/spate (accelerare / frânare), stânga/dreapta (viraje) și sus/jos (gropi), oricum ar sta
 * telefonul în suport.
 *
 * - „sus” = verticala din filtrul cu giroscop (attitudeCore.ts); fără ea, filtru trece-jos pe accelerometru;
 * - „înainte” se învață singur din GPS: când viteza crește / scade pe drum drept, accelerația
 *   orizontală măsurată arată înainte / înapoi. Câteva zeci de astfel de momente ajung;
 * - dacă telefonul e mutat în suport (gravitația se rotește peste ~20°), „înainte” se reînvață.
 *
 * Fără dependențe de React Native: se poate testa în Node.
 */

export type Vec = [number, number, number]

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: Vec) => Math.sqrt(dot(a, a))
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k]
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: Vec): Vec => {
  const l = len(a)
  return l > 1e-9 ? scale(a, 1 / l) : [0, 0, 0]
}
/** componenta lui a perpendiculară pe unitatea u */
const perp = (a: Vec, u: Vec): Vec => sub(a, scale(u, dot(a, u)))
export const angleDeg = (a: Vec, b: Vec) => (Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) * 180) / Math.PI

/** Forța orizontală (accelerare, frână, viraj) dintr-o probă, în g. `up` = verticala adevărată, unitate. */
export const horizontal = (a: Vec, up: Vec): Vec => perp(a, up)

/** probe GPS bune pentru învățare: viteză peste 3 m/s, variație peste 0,8 m/s², fără viraj */
const LEARN_MIN_SPEED = 3
const LEARN_MIN_DV = 0.8
const LEARN_MAX_YAW = 4
/** câte momente de accelerare / frânare trebuie până credem axa */
export const LEARN_NEEDED = 12
/** telefonul s-a mutat în suport; verticala vede acum și panta, iar o rampă ajunge la 10–15° și nu e o mutare */
const MOVED_DEG = 20
/** la salvarea nivelului mașina e pe drept: orice diferență mai mare e chiar o mutare */
const RELEVEL_DEG = 12
const MOVED_HOLD_MS = 5000

export interface FrameState {
  /** gravitația salvată la calibrare (telefonul nemișcat, mașina pe loc drept); null = doar filtru */
  level: Vec | null
  /** suma ponderată a direcțiilor „înainte” (în coordonatele telefonului) */
  fwdSum: Vec
  fwdWeight: number
  fwdN: number
  /** gravitația pe care s-a învățat axa (dacă telefonul se mută, o luăm de la capăt) */
  learnedUp: Vec | null
}

export const emptyFrame = (): FrameState => ({ level: null, fwdSum: [0, 0, 0], fwdWeight: 0, fwdN: 0, learnedUp: null })

export interface VehicleG {
  /** + accelerare, − frânare, în g */
  lon: number
  /** + spre dreapta, în g */
  lat: number
  /** + în sus (denivelări), în g */
  vert: number
  /** forța orizontală totală, g (merge și fără axa învățată) */
  horiz: number
}

/**
 * Starea vie: gravitația filtrată, media accelerației orizontale pe ultima secundă (pentru
 * potrivirea cu GPS-ul) și ce s-a învățat.
 */
export class VehicleFrame {
  s: FrameState
  private g: Vec | null = null
  private hAcc: Vec = [0, 0, 0]
  private hN = 0
  private lastGps: { t: number; v: number; hdg: number } | null = null
  private movedSince = 0
  private since = 0
  /** se cheamă când starea învățată s-a schimbat (pentru salvare pe disc) */
  onChange?: (s: FrameState) => void

  constructor(s?: FrameState | null) {
    this.s = s ?? emptyFrame()
  }

  /** gravitația curentă (unitate), sau null până la prima probă */
  get up(): Vec | null {
    return this.g ? norm(this.g) : null
  }

  /** axa „înainte” învățată (unitate, orizontală), null cât timp nu avem destule probe */
  get forward(): Vec | null {
    const up = this.up
    if (!up || this.s.fwdN < LEARN_NEEDED) return null
    const f = perp(this.s.fwdSum, up)
    // probe care se bat cap în cap (zgomot) -> nu ne bazăm pe ele
    if (len(f) < 0.35 * this.s.fwdWeight) return null
    return norm(f)
  }

  /** cât din învățare e gata, 0..1 */
  get progress(): number {
    return Math.min(1, this.s.fwdN / LEARN_NEEDED)
  }

  /**
   * O probă de accelerometru în g (cu semnul deja corectat pe iOS). `vertical` = verticala din filtrul cu giroscop:
   * filtrul lent de aici înghite o parte dintr-o frână lungă și ia o pantă drept accelerare.
   */
  feed(a: Vec, now: number, vertical: Vec | null = null): VehicleG {
    if (vertical) {
      this.g = norm(vertical)
      this.since ||= now
    } else if (!this.g) {
      this.g = this.s.level ? scale(norm(this.s.level), len(a) || 1) : [...a]
      this.since = now
    } else {
      // telefonul stă fix în suport: gravitația se schimbă doar cu panta drumului, deci filtru lent
      // (τ ~12 s), ca accelerările de câteva secunde să nu fie „înghițite”; repede doar la pornire
      const k = now - this.since < 3000 && !this.s.level ? 0.1 : 0.004
      this.g = add(this.g, scale(sub(a, this.g), k))
    }
    const up = norm(this.g)
    const d = sub(a, this.g)
    const vert = dot(d, up)
    const h = perp(d, up)
    this.hAcc = add(this.hAcc, h)
    this.hN++

    // telefonul mutat în suport: gravitația s-a rotit față de cea pe care am învățat
    if (this.s.learnedUp && angleDeg(up, this.s.learnedUp) > MOVED_DEG) {
      if (!this.movedSince) this.movedSince = now
      else if (now - this.movedSince > MOVED_HOLD_MS) {
        this.s = { ...emptyFrame(), level: null }
        this.movedSince = 0
        this.onChange?.(this.s)
      }
    } else this.movedSince = 0

    const f = this.forward
    if (!f) return { lon: 0, lat: 0, vert, horiz: len(h) }
    const right = cross(f, up)
    return { lon: dot(h, f), lat: dot(h, right), vert, horiz: len(h) }
  }

  /**
   * O probă GPS (viteză m/s, direcție grade sau −1). Variația vitezei față de proba trecută,
   * pusă lângă media accelerației orizontale din același interval, arată unde e „înainte”.
   */
  gps(v: number | null, hdg: number, now: number) {
    const prev = this.lastGps
    const hAvg = this.hN ? scale(this.hAcc, 1 / this.hN) : null
    this.hAcc = [0, 0, 0]
    this.hN = 0
    if (v == null || v < 0) {
      this.lastGps = null
      return
    }
    this.lastGps = { t: now, v, hdg }
    const up = this.up
    if (!prev || !hAvg || !up) return
    const dt = (now - prev.t) / 1000
    if (dt < 0.5 || dt > 2.5) return
    const dv = (v - prev.v) / dt
    if (Math.min(v, prev.v) < LEARN_MIN_SPEED || Math.abs(dv) < LEARN_MIN_DV) return
    if (hdg >= 0 && prev.hdg >= 0) {
      let dh = Math.abs(hdg - prev.hdg)
      if (dh > 180) dh = 360 - dh
      if (dh / dt > LEARN_MAX_YAW) return
    }
    // accelerația măsurată trebuie să fie de mărimea celei din GPS (altfel e o groapă / un șoc)
    const hg = len(hAvg) * 9.81
    if (hg < 0.4 * Math.abs(dv) || hg > 2.5 * Math.abs(dv) + 0.5) return
    const w = Math.min(Math.abs(dv), 3)
    const dir = scale(norm(hAvg), Math.sign(dv) * w)
    this.s = {
      ...this.s,
      fwdSum: add(this.s.fwdSum, dir),
      fwdWeight: this.s.fwdWeight + w,
      fwdN: this.s.fwdN + 1,
      learnedUp: this.s.learnedUp ?? up,
    }
    // păstrăm o memorie finită: probele vechi cântăresc tot mai puțin
    if (this.s.fwdN > 400) this.s = { ...this.s, fwdSum: scale(this.s.fwdSum, 0.5), fwdWeight: this.s.fwdWeight * 0.5, fwdN: 200 }
    if (this.s.fwdN % 5 === 0 || this.s.fwdN === LEARN_NEEDED) this.onChange?.(this.s)
  }

  /**
   * Calibrare manuală: telefonul nemișcat, mașina pe loc drept. `now` = verticala măsurată acum;
   * filtrul lent de aici ar da încă poziția de dinainte de a potrivi telefonul în suport. Axa „înainte” se păstrează dacă suportul n-a mișcat.
   */
  saveLevel(now?: Vec | null): Vec | null {
    if (now) this.g = [...now] as Vec
    const up = this.up
    if (!up || !this.g) return null
    const keep = this.s.learnedUp && angleDeg(up, this.s.learnedUp) < RELEVEL_DEG
    this.s = keep ? { ...this.s, level: [...this.g] as Vec } : { ...emptyFrame(), level: [...this.g] as Vec }
    this.onChange?.(this.s)
    return this.g
  }

  reset() {
    this.s = emptyFrame()
    this.g = null
    this.onChange?.(this.s)
  }
}

/** cât se netezește cifra de pe ecran: vibrația dispare, o frână bruscă se vede în sub o jumătate de secundă */
const METER_TAU_MS = 200

/** G-metrul de pe ecran. Netezește vectorul, nu mărimea lui: vibrația se anulează, nu se adună. */
export class HorizontalMeter {
  private h: Vec | null = null
  private at = 0
  private top = 0

  feed(h: Vec, now: number) {
    const dt = now - this.at
    this.at = now
    this.h = this.h && dt < 1000 ? add(this.h, scale(sub(h, this.h), 1 - Math.exp(-Math.max(0, dt) / METER_TAU_MS))) : h
    this.top = Math.max(this.top, this.g)
  }

  /** forța de acum, g */
  get g(): number {
    return this.h ? len(this.h) : 0
  }

  /** cea mai mare de la ultima citire */
  takePeak(): number {
    const p = this.top
    this.top = this.g
    return p
  }
}
