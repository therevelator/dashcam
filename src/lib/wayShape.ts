import type { WayStep } from './offroadCore.ts'

/**
 * Săgețile de pe imaginea camerei: corpuri pline, cu grosime și muchii, care plutesc deasupra umbrei lor.
 * Doar calcule, ca să se poată verifica în Node.
 */
type P = readonly [number, number]
type V = readonly [number, number, number]

export interface Solid {
  /** fețele, de la cea mai din spate; `tone` 0 = în umbră, 1 = în lumină */
  faces: { d: string; tone: number }[]
  /** fața mare, cu degradeul ei */
  front: string
  /** conturul feței întregi, pentru lumina din jur */
  outline: string
  /** umbra de pe jos, tot mai lată: puse una peste alta dau o margine moale */
  shadow: string[]
  /** cât e de mare pe ecran, pentru grosimea liniilor */
  size: number
}
export interface TurnScene {
  arrow: Solid
  /** mijlocul de deasupra săgeții, pentru distanță */
  label: { x: number; y: number }
}

const RAD = Math.PI / 180
/** lumina vine de sus, din stânga, din spatele nostru */
const LIGHT: V = [-0.36, -0.8, -0.48]
/** cât de sus privim săgețile: așa se văd și deasupra, și umbra */
const LOOK = 24 * RAD
/** ochiul e la atâtea mărimi de săgeată: aproape = perspectivă puternică */
const EYE = 3.2

// ---------------------------------------------------------------- formele, centrate, cu vârful în sus (y în jos), late de 1

const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (from + ((to - from) * i) / n) * RAD
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  })
const unit = (pts: readonly P[]) => pts.map(([x, y]): P => [(x - 50) / 100, (y - 50) / 100])

/** curbată la dreapta */
const TURN_SHAPE = unit([[2, 100], ...arc(36, 54, 34, 180, 270, 7), [56, 20], [56, -2], [102, 33], [56, 68], [56, 46], ...arc(38, 56, 10, 270, 180, 3), [28, 100]])
/** întoarcere, tot prin dreapta */
const UTURN_SHAPE = unit([[2, 100], ...arc(43, 41, 41, 180, 360, 12), [84, 52], [104, 52], [71, 98], [38, 52], [58, 52], ...arc(43, 41, 15, 360, 180, 7), [28, 100]])
/** dreaptă */
const AHEAD_SHAPE = unit([[50, -6], [102, 50], [69, 50], [69, 104], [31, 104], [31, 50], [-2, 50]])

/** culcată pe drum, în metri: [dreapta, înapoi] */
const CHEVRON: P[] = [[0, -1.35], [1.55, -0.1], [1.55, 0.95], [0, -0.3], [-1.55, 0.95], [-1.55, -0.1]]

/** aceeași săgeată ca semn mic, într-un pătrat de 100 */
export const TURN_ICON = 'M4,100L4,52Q4,22 34,22L58,22L58,0L100,34L58,68L58,46L38,46Q28,46 28,56L28,100Z'
export const UTURN_ICON = 'M4,100L4,42C4,-8 84,-8 84,42L84,50L100,50L72,88L44,50L60,50L60,42C60,20 28,20 28,42L28,100Z'

// ---------------------------------------------------------------- corpul

const poly = (pts: readonly P[]) => `M${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`
const area = (pts: readonly P[]) => pts.reduce((sum, [x, y], i) => {
  const [nx, ny] = pts[(i + 1) % pts.length]
  return sum + x * ny - nx * y
}, 0)

/** conturul tras înăuntru cu `b`, pentru muchia teșită */
function inset(pts: readonly P[], b: number): P[] {
  const n = pts.length
  const side = area(pts) > 0 ? 1 : -1
  const normal = (i: number): P => {
    const [ax, ay] = pts[(i + n) % n]
    const [bx, by] = pts[(i + 1 + n) % n]
    const l = Math.hypot(bx - ax, by - ay) || 1
    return [(-(by - ay) / l) * side, ((bx - ax) / l) * side]
  }
  return pts.map(([x, y], i) => {
    const [p, q] = [normal(i - 1), normal(i)]
    const k = b / Math.max(0.35, 1 + p[0] * q[0] + p[1] * q[1])
    return [x + (p[0] + q[0]) * k, y + (p[1] + q[1]) * k]
  })
}

interface Pose {
  /** forma + adâncimea ei (0 = fața) → lume: dreapta, jos, în depărtare */
  place: (x: number, y: number, deep: number) => V
  /** lume → ecran */
  see: (p: V) => P
  /** cât de jos e solul, unde cade umbra; 0 = fără umbră */
  ground: number
  upright?: boolean
  thick: number
  bevel: number
  size: number
}

