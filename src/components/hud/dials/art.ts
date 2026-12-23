/**
 * Desenul temelor cu ceasuri (Crystal, Military, Carbon, Retro): culori, așezare și forme, fără React.
 * Fiecare funcție întoarce o listă de forme SVG simple (căi, culori, degradeuri), iar SvgArt.tsx le pune
 * pe ecran. Totul se calculează din mărimea ecranului, fără imagini.
 */
export type DialTheme = 'crystal' | 'military' | 'carbon' | 'retro'

/** `fill` / `stroke` care încep cu @ trimit la un degradeu din `grads` */
export interface Shape {
  d: string
  fill?: string
  stroke?: string
  sw?: number
  dash?: string
  /** opacitate */
  o?: number
}
export interface Grad {
  id: string
  /** v = de sus în jos, h = de la stânga la dreapta, r = din centru */
  kind: 'v' | 'h' | 'r'
  stops: readonly (readonly [number, string, number?])[]
}
export interface Label {
  x: number
  y: number
  size: number
  text: string
}
export interface Drawing {
  shapes: Shape[]
  grads: Grad[]
}

export interface Look {
  theme: DialTheme
  /** scrisul de pe bord */
  ink: string
  soft: string
  /** evidențierea din text (unități, km) */
  hot: string
  unit: string
  ok: string
  warn: string
  /** martorii: pornit, informație, oprit */
  tellOk: string
  tellInfo: string
  tellMic: string
  tellOff: string
  /** arcul vitezei și al turației */
  arc: string
  arc2: string
  needle: string
  tick: string
  face: Grad['stops']
  hub: Grad['stops']
  hubEdge: string
  bezel: Grad['stops']
  /** grosimea inelului, din rază */
  ring: number
}

const CHROME: Grad['stops'] = [
  [0, '#eef3f5'],
  [0.3, '#7d8b92'],
  [0.55, '#343d42'],
  [0.85, '#87969d'],
  [1, '#cdd8dd'],
]

const DARK = {
  tellOk: '#6fe08a',
  tellInfo: '#5cd6ea',
  tellMic: '#ffab3d',
  needle: '#ff4639',
  ok: '#76df8e',
  warn: '#ffc247',
  arc: '#ffab3d',
}

