import { bandFilm, dashFilm, isFilm, railFilm } from './film'
import { at, circle, type Drawing, edgeArc, edgeAt, type Grad, type Label, n, rad, type Rect, rrect, screws, type Shape, softSquare } from './shapes'

export type { Drawing, Label, Rect } from './shapes'

/**
 * Desenul temelor (Slate, Glass, Carbon, Neon, Retro, Military; Time Machine, Starship și Classic au bordul în film.ts): culori, așezare și forme, fără React.
 * Fiecare funcție întoarce o listă de forme SVG simple (căi, culori, degradeuri), iar SvgArt.tsx le pune
 * pe ecran. Totul se calculează din mărimea ecranului, fără imagini.
 */
export type DialTheme = 'slate' | 'glass' | 'carbon' | 'neon' | 'retro' | 'military' | 'timemachine' | 'starship' | 'classic'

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
  /** cadranul forței g, dacă diferă de al vitezei */
  face2?: Grad['stops']
  /** detecția de impact pornită */
  impact: string
  /** numărul mare din mijlocul cadranului și „max” de sub el */
  big: string
  note: string
  /** rândurile de text cu majuscule */
  upper?: boolean
  /** cadranul forței g și coloana din dreapta, dacă au altă culoare */
  big2?: string
  tick2?: string
  ink2?: string
  /** titlul din panou */
  title?: string
  /** cifre și litere din segmente, ca pe un afișaj cu leduri */
  led?: boolean
  /** scris îngust */
  font?: string
}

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
  if (theme === 'military')
    return {
      ...DARK,
      theme,
      ink: '#ece8d2',
      soft: '#b9b99c',
      hot: '#ecd27e',
      unit: '#ecd27e',
      ok: '#86d68c',
      tellOk: '#86d68c',
      tellInfo: '#cfcdb4',
      tellMic: '#cfcdb4',
      tellOff: '#6d705c',
      arc: '#ecd27e',
      arc2: '#ecd27e',
      tick: '#ece4c4',
      face: [
        [0, '#2c3327'],
        [0.75, '#1f241b'],
        [1, '#141810'],
      ],
      hub: [
        [0, '#000000', 0],
        [1, '#000000', 0],
      ],
      hubEdge: 'none',
      bezel: [
        [0, '#8b8f7c'],
        [0.4, '#575b4a'],
        [1, '#33362b'],
      ],
      impact: '#f2b03c',
      big: '#ecd27e',
      note: '#c9c6ab',
      upper: true,
    }
  if (theme === 'timemachine')
    return {
      ...DARK,
      theme,
      ink: '#f1e9df',
      soft: '#b9a79c',
      hot: '#ffb03a',
      unit: '#67dcf2',
      ok: '#58ec84',
      tellOk: '#6cc3ee',
      tellInfo: '#6cc3ee',
      tellMic: '#6cc3ee',
      tellOff: '#5c6060',
      needle: '#f0dcbc',
      arc: '#67dcf2',
      arc2: '#58ec84',
      tick: '#e9f1f3',
      face: [
        [0, '#12242d'],
        [0.7, '#0a151b'],
        [1, '#05090c'],
      ],
      face2: [
        [0, '#0f3a24'],
        [0.7, '#092315'],
        [1, '#041009'],
      ],
      hub: [
        [0, '#000000', 0],
        [1, '#000000', 0],
      ],
      hubEdge: 'none',
      bezel: [
        [0, '#eceeed'],
        [0.35, '#8b8f8e'],
        [0.6, '#c3c6c5'],
        [1, '#4c5050'],
      ],
      impact: '#ff5f52',
      big: '#67dcf2',
      note: '#a9f0bf',
      upper: true,
      big2: '#58ec84',
      tick2: '#58ec84',
      ink2: '#6df295',
      led: true,
    }
  if (theme === 'classic')
    return {
      ...DARK,
      theme,
      ink: '#eceae4',
      soft: '#a8a7a2',
      hot: '#ffb24a',
      unit: '#eceae4',
      ok: '#6fd685',
      tellOk: '#5fdc7c',
      tellInfo: '#dcdad4',
      tellMic: '#ffab3d',
      tellOff: '#54565a',
      needle: '#ff6a2c',
      arc: '#ff4a2b',
      arc2: '#ff4a2b',
      tick: '#eceae4',
      face: [
        [0, '#2e3338'],
        [0.7, '#262a2f'],
        [1, '#1c1f23'],
      ],
      hub: [
        [0, '#4a4c4f'],
        [1, '#17181a'],
      ],
      hubEdge: '#0b0b0c',
      bezel: [
        [0, '#3b3d40'],
        [1, '#1a1b1d'],
      ],
      impact: '#ff7a5c',
      big: '#eceae4',
      note: '#c9c7c1',
    }
  if (theme === 'starship')
    return {
      ...DARK,
      theme,
      ink: '#f4f6fa',
      soft: '#b4c0d2',
      hot: '#ffb04a',
      unit: '#f4f6fa',
      ok: '#4fdc8a',
      tellOk: '#4fdc8a',
      tellInfo: '#7db4ea',
      tellMic: '#f5a13a',
      tellOff: '#53617a',
      needle: '#ff5a55',
      arc: '#7db4ea',
      arc2: '#f5a13a',
      tick: '#e6edf6',
      face: [
        [0, '#121e31'],
        [1, '#0a1220'],
      ],
      hub: [
        [0, '#000000', 0],
        [1, '#000000', 0],
      ],
      hubEdge: 'none',
      bezel: [
        [0, '#86aede'],
        [1, '#5a82b4'],
      ],
      impact: '#ff6a63',
      big: '#ffffff',
      note: '#f5a13a',
      upper: true,
      tick2: '#7db4ea',
      title: '#f5a13a',
    }
  if (theme === 'glass')
    return {
      ...DARK,
      theme,
      ink: '#ffffff',
      soft: 'rgba(255,255,255,0.78)',
      hot: '#ffc04d',
      unit: 'rgba(255,255,255,0.8)',
      ok: '#5df09a',
      tellOk: '#5df09a',
      tellInfo: '#ffffff',
      tellMic: '#ffb340',
      tellOff: 'rgba(255,255,255,0.45)',
      arc: '#2fdcf2',
      arc2: '#2fdcf2',
      needle: '#ff4639',
      tick: '#ffffff',
      face: [
        [0, '#5c676f', 0.62],
        [1, '#2c343b', 0.72],
      ],
      hub: [
        [0, '#7f9099', 0.35],
        [1, '#39454d', 0.35],
      ],
      hubEdge: '#2fdcf2',
      bezel: [
        [0, '#ffffff', 0.62],
        [1, '#ffffff', 0.26],
      ],
      impact: '#ffb340',
      big: '#ffffff',
      note: 'rgba(255,255,255,0.8)',
    }
  if (theme === 'carbon')
    return {
      ...DARK,
      theme,
      ink: '#eef3f5',
      soft: '#a9b7bf',
      hot: '#ffa630',
      unit: '#58d8ee',
      ok: '#45dd7c',
      tellOk: '#45dd7c',
      tellInfo: '#c3d0d6',
      tellMic: '#c3d0d6',
      tellOff: '#5b6870',
      arc: '#3fd6f0',
      arc2: '#3fd6f0',
      tick: '#eef3f5',
      face: [
        [0, '#17242c'],
        [0.7, '#0d151a'],
        [1, '#070b0e'],
      ],
      hub: [
        [0, '#1a2932'],
        [1, '#0a1014'],
      ],
      hubEdge: '#24505e',
      bezel: [
        [0, '#8c989e'],
        [0.3, '#4c565c'],
        [1, '#2a3136'],
      ],
      impact: '#ffa630',
      big: '#4fdcf2',
      note: '#a9b7bf',
    }
  if (theme === 'neon')
    return {
      ...DARK,
      theme,
      ink: '#e9f5f9',
      soft: '#8fb9c7',
      hot: '#e9f5f9',
      unit: '#58dcf0',
      ok: '#4fdcf2',
      tellOk: '#4fdcf2',
      tellInfo: '#8fd0e0',
      tellMic: '#8fd0e0',
      tellOff: '#4a6672',
      arc: '#35dcf5',
      arc2: '#35dcf5',
      tick: '#a9d6e2',
      face: [
        [0, '#12303f', 0.82],
        [1, '#081923', 0.9],
      ],
      hub: [
        [0, '#000000', 0],
        [1, '#000000', 0],
      ],
      hubEdge: 'none',
      bezel: [
        [0, '#7fb9c9', 0.9],
        [1, '#3f7c8f', 0.9],
      ],
      impact: '#ffb02e',
      big: '#4fe4f7',
      note: '#cfe6ec',
      upper: true,
    }
  if (theme === 'retro')
    return {
      ...DARK,
      theme,
      ink: '#f6edd4',
      soft: '#cdbf98',
      hot: '#f6edd4',
      unit: '#1f1c18',
      ok: '#8fd49a',
      warn: '#f0a63a',
      tellOk: '#8fd49a',
      tellInfo: '#e6d8b4',
      tellMic: '#e6d8b4',
      tellOff: '#6f8573',
      needle: '#c4201f',
      arc: '#c4201f',
      arc2: '#c4201f',
      tick: '#26221c',
      face: [
        [0, '#fbf5df'],
        [0.75, '#f3e9c8'],
        [1, '#d9caa0'],
      ],
      hub: [
        [0, '#3a3a38'],
        [1, '#161615'],
      ],
      hubEdge: '#0e0e0d',
      bezel: [
        [0, '#f0dda9'],
        [0.4, '#a98a50'],
        [0.7, '#d8bf84'],
        [1, '#7c6233'],
      ],
      impact: '#f0a63a',
      big: '#1f1c18',
      note: '#1f1c18',
      upper: true,
    }
  return {
    ...DARK,
    theme,
    ink: '#ffffff',
    soft: '#c4cace',
    hot: '#ffb340',
    unit: '#6fd6ea',
    ok: '#45dd7c',
    tellOk: '#d9dee1',
    tellInfo: '#d9dee1',
    tellMic: '#d9dee1',
    tellOff: '#737c82',
    arc: '#6fd6ea',
    arc2: '#6fd6ea',
    tick: '#ffffff',
    face: [
      [0, '#2c4a51', 0.96],
      [1, '#1a2e34', 0.96],
    ],
    face2: [
      [0, '#272d32', 0.96],
      [1, '#171b1f', 0.96],
    ],
    hub: [
      [0, '#000000', 0],
      [1, '#000000', 0],
    ],
    hubEdge: 'none',
    bezel: [
      [0, '#c3cdd2', 0.85],
      [1, '#69757c', 0.85],
    ],
    impact: '#ffb340',
    big: '#ffffff',
    note: '#ffb340',
  }
}