/** Un contur, ridicat într-un corp plin. Fața se vede mereu întreagă, deci e de ajuns ordinea: laterale, muchie, față. */
function solid(shape: readonly P[], o: Pose): Solid {
  const n = shape.length
  const small = inset(shape, o.bevel)
  const world = (pts: readonly P[], deep: number) => pts.map(([x, y]) => o.place(x, y, deep))
  const [rim, back, top] = [world(shape, o.bevel), world(shape, o.thick), world(small, 0)]
  const mid = (pts: readonly V[]) => pts.reduce<V>((m, p) => [m[0] + p[0] / pts.length, m[1] + p[1] / pts.length, m[2] + p[2] / pts.length], [0, 0, 0])
  const core = mid([...rim, ...back])
  const turned = area(rim.map(o.see)) > 0 ? 1 : -1
  /** cât de luminată e o față; normala se ia din colțuri și se îndreaptă spre afară */
  const tone = (a: V, b: V, c: V, out: number) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const l = (Math.hypot(m[0], m[1], m[2]) || 1) * out
    return Math.max(0, (m[0] * LIGHT[0] + m[1] * LIGHT[1] + m[2] * LIGHT[2]) / l)
  }
  /** ce lasă umbră: forma întreagă, iar în picioare doar o pată lungă sub ea */
  const below = (b: number) => {
    if (!o.upright) return world(inset(shape, b), o.thick / 2)
    return arc(0, 0, 1, 0, 345, 23).map(([x, y]) => o.place(x * (0.46 - b), 0, o.thick / 2 + y * (o.thick * 0.6 - b)))
  }
  // în ce sens iese normala feței mari, ca și celelalte să iasă la fel
  const step = (tn: number) => Math.round(tn * 10) / 10
  const flat: { d: string; tone: number; z: number }[] = []
  const edge: { d: string; tone: number }[] = []
  const out = area(shape) * Math.sign(det(o.place)) > 0 ? -1 : 1
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n
    const wall = [rim[i], rim[k], back[k], back[i]]
    const seen = wall.map(o.see)
    // peretele se vede doar dacă e întors spre noi
    if (area(seen) * turned < 0) flat.push({ d: poly(seen), tone: step(tone(wall[0], wall[1], wall[2], out)), z: far(mid(wall)) })
    edge.push({ d: poly([rim[i], rim[k], top[k], top[i]].map(o.see)), tone: step(tone(rim[i], rim[k], top[k], out)) })
  }
  flat.sort((a, b) => b.z - a.z)
  // fețele la fel de luminate, una după alta, merg într-un singur desen
  const faces: { d: string; tone: number }[] = []
  for (const f of flat) {
    const last = faces.at(-1)
    if (last && last.tone === f.tone) last.d += f.d
    else faces.push({ d: f.d, tone: f.tone })
  }
  const byTone = new Map<number, string>()
  for (const f of edge) byTone.set(f.tone, (byTone.get(f.tone) ?? '') + f.d)
  for (const [t, d] of byTone) faces.push({ d, tone: t })
  return {
    faces,
    front: poly(top.map(o.see)),
    outline: poly(rim.map(o.see)),
    shadow: o.ground ? SOFT.map((b) => poly(below(b * o.bevel).map(([x, , z]) => o.see([x, core[1] + o.ground, z])))) : [],
    size: o.size,
  }
}
/** cu cât iese umbra în afară, în muchii */
const SOFT = [1, -0.6, -2.2, -3.8]
const far = (p: V) => p[2] - p[1] * 0.4
/** sensul în care `place` așază axele (stânga e oglinda dreptei) */
function det(place: Pose['place']): number {
  const o = place(0, 0, 0)
  const [a, b, c] = [place(1, 0, 0), place(0, 1, 0), place(0, 0, 1)].map((p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]])
  return a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
}

/**
 * O săgeată în aer, în punctul (x, y) de pe ecran.
 * `lean`: 0 = în picioare, 90 = culcată cu vârful înainte. `yaw` plus = întoarsă spre dreapta.
 */
