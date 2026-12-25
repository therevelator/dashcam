/**
 * „4x4 recomandat”: când urcarea măsurată trece de cât poate trage o mașină cu o singură punte motoare
 * pe suprafața aceea. Fără dependențe de React Native: se poate testa în Node.
 *
 * Panta e a DRUMULUI, nu a telefonului: cât s-a urcat pe ultimii metri parcurși (barometru + viteza GPS).
 * Fără barometru, tangajul mașinii față de zero, mediat pe aceeași distanță. Hopurile, frânele și un suport
 * strâmb nu fac 40 m de urcare.
 */

/** tracțiunea din profilul mașinii (offroad.vehicle); null = nu o știm și nu o ghicim */
export type Drive = 'fwd' | 'rwd' | '4x4' | null
export const driveOf = (offroad: object): Drive => (offroad as { vehicle?: { drive?: Drive } }).vehicle?.drive ?? null

/** Drumul de sub mașină, din harta descărcată. */
export interface RoadInfo {
  kind: string
  /** tracktype din OSM: 1 = tare, 5 = moale; null = nu l-a pus nimeni */
  grade: number | null
  unpaved: boolean
}

export type Ground = 'paved' | 'gravel' | 'mixed' | 'earth' | 'soft' | 'unknown'

/**
 * mu = aderența, f = rezistența la rulare; valorile mici din tabele (drum ud), ca avertizarea să țină și după ploaie.
 * Surse: FAO Forest Roads, tabelul 16 (asfalt ud 0,40–0,70, pietriș ud 0,40–0,80, pietriș afânat ud 0,36–0,75,
 * pământ ud 0,40–0,50); rezistența la rulare: hpwizard.com/tire-friction-coefficient.html (drum neasfaltat 0,05,
 * pământ mediu 0,08, câmp de la 0,10).
 */
const GROUND: Record<Exclude<Ground, 'unknown'>, { mu: number; f: number }> = {
  paved: { mu: 0.5, f: 0.015 },
  gravel: { mu: 0.4, f: 0.02 },
  mixed: { mu: 0.36, f: 0.04 },
  earth: { mu: 0.4, f: 0.08 },
  soft: { mu: 0.4, f: 0.1 },
}
/**
 * Cât din greutate stă pe puntea motoare și cât pleacă de pe ea (spate: vine pe ea) la urcare, adică înălțimea
 * centrului de greutate / ampatament. Valori obișnuite pentru un autoturism, alese de noi.
 */
const AXLE = { fwd: { share: 0.6, shift: 0.2 }, rwd: { share: 0.45, shift: -0.2 } }

/** Urcarea maximă, %, la care o singură punte motoare mai trage: (parte·mu − f) / (1 + mutare·mu). Tracțiune necunoscută = față. */
export function gripLimit(g: Ground, drive: Drive = null): number {
  // fără hartă nu știm suprafața: ca pe pietriș tare, nu mai jos
  const { mu, f } = GROUND[g === 'unknown' ? 'gravel' : g]
  const { share, shift } = AXLE[drive === 'rwd' ? 'rwd' : 'fwd']
  return Math.round((100 * (share * mu - f)) / (1 + shift * mu))
}

export function groundOf(r: RoadInfo | null): Ground {
  if (!r) return 'unknown'
  if (r.grade != null) return (['paved', 'gravel', 'mixed', 'earth', 'soft'] as const)[r.grade - 1] ?? 'unknown'
  // drum de câmp sau potecă fără grad: neasfaltat, amestecat
  if (r.kind === 'track' || r.kind === 'path') return 'mixed'
  return r.unpaved ? 'gravel' : 'paved'
}

/** pe cât drum se măsoară panta și cât trebuie strâns ca să spunem ceva, m */
const WINDOW_M = 40
const MIN_M = 30
/** sub atât (m/s) mașina stă; peste atât barometrul simte vântul și geamurile */
const MIN_V = 0.8
const MAX_V = 12
/** oprirea mai lungă: ușă, geam sau ventilație pot schimba presiunea din mașină */
const STOP_MS = 15_000
const GAP_MS = 4_000
/** cât pot sta punctele în afara dreptei, m: mai mult = salt de presiune, nu drum */
const MAX_RESIDUAL_M = 0.8
/** barometrul și tangajul trebuie să spună același lucru, puncte de pantă */
const AGREE = 8
/** doar cu tangajul: mașina stă și ea puțin pe spate la urcare */
const PITCH_MARGIN = 3

interface Probe {
  d: number
  alt: number | null
  /** tangajul mașinii, ca pantă în % */
  pitch: number | null
}

/** Panta drumului pe ultimii 40 m, % (urcare +), sau null dacă nu e destul de sigură. */
export class SlopeMeter {
  private pts: Probe[] = []
  private d = 0
  private last = 0
  private stopped = 0

  reset() {
    this.pts = []
    this.last = 0
    this.stopped = 0
  }

