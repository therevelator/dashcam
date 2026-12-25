/**
 * Protecția cerului și expunerea Auto: doar calcule, fără React Native, ca să poată fi verificate cu
 * node --experimental-strip-types tools/exposure/check_exposure.mts
 */

/** ce măsurăm pe o imagine din preview */
export interface SkySample {
  /** fracția din zona cerului (sus, 0–35%) care e arsă, albă (luma ≥ CLIP_LUMA) */
  skyClipped: number
  /** luminozitatea medie a drumului (50–85% din înălțime, 15–85% din lățime), 0..255 */
  road: number
  /** fracția arsă din zona în care vin mașinile din față (30–80% din înălțime): farurile, noaptea */
  glare: number
  /**
   * Cât din cer, respectiv din zona mașinilor, are luma ≥ LEVELS[i]: spune cât s-ar arde dacă am urca,
   * înainte să urcăm. Fără asta expunerea ar urca, ar arde cerul și ar coborî la loc, la nesfârșit.
   */
  skyAbove: number[]
  trafficAbove: number[]
}

/** alb în imagine; multe telefoane opresc cerul ars la 240–250, nu la 255 */
export const CLIP_LUMA = 240
/** cât schimbăm la o treaptă */
export const EV_STEP = 1 / 3
/** curba imaginii: o treaptă întreagă (1 EV) înmulțește luma cu 2^(1/2,2) */
const GAMMA = 2.2
/** luma de la care un pixel ajunge alb după 0, 1, 2, 3, 4 trepte de 1/3 EV în sus */
export const LEVELS = [0, 1, 2, 3, 4].map((n) => CLIP_LUMA / 2 ** ((n * EV_STEP) / GAMMA))
const SKY_BOTTOM = 0.35
const ROAD_TOP = 0.5
const ROAD_BOTTOM = 0.85
const ROAD_SIDE = 0.15
const GLARE_TOP = 0.3
const GLARE_BOTTOM = 0.8
/** sub atât e bandă neagră (preview-ul e „contain”: imaginea 16:9 nu umple ecranul) */
const BAR_LUMA = 2

/**
 * Măsurătorile pe o imagine RGB(A) dreaptă (deja micșorată, ~100–200 px pe lățime).
 * `ch` = pozițiile R, G, B în pixel. Benzile negre de pe margini nu se numără: pe Fold sau în
 * portret ocupau o bună parte din „cer” și cerul ars părea mult mai mic decât e.
 */
export function measureSky(buf: Uint8Array, w: number, h: number, stride: number, bpp: number, ch: number[]): SkySample {
  'worklet'
  const r = ch[0]
  const g = ch[1]
  const b = ch[2]
  const luma = (x: number, y: number) => {
    const i = y * stride + x * bpp
    return (buf[i + r] * 54 + buf[i + g] * 183 + buf[i + b] * 19) >> 8
  }
  const rowBlack = (y: number) => {
    for (let x = 0; x < w; x++) if (luma(x, y) > BAR_LUMA) return false
    return true
  }
  const colBlack = (x: number) => {
    for (let y = 0; y < h; y++) if (luma(x, y) > BAR_LUMA) return false
    return true
  }
  let top = 0
  let bottom = h
  let left = 0
  let right = w
  while (top < bottom && rowBlack(top)) top++
  while (bottom > top && rowBlack(bottom - 1)) bottom--
  while (left < right && colBlack(left)) left++
  while (right > left && colBlack(right - 1)) right--
  // imagine neagră aproape toată (noapte fără lumini): nu sunt benzi, măsurăm tot cadrul
  if (bottom - top < h * 0.25 || right - left < w * 0.25) {
    top = 0
    bottom = h
    left = 0
    right = w
  }
  const iw = right - left
  const ih = bottom - top

  /** fracția de pixeli din rândurile y0..y1 peste fiecare prag din LEVELS */
  const above = (from: number, to: number) => {
    const n = LEVELS.map(() => 0)
    for (let y = from; y < to; y++)
      for (let x = left; x < right; x++) {
        const l = luma(x, y)
        for (let i = 0; i < LEVELS.length; i++) if (l >= LEVELS[i]) n[i]++
      }
    const all = (to - from) * iw
    return n.map((v) => (all > 0 ? v / all : 0))
  }
  const skyAbove = above(top, top + Math.max(1, Math.floor(ih * SKY_BOTTOM)))

  const y0 = top + Math.floor(ih * ROAD_TOP)
  const y1 = Math.min(bottom, Math.max(y0 + 1, top + Math.floor(ih * ROAD_BOTTOM)))
  const x0 = left + Math.floor(iw * ROAD_SIDE)
  const x1 = Math.max(x0 + 1, left + Math.ceil(iw * (1 - ROAD_SIDE)))
  let sum = 0
  let n = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      sum += luma(x, y)
      n++
    }
  }
  const trafficAbove = above(top + Math.floor(ih * GLARE_TOP), top + Math.floor(ih * GLARE_BOTTOM))
  return { skyClipped: skyAbove[0], road: n ? sum / n : 0, glare: trafficAbove[0], skyAbove, trafficAbove }
}

