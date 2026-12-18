import type { CameraOrientation } from 'react-native-vision-camera'
import { t, decSep } from '../i18n'

/**
 * Expunerea la condus: camera măsoară lumina pe zona de jos a cadrului (drum, mașini), nu pe tot
 * cadrul, unde cerul luminos trăgea totul în jos și drumul ieșea întunecat. Ca să nu ardă cerul,
 * „protecția cerului” (useSkyGuard) se uită la imaginea din preview și, dacă o bună parte din cer e
 * albă de tot, coboară expunerea în trepte mici, dar nu sub un minim de luminozitate a drumului.
 *
 * Toate pragurile de aici sunt de primă încercare și se reglează după testul pe drum.
 */

/** zona de măsurare, în imaginea dreaptă (cum o vezi pe ecran): centru și latura, 0..1 */
export interface MeterZone {
  x: number
  y: number
  /** latura zonei, fracție din cadru (Android: lățimea și înălțimea zonei; iOS: ignorată) */
  size: number
}

/**
 * Drumul și mașinile din fața ta: centrul la 2/3 din înălțime, zona de 50% acoperă aprox. 40–90%
 * din înălțime (de la orizont până deasupra capotei) și 25–75% din lățime.
 */
export const ROAD_ZONE: MeterZone = { x: 0.5, y: 0.65, size: 0.5 }

/** trepte de compensare manuală (−2…+2 EV, din 1/3 în 1/3) */
export const EV_STEPS = [-2, -5 / 3, -4 / 3, -1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1, 4 / 3, 5 / 3, 2]

