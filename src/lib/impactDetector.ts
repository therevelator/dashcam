/**
 * Detecția de impact, separată de React ca să se poată testa în Node
 * (node --experimental-strip-types src/lib/impactDetector.test.ts).
 *
 * Înainte: |‖a‖ − 1g| pe o singură probă. O groapă luată cu suspensie tare dă un vârf
 * VERTICAL scurt, care pe iPhone (accelerometru mai „brut”, suportul vibrează) trecea ușor de 2g.
 * Acum, la fel pe Android și iOS (expo-sensors dă g pe ambele; semnul diferit pe iOS nu contează,
 * lucrăm cu mărimi):
 * - gravitația din filtru trece-jos (înghețat cât ține un eveniment); ce rămâne se desparte în
 *   vertical (gropi, borduri) și orizontal (lovituri din față / spate / lateral);
 * - pragul din Setări e pe forța ORIZONTALĂ;
 * - un vârf de o singură probă nu ajunge: șocul trebuie să țină cel puțin 2 probe (~50 ms)
 *   peste jumătate din prag, sau să fie mult peste prag;
 * - dacă verticalul (și cel de dinaintea șocului, roata lovește prima) e apropiat de orizontal, e
 *   groapă sau bordură: nu salvăm (cerut de proprietar: doar lovituri din lateral, din față sau din spate);
 * - după o groapă telefonul se leagănă în suport: forța orizontală e mare, dar merge înainte și înapoi.
 *   O lovitură adevărată împinge într-o singură parte, deci legănatul nu e impact;
 * - telefonul luat în mână sau scos din suport rămâne în altă poziție după șoc: nici ăla nu e impact.
 */

/** prag pe forța orizontală, în g, pentru sensibilitate oprită / mică / medie / mare */
export const IMPACT_THRESHOLDS = [0, 2.2, 1.5, 1.0]
/** șocul total de la care un impact detectat e mediu, respectiv puternic */
export const MEDIUM_G = 2
export const SEVERE_G = 4
/** forță orizontală peste care nu mai căutăm groapă sau legănat (doar șocul mai mult vertical mai cade) */
export const CERTAIN_H = 4
/** vertical peste atât din orizontal = groapă sau bordură */
const POTHOLE_VERTICAL = 0.7
/** sub atât din forța orizontală rămâne într-o singură direcție = telefonul se leagănă (1 = numai într-o parte) */
const ROCKING_NET = 0.4
/** cât de mare trebuie să fie verticalul, față de orizontal, ca legănatul să vină de la o groapă */
const ROCKING_VERTICAL = 0.35
/** legănat aproape simetric: nu e lovitură nici fără vertical */
const ROCKING_PURE = 0.25
/** cât din abaterea așteptată la o forță orizontală adevărată trebuie să se vadă în mărimea totală */
const REAL_FORCE = 0.6
/** cât înainte de șoc mai căutăm verticalul gropii */
const BEFORE_MS = 400
/** după șoc: cât așteptăm și de unde măsurăm poziția în care a rămas telefonul */
const SETTLE_MS = 1000
const SETTLE_FROM_MS = 500
/** înclinat cu mai mult de atât față de dinainte = telefon luat în mână (o frână tare dă sub 40°) */
const HANDLED_COS = Math.cos((40 * Math.PI) / 180)
/** cât ascultăm după începutul șocului ca să-i vedem forma */
const WINDOW_MS = 300
const COOLDOWN_MS = 10_000
const WARMUP_MS = 3_000
const LPF = 0.025

export interface ImpactShape {
  /** vârful forței orizontale, g */
  h: number
  /** vârful vertical (absolut), g */
  v: number
  /** vârful șocului total (fără gravitație), g */
  total: number
  /** forța orizontală a fiecărei probe din fereastră */
  hs: number[]
  /** cât din forța orizontală e într-o singură direcție, 0…1 (lipsește = necunoscut) */
  net?: number
  /** cât s-a abătut forța simțită de la 1 g; la o simplă rotire a telefonului rămâne mică (lipsește = necunoscut) */
  dev?: number
}

/** Decide din forma șocului dacă e impact. Pur, pentru teste. */
export function isImpact(s: ImpactShape, threshold: number): boolean {
  if (threshold <= 0) return false
  if (s.v > s.h) return false
  if (s.h < threshold) return false
  // telefonul rotit în mână: gravitația trece pe altă axă și pare forță orizontală, dar mărimea rămâne 1 g
  if (s.dev != null && s.dev < (Math.hypot(1, s.h) - 1) * REAL_FORCE) return false
  const n = s.hs.filter((h) => h >= threshold * 0.5).length
  if (s.h < CERTAIN_H) {
    if (s.v > s.h * POTHOLE_VERTICAL) return false
    const jolt = s.v >= s.h * ROCKING_VERTICAL
    if (s.net != null && (s.net < ROCKING_PURE || (s.net < ROCKING_NET && jolt))) return false
    // o singură probă, cu vertical: muchia unei gropi
    if (n < 2 && jolt) return false
  }
  // vârf de o singură probă: doar dacă e mult peste prag
  return n >= 2 || s.h >= threshold * 1.5
}

export type ImpactSeverity = 'low' | 'medium' | 'high'