// ───────────────────────────── așezarea ─────────────────────────────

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
  /** textele: una (portret) sau două zone (stânga, dreapta); Classic are aici panoul cu butoane */
  info: Rect[]
  /** Slate: panoul mare din spatele cadranelor și al textelor */
  panel?: Rect
  /** grosimea consolei cu butoane, cu tot cu marginea sigură */
  rail: number
  /** landscape: de unde începe consola, sub pastila cu bateria (0 = de sus) */
  railTop: number
  /** landscape: de unde încep butoanele, dacă deasupra lor stă ceva (0 = de la marginea sigură) */
  railHead: number
}

export const LINE = 15
/** raza cadranelor, lățimea zonei cu busola și distanța dintre piese, în unități */
const SIZES: Record<DialTheme, { portrait: number; land: number; mid: number; gap: number }> = {
  slate: { portrait: 58, land: 53, mid: 78, gap: 8 },
  glass: { portrait: 62, land: 51, mid: 86, gap: 10 },
  carbon: { portrait: 64, land: 58, mid: 84, gap: 9 },
  neon: { portrait: 60, land: 50, mid: 90, gap: 12 },
  retro: { portrait: 63, land: 57, mid: 84, gap: 9 },
  military: { portrait: 60, land: 54, mid: 84, gap: 12 },
  timemachine: { portrait: 61, land: 56, mid: 88, gap: 9 },
  starship: { portrait: 60, land: 55, mid: 80, gap: 13 },
  classic: { portrait: 62, land: 62, mid: 0, gap: 11 },
}

/** locul etichetei de deasupra panourilor cu text și al benzii colorate de lângă ele, în unități */
const FRAME: Partial<Record<DialTheme, { cap: number; side: number }>> = {
  timemachine: { cap: 14, side: 0 },
  starship: { cap: 11, side: 13 },
}

const textH = (lines: number, u: number) => (lines > 0 ? lines * LINE * u + 13 * u : 0)

/** Unde stă fiecare piesă: cadranele cu busola, iar informațiile în două coloane (pe lângă ele sau, în portret, dedesubt). */
/** Classic: cu cât e carcasa mai lată sus decât ceasurile, pe fiecare parte (din rază) */
export const WING = 0.5

/** mărimea butoanelor din portret față de landscape */
export const BAR = 1
/** Fără loc de pastile lângă decupaj, butoanele urcă spre el: se termină înaintea marginii sigure. */
export const barTop = (top: number) => (top >= 44 ? top - 8 : top)

