/**
 * Programarea citirilor OBD: ce PID se cere și cât de des, cât încape în „bugetul” adaptorului,
 * și cât de proaspătă e fiecare valoare. Fără nimic nativ și fără React: se poate testa în Node
 * (tools/obd/check_obd.mts).
 *
 * Trei niveluri (tier):
 * - A: valorile rapide (turație, viteză, clapetă, pedală, sarcină…), ~3 pe secundă când se văd;
 * - B: restul valorilor de motor (MAF, consum, presiuni, sonde), la 2 s;
 * - C: temperaturi, tensiuni, nivel combustibil, contoare: la 10 s (se schimbă încet).
 * Când adaptorul nu ține pasul (clonele BLE: 60–250 ms pe cerere), B și C se rar-esc primele
 * (factorul `stretch`: 1, 2, 4, 8). A nu se rar-ește niciodată de aici: e ce se vede.
 */

export type Tier = 'A' | 'B' | 'C'

/** perioada fiecărui nivel când valoarea se vede (widget, ecranul OBD, pagina Live) */
export const TIER_MS: Record<Tier, number> = { A: 300, B: 2000, C: 10_000 }

/** fără să se vadă: cele din fundal (detecția motorului, consumul călătoriei) */
export const BG_FAST_MS = 1000
export const BG_MS = 5000
/** în călătorie, restul valorilor, pentru raportul călătoriei */
export const TRIP_MS = 20_000

interface DefLike {
  key: string
  fast?: boolean
  kind?: string
  group?: string
}

const SLOW_KEYS = new Set(['fuelLevel', 'baro', 'ambient', 'odometer', 'runtime', 'milDistance', 'hybridBattery'])

export function tierOf(def: DefLike): Tier {
  if (def.fast) return 'A'
  if (def.kind === 'temp' || def.kind === 'volt' || def.group === 'temp' || def.group === 'info' || SLOW_KEYS.has(def.key)) return 'C'
  return 'B'
}

/**
 * Lungimea răspunsului (octeți de date, fără „41 PID”) pentru PID-urile cu lungime fixă și sigură
 * (SAE J1979). Doar acestea se pun în cereri cu mai multe PID-uri; restul se cer separat.
 */
const PID_LEN: Record<string, number> = {
  '04': 1, '05': 1, '0A': 1, '0B': 1, '0C': 2, '0D': 1, '0E': 1, '0F': 1, '10': 2, '11': 1,
  '1F': 2, '21': 2, '22': 2, '23': 2, '2C': 1, '2D': 1, '2E': 1, '2F': 1, '30': 1, '31': 2,
  '33': 1, '3C': 2, '3D': 2, '3E': 2, '3F': 2, '42': 2, '43': 2, '44': 2, '45': 1, '46': 1,
  '47': 1, '48': 1, '49': 1, '4A': 1, '4B': 1, '4C': 1, '4D': 2, '4E': 2, '51': 1, '52': 1,
  '59': 2, '5A': 1, '5B': 1, '5C': 1, '5D': 2, '5E': 2, '61': 1, '62': 1, '63': 2, '8E': 1,
  A6: 4,
}

export const pidLen = (pid: string): number => PID_LEN[pid] ?? 0

/** Cereri de trimis: grupuri de PID-uri (un grup = o cerere „01 …”). */
export function groupRequests(due: string[], maxPerReq: number, tierOfPid: (pid: string) => Tier): string[][] {
  if (maxPerReq <= 1) return due.map((p) => [p])
  const order: Record<Tier, number> = { A: 0, B: 1, C: 2 }
  const multi = due.filter((p) => pidLen(p) > 0).sort((a, b) => order[tierOfPid(a)] - order[tierOfPid(b)])
  const single = due.filter((p) => pidLen(p) <= 0)
  const out: string[][] = []
  for (let i = 0; i < multi.length; i += maxPerReq) out.push(multi.slice(i, i + maxPerReq))
  for (const p of single) out.push([p])
  return out
}

/**
 * Bugetul: timpul dus-întors pe cerere (medie exponențială) și factorul de rărire pentru B/C.
 * `capacity` = câte cereri pe secundă poate adaptorul (1000 / timpul pe cerere).
 */
export class ObdBudget {
  rttMs = 0
  stretch = 1
  /** cereri reușite de la ultima reconectare */
  samples = 0
  private changedAt = 0
  private errors: number[] = []

  reset() {
    this.rttMs = 0
    this.stretch = 1
    this.samples = 0
    this.changedAt = 0
    this.errors = []
  }