/**
 * Plaja în care se mișcă Auto și pragurile ei. EV-ul e cel trimis camerei, cu tot cu al modului:
 * camera își face singură expunerea pe drum, iar aici o mutăm în jurul ei.
 */
export interface AutoRange {
  lo: number
  hi: number
  /** de unde pornim */
  start: number
  /** luma drumului sub care urcăm / spre care mergem / peste care coborâm */
  dark: number
  target: number
  hot: number
  /** pentru cer și lumini din față nu coborâm drumul sub atât */
  roadMin: number
  /** drum prea întunecat: urcăm chiar dacă se arde cerul */
  roadLow: number
  /** cât din cer, respectiv din zona mașinilor, poate rămâne alb */
  skyMax: number
  trafficMax: number
}
export const DAY_RANGE: AutoRange = { lo: -2.5, hi: 1.5, start: 0, dark: 85, target: 112, hot: 150, roadMin: 62, roadLow: 48, skyMax: 0.05, trafficMax: 0.04 }
export const NIGHT_RANGE: AutoRange = { lo: -2, hi: 2, start: 1, dark: 62, target: 82, hot: 125, roadMin: 45, roadLow: 32, skyMax: 0.08, trafficMax: 0.03 }

/**
 * Plaja de acum. `pref` = cât mai luminos sau mai întunecat vrea utilizatorul imaginea (rigla și expunerea
 * modului): mută ținta, nu oprește Auto. `min`/`max` = ce poate camera telefonului: dincolo de ele valoarea
 * nu are efect, iar o corecție socotită de acolo nu s-ar vedea.
 */
export function autoRange(night: boolean, pref = 0, min = -8, max = 8): AutoRange {
  const r = night ? NIGHT_RANGE : DAY_RANGE
  const k = 2 ** (pref / GAMMA)
  const ev = (v: number) => Math.max(min, Math.min(max, v + pref))
  return {
    ...r,
    lo: ev(r.lo),
    hi: ev(r.hi),
    start: ev(r.start),
    dark: r.dark * k,
    target: r.target * k,
    hot: Math.min(215, r.hot * k),
    roadMin: r.roadMin * k,
    roadLow: r.roadLow * k,
  }
}

/** câte imagini la rând confirmă o schimbare: în jos repede, în sus după ce trece umbra unui pod */
const DOWN_AFTER = 2
const UP_AFTER = 3
/** imaginea e bună: revenim încet spre valoarea de pornire */
const DRIFT_AFTER = 8
/** cel mult atât dintr-odată */
const DOWN_MAX = 1
const UP_MAX = 1

export interface AutoState {
  ev: number
  down: number
  up: number
  drift: number
}

export const autoIdle = (range: AutoRange): AutoState => ({ ev: range.start, down: 0, up: 0, drift: 0 })

/** trepte (EV) între două valori de luma */
const stops = (a: number, b: number) => GAMMA * Math.log2(Math.max(1, a) / Math.max(1, b))
const whole = (v: number) => Math.floor(v / EV_STEP + 1e-6) * EV_STEP
/** cu cât coborâm când e alb de `n` ori mai mult decât se acceptă */
const burnDown = (part: number, max: number) => (part > max ? EV_STEP + 0.4 * Math.log2(part / max) : 0)

/**
 * Un pas al expunerii Auto, pe o imagine: socotește direct cu câte trepte e greșită expunerea și sare acolo.
 * - drum prea luminos, cer alb sau lumină puternică în față -> în jos, cât drumul încă se vede;
 * - drum prea întunecat -> în sus, cât încape fără să ardă cerul (sub `roadLow`, oricum);
 * - imagine bună -> încet înapoi spre valoarea de pornire.
 * `skyGuard` = protecția cerului pornită (altfel doar drumul contează).
 */