export function plan(
  theme: DialTheme,
  portrait: boolean,
  { width: W, height: H }: { width: number; height: number },
  i: { top: number; bottom: number; left: number; right: number },
  u: number,
  lines: readonly number[],
): Plan {
  const s = SIZES[theme]
  const slate = theme === 'slate'
  const g = s.gap * u
  const m = 9 * u
  // Classic: trei cadrane la fel de mari, vitezometrul în mijloc
  const triple = theme === 'classic'
  const landR0 = Math.min(s.land * u, H * (triple ? 0.19 : 0.17))
  const frame = FRAME[theme]
  const cap = (frame?.cap ?? 0) * u
  const side = (frame?.side ?? 0) * u
  const rows = textH(Math.max(0, ...lines), u)
  const text = rows > 0 ? rows + cap : 0
  /** panoul cu text, fără etichetă și fără banda de pe marginea dinspre exterior */
  const pane = (q: Rect, right: boolean): Rect => (q.h > 0 ? { x: right ? q.x : q.x + side, y: q.y + cap, w: q.w - side, h: q.h - cap } : q)
  const rail = portrait ? i.top + Math.round(66 * BAR * u) : Math.round(70 * u) + i.right
  const x0 = i.left + m
  const width = (portrait ? W - i.right : W - rail) - m - x0
  // Slate în landscape are cadranele lipite și busola după ele; în rest busola stă între cadrane
  const midOf = (r: number) => (triple ? 2 * r : s.mid * u)
  const row = (r: number) => 4 * r + 2 * g + midOf(r)
  const place = (x: number, r: number) =>
    (slate && !portrait) || triple
      ? { cx1: x + r, cx2: x + 3 * r + g, midX: x + 4 * r + 2 * g }
      : { cx1: x + r, cx2: x + 3 * r + 2 * g + midOf(r), midX: x + 2 * r + g }

  // Classic: ceasurile stau în stânga, ca în fața șoferului, pe cel mult jumătate din planșă; restul e pentru butoane, text și torpedou
  const landR = triple ? Math.min(landR0, Math.max(46 * u, (width * 0.48 - 2 * g - 36 * u) / 7)) : landR0
  const edgeOf = (cy: number, r: number) => cy - r * (triple ? 0.66 : 0.86)
  const beside = (cx1: number, r: number, cy: number): Rect[] => {
    const x = cx1 - r + row(r) + r * 0.34 + 19 * u
    const w = x0 + width - x
    const y = edgeOf(cy, r) + 16 * u
    return [{ x, y, w, h: w > 0 ? cy + r + 5 * u - y : 0 }]
  }

  if (portrait) {
    // imaginea camerei are întâietate, deci bordul e scund
    const low = Math.max(6 * u, i.bottom - 16)
    const r = triple ? Math.min(92 * u, (width - 2 * g - 20 * u) / 7) : Math.min(s.portrait * u * 0.8, (width - 2 * g - midOf(0) - (slate ? 12 * u : 0)) / 4)
    const midW = midOf(r)
    const at = place(x0 + (width - row(r)) / 2, r)
    const col = (width - (slate ? 0 : g)) / 2
    const y = H - low - text
    // Classic: sub ceasuri rămâne pe planșă un rând cu butoane și text
    const desk = 53 * u
    const cy = triple ? y - desk - 17 * u - r : y - (text > 0 ? g : 0) - r - (slate && !text ? 4 * u : 0)
    const top = cy - r - (triple ? 21 : 8) * u
    return {
      portrait,
      w: W,
      top,
      h: H - top,
      r,
      cx1: at.cx1,
      cx2: at.cx2,
      cy,
      edge: edgeOf(cy, r),
      mid: triple ? { x: at.midX, y: cy - r, w: midW, h: 2 * r } : { x: at.midX, y: cy - r * 0.86, w: midW, h: r * 1.72 },
      info: triple ? [{ x: x0, y: y - desk, w: width, h: desk }] : [
        pane({ x: x0, y, w: col, h: text }, false),
        pane({ x: x0 + width - col, y, w: col, h: text }, true),
      ],
      panel: { x: x0, y: cy - r * 0.86, w: width, h: H - low - (cy - r * 0.86) },
      rail,
      railTop: 0,
      railHead: 0,
    }
  }
  const low = Math.max((theme === 'slate' || theme === 'glass' || theme === 'neon' ? 9 : triple ? 11 : 6) * u, i.bottom - 12)
  const r = landR
  const midW = midOf(r)
  // multe valori OBD: textul se strânge în înălțimea cadranelor, panoul nu urcă peste imagine
  const box = Math.min(2 * r, Math.max(text, 1.76 * r))
  // pe tablete textul rămâne lângă cadrane, nu se întinde până în margine
  const col = Math.min(270 * u, (width - row(r) - 2 * g) / 2)
  const start = x0 + (width - row(r) - 2 * g - 2 * col) / 2
  const at = place(triple ? x0 + 12 * u + r * WING : start + col + g, r)
  const cy = H - low - r
  const top = cy - r - (triple ? 21 : 8) * u
  const y = cy - box / 2
  // locul pastilei cu bateria sau cu ceasul, deasupra butoanelor
  const chip = Math.max(8 * u, i.top) + 40 * u
  return {
    portrait,
    // planșa intră puțin sub consola cu butoane, care are marginea rotunjită
    w: W - rail + 18 * u,
    top,
    h: H - top,
    r,
    cx1: at.cx1,
    cx2: at.cx2,
    cy,
    // Classic: planșa e joasă, doar carcasa cadranelor urcă peste imagine
    edge: triple ? edgeOf(cy, r) : y - 5 * u,
    mid: triple ? { x: at.midX, y: cy - r, w: midW, h: 2 * r } : { x: at.midX, y, w: midW, h: box },
    info: triple ? beside(at.cx1, r, cy) : [
      pane({ x: start, y, w: col, h: box }, false),
      pane({ x: start + col + 2 * g + row(r), y, w: col, h: box }, true),
    ],
    panel: { x: start, y, w: 2 * col + 2 * g + row(r), h: box },
    rail,
    // deasupra barei stau bateria și semnalul
    railTop: theme === 'glass' || theme === 'carbon' ? chip : 0,
    railHead: theme === 'glass' || theme === 'carbon' || theme === 'retro' ? chip : 0,
  }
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
  /** Carbon: gradații albastre, apoi portocalii și roșii spre maxim */
  zones?: boolean
  text?: (v: number) => string
}

export const angle = (s: Scale, v: number) => A0 + (A1 - A0) * Math.max(0, Math.min(1, v / s.max))
const arc = (c: number, r: number, a: number, b: number) => {
  const p = at(c, r, a)
  const q = at(c, r, b)
  return `M${p[0]},${p[1]} A${n(r)},${n(r)} 0 ${b - a > 180 ? 1 : 0} 1 ${q[0]},${q[1]}`
}

/** inelul din Starship: de la, până la, stins, aprins (părți din scală) */
const RING = [
  [0, 0.45, '#5f92c4', '#8cc4f6'],
  [0.45, 0.72, '#d9862c', '#ffae48'],
  [0.72, 1, '#b8404a', '#ff5f58'],
] as const

/** latura pătratului în care se desenează un ceas cu raza `r` */
export const dialBox = (r: number) => 2.28 * r

/** Classic: zona roșie, pe marginea cadranului, cu un capăt alb înainte */
const redZone = (c: number, r: number, s: Scale, from: number): Shape[] => {
  const a = angle(s, from)
  const b = Math.max(A0, a - 14)
  return [
    { d: `M${edgeArc(c, r, 0.98, a, b)} L${edgeArc(c, r, 0.93, a, a)} Z`, fill: '#e6e2d8' },
    { d: `M${edgeArc(c, r, 0.985, a, A1)} L${edgeArc(c, r, 0.905, A1, a)} Z`, fill: '#d95f47' },
  ]
}

