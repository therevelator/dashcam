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

/** Culorile unei teme: aceleași în portret și în landscape. */
export function lookOf(theme: DialTheme): Look {
  if (theme === 'crystal')
    return {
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
/** cât urcă muchia planșei peste centrul ceasurilor, în raze */
const EDGE: Record<DialTheme, number> = { crystal: 0.8, military: 1.02, carbon: 0.86, retro: 0.92 }
/** spațiul dintre ceasuri: martorii și busola, la fel în portret și în landscape */
const GAP: Record<DialTheme, number> = { crystal: 88, military: 96, carbon: 118, retro: 96 }
/** cât loc rămâne deasupra ceasurilor */
const HEAD: Record<DialTheme, number> = { crystal: 7, military: 11, carbon: 17, retro: 9 }
/** Retro: placa metalică dintre ceasuri, în raze: cât urcă peste centru și cât de înaltă e */
const RETRO_UP = 0.8
const RETRO_H = 1.62

const R_PORTRAIT: Record<DialTheme, number> = { crystal: 72, military: 63, carbon: 56, retro: 62 }
const R_LAND: Record<DialTheme, number> = { crystal: 62, military: 53, carbon: 56, retro: 56 }

/** Locul martorilor și al busolei, între ceasuri. */
function midOf(theme: DialTheme, x: number, gap: number, cy: number, r: number, u: number): Rect {
  // Retro: în placa metalică, mai joasă decât ceasurile; Crystal: în puntea de sticlă dintre ele
  const [up, h] = theme === 'retro' ? [RETRO_UP, RETRO_H] : theme === 'crystal' ? [0.84, 1.68] : [1, 2]
  return { x: x + 5 * u, y: cy - r * up, w: gap - 10 * u, h: r * h }
}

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
    const gapMin = GAP[theme] * u
    const r = Math.min(R_PORTRAIT[theme] * u, (inner - 2 * mx - gapMin) / 4)
    const gap = Math.min(170 * u, inner - 2 * mx - 4 * r)
    const cx = i.left + inner / 2
    const cy = HEAD[theme] * u + r
    const strip = textH(lines[0] ?? 0)
    // liniuța de jos a iPhone-ului e subțire: păstrăm doar cât să n-o acopere textul
    const low = Math.max(7 * u, i.bottom - 14)
    const h = cy + r + (theme === 'crystal' ? 7 : 8) * u + strip + low
    const top = H - h
    const cx1 = cx - gap / 2 - r
    return {
      portrait,
      w: W,
      top,
      h,
      r,
      cx1,
      cx2: cx + gap / 2 + r,
      cy: top + cy,
      edge: top + cy - r * EDGE[theme],
      mid: midOf(theme, cx1 + r, gap, top + cy, r, u),
      info: [{ x: i.left + mx, y: H - low - strip, w: inner - 2 * mx, h: strip }],
      rail: i.top + Math.round(66 * u),
    }
  }
  const rail = Math.round(70 * u) + i.right
  const w = W - rail
  const inner = w - i.left
  const gap = GAP[theme] * u
  const r = Math.min(R_LAND[theme] * u, H * 0.19)
  const cx = i.left + inner / 2
  const low = Math.max(5 * u, i.bottom - 12)
  // multe valori OBD: textul se strânge în înălțimea ceasurilor, bordul nu urcă peste imagine
  const side = Math.min(textH(Math.max(0, ...lines)), theme === 'crystal' ? 2.1 * r : (EDGE[theme] + 1.08) * r - 8 * u)
  const h = Math.max(HEAD[theme] * u + 2 * r + r * 0.08, side + 7 * u) + low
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
    // planșa intră puțin sub consola cu butoane, care are marginea rotunjită
    w: w + 18 * u,
    top,
    h,
    r,
    cx1,
    cx2,
    cy,
    edge: cy - r * EDGE[theme],
    mid: midOf(theme, cx1 + r, gap, cy, r, u),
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

  if (look.theme === 'crystal') {
    const shapes: Shape[] = []
    // puntea de sticlă dintre ceasuri
    const x = r * Math.cos(rad(62))
    const y1 = cy - r * Math.sin(rad(62))
    const y2 = 2 * cy - y1
    shapes.push({
      d: `M${n(p.cx1 + x)},${n(y1)} H${n(p.cx2 - x)} A${n(r)},${n(r)} 0 0 0 ${n(p.cx2 - x)},${n(y2)} H${n(p.cx1 + x)} A${n(r)},${n(r)} 0 0 0 ${n(p.cx1 + x)},${n(y1)} Z`,
      fill: '@glass',
      stroke: '#ffffff',
      sw: 1,
    })
    for (const q of info) shapes.push({ d: rrect(q, 12 * u), fill: '@glass', stroke: '#ffffff', sw: 1.1 })
    return {
      shapes,
      grads: [
        {
          id: 'glass',
          kind: 'v',
          stops: [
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
        { d: bumps(w, h, y, xs, cy, R, 16 * u), fill: '@plate' },
        { d: bumps(w, h, y, xs, cy, R, 16 * u, false), stroke: '#a3a682', sw: 1.4 * u, o: 0.75 },
        // șuruburile din colțurile ceasurilor
        ...screws(xs.flatMap((x) => [x - r * 0.98, x + r * 0.98]).filter((x) => x > 5 * u && x < w - 5 * u), [cy - r * 0.62, cy + r * 0.86], 4.4 * u),
        ...[0, 1, 2].map((k) => box(cell(k), 8, u, '#20221a', '#6f7357')),
        ...info.map((q) => box(q, 8, u, '#20221a', '#6f7357')),
      ],
      grads: [
        {
          id: 'plate',
          kind: 'v',
          stops: [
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
  const inset: Rect = { x: p.cx1 + r * 0.55, y: y + 9 * u, w: p.cx2 - p.cx1 - r * 1.1, h: r * 0.62 }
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

/** Consola cu butoane: sus în portret, în dreapta în landscape. Aceeași piesă, întoarsă. */
export function railArt(look: Look, portrait: boolean, w: number, h: number, u: number): Drawing {
  const long = portrait ? w : h
  const deep = portrait ? h : w
  // `a` = de-a lungul barei, `b` = de la marginea ecranului spre imagine
  const at2 = (a: number, b: number) => (portrait ? `${n(a)},${n(b)}` : `${n(deep - b)},${n(a)}`)
  // degradeul pornește de la marginea ecranului; în landscape ea e în dreapta, la capătul lui
  const shade = (stops: Grad['stops']): Grad[] => [
    { id: 'rail', kind: portrait ? 'v' : 'h', stops: portrait ? stops : [...stops].reverse().map(([o, c, a]) => [1 - o, c, a] as const) },
  ]
  const flat = `M${at2(0, 0)} L${at2(long, 0)} L${at2(long, deep)} L${at2(0, deep)} Z`
  const line = (b: number) => `M${at2(0, deep - b)} L${at2(long, deep - b)}`
  if (look.theme === 'crystal')
    return {
      shapes: [
        { d: flat, fill: '@rail' },
        { d: line(0.7), stroke: '#ffffff', sw: 1.2, o: 0.8 },
      ],
      grads: shade([
        [0, '#ffffff', 0.86],
        [1, '#eceff3', 0.8],
      ]),
    }
  if (look.theme === 'retro')
    return {
      shapes: [
        { d: flat, fill: '@rail' },
        { d: line(0.7), stroke: '#c9d1d5', sw: 2.4 * u },
      ],
      grads: shade([
        [0, '#4b5053', 0.95],
        [1, '#1d1a18', 0.96],
      ]),
    }
  const military = look.theme === 'military'
  const c = (military ? 16 : 13) * u
  const outline = military
    ? `M${at2(0, 0)} L${at2(long, 0)} L${at2(long, deep - c)} Q${at2(long, deep)} ${at2(long - c, deep)} L${at2(c, deep)} Q${at2(0, deep)} ${at2(0, deep - c)} Z`
    : `M${at2(0, 0)} L${at2(long, 0)} L${at2(long, deep - c)} C${at2(long * 0.95, deep - 3 * u)} ${at2(long * 0.9, deep)} ${at2(long * 0.82, deep)} L${at2(long * 0.18, deep)} C${at2(long * 0.1, deep)} ${at2(long * 0.05, deep - 3 * u)} ${at2(0, deep - c)} Z`
  const strip = `M${at2(long * 0.36, deep - 1.5)} L${at2(long * 0.64, deep - 1.5)}`
  return {
    shapes: [
      { d: outline, fill: '@rail', stroke: military ? '#9a9d79' : '#8d9fa9', sw: 1.2 },
      { d: strip, stroke: '#ffab3d', sw: 6 * u, o: 0.25 },
      { d: strip, stroke: '#ffab3d', sw: 2.2 * u },
    ],
    grads: shade(
      military
        ? [
            [0, '#474b36'],
            [1, '#51553e'],
          ]
        : [
            [0, '#0b0f12'],
            [0.8, '#232c32'],
            [1, '#46535b'],
          ],
    ),
  }
}