export function autoStep(s: AutoState, m: SkySample, range: AutoRange, skyGuard = true): AutoState {
  const eps = 1e-6
  const from = Math.max(range.lo, Math.min(range.hi, s.ev))
  const burn = skyGuard ? Math.max(burnDown(m.skyAbove[0], range.skyMax), burnDown(m.trafficAbove[0], range.trafficMax)) : 0
  const tooHot = m.road > range.hot ? stops(m.road, range.target) : 0
  const down = whole(Math.min(DOWN_MAX, from - range.lo, Math.max(tooHot, Math.min(burn, stops(m.road, range.roadMin)))))

  /** câte trepte în sus încap fără să ardem, cu una de rezervă: la limită, expunerea ar pulsa */
  let room = -1
  while (
    room + 2 < LEVELS.length &&
    (!skyGuard || (m.skyAbove[room + 2] <= range.skyMax && m.trafficAbove[room + 2] <= range.trafficMax))
  )
    room++
  room = Math.max(0, room)
  let up = 0
  if (!down && m.road < range.dark) {
    up = Math.min(stops(range.target, m.road), room * EV_STEP)
    if (m.road < range.roadLow) up = Math.max(up, EV_STEP, stops(range.roadLow, m.road))
    up = whole(Math.min(UP_MAX, range.hi - from, up))
  }

  let back = 0
  if (!down && !up) {
    const step = 2 ** (EV_STEP / GAMMA)
    if (from < range.start - eps && room > 0 && m.road * step < range.hot) back = Math.min(EV_STEP, range.start - from)
    if (from > range.start + eps && m.road / step > range.dark * 1.1) back = -Math.min(EV_STEP, from - range.start)
  }

  const next: AutoState = { ev: from, down: down > 0 ? s.down + 1 : 0, up: up > 0 ? s.up + 1 : 0, drift: back !== 0 ? s.drift + 1 : 0 }
  const move = next.down >= DOWN_AFTER ? -down : next.up >= UP_AFTER ? up : next.drift >= DRIFT_AFTER ? back : 0
  if (move === 0) return next
  const ev = Math.max(range.lo, Math.min(range.hi, from + move))
  return { ev: Math.abs(ev) < eps ? 0 : ev, down: 0, up: 0, drift: 0 }
}

// ---- farurile din față, noaptea ----

/** de la atât din zona mașinilor ars în alb coborâm (o pereche de faruri aproape, cu halou) */
export const GLARE_ON = 0.004
/** fază lungă în plin: tăiem tot */
const GLARE_FULL = 0.03
/** sub atât farurile au trecut; mult sub prag, pentru că la expunerea coborâtă pata lor e mai mică */
export const GLARE_OFF = 0.001
const CUT_MIN = 1
const CUT_MAX = 3
/** sub atât (EV-ul trimis camerei) nu coborâm nici pentru faruri */
export const GLARE_FLOOR = -2
/** cât așteptăm după ce au trecut; se dublează dacă apar iar imediat, ca să nu pulseze într-o coloană */
const HOLD_MS = 500
const HOLD_MAX_MS = 4000
const AGAIN_MS = 2500
/** o lumină care stă acolo mai mult de atât nu e o mașină care trece: rămâne doar tăierea mică */
const GLARE_STATIC_MS = 6000

export interface GlareState {
  /** cu cât e coborâtă acum expunerea pentru faruri, EV */
  cut: number
  /** de când durează */
  since: number
  /** ultima imagine cu faruri */
  seen: number
  hold: number
  released: number
}

export const GLARE_IDLE: GlareState = { cut: 0, since: 0, seen: 0, hold: HOLD_MS, released: -AGAIN_MS }

/**
 * Farurile unei mașini din față (fază lungă) ard numărul ei. Spre deosebire de restul expunerii Auto,
 * aici reacționăm la prima imagine și dintr-odată, apoi revenim imediat ce au trecut.
 */
export function glareStep(s: GlareState, glare: number, now: number): GlareState {
  const lit = glare >= (s.cut > 0 ? GLARE_OFF : GLARE_ON)
  if (lit) {
    const fresh = s.cut === 0
    const hold = !fresh ? s.hold : now - s.released < AGAIN_MS ? Math.min(HOLD_MAX_MS, s.hold * 2) : HOLD_MS
    const since = fresh ? now : s.since
    const f = Math.log(Math.max(glare, GLARE_ON) / GLARE_ON) / Math.log(GLARE_FULL / GLARE_ON)
    const want = Math.round((CUT_MIN + (CUT_MAX - CUT_MIN) * Math.min(1, f)) / EV_STEP) * EV_STEP
    // la expunerea coborâtă pata e mai mică: tăierea doar crește cât țin farurile
    const cut = now - since > GLARE_STATIC_MS ? CUT_MIN : Math.max(s.cut, want)
    return { cut, since, seen: now, hold, released: s.released }
  }
  if (s.cut === 0 || now - s.seen < s.hold) return s
  return { ...s, cut: 0, released: now }
}

/** expunerea Auto cu tot cu tăierea pentru faruri */
export const withGlare = (ev: number, cut: number, min = GLARE_FLOOR) => (cut > 0 ? Math.min(ev, Math.max(GLARE_FLOOR, min, ev - cut)) : ev)