/** Partea fixă: inelul, cadranul, gradațiile și cifrele. `cross` = cadranul forței g, cu cercuri și cruce. */
export function dialFace(look: Look, r: number, s: Scale, cross = false): Drawing & { labels: Label[] } {
  const c = dialBox(r) / 2
  const { theme } = look
  const military = theme === 'military'
  const carbon = theme === 'carbon'
  const retro = theme === 'retro'
  const neon = theme === 'neon'
  const fine = theme === 'glass' || neon
  const time = theme === 'timemachine'
  const star = theme === 'starship'
  const classic = theme === 'classic'
  const tick = (cross && look.tick2) || look.tick
  const shapes: Shape[] = []
  if (classic) {
    // cadran cu colțurile rotunjite; vitezometrul are ferestrele kilometrajului
    shapes.push({ d: softSquare(c, r), fill: '@face', stroke: '#08090b', sw: r * 0.035 })
    if (s.zones)
      for (const q of [
        { x: c - r * 0.31, y: c - r * 0.45, w: r * 0.62, h: r * 0.2 },
        { x: c - r * 0.27, y: c + r * 0.17, w: r * 0.54, h: r * 0.27 },
      ])
        shapes.push({ d: rrect(q, r * 0.02), fill: '#060708' })
  } else if (time) {
    // ramă cromată, groasă
    shapes.push(
      { d: circle(c, c + r * 0.03, r * 1.06), fill: '#000', o: 0.4 },
      { d: circle(c, c, r * 1.03), fill: '@bezel', stroke: '#2b2e2e', sw: 1 },
      { d: circle(c, c, r * 0.94), fill: '@face', stroke: '#1a1c1c', sw: r * 0.035 },
    )
  } else if (star) {
    shapes.push({ d: circle(c, c, r * 0.99), fill: '@face', stroke: '@bezel', sw: r * 0.035 })
    // inelul de segmente: albastru, portocaliu, roșu stins; partea vie îl aprinde
    if (!cross) for (const [a, b, color] of RING) shapes.push({ d: arc(c, r * 0.88, A0 + (A1 - A0) * a, A0 + (A1 - A0) * b), stroke: color, sw: r * 0.1, dash: `${n(r * 0.17)} ${n(r * 0.02)}`, o: 0.42 })
  } else if (military) {
    // inel de metal prins în patru șuruburi
    const ears = [45, 135, 225, 315].map((a) => at(c, r * 1.0, a))
    shapes.push(
      { d: circle(c, c + r * 0.03, r * 1.06), fill: '#000', o: 0.4 },
      { d: ears.map(([x, y]) => circle(x, y, r * 0.17)).join(' '), fill: '#4d5141', stroke: '#1c1f16', sw: 1 },
      { d: circle(c, c, r * 1.02), fill: '@bezel', stroke: '#1c1f16', sw: 1 },
      ...screws(ears, r * 0.085),
      { d: circle(c, c, r * 0.9), fill: '@face', stroke: '#11140d', sw: r * 0.03 },
    )
    if (!cross) shapes.push({ d: circle(c, c, r * 0.5), stroke: look.tick, sw: 0.9, o: 0.3 })
  } else if (retro) {
    shapes.push(
      { d: circle(c, c + r * 0.03, r * 1.05), fill: '#000', o: 0.4 },
      { d: circle(c, c, r * 1.03), fill: '@bezel', stroke: '#5a4523', sw: 0.8 },
      { d: circle(c, c, r * 0.925), fill: '@face', stroke: '#6f5830', sw: r * 0.025 },
    )
  } else if (carbon) {
    shapes.push({ d: circle(c, c, r), fill: '@bezel' }, { d: circle(c, c, r * 0.955), fill: '@face', stroke: '#05080a', sw: r * 0.02 })
  } else {
    shapes.push(
      { d: circle(c, c, r * 1.02), stroke: '#000000', sw: r * 0.03, o: 0.22 },
      { d: circle(c, c, r * 0.985), fill: '@face', stroke: '@bezel', sw: Math.max(1.2, r * 0.026) },
    )
  }
  if (cross) {
    const grid = military ? '#6cc47a' : tick
    const line = (a: number, from: number, to: number) => `M${at(c, r * from, a)} L${at(c, r * to, a)} `
    if (star) {
      shapes.push(
        { d: [0, 90, 180, 270].map((a) => line(a, 0.5, 0.95)).join(''), stroke: '#f5a13a', sw: Math.max(1.2, r * 0.025) },
        { d: `${circle(c, c, r * 0.5)} ${circle(c, c, r * 0.76)}`, stroke: grid, sw: 0.9, o: 0.5 },
        { d: [0, 90, 180, 270].flatMap((a) => [-9, 9].map((k) => line(a + k, 0.7, 0.82))).join(''), stroke: grid, sw: 1, o: 0.8 },
        { d: [45, 135, 225, 315].map((a) => line(a, 0.84, 0.92)).join(''), stroke: grid, sw: 1.4 },
      )
    }
    const edge = carbon ? 0.72 : retro || military ? 0.82 : neon ? 0.98 : 0.9
    if (!star && !classic) shapes.push(
      { d: line(0, time ? 0.5 : 0, edge) + line(90, time ? 0.5 : 0, edge) + line(180, time ? 0.5 : 0, edge) + line(270, time ? 0.5 : 0, edge), stroke: grid, sw: 0.9, o: military ? 0.85 : fine ? 0.5 : retro ? 0.4 : 0.26 },
      { d: time ? circle(c, c, r * 0.74) : `${circle(c, c, r * 0.42)} ${circle(c, c, r * 0.7)}`, stroke: grid, sw: 0.9, o: military ? 0.3 : fine ? 0.42 : retro ? 0.35 : 0.2 },
    )
    if (fine) shapes.push({ d: [45, 135, 225, 315].map((a) => line(a, 0.6, 0.8)).join(''), stroke: grid, sw: 0.9, o: 0.5 })
  }
  if (s.red != null && classic) shapes.push(...redZone(c, r, s, s.red))
  else if (s.red != null && !star) shapes.push({ d: arc(c, r * 0.86, angle(s, s.red), A1), stroke: '#ff4639', sw: r * 0.045, o: 0.95 })
  // radarul Neon n-are scală, doar cercuri
  const bare = (neon || star) && cross
  // gradațiile: pe trei culori la Carbon, altfel albe
  const tone = (f: number) =>
    time && !cross ? (!s.zones || f <= 0.6 ? tick : f <= 0.72 ? '#ffa630' : '#ff5348') : cross && look.tick2 ? tick : (neon ? (s.zones && f > 0.8 ? '#ff4b56' : look.tick) : !carbon ? look.tick : !s.zones || f <= 0.7 ? (cross ? look.tick : look.arc) : f <= 0.85 ? '#ffa630' : '#ff4b3e')
  const big = new Map<string, string>()
  const small = new Map<string, string>()
  const labels: Label[] = []
  const [out, long, short] = military ? [0.84, 0.74, 0.79] : theme === 'glass' ? [0.92, 0.82, 0.86] : carbon ? [0.92, 0.79, 0.85] : time ? [0.89, 0.78, 0.83] : star ? [0.93, 0.83, 0.88] : retro ? [0.87, 0.76, 0.81] : [0.92, 0.82, 0.86]
  if (classic) {
    // gradațiile merg pe conturul pătrat, ca la ceasurile Dacia: groase la cifre, iar de la 0 pleacă o căsuță albă
    const parts = s.zones ? 2 : 5
    const total = Math.round((s.max / s.step) * parts)
    let thick = ''
    let thin = ''
    for (let k = 0; k <= total; k++) {
      const v = (k * s.step) / parts
      const a = angle(s, v)
      const main = k % parts === 0
      const d = `M${edgeAt(c, r, 0.95, a)} L${edgeAt(c, r, main ? 0.84 : 0.865, a)} `
      if (main) thick += d
      else thin += d
      if (main && (k / parts) % (s.every ?? 1) === 0) {
        const p = edgeAt(c, r, 0.68, a)
        labels.push({ x: p[0], y: p[1], size: r * 0.155, text: s.text ? s.text(v) : String(v) })
      }
    }
    const [z0, z1] = [angle(s, 0), angle(s, s.step / parts)]
    shapes.push(
      { d: thin, stroke: look.tick, sw: Math.max(0.8, r * 0.018), o: 0.9 },
      { d: thick, stroke: look.tick, sw: Math.max(1.4, r * (s.zones ? 0.026 : 0.045)) },
      { d: `M${edgeAt(c, r, 0.95, z0)} L${edgeAt(c, r, 0.84, z0)} L${edgeAt(c, r, 0.84, z1)} L${edgeAt(c, r, 0.95, z1)}`, stroke: look.tick, sw: Math.max(1, r * 0.022) },
    )
  }
  const count = classic ? -1 : Math.round((s.max / s.step) * 4)
  for (let k = 0; !bare && k <= count; k++) {
    const v = (k * s.step) / 4
    const major = k % 4 === 0
    const a = angle(s, v)
    const color = tone(k / count)
    const set = major ? big : small
    set.set(color, `${set.get(color) ?? ''}M${at(c, r * out, a)} L${at(c, r * (major ? long : short), a)} `)
    // Glass e fără cifre pe margine
    if (major && theme !== 'glass' && (k / 4) % (s.every ?? 1) === 0) {
      const t = at(c, r * (retro || military ? 0.6 : time ? (cross ? 0.7 : 0.63) : star ? 0.68 : 0.66), a)
      labels.push({ x: t[0], y: t[1], size: r * 0.14, text: s.text ? s.text(v) : String(v) })
    }
  }
  for (const [stroke, d] of small) shapes.push({ d, stroke, sw: Math.max(0.7, r * 0.013), o: carbon ? 0.85 : 0.55 })
  for (const [stroke, d] of big) shapes.push({ d, stroke, sw: Math.max(1.2, r * 0.027) })
  return {
    shapes,
    labels,
    grads: [
      { id: 'face', kind: 'r', stops: (cross && look.face2) || look.face },
      { id: 'bezel', kind: 'v', stops: look.bezel },
    ],
  }
}

/** Forța g pe cadran: punctul pe axele mașinii (null = axa încă nu e învățată) și pragul de salvare, în g. */
export interface Force {
  x: number | null
  y: number | null
  limit: number
}