/** Crystal își schimbă și scrisul: alb pe sticlă fumurie în portret, bleumarin pe sticlă albă în landscape. */
export function lookOf(theme: DialTheme, portrait: boolean): Look {
  if (theme === 'crystal')
    return portrait
      ? {
          theme,
          ink: '#ffffff',
          soft: 'rgba(255,255,255,0.78)',
          hot: '#8ff5e2',
          unit: '#7ff3de',
          ok: '#8ff5e2',
          warn: '#ffd36b',
          tellOk: '#ffffff',
          tellInfo: '#ffffff',
          tellMic: '#ffffff',
          tellOff: 'rgba(255,255,255,0.42)',
          arc: '#5ff0d6',
          arc2: '#5ff0d6',
          needle: '#f2f8fa',
          tick: '#ffffff',
          face: [
            [0, '#8b9094', 0.5],
            [1, '#4b4f53', 0.62],
          ],
          hub: [
            [0, '#8ea6b0', 0.62],
            [1, '#5a6d77', 0.7],
          ],
          hubEdge: '#9fe9de',
          bezel: [
            [0, '#ffffff', 0.75],
            [1, '#ffffff', 0.35],
          ],
          ring: 0.014,
        }
      : {
          theme,
          ink: '#1b2a49',
          soft: '#43526b',
          hot: '#17647f',
          unit: '#12796c',
          ok: '#0f7f68',
          warn: '#a85400',
          tellOk: '#1b2a49',
          tellInfo: '#1b2a49',
          tellMic: '#1f6f96',
          tellOff: 'rgba(27,42,73,0.35)',
          arc: '#25a58b',
          arc2: '#1fc4d6',
          needle: '#ff4639',
          tick: '#1b2a49',
          face: [
            [0, '#ffffff', 0.8],
            [1, '#e3e6ea', 0.76],
          ],
          hub: [
            [0, '#ffffff', 0.92],
            [1, '#eef1f4', 0.88],
          ],
          hubEdge: '#ffffff',
          bezel: [
            [0, '#ffffff', 0.9],
            [1, '#c3c8ce', 0.8],
          ],
          ring: 0.045,
        }
  if (theme === 'military')
    return {
      ...DARK,
      theme,
      ink: '#f1ecd6',
      soft: '#b3b28f',
      hot: '#ffab3d',
      unit: '#7fd6d2',
      tellOff: '#6b6e5a',
      arc2: '#3f8f8a',
      tick: '#ece7d0',
      face: [
        [0, '#2b2e22'],
        [0.7, '#1a1c14'],
        [1, '#0f100b'],
      ],
      hub: [
        [0, '#2c2f23'],
        [1, '#15170f'],
      ],
      hubEdge: '#77795c',
      bezel: [
        [0, '#8b8f6c'],
        [0.35, '#5b5f45'],
        [1, '#33362a'],
      ],
      ring: 0.085,
    }
  if (theme === 'retro')
    return {
      ...DARK,
      theme,
      ink: '#fbeed3',
      soft: '#c8b59a',
      hot: '#ffae45',
      unit: '#ffae45',
      tellOff: '#7c7469',
      arc2: '#ffab3d',
      tick: '#fbe6bd',
      face: [
        [0, '#2f2620'],
        [0.7, '#191310'],
        [1, '#0b0807'],
      ],
      hub: [
        [0, '#33281f'],
        [1, '#15100c'],
      ],
      hubEdge: '#8a7a66',
      bezel: CHROME,
      ring: 0.06,
    }
  return {
    ...DARK,
    theme,
    ink: '#f5f8f9',
    soft: '#9fb2bc',
    hot: '#ffae42',
    unit: '#5cd6ea',
    tellOff: '#5b6870',
    arc2: '#58dbe4',
    tick: '#f3f6f7',
    face: [
      [0, '#1d2d38'],
      [0.7, '#0c141a'],
      [1, '#040709'],
    ],
    hub: [
      [0, '#22323d'],
      [1, '#090f14'],
    ],
    hubEdge: '#5d7682',
    bezel: CHROME,
    ring: 0.05,
  }
}

// ───────────────────────────── așezarea ─────────────────────────────

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Locul fiecărei părți, în coordonatele ecranului (y al bordului pornește de la `top`). */
export interface Plan {
  portrait: boolean
  /** lățimea bordului: tot ecranul în portret, până la consola cu butoane în landscape */
  w: number
  /** marginea de sus și înălțimea bordului */
  top: number
  h: number
  r: number
  cx1: number
  cx2: number
  cy: number
  /** muchia planșei între și lângă ceasuri */
  edge: number
  /** între ceasuri: martorii și busola */
  mid: Rect
  /** textele: una (portret) sau două zone (stânga, dreapta) */
  info: Rect[]
  /** grosimea consolei cu butoane, cu tot cu marginea sigură */
  rail: number
}

export const LINE = 15
/** Retro: placa metalică dintre ceasuri, în raze: cât urcă peste centru și cât de înaltă e */
const RETRO_UP = 0.8
const RETRO_H = 1.62

const R_PORTRAIT: Record<DialTheme, number> = { crystal: 82, military: 63, carbon: 56, retro: 62 }
const R_LAND: Record<DialTheme, number> = { crystal: 62, military: 53, carbon: 56, retro: 56 }

