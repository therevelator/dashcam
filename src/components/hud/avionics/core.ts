import type { Tilt } from '../../../lib/attitudeCore'
import type { Vec } from '../../../lib/vehicleFrame'

/**
 * Calculele HUD-ului verde din tema Avionics, fără React (testate în tools/hud/check_avionics.mts).
 *
 * E un HUD conform, ca într-un avion: centrul ecranului = axa camerei, iar un grad din lume ocupă pe sticlă exact
 * cât ocupă în imagine. Linia orizontului cade deci peste orizontul adevărat, nu se plimbă după o scară inventată.
 *
 * De unde vine fiecare semn:
 *  - scara de tangaj, orizontul, înclinarea: gravitația din accelerometru + giroscop (lib/attitude.ts), a TELEFONULUI;
 *    tangaj + = camera în sus, ruliu + = rotit spre dreapta;
 *  - simbolul mașinii (—\/—): „Salvează nivelul” (vehicleFrame.s.level) spune unde e botul mașinii în imagine;
 *    fără nivel salvat nu se știe, deci lipsește și se citește la crucea din centru;
 *  - vectorul de drum (cercul cu aripi): pe orizontală axa „înainte” învățată din accelerări și GPS
 *    (vehicleFrame.forward), pe verticală panta din barometru sau, cu nivelul salvat, tangajul mașinii; doar în mers.
 *    Busola nu intră aici: lângă metalul mașinii greșește cu zeci de grade și ar arăta o derapare care nu există;
 *  - banda de sus: direcția de mers din GPS (TRK) sau, pe loc, busola (HDG);
 *  - stânga: viteza față de sol (GS); dreapta: altitudinea (GPS + barometru); G: factorul de sarcină, 1 în repaus.
 */

const RAD = Math.PI / 180

/** jumătatea unghiului camerei principale pe latura lungă a imaginii, la 1x: ca la vârfurile din Offroad (66°) */
const HALF_TAN = Math.tan(33 * RAD)

/** Câte puncte de ecran are distanța focală: un unghi `a` față de axa camerei stă la focal·tan(a) de centru. */
export function focalOf(w: number, h: number, aspect: number, zoom: number, lens?: string): number {
  // imaginea se vede întreagă (contain), centrată, cu forma ei
  const shape = Math.max(1, aspect || 16 / 9)
  const long = w > h ? Math.min(w, h * shape) : Math.min(h, w * shape)
  // obiectivele separate pornesc de la 1x al lor; ultra wide prin zoom sub 1x e deja în `zoom`
  const k = lens === 'ultra-wide-angle' && zoom > 0.95 ? 0.52 : lens === 'telephoto' && zoom < 1.5 ? 3 : 1
  return long / 2 / (HALF_TAN / (Math.max(0.3, zoom) * k))
}

/** Unde cade pe sticlă o direcție aflată la `elev` grade față de orizont, drept în față: distanța de la centru, + în jos. */
export const ladderY = (focal: number, elev: number, pitch: number) => {
  const a = Math.max(-80, Math.min(80, pitch - elev))
  return focal * Math.tan(a * RAD)
}

export interface Rung {
  /** grade față de orizont */
  elev: number
  y: number
}