/** Partea vie: arcul până la valoare, limita, acul și butucul din mijloc. */
export function dialLive(look: Look, r: number, s: Scale, value: number | null, color: string, limit = 0, force?: Force): Drawing {
  const c = dialBox(r) / 2
  const { theme } = look
  const shapes: Shape[] = []
  const retro = theme === 'retro'
  const reach = 0.72
  // cadranul Retro cu ac din centru; cel al forței are scrisul în mijloc, deci acul e scurt
  if (theme === 'starship' && !force && value != null) {
    const f = Math.max(0, Math.min(1, value / s.max))
    for (const [a, b, , lit] of RING) if (f > a) shapes.push({ d: arc(c, r * 0.88, A0 + (A1 - A0) * a, A0 + (A1 - A0) * Math.min(b, f)), stroke: lit, sw: r * 0.1, dash: `${n(r * 0.17)} ${n(r * 0.02)}` })
  }
  // Time Machine: coloanele de sub cifre se aprind cu forța
  if (theme === 'timemachine' && force) {
    const f = Math.max(0, Math.min(1, (value ?? 0) / s.max))
    const bars = 13
    let on = ''
    let off = ''
    for (let k = 0; k < bars; k++) {
      const x = c + (k - (bars - 1) / 2) * r * 0.075
      const top = 0.06 + 0.17 * (1 - Math.abs(k - (bars - 1) / 2) / (bars / 2))
      const d = `M${n(x)},${n(c + r * 0.72)} V${n(c + r * (0.72 - top))} `
      if (Math.abs(k - (bars - 1) / 2) / (bars / 2) < 0.08 + f) on += d
      else off += d
    }
    shapes.push({ d: off, stroke: look.arc2, sw: r * 0.05, o: 0.28 }, { d: on, stroke: look.arc2, sw: r * 0.05 })
  }
  const whole = retro && !force && value != null
  // Classic: zona roșie începe de la pragul de salvare automată
  if (theme === 'classic' && force && force.limit < s.max) shapes.push(...redZone(c, r, s, force.limit))
  // Carbon: cercul roșu e pragul de la care se salvează singur clipul
  if (force && theme === 'carbon' && force.limit > 0 && force.limit <= s.max) {
    const d = circle(c, c, r * reach * (force.limit / s.max))
    shapes.push({ d, stroke: '#ff4639', sw: r * 0.07, o: 0.22 }, { d, stroke: '#ff4639', sw: r * 0.022 })
  }
  if (!force && (theme === 'glass' || theme === 'carbon')) {
    const d = circle(c, c, r * (theme === 'glass' ? 0.66 : 0.52))
    if (theme === 'glass') shapes.push({ d, fill: '@hub' }, { d: arc(c, r * 0.66, 185, 355), stroke: look.hubEdge, sw: r * 0.022, o: 0.9 })
    if (theme === 'carbon') shapes.push({ d, fill: '@hub', stroke: look.hubEdge, sw: 1.2 })
  }
  if (value != null && theme === 'classic') {
    // ac lat, drept, care trece puțin dincolo de centru, fără butuc
    const a = angle(s, value)
    const bar = (from: number, to: number) => `M${at(c, r * from, a)} L${at(c, r * to, a)}`
    shapes.push({ d: bar(-0.15, 0.74), stroke: '#000000', sw: r * 0.1, o: 0.35 }, { d: bar(-0.15, 0.74), stroke: look.needle, sw: r * 0.06 }, { d: bar(0.04, 0.28), stroke: '#7a2410', sw: r * 0.016 })
  }
  if (value != null) {
    const a = angle(s, value)
    if ((theme === 'glass' || theme === 'carbon') && !force && a > A0 + 0.5) {
      const d = arc(c, r * 0.94, A0, a)
      shapes.push({ d, stroke: color, sw: r * 0.11, o: 0.25 }, { d, stroke: color, sw: r * 0.038 })
    }
    if (limit > 0 && limit <= s.max) {
      const p = theme === 'classic' ? edgeAt(c, r, 0.9, angle(s, limit)) : at(c, r * 0.87, angle(s, limit))
      shapes.push({ d: circle(p[0], p[1], r * 0.075), fill: '#ffffff', stroke: '#e3241b', sw: r * 0.04 })
    }
    // pe radarul Carbon forța se vede din punct, fără ac
    if (theme !== 'classic' && !(force && (theme === 'carbon' || theme === 'neon' || theme === 'military' || look.tick2))) {
      const [from, to] = theme === 'glass' ? [0.68, 0.9] : theme === 'carbon' ? [0.52, 0.86] : whole ? [-0.2, 0.84] : theme === 'military' ? [0.52, 0.8] : [0.5, 0.86]
      const tip = at(c, r * to, a)
      const b = at(c, r * from, a)
      const nx = -Math.sin(rad(a)) * r * 0.03
      const ny = Math.cos(rad(a)) * r * 0.03
      const d = `M${n(b[0] + nx)},${n(b[1] + ny)} L${tip[0]},${tip[1]} L${n(b[0] - nx)},${n(b[1] - ny)} Z`
      const tint = theme === 'glass' && !force ? '#ffffff' : look.needle
      shapes.push({ d, stroke: tint, sw: r * 0.05, o: 0.3 }, { d, fill: tint })
    }
  }
  if (whole) shapes.push({ d: circle(c, c, r * 0.11), fill: '@hub', stroke: look.hubEdge, sw: 1 })
  // Slate și Retro au ac pentru forță, deci fără punct
  const size = Math.hypot(force?.x ?? 0, force?.y ?? 0)
  const carbon = theme === 'carbon'
  if (!retro && theme !== 'slate' && theme !== 'classic' && force?.x != null && force.y != null && (carbon || size > 0.04)) {
    // Carbon: la scară, din centru. Celelalte au numărul în mijloc: punctul pornește de lângă el
    const part = Math.min(1, size / s.max)
    const far = r * (carbon ? reach * part : 0.44 + 0.4 * part)
    const x = c + (size ? force.x / size : 0) * far
    const y = c - (size ? force.y / size : 0) * far
    const tint = carbon ? '#4fdcf2' : theme === 'neon' ? '#ffb02e' : look.needle
    shapes.push({ d: circle(x, y, r * 0.11), fill: tint, o: 0.28 }, { d: circle(x, y, r * 0.055), fill: tint })
  }
  return { shapes, grads: [{ id: 'hub', kind: 'v', stops: look.hub }] }
}

/** Busola rotundă din Carbon și Neon: literele și săgeata nordului se rotesc, direcția de mers e sus. */
export function roseArt(look: Look, r: number, heading: number | null, wind: (deg: number) => string): Drawing & { labels: Label[] } {
  const c = r
  let ticks = ''
  for (let a = 0; a < 360; a += 15) ticks += `M${at(c, r * 0.9, a)} L${at(c, r * (a % 90 ? 0.83 : 0.78), a)} `
  const labels: Label[] = []
  const neon = look.theme === 'neon'
  const shapes: Shape[] = [
    neon ? { d: circle(c, c, r * 0.96), fill: '#0a1d28', stroke: '#4f9fb5', sw: 1, o: 0.7 } : { d: circle(c, c, r * 0.96), fill: '@face', stroke: '#707d84', sw: r * 0.06 },
    { d: ticks, stroke: look.soft, sw: 0.9, o: 0.7 },
  ]
  if (heading != null) {
    const north = -90 - heading
    // roza cu patru colțuri; nordul e roșu
    if (neon)
      for (const k of [90, 180, 270, 0]) shapes.push({ d: `M${at(c, r * 0.62, north + k)} L${at(c, r * 0.12, north + k + 90)} L${at(c, r * 0.12, north + k - 90)} Z`, fill: k ? '#3f7c8f' : '#ff4b56', o: k ? 0.6 : 1 })
    else shapes.push({ d: `M${at(c, r * 0.94, north)} L${at(c, r * 0.6, north - 15)} L${at(c, r * 0.67, north)} L${at(c, r * 0.6, north + 15)} Z`, fill: look.arc })
    for (const k of neon ? [0, 90, 180, 270] : [90, 180, 270]) {
      const p = at(c, r * (neon ? 0.76 : 0.7), north + k)
      labels.push({ x: p[0], y: p[1], size: r * (neon ? 0.26 : 0.22), text: wind(k) })
    }
  }
  return { shapes, labels, grads: [{ id: 'face', kind: 'r', stops: look.face }] }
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
    { d: light, stroke: '#b5764a', sw: s * 0.16, o: 0.28 },
  ]
}

/** tabla vopsită din Military */
const OLIVE: Grad['stops'] = [
  [0, '#5a5f4c'],
  [0.5, '#484d3d'],
  [1, '#383c30'],
]

/** verdele britanic din Retro */
const GREEN: Grad['stops'] = [
  [0, '#24493a'],
  [1, '#17332a'],
]

