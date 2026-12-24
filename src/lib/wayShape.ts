import type { WayStep } from './offroadCore.ts'

/** Desenul săgeților de pe imaginea camerei. Doar calcule, ca să se poată verifica în Node. */
export interface ArrowShape {
  /** fața de sus */
  top: string
  /** grosimea, sub ea */
  edge: string
  /** 0–1: cele depărtate se sting */
  fade: number
  line: number
}
type P = [number, number]

const RAD = Math.PI / 180
/** ochiul stă la atâția metri deasupra planului săgeților */
const EYE = 2.6
const THICK = 0.28
/** mai aproape de atât un punct nu mai încape în imagine */
const MIN_Z = 2.5
/** săgeata, în metri: [dreapta, înainte], cu vârful în față */
const CHEVRON: P[] = [[0, 1.35], [1.55, 0.1], [1.55, -0.95], [0, 0.3], [-1.55, -0.95], [-1.55, 0.1]]

const poly = (pts: readonly P[]) => `M${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`

function draw(shape: readonly P[], x: number, z: number, deg: number, k: number, see: (x: number, z: number, down: number) => P, fade: number, line: number): ArrowShape | null {
  const c = Math.cos(deg * RAD)
  const s = Math.sin(deg * RAD)
  const pts = shape.map(([r, f]): P => [x + (r * c + f * s) * k, z + (-r * s + f * c) * k])
  if (pts.some(([, pz]) => pz < MIN_Z)) return null
  return { top: poly(pts.map(([px, pz]) => see(px, pz, 0))), edge: poly(pts.map(([px, pz]) => see(px, pz, THICK * k))), fade, line }
}

/**
 * Șirul de săgeți de-a lungul drumului, văzut din mașină. Primele din listă sunt cele depărtate.
 * `floor` = până unde coboară, ca parte din înălțime: sub el stau panourile de pe ecran.
 */
export function chevrons(w: number, h: number, heading: number, steps: readonly WayStep[], floor = 1): ArrowShape[] {
  const f = Math.min(w * 1.05, h * 1.15)
  const sky = h * 0.44
  const eye = Math.min(EYE, ((h * floor - sky) * ((steps[0]?.d ?? 7) - 1)) / f - THICK)
  const see = (x: number, z: number, down: number): P => [w / 2 + (f * x) / z, sky + (f * (eye + down)) / z]
  const c = Math.cos(heading * RAD)
  const s = Math.sin(heading * RAD)
  const out: ArrowShape[] = []
  for (const p of steps) {
    // est / nord → dreapta / înainte
    const x = p.e * c - p.n * s
    const z = p.e * s + p.n * c
    const deg = ((((p.dir - heading) % 360) + 540) % 360) - 180
    // drumul se întoarce spre noi: de aici încolo nu se mai vede
    if (z < 3 || Math.abs(deg) > 100) break
    // ieșită din imagine, la fel
    if (Math.abs((f * x) / z) > w * 0.42) break
    const a = draw(CHEVRON, x, z, deg, 1 + p.d / 60, see, Math.max(0.45, 1 - p.d / 90), 26 / p.d)
    if (a) out.unshift(a)
  }
  return out
}

// ---------------------------------------------------------------- virajul: săgeți în picioare, ca de sticlă

/** săgeata curbată la dreapta, într-un pătrat de 100 */
const TURN = 'M4,100L4,52Q4,22 34,22L58,22L58,0L100,34L58,68L58,46L38,46Q28,46 28,56L28,100Z'
/** întoarcere pe loc, tot prin dreapta */
const UTURN = 'M4,100L4,42C4,-8 84,-8 84,42L84,50L100,50L72,88L44,50L60,50L60,42C60,20 28,20 28,42L28,100Z'
/** înainte */
const AHEAD = 'M50,0L98,48L66,48L66,100L34,100L34,48L2,48Z'
const SIDE = 'M0,0L24,0L60,50L24,100L0,100L34,50Z'
export const TURN_ICON = TURN
export const UTURN_ICON = UTURN

