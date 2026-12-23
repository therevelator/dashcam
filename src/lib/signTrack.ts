/**
 * Semnul e al nostru sau e lipit pe un camion / pus pentru altă stradă? Urmărim fiecare semn de la un
 * cadru la altul și ne uităm unde stă și cum crește. Fără dependențe de React Native: se verifică
 * direct în Node (tools/signs-model/check_sign_track.mts).
 *
 * Totul se măsoară în „lățimi de semn”, deci nu contează distanța și nici cât de larg vede camera:
 * - un indicator de 65 cm aflat la 4 m în dreapta stă mereu la ~6 lățimi de mijlocul imaginii;
 * - un semn fix se apropie cu viteza noastră, deci crește repede; cel lipit pe camionul din față merge
 *   cu noi și rămâne la fel de mare;
 * - un indicator e deasupra camerei și urcă în imagine când ne apropiem; abțibildul de pe camion e mai
 *   jos decât ea și coboară.
 */

/** un semn citit într-un cadru */
export interface SignHit {
  id: number
  sure: boolean
  /** lățime / înălțime */
  aspect: number
  /** centrul în imaginea dreaptă, 0..1 */
  cx: number
  cy: number
  /** latura, px */
  size: number
  /** imaginea dreaptă, px */
  W: number
  H: number
  /** limită de viteză, inclusiv valorile pe care nu le folosim (abțibildele vin în grup) */
  limit: boolean
  /** panou mare (localitate, autostradă): alte dimensiuni, nu i se aplică regulile de mers */
  panel: boolean
}

/** semnele cu centrul mai sus de atât sunt suspendate (portal, consolă): pot fi și deasupra benzii */
const OVERHEAD_Y = 0.3
/** mai la dreapta de atâtea lățimi e altă stradă (65 cm: ~8,5 m; din banda a doua, al nostru e la ~7 m) */
const SIDE_MAX = 13
/** drumul e drept: sub atâtea grade de viraj, o limită din stânga mijlocului nu e pe acostamentul nostru */
const STRAIGHT_DEG = 10
/** cel mai mare indicator rotund (autostradă), m, și focala aproximativă din latura lungă a imaginii */
const MAX_SIGN_M = 1.2
const FOCAL = 0.75
/** cât din creșterea celui mai mare semn cerem: cel obișnuit crește de aproape trei ori mai mult */
const GROWTH = 0.75
/** drumul minim între prima și ultima vedere, ca să se vadă creșterea */
const MIN_TRAVEL_M = 4
/** cât de mult poate coborî în imagine, în lățimi, pentru fiecare lățime crescută (semnele joase de lucrări: ~0,5) */
const MAX_FALL = 0.75
/** până nu a crescut atât nu se vede dacă urcă sau coboară: mai așteptăm (la un indicator, ~5 m) */
const FALL_MIN_GROWTH = 1.25
/** cât timp ignorăm semnele de la înălțimea abțibildelor, după ce am văzut un grup de limite */
const VEHICLE_MS = 5_000
/** un singur cadru (telefon lent): semnul trebuie să fie clar în jumătatea de sus */
const SINGLE_MAX_Y = 0.47

interface Point {
  t: number
  /** metri parcurși, din viteză */
  d: number
  x: number
  y: number
  s: number
}
interface Track {
  id: number
  pts: Point[]
  hits: number
}

export type Verdict = 'ok' | 'wait' | 'no'

export interface Tracked extends SignHit {
  /** de câte ori la rând a fost văzut */
  hits: number
  /** 'ok' = se apropie ca un indicator; 'wait' = încă nu se știe; 'no' = nu e al nostru */
  verdict: Verdict
}

/** poziția laterală față de mijlocul imaginii, în lățimi de semn (plus = dreapta) */
export const sideOf = (h: Pick<SignHit, 'cx' | 'size' | 'W'>) => ((h.cx - 0.5) * h.W) / h.size

/** Unde stă semnul: pe marginea noastră (sau deasupra drumului), nu pe altă stradă. */
export function inOurPlace(h: SignHit, turnDeg: number): boolean {
  if (h.panel || h.cy < OVERHEAD_Y) return true
  const side = sideOf(h)
  if (side > SIDE_MAX) return false
  return !(h.limit && side < 0 && turnDeg < STRAIGHT_DEG)
}