/** linie cyan cu halou (Neon) */
const neonGlow = (d: string, u: number): Shape[] => [
  { d, stroke: '#35dcf5', sw: 6 * u, o: 0.14 },
  { d, stroke: '#35dcf5', sw: 3.4 * u, o: 0.3 },
  { d, stroke: '#6fecfb', sw: 1.8 * u },
]

/** colțarele unui dreptunghi, cu brațul `a` și rotunjirea `q` */
function brackets({ x, y, w, h }: Rect, a: number, q: number) {
  const X = x + w
  const Y = y + h
  return `M${n(x)},${n(y + a)} V${n(y + q)} Q${n(x)},${n(y)} ${n(x + q)},${n(y)} H${n(x + a)} M${n(X - a)},${n(y)} H${n(X - q)} Q${n(X)},${n(y)} ${n(X)},${n(y + q)} V${n(y + a)} M${n(X)},${n(Y - a)} V${n(Y - q)} Q${n(X)},${n(Y)} ${n(X - q)},${n(Y)} H${n(X - a)} M${n(x + a)},${n(Y)} H${n(x + q)} Q${n(x)},${n(Y)} ${n(x)},${n(Y - q)} V${n(Y - a)}`
}

/** Neon și Military: banda din spatele pastilelor de sus. La Neon are decroș în stânga și locul stării în dreapta; cu `strip` 0 rămâne dreaptă. */
export function bandArt(look: Look, w: number, h: number, u: number, strip: number, x0 = 0): Drawing {
  if (look.theme === 'timemachine' || look.theme === 'starship') return bandFilm(look.theme, w, h, u, x0)
  if (look.theme === 'military')
    return {
      shapes: [
        { d: `M0,0 H${n(w)} V${n(h)} H0 Z`, fill: '@band' },
        { d: `M0,${n(h)} H${n(w)}`, stroke: '#1c1f16', sw: 4 * u, o: 0.7 },
        { d: `M0,${n(h - 2 * u)} H${n(w)}`, stroke: '#9a9d86', sw: 1, o: 0.7 },
        ...screws([[4 * u, h - 6 * u], [w - 4 * u, h - 6 * u]], 2.4 * u),
      ],
      grads: [{ id: 'band', kind: 'v', stops: OLIVE }],
    }
  const low = 13 * u
  const s = 14 * u
  const left = 84 * u
  const x = w - strip
  const under = `L${n(x + s)},${n(h + 17 * u)} H${n(w)}`
  const flat = strip <= 0
  const line = flat ? `M0,${n(h)} H${n(w)}` : `M0,${n(h + low)} H${n(left)} L${n(left + s)},${n(h)} H${n(x)} ${under}`
  return {
    shapes: [
      { d: `${line} V0 H0 Z`, fill: '@band' },
      { d: line, stroke: '#4f9fb5', sw: 1, o: 0.8 },
      ...neonGlow(flat ? `M0,${n(h)} H${n(left)}` : `M0,${n(h + low)} H${n(left)} L${n(left + s)},${n(h)}`, u),
      ...(flat ? [] : [0, 1, 2, 3]).map((k) => ({ d: `M${n(left - 32 * u + k * 8 * u)},${n(h + low - 5 * u)} L${n(left - 28 * u + k * 8 * u)},${n(h + low - 10 * u)}`, stroke: k > 1 ? '#ffb02e' : '#35dcf5', sw: 3.4 * u })),
    ],
    grads: [
      {
        id: 'band',
        kind: 'v',
        stops: [
          [0, '#07141c', 0.92],
          [1, '#0c2431', 0.8],
        ],
      },
    ],
  }
}