export interface GlassArrow {
  d: string
  /** cât e de mare pe ecran, pentru grosimea liniilor */
  size: number
  fade: number
}
export interface TurnScene {
  arrows: GlassArrow[]
  /** mijlocul de deasupra săgeții, pentru distanță */
  label: { x: number; y: number }
}

/** așază un desen de 100 × 100 pe ecran; `lean` strânge partea din depărtare */
const put = (path: string, x: number, y: number, size: number, dir: 1 | -1, lean = 0) =>
  path.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, a, b) => {
    const [px, py] = [Number(a), Number(b)]
    return `${(x + (dir * (px - 50) * size) / 100).toFixed(1)},${(y + (((py - 50) * size) / 100) * (1 - (lean * px) / 100)).toFixed(1)}`
  })

/**
 * Virajul care urmează: săgeata curbată în mijloc și un șir de săgeți mici care duc spre el, tot mai mici.
 * `floor` ca la `chevrons`. `deg` plus = dreapta; peste 130° e o întoarcere. `m` = cât mai e: aproape, săgeata crește.
 */
export function turnScene(w: number, h: number, deg: number, m: number, alone = false, floor = 1): TurnScene {
  const dir = deg < 0 ? -1 : 1
  const u = Math.min(w, h * 0.95)
  const size = Math.min(u * (alone ? 0.44 : 0.24 + 0.1 * (1 - Math.min(1, m / 150))), h * (floor - 0.41))
  const x = w / 2 + (alone ? 0 : dir * u * 0.04)
  const y = alone ? h * 0.5 : Math.min(h * (h > w ? 0.45 : 0.55), h * floor - size / 2)
  const arrows: GlassArrow[] = []
  const back = Math.abs(deg) > 130
  if (!alone && !back) {
    const foot = y + size / 2
    const side = (dx: number, s: number, fade: number) => arrows.push({ d: put(SIDE, x + dir * dx * u, foot - (s * u) / 2, s * u, dir, 0.22), size: s * u, fade })
    const edge = size / u / 2
    side(edge + 0.2, 0.065, 0.7)
    side(edge + 0.13, 0.075, 0.8)
    side(edge + 0.05, 0.085, 0.9)
    side(-edge - 0.07, 0.17, 0.9)
    side(-edge - 0.21, 0.24, 1)
  }
  arrows.push({ d: put(back ? UTURN : TURN, x, y, size, dir), size, fade: 1 })
  return { arrows, label: { x, y: y - size / 2 } }
}

/** Drept înainte: aceeași săgeată de sticlă, în picioare, deasupra șirului culcat. `foot` = unde îi e baza, parte din înălțime. */
export function aheadArrow(w: number, h: number, alone = false, foot = 0.42): GlassArrow {
  const size = Math.min(w, h * 0.95) * (alone ? 0.26 : 0.2)
  return { d: put(AHEAD, w / 2, h * foot - size / 2, size, 1), size, fade: 0.95 }
}

/** Drumul e puțin într-o parte: săgeata dreaptă, întoarsă cu atâtea grade. `floor` ca la `chevrons`. */
export function slantArrow(w: number, h: number, deg: number, floor = 1): GlassArrow {
  const size = Math.min(Math.min(w, h * 0.95) * 0.34, h * (floor - 0.41))
  const y = Math.min(h * 0.5, h * floor - size / 2)
  const c = Math.cos(deg * RAD)
  const s = Math.sin(deg * RAD)
  const d = AHEAD.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, a, b) => {
    const [px, py] = [((Number(a) - 50) * size) / 100, ((Number(b) - 50) * size) / 100]
    return `${(w / 2 + px * c - py * s).toFixed(1)},${(y + px * s + py * c).toFixed(1)}`
  })
  return { d, size, fade: 1 }
}