/** Treptele scării care se văd la cel mult `reach` de centru; orizontul (0) e separat. */
export function rungs(focal: number, pitch: number, reach: number): Rung[] {
  // din 5 în 5 grade, ca pe un HUD; la ultra wide ar fi prea dese
  const step = focal * Math.tan(5 * RAD) < 30 ? 10 : 5
  const out: Rung[] = []
  for (let e = -90 + step; e < 90; e += step) {
    if (!e || Math.abs(pitch - e) >= 75) continue
    const y = ladderY(focal, e, pitch)
    if (Math.abs(y) <= reach) out.push({ elev: e, y })
  }
  return out
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const mix = (a: Vec, i: number, b: Vec, j: number): Vec => [a[0] * i + b[0] * j, a[1] * i + b[1] * j, a[2] * i + b[2] * j]
const unit = (a: Vec): Vec | null => {
  const l = Math.hypot(a[0], a[1], a[2])
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : null
}
/** partea orizontală a lui `a`, cu verticala `up` */
const flat = (a: Vec, up: Vec) => unit(mix(a, 1, up, -dot(a, up)))

export interface Spot {
  x: number
  y: number
}

/** O direcție din coordonatele telefonului, pe sticlă (față de centru, y în jos); null = în spatele camerei sau prea lateral. */
export function onGlass(v: Vec, base: number, focal: number): Spot | null {
  const d = -v[2]
  if (d < 0.2) return null
  const [px, py] = [v[0] / d, v[1] / d]
  const [c, s] = [Math.cos(base * RAD), Math.sin(base * RAD)]
  return { x: (px * c + py * s) * focal, y: -(-px * s + py * c) * focal }
}

const CAMERA: Vec = [0, 0, -1]

/** Botul mașinii: orizontala din clipa în care s-a salvat nivelul, pe axa învățată (sau pe a camerei, până se învață). */
export function noseOf(level: Vec | null, forward: Vec | null, base: number, focal: number): Spot | null {
  const up = level && unit(level)
  const dir = up && flat(forward ?? CAMERA, up)
  return dir ? onGlass(dir, base, focal) : null
}

/** Tangajul și ruliul MAȘINII: cât s-a înclinat telefonul față de nivelul salvat, pe axa mașinii. */
export function carTilt(up: Vec | null, level: Vec | null, forward: Vec | null): { pitch: number; roll: number } | null {
  const u = up && unit(up)
  const l = level && unit(level)
  const f = l && flat(forward ?? CAMERA, l)
  if (!u || !l || !f) return null
  const right: Vec = [f[1] * l[2] - f[2] * l[1], f[2] * l[0] - f[0] * l[2], f[0] * l[1] - f[1] * l[0]]
  return { pitch: Math.asin(Math.max(-1, Math.min(1, dot(f, u)))) / RAD, roll: Math.atan2(-dot(right, u), dot(l, u)) / RAD }
}

/** sub viteza asta (m/s) direcția de deplasare nu înseamnă nimic */
export const FPV_MIN_SPEED = 2.5

/** Vectorul de drum: încotro merge mașina, peste imagine. null = pe loc, axa neînvățată sau urcarea necunoscută. */
export function pathOf(o: { speed: number | null; forward: Vec | null; up: Vec | null; grade: number | null; climb: number | null; base: number; focal: number }): Spot | null {
  const u = o.up && unit(o.up)
  const f = u && o.forward && flat(o.forward, u)
  const slope = o.grade != null ? Math.atan(o.grade / 100) : o.climb != null ? o.climb * RAD : null
  if (o.speed == null || o.speed < FPV_MIN_SPEED || !u || !f || slope == null) return null
  return onGlass(mix(f, Math.cos(slope), u, Math.sin(slope)), o.base, o.focal)
}

/** Semnul de pe scara de înclinare: arată spre cer, deci la rotirea spre dreapta trece în stânga. Grade de la ora 12. */
export const bankAngle = (roll: number) => Math.max(-60, Math.min(60, -roll))

export interface Tick {
  v: number
  /** față de mijlocul benzii: + în sus (viteză, altitudine) sau la dreapta (direcție) */
  at: number
  big: boolean
}

/** Gradațiile unei benzi în jurul valorii `v`; `min` = sub ce nu există scară (viteza nu are valori negative). */
export function tape(v: number, half: number, perUnit: number, step: number, every: number, min = -Infinity): Tick[] {
  const out: Tick[] = []
  for (let k = Math.ceil((v - half / perUnit) / step - 1e-6); k * step <= v + half / perUnit + 1e-6; k++) {
    if (k * step < min) continue
    out.push({ v: k * step, at: (k * step - v) * perUnit, big: k % every === 0 })
  }
  return out
}

export const wrap360 = (d: number) => ((d % 360) + 360) % 360
export const wrap180 = (d: number) => d - 360 * Math.round(d / 360)

/** Se apropie de valoarea nouă pe drumul scurt, ca benzile să curgă, nu să sară la fiecare secundă. */
export function ease(from: number | null, to: number | null, k: number, circle = false): number | null {
  if (to == null) return null
  if (from == null) return to
  const d = circle ? wrap180(to - from) : to - from
  // un salt mare (primul fix GPS, ieșirea din tunel) nu se plimbă prin toate valorile
  if (!circle && Math.abs(d) > 80) return to
  const v = from + d * k
  return circle ? wrap360(v) : v
}

/** Ce arată HUD-ul despre înclinare: null fără senzori sau cu telefonul culcat, când „drept” nu există. */
export const attitudeOk = (t: Tilt | null): t is Tilt & { roll: number } => !!t && t.roll != null && Math.abs(t.pitch) < 70