/** Tot ce e în spatele ceasurilor și al textelor; originea e colțul din stânga sus al bordului. */
export function dashArt(look: Look, p: Plan, u: number): Drawing {
  const { w, h, r } = p
  const move = (q: Rect): Rect => ({ ...q, y: q.y - p.top })
  const cy = p.cy - p.top
  const y = Math.max(2 * u, p.edge - p.top)
  const xs = [p.cx1, p.cx2]
  const mid = move(p.mid)
  const info = p.info.map(move).filter((q) => q.h > 0 && q.w > 0)

  if (isFilm(look.theme)) return dashFilm(look.theme, { w, h, r, cy, y, xs, mid, info, portrait: p.portrait, base: (R) => bumps(w, h, y, xs, cy, R, 0) }, u)

  const glassy = (id: string, top: number, low: number): Grad => ({
    id,
    kind: 'v',
    stops: [
      [0, '#8b979f', top],
      [1, '#343d44', low],
    ],
  })
  if (look.theme === 'slate') {
    const q = move(p.panel ?? p.mid)
    const [a, b] = info
    // liniile dintre coloane; în portret textele sunt sub cadrane
    const line = !a || !b ? '' : p.portrait ? `M${n(b.x)},${n(b.y + 8 * u)} V${n(b.y + b.h - 8 * u)} M${n(a.x + 12 * u)},${n(a.y)} H${n(b.x + b.w - 12 * u)}` : [a.x + a.w, b.x].map((x) => `M${n(x)},${n(a.y + 9 * u)} V${n(a.y + a.h - 9 * u)}`).join(' ')
    return {
      shapes: [
        { d: rrect(q, 11 * u), fill: '@panel', stroke: '#aab4ba', sw: 1 },
        { d: line, stroke: '#ffffff', sw: 1, o: 0.28 },
      ],
      grads: [
        {
          id: 'panel',
          kind: 'v',
          stops: [
            [0, '#30363b', 0.84],
            [1, '#1b1f23', 0.9],
          ],
        },
      ],
    }
  }

  if (look.theme === 'glass')
    return {
      shapes: [...info, mid].flatMap((q) => [
        { d: rrect({ ...q, y: q.y + 1.5 * u }, 12 * u), stroke: '#000000', sw: 2.5 * u, o: 0.14 },
        { d: rrect(q, 12 * u), fill: '@glass', stroke: 'rgba(255,255,255,0.5)', sw: 1 },
      ]),
      grads: [glassy('glass', 0.62, 0.74)],
    }

  if (look.theme === 'military') {
    const R = r + 7 * u
    const rows = mid.h / 3
    const inset = (q: Rect): Shape[] => [
      { d: rrect(q, 5 * u), fill: '#1f231a', stroke: '#14170f', sw: 2 * u },
      { d: rrect({ x: q.x - u, y: q.y - u, w: q.w + 2 * u, h: q.h + 2 * u }, 6 * u), stroke: '#868a74', sw: 0.8, o: 0.6 },
    ]
    const cells = [0, 1, 2].map((k): Rect => ({ x: mid.x, y: mid.y + rows * k + 2 * u, w: mid.w, h: rows - 4 * u }))
    const edge = bumps(w, h, y, xs, cy, R, 0, false)
    // șuruburile plăcii, în colțurile de sus și lângă casetele cu text
    const bolts = info.flatMap((q) => [q.x - 4.5 * u, q.x + q.w + 4.5 * u].map((x) => [x, y + 4.5 * u] as const)).filter(([x]) => x > 3 * u && x < w - 3 * u && xs.every((c) => Math.hypot(x - c, y - cy) > R + 3 * u))
    return {
      shapes: [
        { d: bumps(w, h, y, xs, cy, R, 0), fill: '@plate' },
        { d: edge, stroke: '#1c1f16', sw: 3 * u, o: 0.6 },
        { d: edge, stroke: '#9a9d86', sw: 1.2 * u, o: 0.8 },
        ...screws(bolts, 2.6 * u),
        ...info.flatMap(inset),
        ...info.map((q) => ({ d: brackets({ x: q.x + 4 * u, y: q.y + 4 * u, w: q.w - 8 * u, h: q.h - 8 * u }, 8 * u, 2 * u), stroke: '#b9b99c', sw: 1, o: 0.55 })),
        ...cells.flatMap(inset),
        { d: [cells[0], cells[2]].map((q) => `M${n(q.x + q.w / 2)},${n(q.y + 5 * u)} V${n(q.y + q.h - 5 * u)}`).join(' '), stroke: '#868a74', sw: 1, o: 0.6 },
        { d: `M${n(mid.x - 3 * u)},${n(cells[1].y + cells[1].h / 2)} H${n(mid.x + 4 * u)} M${n(mid.x + mid.w - 4 * u)},${n(cells[1].y + cells[1].h / 2)} H${n(mid.x + mid.w + 3 * u)}`, stroke: '#ecd27e', sw: 1.6 * u },
      ],
      grads: [{ id: 'plate', kind: 'v', stops: OLIVE }],
    }
  }

  // Neon: strat translucid cu linii luminoase, colțare la panouri și marcaje portocalii
  if (look.theme === 'neon') {
    const line = '#4f9fb5'
    const cx = (p.cx1 + p.cx2) / 2
    const a = mid.x + 6 * u
    const b = mid.x + mid.w - 6 * u
    // marginea de sus coboară între cadrane
    const top = `L${n(a - 14 * u)},${n(y - 9 * u)} L${n(a)},${n(y + 1 * u)} H${n(b)} L${n(b + 14 * u)},${n(y - 9 * u)}`
    const edge = `M0,${n(y)} H${n(p.cx1 - r)} L${n(p.cx1 - r + 10 * u)},${n(y - 9 * u)} ${top} H${n(p.cx2 + r - 10 * u)} L${n(p.cx2 + r)},${n(y)} H${n(w)}`
    const slants = (x: number, at0: number, k: number) => Array.from({ length: k }, (_, q) => `M${n(x + q * 6 * u)},${n(at0 + 3 * u)} L${n(x + q * 6 * u + 3 * u)},${n(at0)}`).join(' ')
    const ringArc = (x: number, R: number, from: number, to: number) => {
      const f = (v: number) => `${n(x + R * Math.cos(rad(v)))},${n(cy + R * Math.sin(rad(v)))}`
      return `M${f(from)} A${n(R)},${n(R)} 0 0 1 ${f(to)}`
    }
    const R = r + 6 * u
    return {
      shapes: [
        { d: `${edge} V${n(h)} H0 Z`, fill: '@hud' },
        { d: edge, stroke: line, sw: 1, o: 0.8 },
        ...neonGlow(`M${n(p.cx1)},${n(y - 9 * u)} ${top} H${n(p.cx2)}`, u),
        { d: slants(cx - 32 * u, y - 5 * u, 4), stroke: '#ffb02e', sw: 2.4 * u },
        { d: slants(cx + 11 * u, y - 5 * u, 4), stroke: '#ffb02e', sw: 2.4 * u },
        { d: `M${n(cx - 8 * u)},${n(y - 3.5 * u)} H${n(cx + 8 * u)}`, stroke: '#35dcf5', sw: 2.4 * u },
        ...info.flatMap((q) => [
          { d: rrect(q, 4 * u), fill: '#0b202c', stroke: line, sw: 0.9, o: 0.92 },
          { d: brackets(q, 12 * u, 4 * u), stroke: '#6fd3e6', sw: 1.8 * u },
        ]),
        // arcele din jurul vitezei și al radarului
        ...neonGlow(ringArc(p.cx1, R, 135, 178), u),
        { d: ringArc(p.cx1, R, 183, 200), stroke: '#ffb02e', sw: 3 * u },
        { d: `${ringArc(p.cx1, R, 204, 240)} ${ringArc(p.cx2, R, -60, 60)} ${ringArc(p.cx2, R, 120, 160)}`, stroke: line, sw: 1.1 },
      ],
      grads: [
        {
          id: 'hud',
          kind: 'v',
          stops: [
            [0, '#0c2431', 0.62],
            [0.4, '#0a1c27', 0.86],
            [1, '#07141c', 0.95],
          ],
        },
      ],
    }
  }

  if (look.theme === 'retro') {
    const gold = (d: string): Shape[] => [
      { d, stroke: '#4a3818', sw: 4 * u, o: 0.7 },
      { d, stroke: '#c9ae74', sw: 2 * u },
    ]
    // între cadrane: panou verde, îngustat jos după conturul lor
    const a = p.cx1 + r * 0.4
    const b = p.cx2 - r * 0.4
    const low = Math.min(h - 3 * u, cy + r * 0.94)
    const centre = `M${n(a)},${n(y)} H${n(b)} V${n(low - 12 * u)} L${n(b - 12 * u)},${n(low)} H${n(a + 12 * u)} L${n(a)},${n(low - 12 * u)} Z`
    return {
      shapes: [
        { d: `M0,${n(y)} H${n(w)} V${n(h)} H0 Z`, fill: '@wood' },
        ...grain(w, y + 3 * u, h, 4.2 * u),
        ...gold(`M0,${n(y)} H${n(w)}`),
        { d: centre, fill: '@green' },
        ...gold(centre),
        ...info.flatMap((q) => [{ d: rrect(q, 6 * u), fill: '@green' }, ...gold(rrect(q, 6 * u))]),
      ],
      grads: [
        {
          id: 'wood',
          kind: 'v',
          stops: [
            [0, '#7a4427'],
            [0.4, '#5c2f1a'],
            [1, '#3a1c0f'],
          ],
        },
        { id: 'green', kind: 'v', stops: GREEN },
      ],
    }
  }

  // Carbon: planșă din fibră, panouri teșite cu muchii luminoase, martorii într-un trapez
  const R = r + 4 * u
  const cyan = look.arc
  const glow = (d: string): Shape[] => [
    { d, stroke: cyan, sw: 7 * u, o: 0.12 },
    { d, stroke: cyan, sw: 3.6 * u, o: 0.28 },
    { d, stroke: '#8cecfb', sw: 1.3 * u },
  ]
  const cut = 11 * u
  // colțurile dinspre mijlocul ecranului sunt teșite
  const plate = (q: Rect, right: boolean) => {
    const X = (v: number) => n(right ? q.x + v : q.x + q.w - v)
    const c = 5 * u
    return `M${X(c)},${n(q.y)} H${X(q.w - cut)} L${X(q.w)},${n(q.y + cut)} V${n(q.y + q.h - cut)} L${X(q.w - cut)},${n(q.y + q.h)} H${X(c)} L${X(0)},${n(q.y + q.h - c)} V${n(q.y + c)} Z`
  }
  const rim = (q: Rect, right: boolean) => {
    const X = (v: number) => n(right ? q.x + v : q.x + q.w - v)
    return `M${X(q.w * 0.45)},${n(q.y)} H${X(q.w - cut)} L${X(q.w)},${n(q.y + cut)} V${n(q.y + q.h - cut)} L${X(q.w - cut)},${n(q.y + q.h)} H${X(q.w * 0.8)}`
  }
  const lit = (x: number, a: number, b: number) => {
    const from = [x + (r + 1.5 * u) * Math.cos(rad(a)), cy + (r + 1.5 * u) * Math.sin(rad(a))]
    const to = [x + (r + 1.5 * u) * Math.cos(rad(b)), cy + (r + 1.5 * u) * Math.sin(rad(b))]
    return `M${n(from[0])},${n(from[1])} A${n(r + 1.5 * u)},${n(r + 1.5 * u)} 0 0 1 ${n(to[0])},${n(to[1])}`
  }
  // trapezul martorilor, lat sus, îngust între cadrane
  const t = { y: mid.y - 1 * u, h: 25 * u, a: mid.x - 9 * u, b: mid.x + mid.w + 9 * u }
  const tells = `M${n(t.a + 5 * u)},${n(t.y)} H${n(t.b - 5 * u)} L${n(t.b)},${n(t.y + 5 * u)} L${n(t.b - 10 * u)},${n(t.y + t.h)} H${n(t.a + 10 * u)} L${n(t.a)},${n(t.y + 5 * u)} Z`
  return {
    shapes: [
      { d: bumps(w, h, y, xs, cy, R, 0), fill: '@hood' },
      ...weave(w, y, h, 3.2 * u),
      { d: bumps(w, h, y, xs, cy, R, 0, false), stroke: '#6b7880', sw: 1.2 * u, o: 0.8 },
      ...info.flatMap((q, k) => [{ d: plate(q, k === 0), fill: '@screen', stroke: '#4b5960', sw: 1 }, ...glow(rim(q, k === 0))]),
      { d: tells, fill: '#1a2126', stroke: '#5c6a72', sw: 1.1 * u },
      ...glow(lit(p.cx1, 125, 235)),
      ...glow(lit(p.cx2, -55, 55)),
    ],
    grads: [
      {
        id: 'hood',
        kind: 'v',
        stops: [
          [0, '#2b3237', 0.95],
          [0.35, '#171c20', 0.97],
          [1, '#0b0e10', 0.98],
        ],
      },
      {
        id: 'screen',
        kind: 'v',
        stops: [
          [0, '#1a2227'],
          [1, '#0f1417'],
        ],
      },
    ],
  }
}