export function plan(
  theme: DialTheme,
  portrait: boolean,
  win: { width: number; height: number },
  i: { top: number; bottom: number; left: number; right: number },
  u: number,
  lines: readonly number[],
): Plan {
  const { width: W, height: H } = win
  const textH = (n: number) => (n > 0 ? n * LINE * u + 13 * u : 0)
  if (portrait) {
    const inner = W - i.left - i.right
    const mx = 9 * u
    // spațiul dintre ceasuri: la Crystal martorii stau în golurile dintre cercuri
    const gapMin = theme === 'crystal' ? 14 * u : theme === 'carbon' ? 118 * u : 92 * u
    const r = Math.min(R_PORTRAIT[theme] * u, (inner - 2 * mx - gapMin) / 4)
    const gap = Math.min(theme === 'crystal' ? 40 * u : 170 * u, inner - 2 * mx - 4 * r)
    const cx = i.left + inner / 2
    const pad = { crystal: 2, military: 11, carbon: 17, retro: 9 }[theme] * u
    const cy = pad + r
    const strip = textH(lines[0] ?? 0)
    // liniuța de jos a iPhone-ului e subțire: păstrăm doar cât să n-o acopere textul
    const low = Math.max(7 * u, i.bottom - 14)
    const h = cy + r + (theme === 'crystal' ? 7 : 8) * u + strip + low
    const top = H - h
    const midW = theme === 'crystal' ? 70 * u : gap - 10 * u
    return {
      portrait,
      w: W,
      top,
      h,
      r,
      cx1: cx - gap / 2 - r,
      cx2: cx + gap / 2 + r,
      cy: top + cy,
      edge: top + cy - r * (theme === 'retro' ? 0.92 : theme === 'carbon' ? 0.86 : 0.8),
      // la Retro martorii stau în placa metalică, mai joasă decât ceasurile
      mid: theme === 'retro' ? { x: cx - midW / 2, y: top + cy - r * RETRO_UP, w: midW, h: r * RETRO_H } : { x: cx - midW / 2, y: top + cy - r, w: midW, h: 2 * r },
      info: [{ x: i.left + mx, y: H - low - strip, w: inner - 2 * mx, h: strip }],
      // Record cu Parcare sub el cere o bară mai înaltă; la Crystal și Carbon stau separat, în dreapta
      rail: i.top + Math.round((theme === 'crystal' || theme === 'carbon' ? 60 : 66) * u),
    }
  }
  const rail = Math.round(70 * u) + i.right
  const w = W - rail
  const inner = w - i.left
  const gap = (theme === 'crystal' ? 88 : 96) * u
  const r = Math.min(R_LAND[theme] * u, H * 0.19)
  const cx = i.left + inner / 2
  const low = Math.max(5 * u, i.bottom - 12)
  // multe valori OBD: textul se strânge în înălțimea ceasurilor, bordul nu urcă peste imagine
  const side = Math.min(textH(Math.max(0, ...lines)), 2.1 * r)
  const pad = (theme === 'carbon' ? 15 : 7) * u
  const h = Math.max(pad + 2 * r + r * 0.08, side + 7 * u) + low
  const top = H - h
  const cy = H - low - r * 1.08
  const cx1 = cx - gap / 2 - r
  const cx2 = cx + gap / 2 + r
  const y = H - low - side
  const m = 11 * u
  // pe tablete textul rămâne lângă ceasuri, nu se întinde până în margine
  const wMax = 290 * u
  const lw = Math.min(wMax, cx1 - r - m - (i.left + m))
  return {
    portrait,
    w,
    top,
    h,
    r,
    cx1,
    cx2,
    cy,
    edge: y - 4 * u,
    mid: { x: cx1 + r + 5 * u, y: cy - r * 0.84, w: gap - 10 * u, h: r * 1.76 },
    info: [
      { x: theme === 'crystal' ? cx1 - r - m - lw : i.left + m, y, w: lw, h: side },
      { x: cx2 + r + m, y, w: Math.min(wMax, w - m - (cx2 + r + m)), h: side },
    ],
    rail,
  }
}

// ───────────────────────────── forme de bază ─────────────────────────────

