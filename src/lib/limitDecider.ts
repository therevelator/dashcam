import { type MapRoad, plausibleLimit, type RoadType } from './trafficRules'

/**
 * Hotărăște ce limită de viteză e valabilă, din semnul citit de cameră, harta offline și cum mergem.
 * Un singur loc pentru ecran, bip, scor și export. Fără React Native: se verifică în Node
 * (tools/signs-model/check_limit_decider.mts, cu un drum real).
 *
 * De ce există: pe autostradă harta avea 130, camera a citit un 50 (de două ori, la 1 km distanță), iar
 * semnul bătea mereu harta, deci 50 a stat pe ecran un minut și jumătate la 95 km/h.
 */

/** pe drumurile rapide, un semn mai mic cu peste atât decât limita curentă nu se ia direct */
export const MAX_STEP_KMH = 40
/** ...ci doar dacă mai apare pe un indicator și am încetinit până la cel mult atât peste el */
export const SLOWED_KMH = 30
/** al doilea indicator: mai departe de atât (primul nu se mai vede), dar nu mai mult de atât */
const SECOND_POST_MIN_M = 80
const SECOND_POST_MAX_M = 2000
/** diferența față de hartă de la care cerem o confirmare în plus */
export const CONFLICT_KMH = 20
/** cu mai mulți metri între două analize, a treia confirmare nu mai încape cât se vede indicatorul */
const EXTRA_LOOK_MAX_GAP_M = 5
/** cât ține un semn fără să mai fie văzut */
export const TOWN_REACH_M = 1000
export const OUTSIDE_REACH_M = 2000
/** 30 ține doar atât (cerut de proprietar), și peste schimbarea localitate / în afara ei */
export const SHORT_REACH_M = 300
const SHORT_KMH = 30
/** semnul abia citit la schimbarea drumului e deja al drumului nou (harta vine cu ~2 fixuri în urmă) */
const FRESH_M = 60
/** un semn respins chiar înainte ca harta să arate ieșirea de pe autostradă se judecă din nou */
const RETRY_M = 150
const MAX_AGE_MS = 30 * 60_000

export interface LimitContext {
  nowMs: number
  /** metri parcurși */
  odoM: number
  speedKmh: number | null
  country: string | null | undefined
  map: MapRoad | null | undefined
  /** tipul de drum după panoul văzut */
  panel: RoadType | null
}

export type LimitReason =
  | 'ok'
  /** nu poate exista pe drumul ăsta */
  | 'implausible'
  /** prea mic dintr-o dată pe un drum rapid */
  | 'step'

interface Read {
  kmh: number
  atMs: number
  odoM: number
}

/** ce fel de drum e, pentru „s-a schimbat drumul”: bretelele și drumurile naționale nu sunt un tip aparte */
export type RoadZone = 'motorway' | 'living' | 'urban' | 'rural'
export function zoneOfMap(m: MapRoad): RoadZone {
  if (m.cls === 'motorway') return 'motorway'
  if (m.cls === 'living_street') return 'living'
  return m.urban ? 'urban' : 'rural'
}
export const zoneOfPanel = (r: RoadType): RoadZone => (r === 'expressway' ? 'rural' : r)

/** autostradă sau drum cu sensurile despărțite, în afara localității (nu giratorii, nu bretele) */
export const isFastRoad = (m: MapRoad | null | undefined) =>
  !!m && (m.cls === 'motorway' || (m.cls === 'trunk' && !!m.oneway && !m.urban && (m.limitKmh ?? 0) >= 80))

/** câte vederi la rând cere o limită; `gapM` = metri între două analize */
export function limitLooks(kmh: number, map: MapRoad | null | undefined, slowPace: boolean, sure: boolean, gapM: number): number {
  if (slowPace) return sure ? 1 : 2
  const conflict = !!map && map.explicitKmh > 0 && Math.abs(kmh - map.explicitKmh) >= CONFLICT_KMH
  return conflict && gapM <= EXTRA_LOOK_MAX_GAP_M ? 3 : 2
}

export class LimitDecider {
  private sign: Read | null = null
  /** semnul refuzat de pe un drum rapid: așteaptă al doilea indicator */
  private held: Read | null = null
  private zone: RoadZone | null = null

  /** limita de pe semn, valabilă acum; 0 = niciuna */
  get kmh() {
    return this.sign?.kmh ?? 0
  }

  /** tipul de drum de la ultima hartă văzută */
  get roadZone() {
    return this.zone
  }