/** Consola cu butoane: sus în portret, în dreapta în landscape. Aceeași piesă, întoarsă. */
export function railArt(look: Look, portrait: boolean, w: number, h: number, u: number, safe: { top: number; left: number; right: number; bottom: number }): Drawing {
  const long = portrait ? w : h
  const deep = portrait ? h : w
  // `a` = de-a lungul barei, `b` = de la marginea ecranului spre imagine
  const at2 = (a: number, b: number) => (portrait ? `${n(a)},${n(b)}` : `${n(deep - b)},${n(a)}`)
  // degradeul pornește de la marginea ecranului; în landscape ea e în dreapta, la capătul lui
  const shade = (stops: Grad['stops']): Grad[] => [
    { id: 'rail', kind: portrait ? 'v' : 'h', stops: portrait ? stops : [...stops].reverse().map(([o, c, a]) => [1 - o, c, a] as const) },
  ]

  if (isFilm(look.theme)) return railFilm(look.theme, long, deep, at2, u, shade)

  if (look.theme === 'glass') {
    // capsulă liberă, cu imaginea în jurul ei
    const pad = 8 * u
    const deepness = 50 * u * (portrait ? BAR : 1)
    const q: Rect = portrait
      ? { x: safe.left + pad, y: safe.top + 31 * BAR * u - deepness / 2, w: w - safe.left - safe.right - 2 * pad, h: deepness }
      : { x: 10 * u, y: 0, w: deepness, h: h - Math.max(pad, safe.bottom - 10) }
    return {
      shapes: [
        { d: rrect(q, deepness / 2), stroke: '#000000', sw: 3 * u, o: 0.14 },
        { d: rrect(q, deepness / 2), fill: '@rail', stroke: 'rgba(255,255,255,0.5)', sw: 1 },
      ],
      grads: [
        {
          id: 'rail',
          kind: 'v',
          stops: [
            [0, '#8b979f', 0.66],
            [1, '#3b444b', 0.72],
          ],
        },
      ],
    }
  }
  if (look.theme === 'neon') {
    // decroș luminos spre imagine, în dreptul butonului de înregistrare (în portret ordinea e inversă)
    const [a, b] = portrait ? [0.42, 0.68] : [0.32, 0.58]
    const base = deep - 7 * u
    const c = 7 * u
    const notch = `M${at2(long * a - c, base)} L${at2(long * a, deep - 1.5)} L${at2(long * b, deep - 1.5)} L${at2(long * b + c, base)}`
    const edge = `${at2(0, base - 12 * u)} L${at2(12 * u, base)} L${notch.slice(1)} L${at2(long - 12 * u, base)} L${at2(long, base - 12 * u)}`
    return {
      shapes: [
        { d: `M${at2(0, 0)} L${edge} L${at2(long, 0)} Z`, fill: '@rail' },
        { d: `M${edge}`, stroke: '#4f9fb5', sw: 1.2 },
        ...neonGlow(notch, u),
        ...neonGlow(`M${at2(0, base - 12 * u)} L${at2(12 * u, base)} L${at2(34 * u, base)}`, u),
      ],
      grads: shade([
        [0, '#07141c', 0.96],
        [1, '#0d2532', 0.92],
      ]),
    }
  }
  if (look.theme === 'retro') {
    const c = 11 * u
    const e = 1.5 * u
    const d = `M${at2(0, 0)} L${at2(0, deep - c)} Q${at2(0, deep - e)} ${at2(c, deep - e)} L${at2(long - c, deep - e)} Q${at2(long, deep - e)} ${at2(long, deep - c)} L${at2(long, 0)}`
    return {
      shapes: [
        { d: `${d} Z`, fill: '@rail' },
        { d, stroke: '#4a3818', sw: 4 * u, o: 0.7 },
        { d, stroke: '#c9ae74', sw: 2 * u },
      ],
      grads: shade([
        [0, '#17332a'],
        [1, '#24493a'],
      ]),
    }
  }
  if (look.theme === 'slate' || look.theme === 'carbon') {
    // panou lipit de marginea ecranului, cu colțurile dinspre imagine rotunjite
    const carbon = look.theme === 'carbon'
    const c = 12 * u
    const e = 1
    // în Carbon bara începe sub pastila cu bateria, deci are și capetele rotunjite
    const d = `M${at2(0, 0)} L${at2(long, 0)} L${at2(long, deep - c)} Q${at2(long, deep - e)} ${at2(long - c, deep - e)} L${at2(c, deep - e)} Q${at2(0, deep - e)} ${at2(0, deep - c)} Z`
    return {
      shapes: [{ d, fill: '@rail', stroke: carbon ? '#59666d' : '#8f999f', sw: carbon ? 1.4 : 1 }, ...(carbon ? weave(w, 0, h, 3.2 * u).map((q) => ({ ...q, o: (q.o ?? 1) * 0.7 })) : [])],
      grads: shade(
        carbon
          ? [
              [0, '#0e1214', 0.97],
              [1, '#20272b', 0.97],
            ]
          : [
              [0, '#1b1f23', 0.9],
              [1, '#30363b', 0.84],
            ],
      ),
    }
  }
  // Military: tablă cu muchie și șuruburi
  const side = (a: number) => (portrait ? ([a, deep - 5.5 * u] as const) : ([5.5 * u, a] as const))
  return {
    shapes: [
      { d: `M${at2(0, 0)} L${at2(long, 0)} L${at2(long, deep)} L${at2(0, deep)} Z`, fill: '@rail' },
      { d: `M${at2(0, deep - u)} L${at2(long, deep - u)}`, stroke: '#1c1f16', sw: 3 * u, o: 0.7 },
      { d: `M${at2(0, deep - 2.5 * u)} L${at2(long, deep - 2.5 * u)}`, stroke: '#9a9d86', sw: 1, o: 0.8 },
      ...screws([side(8 * u), side(long * 0.27), side(long * 0.73), side(long - 8 * u)], 2.6 * u),
    ],
    grads: shade([
      [0, '#3c4133'],
      [1, '#545947'],
    ]),
  }
}

/** Military: placa cu dungi din spatele butonului de înregistrare. */
export function hazardArt(w: number, h: number, u: number, portrait: boolean): Drawing {
  const long = portrait ? w : h
  let d = ''
  const step = 7 * u
  const t = 6 * u
  // dungile stau la capete: sus și jos pe bara verticală, la stânga și la dreapta pe cea orizontală
  for (const at0 of [3 * u, long - 3 * u - t])
    for (let x = 9 * u; x < (portrait ? h : w) - 12 * u; x += step)
      d += portrait ? `M${n(at0)},${n(x + 4 * u)} L${n(at0 + t)},${n(x)} ` : `M${n(x)},${n(at0 + t)} L${n(x + 4 * u)},${n(at0)} `
  return {
    shapes: [
      { d: rrect({ x: 1, y: 1, w: w - 2, h: h - 2 }, 7 * u), fill: '#474b3d', stroke: '#1c1f16', sw: 1.6 },
      { d, stroke: '#c9973a', sw: 2.6 * u },
      ...screws([[5 * u, 5 * u], [w - 5 * u, 5 * u], [5 * u, h - 5 * u], [w - 5 * u, h - 5 * u]], 2.2 * u),
    ],
    grads: [],
  }
}