  /** un răspuns (oricare: date, NO DATA): cât a durat */
  sample(ms: number) {
    if (!(ms > 0) || ms > 10_000) return
    this.rttMs = this.samples ? this.rttMs * 0.8 + ms * 0.2 : ms
    this.samples++
  }

  /** răspuns stricat („?”, BUFFER FULL, STOPPED, cadre trunchiate): adaptorul e sufocat sau e o clonă proastă */
  error(now: number) {
    this.errors.push(now)
    while (this.errors.length && now - this.errors[0] > 60_000) this.errors.shift()
  }

  errorsPerMin(now: number): number {
    while (this.errors.length && now - this.errors[0] > 60_000) this.errors.shift()
    return this.errors.length
  }

  capacity(): number {
    return this.rttMs > 0 ? 1000 / this.rttMs : Infinity
  }

  /**
   * Reevaluează factorul. `demandAt(f)` = câte cereri pe secundă cere programul la factorul f.
   * Crește când programul actual trece de 85% din capacitate (sau vin multe erori); scade când și
   * la jumătate de factor ar rămâne sub 60%. Întoarce noul factor dacă s-a schimbat, altfel null.
   */
  update(demandAt: (stretch: number) => number, now: number): number | null {
    if (this.samples < 10) return null
    const cap = this.capacity()
    const errs = this.errorsPerMin(now)
    let next = this.stretch
    if ((demandAt(this.stretch) > 0.85 * cap || errs > 5) && this.stretch < 8 && now - this.changedAt > 5000) next = this.stretch * 2
    else if (this.stretch > 1 && errs <= 1 && demandAt(this.stretch / 2) < 0.6 * cap && now - this.changedAt > 20_000) next = this.stretch / 2
    if (next === this.stretch) return null
    this.stretch = next
    this.changedAt = now
    return next
  }
}

/** Câte cereri pe secundă înseamnă un program (perioadele la factorul 1; `perRequest` = PID-uri pe cerere). */
export function demandOf(periods: readonly { ms: number; stretchable: boolean }[], stretch: number, perRequest = 1): number {
  let d = 0
  for (const p of periods) d += 1000 / Math.max(p.stretchable ? p.ms * stretch : p.ms, 50)
  return d / Math.max(1, perRequest)
}

// ---- calitatea valorii ----

/** `ok` = proaspătă; `stale` = veche (peste 2 perioade, sau legătura s-a rupt), arătată estompat */
export type ObdQuality = 'ok' | 'stale'

/** De unde vine valoarea: ECU (PID, brut), adaptor (ATRV, nu e de la mașină), calculată de aplicație. */
export type ObdSource = 'ecu' | 'adapter' | 'calc'

/**
 * Calitatea unei valori după vârstă: proaspătă până la de 2 ori perioada așteptată (minimum
 * 1,5 s, că un ciclu poate întârzia), apoi veche. Cine întreabă decide până când o mai arată.
 */
export function qualityOf(ageMs: number, periodMs: number): ObdQuality {
  return ageMs <= Math.max(2 * periodMs, 1500) ? 'ok' : 'stale'
}

/** Cât se mai țin valorile după ce legătura se rupe în mers (apoi dispar, nu rămân înghețate). */
export const HOLD_AFTER_LOSS_MS = 2000

// ---- gateway CAN (SGW) ----

/**
 * Mașinile cu gateway de securitate (VW/Stellantis/FCA mai noi, multe electrice) răspund doar
 * la câteva PID-uri mod 01 sau la niciunul. După 30 s de citire: dacă cel mult 20% din PID-urile
 * declarate au răspuns vreodată (și erau măcar 5), mașina e marcată „gateway”: păstrăm ce
 * răspunde și nu mai insistăm pe restul (consumă bateria și poate trezi module).
 */
export function gatewayLimited(declared: number, answered: number): boolean {
  return declared >= 5 && answered / declared <= 0.2
}
export const GATEWAY_WINDOW_MS = 30_000

// ---- comenzi permise ----

/**
 * Siguranță: adaptorul primește doar comenzi AT și modurile OBD de citire (01, 03, 07, 09, 0A)
 * plus 04 (ștergerea codurilor, doar la cererea utilizatorului). Niciodată UDS de scriere,
 * rutine sau reset (2E, 31, 11…), și nici altceva neprevăzut.
 */
export function commandAllowed(cmd: string): boolean {
  const c = cmd.replace(/\s/g, '').toUpperCase()
  if (c.startsWith('AT')) return true
  return /^(01|03|04|07|09|0A)([0-9A-F]{2})*$/.test(c)
}