  /** o limită confirmată de cameră */
  read(kmh: number, c: LimitContext): LimitReason {
    // același semn, văzut în continuare
    if (this.sign?.kmh !== kmh) {
      if (!plausibleLimit(kmh, c.country, c.map, c.panel, c.speedKmh)) return 'implausible'
      if (this.tooLow(kmh, c)) {
        const h = this.held
        const gone = h && h.kmh === kmh ? c.odoM - h.odoM : -1
        const second = gone >= SECOND_POST_MIN_M && gone <= SECOND_POST_MAX_M
        if (!second || c.speedKmh == null || c.speedKmh > kmh + SLOWED_KMH) {
          // primul indicator rămâne reperul cât îl tot vedem; unul nou (sau prea vechi) îl înlocuiește
          if (gone < 0 || gone >= SECOND_POST_MIN_M) this.held = { kmh, atMs: c.nowMs, odoM: c.odoM }
          return 'step'
        }
      }
    }
    this.held = null
    this.sign = { kmh, atMs: c.nowMs, odoM: c.odoM }
    return 'ok'
  }

  private tooLow(kmh: number, c: LimitContext): boolean {
    const m = c.map
    if (!isFastRoad(m)) return false
    const mapKmh = m!.limitKmh ?? 0
    // harta arată la fel sau mai puțin: coborârea e adevărată
    if (mapKmh > 0 && mapKmh <= kmh) return false
    const base = this.sign?.kmh || mapKmh
    return base > 0 && kmh < base - MAX_STEP_KMH
  }

  /** harta s-a schimbat; întoarce limita acceptată cu întârziere (0 = nimic nou) */
  road(c: LimitContext): number {
    const m = c.map
    if (!m) return 0
    const z = zoneOfMap(m)
    const prev = this.zone
    this.zone = z
    if (!prev || prev === z) return 0
    const s = this.sign
    if (s) {
      const gone = c.odoM - s.odoM
      const keep =
        z === 'motorway'
          ? !this.lowFor(s.kmh, m)
          : gone <= FRESH_M || (s.kmh === SHORT_KMH && prev !== 'motorway') || (c.panel != null && zoneOfPanel(c.panel) === z)
      if (!keep) this.sign = null
    }
    const h = this.held
    if (h && prev === 'motorway' && c.odoM - h.odoM <= RETRY_M) {
      this.held = null
      if (this.read(h.kmh, c) === 'ok') return h.kmh
    }
    return 0
  }

  private lowFor(kmh: number, m: MapRoad) {
    return (m.limitKmh ?? 0) > 0 && kmh < m.limitKmh! - MAX_STEP_KMH
  }

  /** expirarea după distanță; true = limita s-a încheiat acum */
  tick(c: LimitContext): boolean {
    const s = this.sign
    if (!s) return false
    const zone = c.map ? zoneOfMap(c.map) : c.panel ? zoneOfPanel(c.panel) : null
    // fără hartă și fără panou rămâne regula lungă: nu avem ce arăta în loc
    const reach = s.kmh === SHORT_KMH ? SHORT_REACH_M : zone === 'urban' || zone === 'living' ? TOWN_REACH_M : c.map ? OUTSIDE_REACH_M : 5000
    if (c.odoM - s.odoM <= reach && c.nowMs - s.atMs <= MAX_AGE_MS) return false
    this.sign = null
    return true
  }

  /** sfârșit de limită, panou de alt tip de drum, viraj pe alt drum */
  drop() {
    this.sign = null
    this.held = null
  }

  reset() {
    this.drop()
    this.zone = null
  }

  /** când a fost văzut ultima oară semnul valabil */
  get seenAtMs() {
    return this.sign?.atMs ?? 0
  }
}

export type LimitSource = 'sign' | 'map' | 'panel' | 'none'

/**
 * Limita de arătat: semnul valabil > limita pusă în hartă > cea legală după panoul văzut > cea estimată
 * din hartă. Semnul a trecut deja de LimitDecider, deci aici nu mai poate bate harta fără motiv.
 */
export function shownLimit(signKmh: number, panelKmh: number, mapKmh: number, mapExplicit: boolean): { kmh: number; source: LimitSource } {
  if (signKmh > 0) return { kmh: signKmh, source: 'sign' }
  if (mapKmh > 0 && mapExplicit) return { kmh: mapKmh, source: 'map' }
  if (panelKmh > 0) return { kmh: panelKmh, source: 'panel' }
  if (mapKmh > 0) return { kmh: mapKmh, source: 'map' }
  return { kmh: 0, source: 'none' }
}