  /** `alt` = altitudinea din barometru; `pitch` = tangajul mașinii față de zero, grade. Fiecare null dacă lipsește. */
  feed(p: { speed: number | null; alt: number | null; pitch: number | null }, now: number): { percent: number; from: 'baro' | 'pitch' } | null {
    const dt = now - this.last
    const fresh = this.last > 0 && dt > 0 && dt <= GAP_MS
    if (this.last && !fresh) this.reset()
    this.last = now
    const v = p.speed
    if (v == null || v > MAX_V) {
      this.reset()
      return null
    }
    if (v < MIN_V) {
      this.stopped ||= now
      if (now - this.stopped > STOP_MS) this.pts = []
      return null
    }
    this.stopped = 0
    if (fresh) this.d += (v * dt) / 1000
    this.pts.push({ d: this.d, alt: p.alt, pitch: p.pitch == null ? null : 100 * Math.tan((p.pitch * Math.PI) / 180) })
    while (this.pts.length > 2 && this.pts[1].d <= this.d - WINDOW_M) this.pts.shift()
    if (this.d - this.pts[0].d < MIN_M || this.pts.length < 4) return null
    const pitch = this.pts.every((x) => x.pitch != null) ? this.pts.reduce((a, x) => a + x.pitch!, 0) / this.pts.length : null
    if (this.pts.every((x) => x.alt != null)) {
      const percent = this.line()
      return percent == null || (pitch != null && Math.abs(pitch - percent) > AGREE) ? null : { percent, from: 'baro' }
    }
    return pitch == null ? null : { percent: pitch, from: 'pitch' }
  }

  /** dreapta cea mai apropiată de puncte */
  private line(): number | null {
    const n = this.pts.length
    const md = this.pts.reduce((a, x) => a + x.d, 0) / n
    const ma = this.pts.reduce((a, x) => a + x.alt!, 0) / n
    let sdd = 0
    let sda = 0
    for (const x of this.pts) {
      sdd += (x.d - md) ** 2
      sda += (x.d - md) * (x.alt! - ma)
    }
    if (!sdd) return null
    const k = sda / sdd
    const off = Math.sqrt(this.pts.reduce((a, x) => a + (x.alt! - ma - k * (x.d - md)) ** 2, 0) / n)
    return off > MAX_RESIDUAL_M ? null : k * 100
  }
}

export interface Advice {
  /** panta, % (coborâre −) */
  percent: number
  ground: Ground
  limit: number
}

/** panta trebuie să țină atât după ce a trecut pragul, m */
const HOLD_M = 10
/** o avertizare nouă abia după ce drumul s-a domolit atât: puncte sub prag, m */
const CALM = 5
const CALM_M = 60

/**
 * Când se spune. Și la coborâre: pe un drum înfundat, pe unde ai coborât trebuie să urci înapoi.
 * `road` se cere doar când panta e destul de mare ca să conteze, fiindcă citește harta; undefined = încă se citește.
 */
export class FourByFour {
  readonly meter = new SlopeMeter()
  /** avertizarea de acum, cât ține panta */
  now: Advice | null = null
  private over = 0
  private calm = 0
  private at = 0

  reset() {
    this.meter.reset()
    this.now = null
    this.over = 0
    this.calm = 0
  }

  /** Întoarce avertizarea o singură dată, când începe. */
  feed(p: { speed: number | null; alt: number | null; pitch: number | null }, road: () => readonly RoadInfo[] | null | undefined, now: number, drive: Drive = null): Advice | null {
    const dt = this.at ? Math.min(GAP_MS, Math.max(0, now - this.at)) / 1000 : 0
    this.at = now
    const s = this.meter.feed(p, now)
    if (!s) {
      if (p.speed == null || p.speed > MAX_V) this.now = null
      this.over = 0
      return null
    }
    const step = (p.speed ?? 0) * dt
    const steep = Math.abs(s.percent) - (s.from === 'pitch' ? PITCH_MARGIN : 0)
    if (this.now) {
      // aceeași pantă: rămâne pe ecran, fără alt sunet
      const same = Math.sign(s.percent) === Math.sign(this.now.percent)
      this.calm = same && steep >= this.now.limit - CALM ? 0 : this.calm + step
      if (this.calm >= CALM_M) this.now = null
      else if (same && steep >= this.now.limit) this.now = { ...this.now, percent: s.percent }
      return null
    }
    this.calm = 0
    if (steep < gripLimit('soft', drive)) {
      this.over = 0
      return null
    }
    const r = road()
    // harta se citește încă: decidem la proba următoare
    if (r === undefined) return null
    // GPS-ul nu poate deosebi două drumuri lipite: îl credem pe cel mai bun, ca avertizarea să fie sigură
    const ground = (r?.length ? r.map(groundOf) : [groundOf(null)]).reduce((a, b) => (gripLimit(b, drive) > gripLimit(a, drive) ? b : a))
    const limit = gripLimit(ground, drive)
    if (steep < limit) {
      this.over = 0
      return null
    }
    this.over += step
    if (this.over < HOLD_M) return null
    this.over = 0
    this.now = { percent: s.percent, ground, limit }
    return this.now
  }
}
