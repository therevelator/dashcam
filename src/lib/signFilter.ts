/**
 * Regulile care decid dacă un semn citit de model e pentru noi. Fără dependențe de React Native:
 * se verifică direct în Node (tools/signs-model/check_sign_filter.mts).
 */

/** cum merge mașina în momentul în care a fost citit semnul */
export interface Motion {
  /** km/h; null = GPS-ul nu dă viteza */
  speedKmh: number | null
  /** cât s-a schimbat direcția de mers în ultimele secunde, grade (0 = drept sau necunoscut) */
  turnDeg: number
}

/** fereastra în care adunăm schimbarea de direcție */
export const TURN_WINDOW_MS = 5000
/**
 * De la atâtea grade în fereastră mașina e într-un giratoriu sau virează la intersecție: camera
 * mătură semnele celorlalte străzi. O curbă obișnuită de drum rămâne sub prag.
 */
export const TURNING_DEG = 35
/** virajul care ne scoate de pe drumul pe care era valabilă limita citită */
export const LEFT_ROAD_DEG = 50
/** sub viteza asta direcția din GPS nu e de încredere */
const MIN_HEADING_KMH = 9
/**
 * Un semn devine lizibil la cel mult ~30 m. Peste vitezele astea nu mai avem cum opri / ceda până
 * la el, deci e al altui drum (ieșirea din benzinărie, strada laterală).
 */
const STOP_MAX_KMH = 60
const YIELD_MAX_KMH = 80

export const YIELD_CLASS = 13
export const STOP_CLASS = 14

/** diferența dintre două direcții, -180..180 */
const delta = (a: number, b: number) => ((b - a + 540) % 360) - 180

/** Adună direcțiile din GPS (~1/s) și spune cât a virat mașina în ultimele secunde. */
export class TurnTracker {
  private pts: { t: number; h: number }[] = []

  push(t: number, heading: number | null, speedKmh: number | null) {
    // pe loc direcția sare aiurea: păstrăm ce știam, fără puncte noi
    if (heading == null || heading < 0 || speedKmh == null || speedKmh < MIN_HEADING_KMH) return
    this.pts.push({ t, h: heading })
    while (this.pts.length > 30) this.pts.shift()
  }

  /** suma cu semn a schimbărilor (un giratoriu întreg dă 360, un slalom ~0), în modul */
  turn(now: number, windowMs = TURN_WINDOW_MS): number {
    let sum = 0
    for (let i = 1; i < this.pts.length; i++) {
      if (now - this.pts[i - 1].t > windowMs) continue
      sum += delta(this.pts[i - 1].h, this.pts[i].h)
    }
    return Math.abs(sum)
  }
}

/** ultima vedere a unui semn confirmat */
export interface Sighting {
  at: number
  /** metri parcurși de la pornire */
  odoM: number
}
/** nevăzut atâta timp ȘI după atâția metri, același tip de semn e alt indicator */
const NEW_SIGN_MS = 10_000
const NEW_SIGN_M = 80
/** fără GPS nu știm distanța: doar timpul */
const NEW_SIGN_NO_GPS_MS = 20_000

/**
 * E tot indicatorul pe care l-am anunțat deja? La semafor (fără metri parcurși) rămâne același oricât
 * am sta, iar un cadru ratat sau un alt semn citit între timp nu îl anunță din nou.
 */
export function sameSighting(prev: Sighting | undefined, now: number, odoM: number, hasGps: boolean): boolean {
  if (!prev) return false
  if (!hasGps) return now - prev.at < NEW_SIGN_NO_GPS_MS
  return now - prev.at < NEW_SIGN_MS || odoM - prev.odoM < NEW_SIGN_M
}

/**
 * Limita de 30 se încheie singură după atâția metri de la ultima vedere a semnului, dacă nu apare
 * altul (cerut de proprietar): apoi revine limita de dinainte. Un 30 pus în hartă rămâne afișat.
 */
export const SHORT_LIMIT_REACH_M = 50
export const isShortLimit = (kmh: number | undefined) => kmh === 30

/**
 * Un semn cu o viteză care nu e o limită folosită de aplicație („Limită 5”, viteza recomandată de 35).
 * Nu se arată deloc: ar sta lângă limita curentă ca o a doua limită.
 */
export const isUnusedLimit = (s: { mtsd?: string; limit?: number } | undefined) =>
  !!s && !s.limit && /^(regulatory|complementary)--maximum-speed-limit-/.test(s.mtsd ?? '')

export type SignGroup = 'limit' | 'stop' | 'minor' | 'other'

/** Semnul poate fi pentru noi, după cum mergem? (limitele nu se taie niciodată aici) */
export function fitsMotion(classId: number, group: SignGroup, m: Motion): boolean {
  if (group !== 'stop' && group !== 'minor') return true
  if (m.turnDeg >= TURNING_DEG) return false
  if (m.speedKmh == null) return true
  if (classId === STOP_CLASS) return m.speedKmh <= STOP_MAX_KMH
  if (classId === YIELD_CLASS) return m.speedKmh <= YIELD_MAX_KMH
  return true
}

/**
 * Clase Mapillary care nu există pe drumurile din Europa. „Wrong way” e un panou american, roșu cu
 * text: la noi ieșea doar ca citire greșită a altui semn roșu („accesul interzis” are clasa lui, 17,
 * iar cercul alb cu margine roșie, 15). „Unsure” e o săgeată de curbă fără direcție sigură.
 */
const NOT_IN_EUROPE = new Set(['regulatory--wrong-way', 'complementary--chevron-right-unsure'])
export const isForeignSign = (mtsd: string | undefined) => !!mtsd && NOT_IN_EUROPE.has(mtsd)

/**
 * Valoarea (km/h) a unei clase Mapillary care în Europa e tot o limită obișnuită:
 * - panoul luminos („led-80”);
 * - „complementary--maximum-speed-limit-30”: în SUA e viteza recomandată, pe galben. La noi pe
 *   galben sunt limitele temporare, deci modelul le poate citi așa.
 * 0 = nu e cazul (inclusiv valorile care nu există în Europa).
 */
export function aliasLimit(mtsd: string | undefined): number {
  const m = /^(?:complementary--maximum-speed-limit-|regulatory--maximum-speed-limit-led-)(\d+)$/.exec(mtsd ?? '')
  const v = m ? Number(m[1]) : 0
  return v >= 10 && v <= 130 && v % 10 === 0 ? v : 0
}