const n = (v: number) => Math.round(v * 100) / 100
const rad = (a: number) => (a * Math.PI) / 180
const at = (c: number, r: number, a: number) => [n(c + r * Math.cos(rad(a))), n(c + r * Math.sin(rad(a)))] as const
const circle = (x: number, y: number, r: number) => `M${n(x - r)},${n(y)} a${n(r)},${n(r)} 0 1 1 ${n(2 * r)},0 a${n(r)},${n(r)} 0 1 1 ${n(-2 * r)},0 Z`
const rrect = ({ x, y, w, h }: Rect, r: number) => {
  const q = Math.max(0, Math.min(r, w / 2, h / 2))
  return `M${n(x + q)},${n(y)} H${n(x + w - q)} Q${n(x + w)},${n(y)} ${n(x + w)},${n(y + q)} V${n(y + h - q)} Q${n(x + w)},${n(y + h)} ${n(x + w - q)},${n(y + h)} H${n(x + q)} Q${n(x)},${n(y + h)} ${n(x)},${n(y + h - q)} V${n(y + q)} Q${n(x)},${n(y)} ${n(x + q)},${n(y)} Z`
}

// ───────────────────────────── ceasul ─────────────────────────────

/** unghiul lui 0 și al maximului (0° = dreapta, în sensul acelor) */
const A0 = 140
const A1 = 400

export interface Scale {
  max: number
  /** o liniuță mare și cifra ei la fiecare `step` */
  step: number
  /** cifre doar la a câta liniuță mare */
  every?: number
  /** de aici în sus e zonă roșie */
  red?: number
  text?: (v: number) => string
}

const angle = (s: Scale, v: number) => A0 + (A1 - A0) * Math.max(0, Math.min(1, v / s.max))
const arc = (c: number, r: number, a: number, b: number) => {
  const p = at(c, r, a)
  const q = at(c, r, b)
  return `M${p[0]},${p[1]} A${n(r)},${n(r)} 0 ${b - a > 180 ? 1 : 0} 1 ${q[0]},${q[1]}`
}

/** latura pătratului în care se desenează un ceas cu raza `r` */
export const dialBox = (r: number) => 2.28 * r

/** Partea fixă: inelul, cadranul, gradațiile și cifrele. */
export function dialFace(look: Look, r: number, s: Scale): Drawing & { labels: Label[] } {
  const c = dialBox(r) / 2
  const glass = look.theme === 'crystal'
  const inner = r * (1 - look.ring)
  const shapes: Shape[] = []
  if (!glass) shapes.push({ d: circle(c, c + r * 0.03, r * 1.06), fill: '#000', o: 0.4 })
  // Military: inel cu dinți, ca la o roată de reglaj
  if (look.theme === 'military') {
    let d = ''
    for (let k = 0; k < 16; k++) {
      const a = k * 22.5
      const [p1, p2, p3, p4] = [at(c, r * 0.96, a - 6.5), at(c, r * 1.055, a - 5), at(c, r * 1.055, a + 5), at(c, r * 0.96, a + 6.5)]
      d += `M${p1} L${p2} L${p3} L${p4} Z `
    }
    shapes.push({ d, fill: '#4b4f3a', stroke: '#23251b', sw: 0.8 })
  }
  if (glass) {
    shapes.push({ d: circle(c, c, r), fill: '@face' }, { d: circle(c, c, r * (1 - look.ring / 2)), stroke: '@bezel', sw: Math.max(1.2, r * look.ring) })
  } else {
    shapes.push(
      { d: circle(c, c, r), fill: '@bezel' },
      { d: circle(c, c, inner), fill: '#050607' },
      { d: circle(c, c, inner * 0.985), fill: '@face' },
    )
  }
  if (s.red != null) shapes.push({ d: arc(c, r * 0.86, angle(s, s.red), A1), stroke: '#ff4639', sw: r * 0.045, o: 0.95 })
  let big = ''
  let small = ''
  const labels: Label[] = []
  const count = Math.round((s.max / s.step) * 4)
  for (let k = 0; k <= count; k++) {
    const v = (k * s.step) / 4
    const major = k % 4 === 0
    const a = angle(s, v)
    const p = at(c, r * 0.87, a)
    const q = at(c, r * (major ? 0.77 : 0.815), a)
    const seg = `M${p[0]},${p[1]} L${q[0]},${q[1]} `
    if (major) big += seg
    else small += seg
    if (major && (k / 4) % (s.every ?? 1) === 0) {
      const t = at(c, r * 0.635, a)
      labels.push({ x: t[0], y: t[1], size: r * (s.every ? 0.135 : 0.125), text: s.text ? s.text(v) : String(v) })
    }
  }
  shapes.push({ d: small, stroke: look.tick, sw: Math.max(0.7, r * 0.013), o: 0.55 }, { d: big, stroke: look.tick, sw: Math.max(1.2, r * 0.027) })
  return {
    shapes,
    labels,
    grads: [
      { id: 'face', kind: 'r', stops: look.face },
      { id: 'bezel', kind: 'v', stops: look.bezel },
    ],
  }
}

