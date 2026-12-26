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
  /** histogramele cerului și a zonei mașinilor: fracția de pixeli pe fiecare luma, 0..255 */
  sky: Float32Array
  traffic: Float32Array
}

/** alb în imagine; multe telefoane opresc cerul ars la 240–250, nu la 255 */
export const CLIP_LUMA = 240
/** curba imaginii: 1 EV înmulțește luma cu 2^(1/2,2) */
const GAMMA = 2.2
const SKY_BOTTOM = 0.35
const ROAD_TOP = 0.5
const ROAD_BOTTOM = 0.85
const ROAD_SIDE = 0.15
const GLARE_TOP = 0.3
const GLARE_BOTTOM = 0.8
/** sub atât e bandă neagră (preview-ul e „contain”: imaginea 16:9 nu umple ecranul) */
const BAR_LUMA = 2

/** fracția arsă dintr-o histogramă */
const burnt = (h: Float32Array) => {
  let n = 0
  for (let l = CLIP_LUMA; l < 256; l++) n += h[l]
  return n
}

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

  const histogram = (from: number, to: number) => {
    const n = new Float32Array(256)
    const one = 1 / Math.max(1, (to - from) * iw)
    for (let y = from; y < to; y++) for (let x = left; x < right; x++) n[luma(x, y)] += one
    return n
  }
  const sky = histogram(top, top + Math.max(1, Math.floor(ih * SKY_BOTTOM)))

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
  const traffic = histogram(top + Math.floor(ih * GLARE_TOP), top + Math.floor(ih * GLARE_BOTTOM))
  return { skyClipped: burnt(sky), road: n ? sum / n : 0, glare: burnt(traffic), sky, traffic }
}

/**
 * Plaja în care se mișcă Auto și ținta ei. EV-ul e cel trimis camerei, cu tot cu al modului:
 * camera își face singură expunerea pe drum, iar aici o mutăm în jurul ei.
 */
export interface AutoRange {
  lo: number
  hi: number
  /** de unde pornim, până vine prima imagine */
  start: number
  /** luma la care ținem drumul */
  target: number
  /** pentru cer și lumini din față nu coborâm drumul sub atât */
  roadMin: number
  /** drum prea întunecat: urcăm chiar dacă se arde cerul */
  roadLow: number
  /** cât din cer, respectiv din zona mașinilor, poate rămâne alb */
  skyMax: number
  trafficMax: number
}
export const DAY_RANGE: AutoRange = { lo: -1.3, hi: 0.3, start: 0, target: 114, roadMin: 62, roadLow: 50, skyMax: 0.05, trafficMax: 0.04 }
export const NIGHT_RANGE: AutoRange = { lo: -1, hi: 1.5, start: 1, target: 84, roadMin: 45, roadLow: 34, skyMax: 0.08, trafficMax: 0.03 }

/**
 * Plaja de acum. `pref` = cu cât e modul mai luminos sau mai întunecat decât din fabrică: mută ținta. `min`/`max` = ce poate camera telefonului: dincolo de ele valoarea
 * nu are efect, iar o corecție socotită de acolo nu s-ar vedea.
 */
export function autoRange(night: boolean, pref = 0, min = -8, max = 8): AutoRange {
  const r = night ? NIGHT_RANGE : DAY_RANGE
  const k = 2 ** (pref / GAMMA)
  const ev = (v: number) => Math.max(min, Math.min(max, v + pref))
  return { ...r, lo: ev(r.lo), hi: ev(r.hi), start: ev(r.start), target: Math.min(200, r.target * k), roadMin: r.roadMin * k, roadLow: r.roadLow * k }
}

/** aceeași plajă, cu drumul ținut mai jos cu `ev` */
function darker(r: AutoRange, ev: number): AutoRange {
  const k = 2 ** (-ev / GAMMA)
  return { ...r, target: r.target * k, roadMin: r.roadMin * k, roadLow: r.roadLow * k }
}

/** EV între două valori de luma */
const stops = (a: number, b: number) => GAMMA * Math.log2(Math.max(1, a) / Math.max(1, b))

/**
 * Cât mai încape în sus (+) până începe să se ardă mai mult de `max` din zonă, sau cât trebuie coborât (−).
 * La limită trece prin zero fără salt, altfel expunerea ar pulsa acolo.
 */
function headroom(h: Float32Array, max: number): number {
  const white = burnt(h)
  if (white > max) return -0.1 - 0.25 * Math.log2(white / max)
  let n = white
  let l = CLIP_LUMA
  while (l > 1 && n <= max) n += h[--l]
  return stops(CLIP_LUMA, l) - 0.1
}