/** Două limite lipite una de alta la aceeași înălțime: abțibilde pe un vehicul. */
function stickers(list: SignHit[]): SignHit[] {
  const low = list.filter((h) => h.limit && h.cy >= OVERHEAD_Y)
  return low.filter((a) =>
    low.some((b) => {
      if (a === b) return false
      const s = Math.max(a.size, b.size)
      return (
        s / Math.min(a.size, b.size) < 1.6 &&
        Math.abs(a.cy - b.cy) * a.H < s &&
        Math.abs(a.cx - b.cx) * a.W < 5 * s
      )
    }),
  )
}

export class SignTracks {
  private tracks: Track[] = []
  private d = 0
  private lastT = 0
  private vehicle = { until: 0, y: 1 }

  reset() {
    this.tracks = []
    this.vehicle.until = 0
    this.lastT = 0
  }

  /**
   * Semnele dintr-un cadru. `keepMs` = după cât timp nevăzut nu mai e același semn.
   * `speedKmh` null = GPS-ul nu dă viteza: rămân doar regulile de poziție.
   */
  push(t: number, list: SignHit[], speedKmh: number | null, turnDeg: number, keepMs: number): Tracked[] {
    if (this.lastT && speedKmh != null) this.d += (speedKmh / 3.6) * Math.min(5, (t - this.lastT) / 1000)
    this.lastT = t
    this.tracks = this.tracks.filter((k) => t - k.pts[k.pts.length - 1].t <= keepMs)

    const stuck = stickers(list)
    if (stuck.length) {
      this.vehicle = { until: t + VEHICLE_MS, y: Math.min(...stuck.map((h) => h.cy - (1.5 * h.size) / h.H)) }
    }
    const used = new Set<Track>()
    const out: Tracked[] = []
    for (const h of list) {
      const x = h.cx * h.W
      const y = h.cy * h.H
      let k: Track | undefined
      let best = 0.35 * Math.max(h.W, h.H)
      for (const c of this.tracks) {
        if (c.id !== h.id || used.has(c)) continue
        const p = c.pts[c.pts.length - 1]
        const far = Math.hypot(p.x - x, p.y - y)
        // mult mai mic decât înainte: e următorul indicator, nu acesta
        if (far < best && h.size > p.s * 0.65) {
          best = far
          k = c
        }
      }
      if (!k) {
        k = { id: h.id, pts: [], hits: 0 }
        this.tracks.push(k)
      }
      used.add(k)
      k.hits++
      k.pts.push({ t, d: this.d, x, y, s: h.size })
      if (k.pts.length > 12) k.pts.shift()
      const onVehicle = !h.panel && t < this.vehicle.until && h.cy > this.vehicle.y
      const verdict = onVehicle || !inOurPlace(h, turnDeg) ? 'no' : h.panel || speedKmh == null ? 'ok' : this.moves(k, h)
      out.push({ ...h, hits: k.hits, verdict })
    }
    return out
  }

  /** Crește și urcă în imagine ca un indicator fix de care ne apropiem? */
  private moves(k: Track, h: SignHit): Verdict {
    const a = k.pts[0]
    const b = k.pts[k.pts.length - 1]
    const travel = b.d - a.d
    if (travel < MIN_TRAVEL_M) return 'wait'
    const growth = b.s / a.s
    if (growth - 1 < (GROWTH * travel * a.s) / (MAX_SIGN_M * FOCAL * Math.max(h.W, h.H))) return 'no'
    if (h.cy < OVERHEAD_Y) return 'ok'
    if (growth < FALL_MIN_GROWTH) return 'wait'
    if ((b.y - a.y) / (b.s - a.s) > MAX_FALL) return 'no'
    return 'ok'
  }
}

/** Telefon lent, văzut o singură dată: îl credem doar dacă e clar și sus, unde nu ajung abțibildele. */
export const singleLook = (h: SignHit) => h.sure && h.cy < SINGLE_MAX_Y