/** Partea vie: arcul până la valoare, limita, acul și butucul din mijloc. */
export function dialLive(look: Look, r: number, s: Scale, value: number | null, color: string, limit = 0): Drawing {
  const c = dialBox(r) / 2
  const shapes: Shape[] = []
  if (value != null) {
    const a = angle(s, value)
    if (a > A0 + 0.5) {
      const d = arc(c, r * 0.905, A0, a)
      shapes.push({ d, stroke: color, sw: r * 0.11, o: 0.25 }, { d, stroke: color, sw: r * 0.038 })
    }
    if (limit > 0 && limit <= s.max) {
      const p = at(c, r * 0.87, angle(s, limit))
      shapes.push({ d: circle(p[0], p[1], r * 0.075), fill: '#ffffff', stroke: '#e3241b', sw: r * 0.04 })
    }
    const tip = at(c, r * 0.84, a)
    const b = at(c, r * 0.38, a)
    const nx = -Math.sin(rad(a)) * r * 0.038
    const ny = Math.cos(rad(a)) * r * 0.038
    const d = `M${n(b[0] + nx)},${n(b[1] + ny)} L${tip[0]},${tip[1]} L${n(b[0] - nx)},${n(b[1] - ny)} Z`
    shapes.push({ d, stroke: look.needle, sw: r * 0.05, o: 0.3 }, { d, fill: look.needle })
  }
  shapes.push({ d: circle(c, c, r * 0.47), fill: '@hub', stroke: look.hubEdge, sw: 1.1 })
  return { shapes, grads: [{ id: 'hub', kind: 'v', stops: look.hub }] }
}

// ───────────────────────────── bordul ─────────────────────────────

/** Conturul planșei: muchie dreaptă la `y`, bombată în jurul ceasurilor cu raza `R`. */
function bumps(w: number, h: number, y: number, xs: readonly number[], cy: number, R: number, corner: number, close = true) {
  let d = corner > 0 ? `M0,${n(y + corner)} Q0,${n(y)} ${n(corner)},${n(y)}` : `M0,${n(y)}`
  for (const x of xs) {
    const dy = cy - y
    if (Math.abs(dy) >= R) continue
    const hw = Math.sqrt(R * R - dy * dy)
    d += ` L${n(x - hw)},${n(y)} A${n(R)},${n(R)} 0 ${dy < 0 ? 1 : 0} 1 ${n(x + hw)},${n(y)}`
  }
  d += corner > 0 ? ` L${n(w - corner)},${n(y)} Q${n(w)},${n(y)} ${n(w)},${n(y + corner)}` : ` L${n(w)},${n(y)}`
  return close ? `${d} V${n(h)} H0 Z` : d
}

function screws(xs: readonly number[], ys: readonly number[], r: number): Shape[] {
  let ring = ''
  let slot = ''
  for (const x of xs)
    for (const y of ys) {
      ring += `${circle(x, y, r)} `
      slot += `M${n(x - r * 0.5)},${n(y - r * 0.5)} L${n(x + r * 0.5)},${n(y + r * 0.5)} M${n(x + r * 0.5)},${n(y - r * 0.5)} L${n(x - r * 0.5)},${n(y + r * 0.5)} `
    }
  return [
    { d: ring, fill: '#6d7156', stroke: '#24261b', sw: 1.2 },
    { d: slot, stroke: '#24261b', sw: r * 0.32 },
  ]
}