/**
 * Cu câți EV e greșită imaginea: drumul spre țintă, cât nu se ard cerul și luminile din față, iar pentru ele
 * în jos cât drumul încă se vede. `skyGuard` = protecția cerului pornită (altfel doar drumul contează).
 */
export function exposureError(m: SkySample, range: AutoRange, skyGuard = true): number {
  let d = 0.85 * stops(range.target, m.road)
  if (skyGuard) d = Math.min(d, Math.max(Math.min(headroom(m.sky, range.skyMax), headroom(m.traffic, range.trafficMax)), stops(range.roadMin, m.road)))
  return Math.max(d, Math.min(0.85 * stops(range.target, m.road), stops(range.roadLow, m.road)))
}

/**
 * Cât de repede mergem spre valoarea bună, EV pe secundă la 1 EV greșeală, și cel mult atât. Coborâm repede
 * (cer sau lumină arsă) și urcăm domol: telefonul își potrivește singur expunerea după drum, aici doar o corectăm,
 * iar ce e mai repede decât se vede efectul în imagine sare dintr-o parte în alta.
 */
const DOWN_GAIN = 0.9
const DOWN_MAX = 1.2
const UP_GAIN = 0.3
const UP_MAX = 0.5
/** măsurătorile se netezesc: un nor, un copac sau o umbră nu mută expunerea */
const SMOOTH_MS = 600
/** pornim abia la o greșeală care se vede și ne oprim aproape de țintă */
const START_EV = 0.35
const STOP_EV = 0.1
/** urcăm abia dacă imaginea rămâne prea întunecată atât; la un întuneric mare (tunel), mai repede */
const UP_HOLD_MS = 4000
const UP_HOLD_DARK_MS = 1000
const DARK_EV = 1
/** o cameră mai lentă decât credem se vede după întoarceri dese: la fiecare mergem mai domol, apoi uităm încet */
const TURN_EV = 0.4
const TURN_MS = 8000
const CALM_STEP = 1.5
const CALM_MAX = 4
const CALM_FORGET_MS = 60_000

/**
 * Expunerea Auto: la fiecare imagine se apropie puțin de valoarea bună. Nu socotește unde trebuie să ajungă
 * dintr-un singur cadru: asta cerea să știm cât de lentă e camera fiecărui telefon și cum desenează lumina, iar
 * pe un telefon adevărat a sărit între −2 și +2 EV (build 144).
 */
export class AutoExposure {
  ev: number
  private base: number
  private error = 0
  private last = 0
  private moving = 0
  private lowAt = -UP_HOLD_MS
  private calm = 1
  private extreme: number
  private down = false
  private turnedAt = 0
  private glare: GlareState = GLARE_IDLE

  constructor(ev: number) {
    this.ev = this.base = this.extreme = ev
  }

  get cut() {
    return this.glare.cut
  }

  /** altă țintă sau altă cameră: pornim de aici */
  reset(ev: number) {
    this.ev = this.base = this.extreme = ev
    this.error = this.last = this.moving = this.turnedAt = 0
    this.lowAt = -UP_HOLD_MS
    this.glare = GLARE_IDLE
  }

  /** `night` = farurile din față contează; ziua o pată albă e cerul sau o reflexie */
  step(m: SkySample, range: AutoRange, now: number, night: boolean, skyGuard = true): number {
    const dt = this.last ? Math.min(500, Math.max(1, now - this.last)) : 100
    this.last = now
    const clamp = (v: number) => Math.max(range.lo, Math.min(range.hi, v))
    this.glare = this.glare.cut > 0 || (night && isDark(m)) ? glareStep(this.glare, m.glare, now) : GLARE_IDLE
    const { cut, level } = this.glare
    if (cut > 0 && !level) {
      // farurile: dintr-odată; restul stă pe loc, imaginea întunecată nu spune nimic despre drum
      this.ev = Math.min(this.ev, withGlare(this.base, cut, range.lo))
      this.error = this.moving = 0
      this.lowAt = now
      return this.ev
    }
    const raw = exposureError(m, cut ? darker(range, cut) : range, skyGuard)
    this.error += (raw - this.error) * (1 - Math.exp(-dt / SMOOTH_MS))
    const e = this.error
    if (e < STOP_EV) this.lowAt = now
    if (e < -START_EV) this.moving = -1
    else if (e > START_EV && now - this.lowAt > (e > DARK_EV ? UP_HOLD_DARK_MS : UP_HOLD_MS)) this.moving = 1
    else if (this.moving * e < STOP_EV) this.moving = 0
    this.forget(dt)
    if (this.moving) {
      const speed = this.moving < 0 ? Math.max(-DOWN_MAX, DOWN_GAIN * e) : Math.min(UP_MAX, UP_GAIN * e)
      this.ev = clamp(this.ev + (speed * dt) / 1000 / this.calm)
      this.watchTurns(now)
    }
    this.base = clamp(this.ev + cut)
    return this.ev
  }