function floating(shape: readonly P[], x: number, y: number, size: number, o: { dir?: 1 | -1; yaw?: number; lean?: number; ground?: number; thick?: number }): Solid {
  const { dir = 1, yaw = 0, lean = 0, ground = 0.95 - lean * 0.003, thick = 0.2 } = o
  const [cy, sy] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD)]
  const [cl, sl] = [Math.cos(lean * RAD), Math.sin(lean * RAD)]
  const [ce, se] = [Math.cos(LOOK), Math.sin(LOOK)]
  return solid(shape, {
    place: (px, py, deep) => {
      const [a, b, d] = [px * dir, py, deep - thick / 2]
      const down = b * cl + d * sl
      const away = d * cl - b * sl
      return [a * cy + away * sy, down, away * cy - a * sy]
    },
    see: ([wx, wy, wz]) => {
      const k = (size * EYE) / (EYE + wz * ce + wy * se)
      return [x + wx * k, y + (wy * ce - wz * se) * k]
    },
    ground,
    upright: !lean,
    thick,
    bevel: 0.035,
    size,
  })
}

// ---------------------------------------------------------------- scenele

/** mai aproape de atât un punct nu mai încape în imagine */
const MIN_Z = 2.5
const SLAB = 0.42

/**
 * Șirul de săgeți de-a lungul drumului, văzut din mașină. Primele din listă sunt cele depărtate.
 * `floor` = până unde coboară, ca parte din înălțime: sub el stau panourile de pe ecran.
 */
export function chevrons(w: number, h: number, heading: number, steps: readonly WayStep[], floor = 1): Solid[] {
  const f = Math.min(w * 1.05, h * 1.15)
  const sky = h * 0.44
  const eye = Math.min(2.3, ((h * floor - sky) * ((steps[0]?.d ?? 7) - 1)) / f - SLAB)
  // privite aproape de la nivelul lor, plăcile groase ar ascunde vârful
  const thick = Math.min(SLAB, eye * 0.18)
  const see = ([x, y, z]: V): P => [w / 2 + (f * x) / z, sky + (f * y) / z]
  const c = Math.cos(heading * RAD)
  const s = Math.sin(heading * RAD)
  const out: Solid[] = []
  for (const p of steps) {
    // est / nord → dreapta / înainte
    const x = p.e * c - p.n * s
    const z = p.e * s + p.n * c
    const deg = ((((p.dir - heading) % 360) + 540) % 360) - 180
    // drumul se întoarce spre noi: de aici încolo nu se mai vede
    if (z < 3 || Math.abs(deg) > 100) break
    // ieșită din imagine, la fel
    if (Math.abs((f * x) / z) > w * 0.42) break
    const k = 1 + p.d / 60
    const [cd, sd] = [Math.cos(deg * RAD), Math.sin(deg * RAD)]
    const place = (px: number, py: number, deep: number): V => [x + (px * cd - py * sd) * k, eye + deep * k, z + (-px * sd - py * cd) * k]
    if (CHEVRON.some(([px, py]) => place(px, py, 0)[2] < MIN_Z)) continue
    out.unshift(solid(CHEVRON, { place, see, ground: 0.75, thick, bevel: 0.09, size: (f * 3 * k) / z }))
  }
  return out
}

/** Săgeata plutește în mijlocul imaginii, între `roof` și `floor` (părți din înălțime): sus sunt textele, jos panourile. */
function spot(h: number, size: number, floor: number, roof: number, want: number) {
  return Math.max(h * roof + size / 2, Math.min(want, h * floor - size / 2))
}

/** Virajul care urmează. `deg` plus = dreapta; peste 130° e o întoarcere. `m` = cât mai e: aproape, săgeata crește. */
export function turnScene(w: number, h: number, deg: number, m: number, compact = false, floor = 1, roof = 0.44): TurnScene {
  const dir = deg < 0 ? -1 : 1
  const size = Math.min(Math.min(w, h * 0.95) * (compact ? 0.46 : 0.28 + 0.1 * (1 - Math.min(1, m / 150))), h * (floor - roof))
  const x = w / 2
  const y = compact ? h * 0.46 : spot(h, size, floor, roof, h * 0.5)
  return { arrow: floating(Math.abs(deg) > 130 ? UTURN_SHAPE : TURN_SHAPE, x, y, size, { dir, yaw: dir * -26 }), label: { x, y: y - size * 0.56 } }
}

/** Drumul e puțin într-o parte sau nu se vede în imagine: săgeata, aplecată înainte, arată încotro e drumul, ca un ac de busolă. */
export function aheadArrow(w: number, h: number, deg: number, compact = false, floor = 1, roof = 0.44): Solid {
  const size = Math.min(Math.min(w, h * 0.95) * (compact ? 0.42 : 0.34), h * (floor - roof))
  return floating(AHEAD_SHAPE, w / 2, compact ? h * 0.47 : spot(h, size, floor, roof, h * 0.5), size, { lean: 48, yaw: deg, thick: 0.22 })
}