/** țesătura de carbon: diagonale întrerupte, decalate */
function weave(w: number, y0: number, h: number, s: number): Shape[] {
  const rows = ['', '']
  let k = 0
  for (let x = -(h - y0); x < w; x += s, k++) rows[k % 2] += `M${n(x)},${n(h)} L${n(x + h - y0)},${n(y0)} `
  return [
    { d: rows[0], stroke: '#7f929c', sw: s * 0.5, dash: `${n(s)} ${n(s)}`, o: 0.13 },
    { d: rows[1], stroke: '#000000', sw: s * 0.6, dash: `${n(s)} ${n(s * 1.4)}`, o: 0.3 },
  ]
}

/** fibra lemnului: linii lungi, ușor ondulate */
function grain(w: number, y0: number, h: number, s: number): Shape[] {
  let dark = ''
  let light = ''
  let k = 0
  for (let y = y0 + s; y < h; y += s * (0.7 + ((k * 37) % 10) / 14), k++) {
    const a = ((k * 53) % 9) - 4
    const line = `M0,${n(y)} C${n(w * 0.25)},${n(y + a * 0.5)} ${n(w * 0.4)},${n(y - a * 0.6)} ${n(w * 0.6)},${n(y)} S${n(w * 0.85)},${n(y + a * 0.5)} ${n(w)},${n(y - a * 0.2)} `
    if (k % 3) dark += line
    else light += line
  }
  return [
    { d: dark, stroke: '#1a0a04', sw: s * 0.24, o: 0.42 },
    { d: light, stroke: '#a8683c', sw: s * 0.16, o: 0.28 },
  ]
}

const box = (r: Rect, radius: number, u: number, fill: string, stroke: string): Shape => ({ d: rrect(r, radius * u), fill, stroke, sw: 1.2 * u })