/** 0.6666 -> „+0,7” (cum scrie pe aparatele foto) */
export function evLabel(ev: number | null): string {
  if (ev == null) return t('Auto')
  const r = Math.round(ev * 10) / 10
  if (r === 0) return '0'
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1).replace('.0', '').replace('.', decSep())}`
}

/**
 * Cu cât e rotită imaginea afișată (în sensul acelor de ceas) față de senzor, pentru camera din spate.
 * Android: senzorul camerei din spate e montat la 90° pe aproape toate telefoanele; VisionCamera
 * dă orientarea interfeței ca Surface.ROTATION_* (up=0, right=90, down=180, left=270).
 * iOS: punctul de expunere e în coordonatele senzorului = landscape cu butonul Home în dreapta
 * (UIInterfaceOrientation.landscapeRight, pe care VisionCamera îl numește 'left').
 */
export function sensorRotation(os: string, o: CameraOrientation): number {
  if (os === 'ios') return o === 'left' ? 0 : o === 'up' ? 90 : o === 'right' ? 180 : 270
  return o === 'right' ? 0 : o === 'up' ? 90 : o === 'left' ? 180 : 270
}

/** punctul din imaginea dreaptă -> coordonate normalizate ale senzorului */
export function toSensorPoint(x: number, y: number, rotation: number): { x: number; y: number } {
  switch (rotation) {
    case 90:
      return { x: y, y: 1 - x }
    case 180:
      return { x: 1 - x, y: 1 - y }
    case 270:
      return { x: 1 - y, y: x }
    default:
      return { x, y }
  }
}

// ---- protecția cerului ----

/** ce măsurăm pe o imagine din preview */
export interface SkySample {
  /** fracția din zona cerului (sus, 0–35%) care e albă de tot (luma ≥ CLIP_LUMA) */
  skyClipped: number
  /** luminozitatea medie a drumului (50–85% din înălțime, 15–85% din lățime), 0..255 */
  road: number
}

export const CLIP_LUMA = 248
const SKY_BOTTOM = 0.35
const ROAD_TOP = 0.5
const ROAD_BOTTOM = 0.85
const ROAD_SIDE = 0.15

/**
 * Măsurătorile pe o imagine RGB(A) dreaptă (deja micșorată, ~100–200 px pe lățime).
 * `ch` = pozițiile R, G, B în pixel.
 */
export function measureSky(buf: Uint8Array, w: number, h: number, stride: number, bpp: number, ch: number[]): SkySample {
  'worklet'
  const r = ch[0]
  const g = ch[1]
  const b = ch[2]
  const skyRows = Math.max(1, Math.floor(h * SKY_BOTTOM))
  let clipped = 0
  let skyN = 0
  for (let y = 0; y < skyRows; y++) {
    const row = y * stride
    for (let x = 0; x < w; x++) {
      const i = row + x * bpp
      const l = (buf[i + r] * 54 + buf[i + g] * 183 + buf[i + b] * 19) >> 8
      if (l >= CLIP_LUMA) clipped++
      skyN++
    }
  }
  const y0 = Math.floor(h * ROAD_TOP)
  const y1 = Math.max(y0 + 1, Math.floor(h * ROAD_BOTTOM))
  const x0 = Math.floor(w * ROAD_SIDE)
  const x1 = Math.max(x0 + 1, Math.ceil(w * (1 - ROAD_SIDE)))
  let sum = 0
  let n = 0
  for (let y = y0; y < y1 && y < h; y++) {
    const row = y * stride
    for (let x = x0; x < x1; x++) {
      const i = row + x * bpp
      sum += (buf[i + r] * 54 + buf[i + g] * 183 + buf[i + b] * 19) >> 8
      n++
    }
  }
  return { skyClipped: skyN ? clipped / skyN : 0, road: n ? sum / n : 0 }
}

/** cât schimbăm la o treaptă */
export const SKY_STEP = 1 / 3
export const SKY_MIN_EV = -1
/** cer ars: peste 30% din zona de sus e albă */
export const SKY_CLIP_HI = 0.3
/** cer în regulă: sub 8% alb -> putem urca înapoi */
export const SKY_CLIP_LO = 0.08
/** nu întunecăm drumul sub atât (luma medie, 0..255) */
export const ROAD_MIN = 75
/** drumul a ajuns prea întunecat (tunel, umbră lungă): urcăm înapoi */
export const ROAD_LOW = 60
/** drumul e prea luminos (ars), orice oră: coborâm */
export const ROAD_HOT = 175

/**
 * Plaja în care se mișcă Auto (compensarea, adunată la cea a modului, aceeași scară ca rigla):
 * ziua −1…+1 în jurul lui 0 (cer ars în jos, tunel / înnorat greu în sus); noaptea +1…+2 în
 * jurul lui +1,7 (oraș cu iluminat public: fără plus, imaginea ieșea mult prea întunecată).
 * `dark` = luma drumului sub care urcăm.
 */
export interface AutoRange {
  lo: number
  hi: number
  base: number
  dark: number
}
export const DAY_RANGE: AutoRange = { lo: SKY_MIN_EV, hi: 1, base: 0, dark: ROAD_LOW }
export const NIGHT_RANGE: AutoRange = { lo: 1, hi: 2, base: 5 / 3, dark: 105 }
export const autoRange = (night: boolean) => (night ? NIGHT_RANGE : DAY_RANGE)

/** câte imagini la rând trebuie să confirme o schimbare (o imagine la ~2 s) */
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
 * - prea luminos (cerul ars și drumul încă se vede, sau drumul ars) -> −1/3 EV după 2 imagini;
 * - prea întunecat (drumul sub `range.dark`, cerul nu e ars) -> +1/3 EV după 2 imagini;
 * - altfel, după 3 imagini, un pas înapoi spre `range.base`, dacă imaginea suportă pasul.
 * Rămâne în [range.lo, range.hi]; dacă plaja s-a schimbat (zi <-> noapte) sare direct pe bază.
 * `skyGuard` = protecția cerului pornită (altfel cerul ars nu coboară expunerea).
 */
export function skyGuardStep(s: SkyGuardState, m: SkySample, range: AutoRange = DAY_RANGE, skyGuard = true): SkyGuardState {
  const eps = 1e-6
  if (s.ev < range.lo - eps || s.ev > range.hi + eps) return { ev: range.base, over: 0, under: 0, drift: 0 }
  const skyBurnt = skyGuard && m.skyClipped >= SKY_CLIP_HI
  const tooBright = ((skyBurnt && m.road >= ROAD_MIN) || m.road >= ROAD_HOT) && s.ev > range.lo + eps
  const tooDark = !tooBright && !skyBurnt && m.road < range.dark && s.ev < range.hi - eps
  const back =
    !tooBright &&
    !tooDark &&
    (s.ev > range.base + eps
      ? m.road >= range.dark * DRIFT_MARGIN
      : s.ev < range.base - eps
        ? (!skyGuard || m.skyClipped <= SKY_CLIP_LO || m.road < ROAD_LOW) && m.road * DRIFT_MARGIN < ROAD_HOT
        : false)
  let { ev, over, under, drift } = s
  over = tooBright ? over + 1 : 0
  under = tooDark ? under + 1 : 0
  drift = back ? drift + 1 : 0
  if (over >= DOWN_AFTER) {
    ev = Math.max(range.lo, snap(ev - SKY_STEP))
    over = 0
  } else if (under >= UP_AFTER) {
    ev = Math.min(range.hi, snap(ev + SKY_STEP))
    under = 0
  } else if (drift >= DRIFT_AFTER) {
    ev = ev > range.base ? Math.max(range.base, snap(ev - SKY_STEP)) : Math.min(range.base, snap(ev + SKY_STEP))
    drift = 0
  }
  if (Math.abs(ev) < eps) ev = 0
  return { ev, over, under, drift }
}
