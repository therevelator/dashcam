/**
 * Protecția cerului și expunerea Auto: doar calcule, fără React Native, ca să poată fi verificate cu
 * node --experimental-strip-types tools/exposure/check_exposure.mts
 */

/** ce măsurăm pe o imagine din preview */
export interface SkySample {
  /** fracția din zona cerului (sus, 0–35%) care e arsă, albă (luma ≥ CLIP_LUMA) */
  skyClipped: number
  /** fracția din zona cerului care s-ar arde la o treaptă mai sus (luma ≥ NEAR_LUMA) */
  skyNear: number
  /** luminozitatea medie a drumului (50–85% din înălțime, 15–85% din lățime), 0..255 */
  road: number
  /** fracția arsă din zona în care vin mașinile din față (30–80% din înălțime): farurile, noaptea */
  glare: number
}

/** alb în imagine; multe telefoane opresc cerul ars la 240–250, nu la 255 */
export const CLIP_LUMA = 240
/** o treaptă de 1/3 EV ridică luma cu până la ~15–20%: peste atât, cerul s-ar arde la loc */
export const NEAR_LUMA = 200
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

  const skyEnd = top + Math.max(1, Math.floor(ih * SKY_BOTTOM))
  let clipped = 0
  let near = 0
  for (let y = top; y < skyEnd; y++) {
    for (let x = left; x < right; x++) {
      const l = luma(x, y)
      if (l >= CLIP_LUMA) clipped++
      if (l >= NEAR_LUMA) near++
    }
  }
  const skyN = (skyEnd - top) * iw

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
  const g0 = top + Math.floor(ih * GLARE_TOP)
  const g1 = top + Math.floor(ih * GLARE_BOTTOM)
  let burnt = 0
  for (let y = g0; y < g1; y++) for (let x = left; x < right; x++) if (luma(x, y) >= CLIP_LUMA) burnt++
  const glareN = (g1 - g0) * iw
  return { skyClipped: skyN ? clipped / skyN : 0, skyNear: skyN ? near / skyN : 0, road: n ? sum / n : 0, glare: glareN ? burnt / glareN : 0 }
}

/** cât schimbăm la o treaptă; dublu când imaginea e departe de ce trebuie */
export const SKY_STEP = 1 / 3
/** cerul e în regulă și după încă o treaptă în sus: sub 8% din el aproape alb */
export const SKY_NEAR_LO = 0.08
/** peste atât din cer ars: coborâm cu pas dublu, la fiecare imagine */
export const SKY_CLIP_STRONG = 0.4

/**
 * Plaja în care se mișcă Auto (compensarea, adunată la cea a modului, aceeași scară ca rigla) și
 * pragurile ei. Ziua cerul e important: coborâm până la −2, cât drumul încă se vede. Noaptea ne
 * luăm după drum (`dark`…`hot`), iar baza e doar punctul de pornire.
 * Între `dark` și `hot`, respectiv `roadLow` și `roadMin`, trebuie să încapă o treaptă (~25% luma),
 * altfel expunerea ar pulsa.
 */
export interface AutoRange {
  lo: number
  hi: number
  base: number
  /** luma drumului sub care urcăm (dacă cerul nu se arde) */
  dark: number
  /** luma drumului peste care coborâm, orice ar fi cu cerul */
  hot: number
  /** cer ars: fracția albă din zona de sus de la care coborâm */
  skyClip: number
  /** pentru cer nu coborâm dacă drumul e deja sub atât */
  roadMin: number
  /** drum prea întunecat: urcăm chiar dacă se arde cerul */
  roadLow: number
}
export const DAY_RANGE: AutoRange = { lo: -2, hi: 1, base: 0, dark: 60, hot: 175, skyClip: 0.12, roadMin: 55, roadLow: 40 }
export const NIGHT_RANGE: AutoRange = { lo: -1, hi: 2, base: 1, dark: 105, hot: 145, skyClip: 0.3, roadMin: 75, roadLow: 55 }
export const autoRange = (night: boolean) => (night ? NIGHT_RANGE : DAY_RANGE)

/** câte imagini la rând trebuie să confirme o schimbare (după o schimbare, imaginile se numără din nou abia când s-a văzut efectul ei) */
const DOWN_AFTER = 2
const UP_AFTER = 2
/** revenirea spre valoarea de bază e mai lentă (să nu oscileze) */
const DRIFT_AFTER = 3
/** o treaptă de 1/3 EV schimbă luma cu ~25%; revenim doar dacă rămâne loc după pas */
const DRIFT_MARGIN = 1.35