/** Tot ce e în spatele ceasurilor și al textelor; originea e colțul din stânga sus al bordului. */
export function dashArt(look: Look, p: Plan, u: number): Drawing {
  const { w, h, r } = p
  const move = (q: Rect): Rect => ({ ...q, y: q.y - p.top })
  const cy = p.cy - p.top
  const y = Math.max(2 * u, p.edge - p.top)
  const xs = [p.cx1, p.cx2]
  const mid = move(p.mid)
  const info = p.info.map(move).filter((q) => q.h > 0 && q.w > 0)
  const wide = !p.portrait

  if (look.theme === 'crystal') {
    const shapes: Shape[] = []
    // legătura dintre ceasuri, doar în landscape (în portret golul rămâne liber)
    if (wide) {
      const x = r * Math.cos(rad(62))
      const y1 = cy - r * Math.sin(rad(62))
      const y2 = 2 * cy - y1
      shapes.push({
        d: `M${n(p.cx1 + x)},${n(y1)} H${n(p.cx2 - x)} A${n(r)},${n(r)} 0 0 0 ${n(p.cx2 - x)},${n(y2)} H${n(p.cx1 + x)} A${n(r)},${n(r)} 0 0 0 ${n(p.cx1 + x)},${n(y1)} Z`,
        fill: '@glass',
        stroke: '#ffffff',
        sw: 1,
      })
    }
    for (const q of info) shapes.push({ d: rrect(q, 12 * u), fill: '@glass', stroke: '#ffffff', sw: 1.1 })
    return {
      shapes,
      grads: [
        {
          id: 'glass',
          kind: 'v',
          stops: p.portrait
            ? [
                [0, '#7e8488', 0.66],
                [1, '#4a4e52', 0.78],
              ]
            : [
                [0, '#ffffff', 0.8],
                [1, '#e2e6ea', 0.74],
              ],
        },
      ],
    }
  }

  if (look.theme === 'military') {
    const R = r + 8 * u
    const rows = mid.h / 3
    const cell = (k: number, m = 3 * u): Rect => ({ x: mid.x, y: mid.y + rows * k + m, w: mid.w, h: rows - 2 * m })
    return {
      shapes: [
        { d: bumps(w, h, y, xs, cy, R, p.portrait ? 16 * u : 0), fill: '@plate' },
        { d: bumps(w, h, y, xs, cy, R, p.portrait ? 16 * u : 0, false), stroke: '#a3a682', sw: 1.4 * u, o: 0.75 },
        ...(wide
          ? [{ d: `M0,${n(y + 5 * u)} H${n(p.cx1 - R)} M${n(p.cx2 + R)},${n(y + 5 * u)} H${n(w)}`, stroke: '#a3a682', sw: 1.6 * u, dash: `${n(6 * u)} ${n(4 * u)}`, o: 0.5 } as Shape]
          : []),
        // șuruburile din colțurile ceasurilor
        ...(p.portrait ? screws(xs.flatMap((x) => [x - r * 0.98, x + r * 0.98]).filter((x) => x > 5 * u && x < w - 5 * u), [cy - r * 0.62, cy + r * 0.86], 4.4 * u) : []),
        ...(p.portrait ? [0, 1, 2].map((k) => box(cell(k), 8, u, '#20221a', '#6f7357')) : [box(mid, 6, u, '#20221a', '#6f7357')]),
        ...(p.portrait ? info.map((q) => box(q, 8, u, '#20221a', '#6f7357')) : []),
      ],
      grads: [
        {
          id: 'plate',
          kind: 'v',
          stops: wide
            ? [
                [0, '#4a4e39'],
                [0.4, '#2d3023'],
                [1, '#1f2118'],
              ]
            : [
                [0, '#666a4e'],
                [0.5, '#4d513b'],
                [1, '#3a3d2d'],
              ],
        },
      ],
    }
  }

  if (look.theme === 'retro') {
    const R = r + 2.5 * u
    const panel: Rect = { x: p.cx1, y: cy - r * RETRO_UP, w: p.cx2 - p.cx1, h: r * RETRO_H }
    return {
      shapes: [
        { d: bumps(w, h, y, xs, cy, R, 0), fill: '@wood' },
        ...grain(w, y + 3 * u, h, 4.2 * u),
        { d: bumps(w, h, y, xs, cy, R, 0, false), stroke: '#2a1a10', sw: 6 * u, o: 0.7 },
        { d: bumps(w, h, y, xs, cy, R, 0, false), stroke: '#d5dcdf', sw: 2.6 * u },
        { d: rrect(panel, 3 * u), fill: '@panel', stroke: '#b9c3c8', sw: 1.8 * u },
      ],
      grads: [
        {
          id: 'wood',
          kind: 'v',
          stops: [
            [0, '#6a3b22'],
            [0.35, '#4a2615'],
            [1, '#26120a'],
          ],
        },
        {
          id: 'panel',
          kind: 'v',
          stops: [
            [0, '#33363a'],
            [1, '#17191b'],
          ],
        },
      ],
    }
  }

  // Carbon: cască peste ceasuri, cusătură portocalie, martorii într-o adâncitură
  const R = r + 13 * u
  const hood = (k: number, close = true) => bumps(w, h, y + k, xs, cy, R - k, 0, close)
  const inset: Rect = p.portrait ? { x: p.cx1 + r * 0.55, y: y + 9 * u, w: p.cx2 - p.cx1 - r * 1.1, h: r * 0.62 } : { x: p.cx1, y: cy - r * 0.9, w: p.cx2 - p.cx1, h: r * 1.86 }
  const stitch = (d: string): Shape[] => [
    { d, stroke: '#000000', sw: 3 * u, o: 0.5 },
    { d, stroke: '#e9a44c', sw: 1.5 * u, dash: `${n(5 * u)} ${n(3.2 * u)}` },
  ]
  return {
    shapes: [
      { d: hood(-3 * u), fill: '#000000', o: 0.35 },
      { d: hood(0), fill: '@hood' },
      ...weave(w, Math.max(y + 9 * u, cy - r * 0.2), h, 4 * u),
      { d: hood(0.6 * u, false), stroke: '#a9b8c0', sw: 1.4 * u, o: 0.75 },
      ...stitch(hood(5.5 * u, false)),
      { d: rrect(inset, 12 * u), fill: '#070b0e', stroke: '#4c5b64', sw: 1.2 * u },
      ...info.map((q) => box(q, 9, u, '@screen', '#8496a0')),
    ],
    grads: [
      {
        id: 'hood',
        kind: 'v',
        stops: [
          [0, '#48545c'],
          [0.2, '#262e34'],
          [1, '#0e1215'],
        ],
      },
      {
        id: 'screen',
        kind: 'v',
        stops: [
          [0, '#14212a'],
          [1, '#080e12'],
        ],
      },
    ],
  }
}

