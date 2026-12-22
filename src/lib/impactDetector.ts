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
 * - dacă șocul e mai mult vertical decât orizontal, e groapă sau bordură: nu salvăm, oricât de tare ar fi
 *   (cerut de proprietar: doar lovituri din lateral, din față sau din spate);
 * - după o groapă telefonul se leagănă în suport: forța orizontală e mare, dar merge înainte și înapoi.
 *   O lovitură adevărată împinge într-o singură parte, deci legănatul cu șoc vertical nu e impact.
 */

/** prag pe forța orizontală, în g, pentru sensibilitate oprită / mică / medie / mare */
export const IMPACT_THRESHOLDS = [0, 2.2, 1.5, 1.0]
/** șoc total peste care gravitatea unui impact detectat e mare */
export const SEVERE_TOTAL_G = 5
/** sub atât din forța orizontală rămâne într-o singură direcție = telefonul se leagănă (1 = numai într-o parte) */
const ROCKING_NET = 0.4
/** cât de mare trebuie să fie verticalul, față de orizontal, ca legănatul să vină de la o groapă */
const ROCKING_VERTICAL = 0.5
/** forță orizontală peste care nu mai căutăm legănat: e lovitură */
const ROCKING_MAX_H = 4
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
}

/** Decide din forma șocului dacă e impact. Pur, pentru teste. */
export function isImpact(s: ImpactShape, threshold: number): boolean {
  if (threshold <= 0) return false
  if (s.v > s.h) return false
  if (s.h < threshold) return false
  if (s.net != null && s.net < ROCKING_NET && s.v >= s.h * ROCKING_VERTICAL && s.h < ROCKING_MAX_H) return false
  // vârf de o singură probă: doar dacă e mult peste prag
  const n = s.hs.filter((h) => h >= threshold * 0.5).length
  return n >= 2 || s.h >= threshold * 1.5
}

export type ImpactSeverity = 'low' | 'medium' | 'high'

/**
 * Gravitatea unui impact DEJA detectat (a trecut de isImpact), din vârful orizontal. Repere cu
 * telefonul în suport: frână de urgență ~1 g, atingere în parcare 1,5–3 g, coliziune urbană 3–10+ g.
 * Nu are nicio legătură cu sensibilitatea (pragul de salvare automată).
 */
export function impactSeverity(s: { h: number; total: number }): ImpactSeverity {
  if (s.total >= SEVERE_TOTAL_G || s.h >= 4) return 'high'
  if (s.h >= 2.5) return 'medium'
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

  threshold: number
  /** forma ultimului impact detectat (după ce push a întors g-ul lui) */
  lastEvent: ImpactEvent | null = null

  constructor(threshold: number) {
    this.threshold = threshold
  }

  /** o probă de accelerometru în g (cu tot cu gravitația); întoarce g-ul impactului sau null */
  push(t: number, x: number, y: number, z: number): number | null {
    if (this.threshold <= 0) return null
    if (!this.g) {
      this.g = [x, y, z]
      this.startedAt = t
      return null
    }
    const g = this.g
    const dx = x - g[0]
    const dy = y - g[1]
    const dz = z - g[2]
    const gl = Math.sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) || 1
    const vert = (dx * g[0] + dy * g[1] + dz * g[2]) / gl
    const total = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const h = Math.sqrt(Math.max(0, total * total - vert * vert))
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
      e.hs.push(h)
      e.sum[0] += hx
      e.sum[1] += hy
      e.sum[2] += hz
      if (t - e.at < WINDOW_MS) return null
      this.ev = null
      const all = e.hs.reduce((a, b) => a + b, 0)
      e.net = all > 0 ? Math.sqrt(e.sum[0] ** 2 + e.sum[1] ** 2 + e.sum[2] ** 2) / all : 1
      if (isImpact(e, this.threshold)) {
        this.last = t
        this.lastEvent = { g: e.total, h: e.h, v: e.v, severity: impactSeverity(e) }
        return e.total
      }
      return null
    }

    // gravitația se mișcă doar în afara șocurilor
    g[0] += dx * LPF
    g[1] += dy * LPF
    g[2] += dz * LPF

    if (t - this.startedAt < WARMUP_MS || t - this.last < COOLDOWN_MS) return null
    if (h >= half || total >= this.threshold) {
      this.ev = { at: t, h, v: Math.abs(vert), total, hs: [h], sum: [hx, hy, hz] }
    }
    return null
  }
}
