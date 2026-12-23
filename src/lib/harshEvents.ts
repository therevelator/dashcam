/**
 * Frânări / accelerări / viraje bruște numărate din ce s-a înregistrat pe drum (pur, fără expo,
 * testabil cu node --experimental-strip-types).
 *
 * De ce: contoarele din rezumat vin doar din detectoarele live (frâna bruscă are praguri de
 * 0,45–0,75 g ținute 400 ms, gândite să blocheze clipul ca la impact; accelerările și virajele
 * depind de comutatorul „Accelerări bruște și viraje strânse”). Pe un drum agresiv ele pot rămâne
 * 0, iar scorul ieșea 100 deși graficul forței g arăta frânări peste frânări.
 *
 * Sursa: telemetria pe axele mașinii (vârful pe secundă, [ms, față/spate, stânga/dreapta, ...])
 * dacă axa „înainte” e învățată; altfel viteza și direcția GPS din traseu.
 * Un vârf din telemetrie contează doar dacă GPS-ul arată aceeași manevră (viteza chiar a scăzut / a
 * crescut, direcția chiar s-a schimbat): pe un drum cu gropi telefonul sare în suport și dă vârfuri de
 * 0,3–0,5 g la fiecare câteva secunde, iar scorul ajungea la 10 fără nicio manevră bruscă.
 *
 * Secundele peste prag la cel mult MERGE_MS una de alta = un singur episod.
 */

/** frânare / accelerare: ~0,3 g (pragul uzual la telematica de asigurări) */
export const HARSH_LON_G = 0.3
/** viraj: ~0,4 g lateral */
export const HARSH_LAT_G = 0.4
const MERGE_MS = 3000
/** sub atât (m/s, ~7 km/h) mașina stă: șocuri de la uși / telefon atins nu contează */
const MIN_SPEED = 2
const G = 9.81
/** peste ≈0,9 g din GPS e zgomot, nu mașină */
const MAX_GPS_G = 0.9

type Tele = readonly [number, number, number, number, number, ...(number | null | undefined)[]]
type Route = readonly [number, number, number, number, number, number]

export interface HarshCounts {
  /** de unde: telemetria accelerometrului, GPS-ul din traseu, sau nimic */
  source: 'tele' | 'gps' | null
  brakes: number
  accels: number
  turns: number
  /** momentele de început ale episoadelor, ms de la start */
  brakeAt: number[]
  accelAt: number[]
  turnAt: number[]
}

class Episodes {
  at: number[] = []
  private last = -Infinity
  hit(t: number) {
    if (t - this.last > MERGE_MS) this.at.push(t)
    this.last = t
  }
}

/** cât trebuie să arate GPS-ul (mai lent și mai neted) ca să confirme un vârf din telemetrie, g */
const GPS_LON_G = 0.2
const GPS_LAT_G = 0.25
/** cât poate întârzia GPS-ul față de accelerometru */
const CONFIRM_MS = 3500

/** Ce arată GPS-ul în jurul lui t: frânarea, accelerarea și forța laterală cele mai mari, g. */
function gpsManeuver(route: readonly Route[], t: number, from: { i: number }) {
  const out = { brake: 0, accel: 0, turn: 0 }
  while (from.i < route.length && route[from.i][0] < t - CONFIRM_MS) from.i++
  for (let k = from.i; k < route.length && route[k][0] <= t + CONFIRM_MS; k++) {
    const p = route[k]
    for (let m = k - 1; m >= from.i && p[0] - route[m][0] <= 3500; m--) {
      const q = route[m]
      const dt = (p[0] - q[0]) / 1000
      if (p[3] < 0 || q[3] < 0 || dt < 1.5) continue
      const g = (p[3] - q[3]) / dt / G
      out.brake = Math.max(out.brake, -g)
      out.accel = Math.max(out.accel, g)
    }
    const o = route[k - 1]
    if (o && k > from.i) out.turn = Math.max(out.turn, lateralG(o, p))
  }
  return out
}