  private forget(dt: number) {
    this.calm += (1 - this.calm) * (1 - Math.exp(-dt / CALM_FORGET_MS))
  }

  /** două întoarceri la rând în scurt timp = pulsăm, nu urmărim lumina */
  private watchTurns(now: number) {
    if (this.down ? this.ev < this.extreme : this.ev > this.extreme) this.extreme = this.ev
    if (Math.abs(this.ev - this.extreme) < TURN_EV) return
    if (this.turnedAt && now - this.turnedAt < TURN_MS) this.calm = Math.min(CALM_MAX, this.calm * CALM_STEP)
    this.turnedAt = now
    this.down = !this.down
    this.extreme = this.ev
  }
}

/** noapte și în imagine, nu doar în setări: cerul e întunecat. Altfel pata albă nu e o pereche de faruri */
function isDark(m: SkySample) {
  let sum = 0
  for (let l = 0; l < 256; l++) sum += m.sky[l] * l
  return sum < 90
}

// ---- farurile din față, noaptea ----

/** de la atât din zona mașinilor ars în alb coborâm (o pereche de faruri aproape, cu halou) */
export const GLARE_ON = 0.004
/** fază lungă în plin: tăiem tot */
const GLARE_FULL = 0.03
/** sub atât farurile au trecut; mult sub prag, pentru că la expunerea coborâtă pata lor e mai mică */
export const GLARE_OFF = 0.001
const CUT_MIN = 0.7
const CUT_MAX = 1.7
/** sub atât (EV-ul trimis camerei) nu coborâm nici pentru faruri */
export const GLARE_FLOOR = -2
/** cât așteptăm după ce au trecut; se dublează dacă apar iar imediat, ca să nu pulseze într-o coloană */
const HOLD_MS = 800
const HOLD_MAX_MS = 4000
const AGAIN_MS = 6000
/**
 * O lumină care stă acolo mai mult de atât nu e o mașină care trece (stâlpi, vitrine, oraș): ținem imaginea
 * doar puțin mai jos, iar Auto merge mai departe. O mașină se vede ca o creștere bruscă peste lumina asta.
 */
const GLARE_STATIC_MS = 6000
const CUT_STATIC = 0.5
const GLARE_JUMP = 2.5
/** cât revine imaginea după tăiere, pata aceleiași lumini crește: nu e o mașină nouă */
const GLARE_LEARN_MS = 3000

export interface GlareState {
  /** cu cât e coborâtă acum expunerea pentru faruri, EV */
  cut: number
  /** de când durează */
  since: number
  /** ultima imagine cu faruri */
  seen: number
  hold: number
  released: number
  /** cât de mare e lumina care stă în cadru; 0 = farurile trec, nu stau */
  level: number
}

export const GLARE_IDLE: GlareState = { cut: 0, since: 0, seen: 0, hold: HOLD_MS, released: -AGAIN_MS, level: 0 }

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
    const want = Math.round((CUT_MIN + (CUT_MAX - CUT_MIN) * Math.min(1, f)) * 10) / 10
    // la expunerea coborâtă pata e mai mică: tăierea doar crește cât țin farurile
    const held = now - since - GLARE_STATIC_MS
    if (held <= 0) return { cut: Math.max(s.cut, want), since, seen: now, hold, released: s.released, level: 0 }
    if (held > GLARE_LEARN_MS && glare >= Math.max(GLARE_ON, s.level * GLARE_JUMP)) return { cut: want, since: now, seen: now, hold, released: s.released, level: 0 }
    const level = held <= GLARE_LEARN_MS ? Math.max(s.level, glare) : s.level + (glare - s.level) * 0.05
    return { cut: CUT_STATIC, since, seen: now, hold, released: s.released, level }
  }
  if (s.cut === 0 || now - s.seen < s.hold) return s
  return { ...s, cut: 0, released: now, level: 0 }
}

/** expunerea Auto cu tot cu tăierea pentru faruri */
export const withGlare = (ev: number, cut: number, min = GLARE_FLOOR) => (cut > 0 ? Math.min(ev, Math.max(GLARE_FLOOR, min, ev - cut)) : ev)