export interface SkyGuardState {
  ev: number
  over: number
  under: number
  drift: number
}

export const SKY_IDLE: SkyGuardState = { ev: 0, over: 0, under: 0, drift: 0 }

const snap = (v: number) => Math.round(v * 3) / 3

/**
 * Un pas al expunerii Auto, pe o imagine din preview:
 * - prea luminos (cerul ars și drumul încă se vede, sau drumul ars) -> în jos după 2 imagini; cu
 *   mult cer ars, 2/3 EV la fiecare imagine (de la 0 la −2 în 2–3 s);
 * - prea întunecat (drumul sub `dark` și cerul are loc, sau drumul sub `roadLow`) -> în sus după 2
 *   imagini, cu 2/3 EV dacă drumul e foarte întunecat (tunel);
 * - altfel, după 3 imagini, un pas înapoi spre `range.base`, dacă imaginea suportă pasul.
 * Rămâne în [range.lo, range.hi]; dacă plaja s-a schimbat (zi <-> noapte) sare direct pe bază.
 * `skyGuard` = protecția cerului pornită (altfel cerul ars nu coboară expunerea).
 */
export function skyGuardStep(s: SkyGuardState, m: SkySample, range: AutoRange = DAY_RANGE, skyGuard = true): SkyGuardState {
  const eps = 1e-6
  if (s.ev < range.lo - eps || s.ev > range.hi + eps) return { ev: range.base, over: 0, under: 0, drift: 0 }
  const skyBurnt = skyGuard && m.skyClipped >= range.skyClip
  // cerul suportă încă o treaptă în sus fără să se ardă la loc
  const skyRoom = !skyGuard || m.skyNear <= SKY_NEAR_LO
  const tooBright = ((skyBurnt && m.road >= range.roadMin) || m.road >= range.hot) && s.ev > range.lo + eps
  const tooDark = !tooBright && ((skyRoom && m.road < range.dark) || m.road < range.roadLow) && s.ev < range.hi - eps
  const back =
    !tooBright &&
    !tooDark &&
    (s.ev > range.base + eps
      ? m.road >= range.dark * DRIFT_MARGIN
      : s.ev < range.base - eps
        ? skyRoom && m.road * DRIFT_MARGIN < range.hot
        : false)
  let { ev, over, under, drift } = s
  over = tooBright ? over + 1 : 0
  under = tooDark ? under + 1 : 0
  drift = back ? drift + 1 : 0
  if (over >= DOWN_AFTER) {
    // pas dublu doar cât drumul are de unde coborî
    const strong = (skyBurnt && m.skyClipped >= SKY_CLIP_STRONG && m.road >= range.roadMin * 1.5) || m.road >= range.hot * 1.2
    ev = Math.max(range.lo, snap(ev - SKY_STEP * (strong ? 2 : 1)))
    over = strong ? DOWN_AFTER - 1 : 0
  } else if (under >= UP_AFTER) {
    const strong = skyRoom && m.road < range.roadLow
    ev = Math.min(range.hi, snap(ev + SKY_STEP * (strong ? 2 : 1)))
    under = strong ? UP_AFTER - 1 : 0
  } else if (drift >= DRIFT_AFTER) {
    ev = ev > range.base ? Math.max(range.base, snap(ev - SKY_STEP)) : Math.min(range.base, snap(ev + SKY_STEP))
    drift = 0
  }
  if (Math.abs(ev) < eps) ev = 0
  return { ev, over, under, drift }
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
/** sub atât (Auto, pe scara riglei) nu coborâm nici pentru faruri */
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
    const want = snap(CUT_MIN + (CUT_MAX - CUT_MIN) * Math.min(1, f))
    // la expunerea coborâtă pata e mai mică: tăierea doar crește cât țin farurile
    const cut = now - since > GLARE_STATIC_MS ? CUT_MIN : Math.max(s.cut, want)
    return { cut, since, seen: now, hold, released: s.released }
  }
  if (s.cut === 0 || now - s.seen < s.hold) return s
  return { ...s, cut: 0, released: now }
}

/** expunerea Auto cu tot cu tăierea pentru faruri */
export const withGlare = (ev: number, cut: number) => (cut > 0 ? Math.min(ev, Math.max(GLARE_FLOOR, ev - cut)) : ev)