/**
 * Gravitatea unui impact DEJA detectat (a trecut de isImpact), din șocul total, adică exact numărul
 * scris pe ecran lângă ea. Repere cu
 * telefonul în suport: frână de urgență ~1 g, atingere în parcare 1,5–3 g, coliziune urbană 3–10+ g.
 * Nu are nicio legătură cu sensibilitatea (pragul de salvare automată).
 */
export function impactSeverity(s: { total: number }): ImpactSeverity {
  if (s.total >= SEVERE_G) return 'high'
  if (s.total >= MEDIUM_G) return 'medium'
  return 'low'
}

export interface ImpactEvent {
  /** vârful șocului total, g */
  g: number
  h: number
  v: number
  severity: ImpactSeverity
}

export class ImpactDetector {
  private g: [number, number, number] | null = null
  private startedAt = -1
  private last = -Infinity
  private ev: (ImpactShape & { at: number; sum: [number, number, number] }) | null = null
  /** vârfurile verticale din ultimele BEFORE_MS */
  private before: { t: number; v: number }[] = []
  /** impact cu forma bună, care așteaptă să vedem unde a rămas telefonul */
  private settling: { at: number; event: ImpactEvent; sum: [number, number, number]; n: number } | null = null

  threshold: number
  /** false = nu mai verificăm dacă telefonul a rămas în altă poziție (accident: poate cădea din suport) */
  private checkHandling: boolean
  /** forma ultimului impact detectat (după ce push a întors g-ul lui) */
  lastEvent: ImpactEvent | null = null

  constructor(threshold: number, checkHandling = true) {
    this.threshold = threshold
    this.checkHandling = checkHandling
  }

  /** o probă de accelerometru în g (cu tot cu gravitația); întoarce g-ul impactului sau null */
  push(t: number, x: number, y: number, z: number): number | null {
    if (this.threshold <= 0) return null
    if (!this.g) {
      this.g = [x, y, z]
      this.startedAt = t
      return null
    }
    if (this.settling) return this.settle(t, x, y, z)
    const g = this.g
    const dx = x - g[0]
    const dy = y - g[1]
    const dz = z - g[2]
    const gl = Math.sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) || 1
    const vert = (dx * g[0] + dy * g[1] + dz * g[2]) / gl
    const total = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const h = Math.sqrt(Math.max(0, total * total - vert * vert))
    const dev = Math.abs(Math.hypot(x, y, z) - 1)
    // forța orizontală ca vector (fără partea pe verticală)
    const hx = dx - (vert * g[0]) / gl
    const hy = dy - (vert * g[1]) / gl
    const hz = dz - (vert * g[2]) / gl
    const half = this.threshold * 0.5

    if (this.ev) {
      const e = this.ev
      e.h = Math.max(e.h, h)
      e.v = Math.max(e.v, Math.abs(vert))
      e.total = Math.max(e.total, total)
      e.dev = Math.max(e.dev ?? 0, dev)
      e.hs.push(h)
      e.sum[0] += hx
      e.sum[1] += hy
      e.sum[2] += hz
      if (t - e.at < WINDOW_MS) return null
      this.ev = null
      const all = e.hs.reduce((a, b) => a + b, 0)
      e.net = all > 0 ? Math.sqrt(e.sum[0] ** 2 + e.sum[1] ** 2 + e.sum[2] ** 2) / all : 1
      if (isImpact(e, this.threshold)) {
        const event = { g: e.total, h: e.h, v: e.v, severity: impactSeverity(e) }
        if (this.checkHandling && e.h < CERTAIN_H) {
          this.settling = { at: t, event, sum: [0, 0, 0], n: 0 }
          return null
        }
        return this.accept(t, event)
      }
      return null
    }

    // gravitația se mișcă doar în afara șocurilor
    g[0] += dx * LPF
    g[1] += dy * LPF
    g[2] += dz * LPF

    this.before.push({ t, v: Math.abs(vert) })
    while (this.before.length && t - this.before[0].t > BEFORE_MS) this.before.shift()

    if (t - this.startedAt < WARMUP_MS || t - this.last < COOLDOWN_MS) return null
    if (h >= half || total >= this.threshold) {
      this.ev = { at: t, h, v: this.before.reduce((a, b) => Math.max(a, b.v), 0), total, dev, hs: [h], sum: [hx, hy, hz] }
    }
    return null
  }

  private accept(t: number, event: ImpactEvent) {
    this.last = t
    this.lastEvent = event
    return event.g
  }

  /** după șoc: aceeași poziție = lovitură; altă poziție = telefon luat în mână */
  private settle(t: number, x: number, y: number, z: number): number | null {
    const s = this.settling!
    if (t - s.at >= SETTLE_FROM_MS) {
      s.sum[0] += x
      s.sum[1] += y
      s.sum[2] += z
      s.n++
    }
    if (t - s.at < SETTLE_MS) return null
    this.settling = null
    const g = this.g!
    const [sx, sy, sz] = s.sum
    const len = Math.hypot(sx, sy, sz) * Math.hypot(g[0], g[1], g[2])
    const cos = len > 0 ? (sx * g[0] + sy * g[1] + sz * g[2]) / len : 1
    if (cos >= HANDLED_COS) return this.accept(t, s.event)
    // poziția nouă devine reper și lăsăm mâna să termine
    this.g = [sx / s.n, sy / s.n, sz / s.n]
    this.startedAt = t
    return null
  }
}