/** forța laterală între două probe: viteză × viteza de rotire a direcției, g */
function lateralG(o: Route, p: Route): number {
  const dt = (p[0] - o[0]) / 1000
  if (p[5] < 0 || o[5] < 0 || p[3] <= 5 || dt <= 0 || dt > 3) return 0
  let dh = Math.abs(p[5] - o[5]) % 360
  if (dh > 180) dh = 360 - dh
  return (p[3] * ((dh * Math.PI) / 180)) / dt / G
}

/**
 * Șocul de la t a schimbat mersul mașinii? true / false din viteza GPS (cel puțin 4 m/s pierduți în
 * 4 s), null = nu avem viteză acolo.
 */
export function shockSlowedCar(route: readonly Route[], t: number): boolean | null {
  let before = -1
  let after = Infinity
  for (const p of route) {
    if (p[3] < 0) continue
    if (p[0] >= t - 3000 && p[0] <= t) before = Math.max(before, p[3])
    else if (p[0] > t && p[0] <= t + 4000) after = Math.min(after, p[3])
  }
  return before < 0 || after === Infinity ? null : before - after >= 4
}

/** viteza (m/s) cea mai mare din traseu în ±2 s de t; null = nu știm (fără traseu / viteză) */
function speedNear(route: readonly Route[], t: number, from: { i: number }): number | null {
  if (!route.length) return null
  while (from.i < route.length && route[from.i][0] < t - 2000) from.i++
  let best: number | null = null
  for (let k = from.i; k < route.length && route[k][0] <= t + 2000; k++) {
    if (route[k][3] >= 0) best = Math.max(best ?? 0, route[k][3])
  }
  return best
}

export function harshCounts(tele: readonly Tele[] | undefined, route: readonly Route[] | undefined): HarshCounts {
  const r = route ?? []
  const brake = new Episodes()
  const accel = new Episodes()
  const turn = new Episodes()
  const axes = !!tele?.some((p) => p[1] || p[2])
  if (tele && axes) {
    const ptr = { i: 0 }
    const near = { i: 0 }
    for (const [t, lon, lat] of tele) {
      if (Math.abs(lon) < HARSH_LON_G && Math.abs(lat) < HARSH_LAT_G) continue
      const v = speedNear(r, t, ptr)
      if (v != null && v < MIN_SPEED) continue
      const seen = gpsManeuver(r, t, near)
      if (-lon >= HARSH_LON_G && seen.brake >= GPS_LON_G) brake.hit(t)
      if (lon >= HARSH_LON_G && seen.accel >= GPS_LON_G) accel.hit(t)
      if (Math.abs(lat) >= HARSH_LAT_G && seen.turn >= GPS_LAT_G) turn.hit(t)
    }
    return { source: 'tele', brakes: brake.at.length, accels: accel.at.length, turns: turn.at.length, brakeAt: brake.at, accelAt: accel.at, turnAt: turn.at }
  }
  if (r.length < 3) return { source: null, brakes: 0, accels: 0, turns: 0, brakeAt: [], accelAt: [], turnAt: [] }
  for (let i = 1; i < r.length; i++) {
    const p = r[i]
    // față/spate: Δv pe ~2 s (o probă GPS pe secundă e prea zgomotoasă singură)
    const q = r[Math.max(0, i - 2)]
    const dt2 = (p[0] - q[0]) / 1000
    if (p[3] >= 0 && q[3] >= 0 && dt2 >= 1 && dt2 <= 4 && Math.max(p[3], q[3]) >= MIN_SPEED) {
      const g = (p[3] - q[3]) / dt2 / G
      if (Math.abs(g) <= MAX_GPS_G) {
        if (g <= -HARSH_LON_G) brake.hit(p[0])
        else if (g >= HARSH_LON_G) accel.hit(p[0])
      }
    }
    // viraj: viteză × viteza de rotire a direcției
    const o = r[i - 1]
    const lat = lateralG(o, p)
    if (lat >= HARSH_LAT_G && lat <= MAX_GPS_G) turn.hit(p[0])
  }
  return { source: 'gps', brakes: brake.at.length, accels: accel.at.length, turns: turn.at.length, brakeAt: brake.at, accelAt: accel.at, turnAt: turn.at }
}