/** Consola cu butoane: sus în portret, în dreapta în landscape. */
export function railArt(look: Look, portrait: boolean, w: number, h: number, u: number): Drawing {
  const kind = portrait ? 'v' : 'h'
  const long = (a: number, b: number) => (portrait ? `M${n(w * a)},${n(h - 1.5)} H${n(w * b)}` : `M1.5,${n(h * a)} V${n(h * b)}`)
  const strip: Shape[] = [
    { d: long(0.36, 0.64), stroke: '#ffab3d', sw: 6 * u, o: 0.25 },
    { d: long(0.36, 0.64), stroke: '#ffab3d', sw: 2.2 * u },
  ]
  const flat = `M0,0 H${w} V${n(h)} H0 Z`
  const line = portrait ? `M0,${n(h - 0.7)} H${w}` : `M0.7,0 V${n(h)}`
  if (look.theme === 'crystal')
    return {
      shapes: [
        { d: flat, fill: '@rail' },
        { d: line, stroke: '#ffffff', sw: 1.2, o: 0.8 },
      ],
      grads: [
        {
          id: 'rail',
          kind,
          stops: [
            [0, '#ffffff', 0.86],
            [1, '#eceff3', 0.8],
          ],
        },
      ],
    }
  if (look.theme === 'retro')
    return {
      shapes: [
        { d: flat, fill: '@rail' },
        { d: line, stroke: '#c9d1d5', sw: 2.4 * u },
      ],
      grads: [
        {
          id: 'rail',
          kind,
          stops: [
            [0, '#4b5053', 0.95],
            [1, '#1d1a18', 0.96],
          ],
        },
      ],
    }
  const military = look.theme === 'military'
  const c = 16 * u
  const outline = !portrait
    ? flat
    : military
      ? `M0,0 H${w} V${n(h - c)} Q${w},${n(h)} ${n(w - c)},${n(h)} H${n(c)} Q0,${n(h)} 0,${n(h - c)} Z`
      : `M0,0 H${w} V${n(h - 13 * u)} C${n(w * 0.95)},${n(h - 3 * u)} ${n(w * 0.9)},${n(h)} ${n(w * 0.82)},${n(h)} H${n(w * 0.18)} C${n(w * 0.1)},${n(h)} ${n(w * 0.05)},${n(h - 3 * u)} 0,${n(h - 13 * u)} Z`
  return {
    shapes: [{ d: outline, fill: '@rail', stroke: military ? '#9a9d79' : '#8d9fa9', sw: 1.2 }, ...strip],
    grads: [
      {
        id: 'rail',
        kind,
        stops: military
          ? [
              [0, '#474b36'],
              [1, '#51553e'],
            ]
          : portrait
            ? [
                [0, '#0b0f12'],
                [0.8, '#232c32'],
                [1, '#46535b'],
              ]
            : [
                [0, '#39454d'],
                [1, '#0d1115'],
              ],
      },
    ],
  }
}
