import { circle, type Drawing, type Grad, n, type Rect, rrect, screws, type Shape, softSquare } from './shapes'

/**
 * Bordul, banda de sus și consola pentru Time Machine (tablă zgâriată, șuruburi, afișaje cu leduri),
 * Starship (blocuri colorate pe fond bleumarin, cu coturi rotunjite) și Classic (bord negru de vinil, din
 * anii '80, cu grilă de aerisire și trei cadrane). Fără React, ca art.ts.
 */
export type FilmTheme = 'timemachine' | 'starship' | 'classic'
export const isFilm = (t: string): t is FilmTheme => t === 'timemachine' || t === 'starship' || t === 'classic'

export const METAL = { light: '#c4c7c5', plate: '#969a98', dark: '#6d7170', line: '#2b2e2d', screw: '#8d8468' }
export const STAR = { navy: '#0d1626', panel: '#0a111e', purple: '#b99bd3', orange: '#f29c38', amber: '#f8b850', red: '#f4645f', blue: '#7ba9dc', text: '#10151f' }

const PLATE: Grad['stops'] = [
  [0, '#aaadab'],
  [0.5, '#929694'],
  [1, '#7d8180'],
]
const screwed = (at0: readonly (readonly [number, number])[], u: number) => screws(at0, 2.9 * u, '#a1987a', '#3a3528')

/** zgârieturi subțiri, mereu aceleași */
function scratches({ x, y, w, h }: Rect, u: number): Shape {
  let d = ''
  for (let k = 0; k < Math.min(26, w / (14 * u)); k++) {
    const a = x + ((k * 97) % 100) * 0.01 * w
    const b = y + (((k * 61) % 90) + 5) * 0.01 * h
    const l = (6 + ((k * 31) % 17)) * u
    if (a + l < x + w) d += `M${n(a)},${n(b)} L${n(a + l)},${n(b + (((k * 13) % 5) - 2) * 0.5 * u)} `
  }
  return { d, stroke: k0, sw: 0.7, o: 0.3 }
}
const k0 = '#e6e8e6'

/** o placă de tablă cu muchie luminată sus și umbră jos */
const sheet = (q: Rect, u: number): Shape[] => [
  { d: rrect(q, 3 * u), fill: '@plate', stroke: METAL.line, sw: 1.4 * u },
  { d: `M${n(q.x + 3 * u)},${n(q.y + 1.6 * u)} H${n(q.x + q.w - 3 * u)}`, stroke: '#dfe2e0', sw: u, o: 0.75 },
  scratches(q, u),
]

/** dreptunghi cu fiecare colț rotunjit separat: stânga sus, dreapta sus, dreapta jos, stânga jos */
const block = (x: number, y: number, w: number, h: number, [a, b, c, d]: readonly [number, number, number, number]) =>
  `M${n(x + a)},${n(y)} H${n(x + w - b)} Q${n(x + w)},${n(y)} ${n(x + w)},${n(y + b)} V${n(y + h - c)} Q${n(x + w)},${n(y + h)} ${n(x + w - c)},${n(y + h)} H${n(x + d)} Q${n(x)},${n(y + h)} ${n(x)},${n(y + h - d)} V${n(y + a)} Q${n(x)},${n(y)} ${n(x + a)},${n(y)} Z`

/** Banda din spatele pastilelor; `x0` = de unde începe conținutul (marginea sigură). */
export function bandFilm(theme: FilmTheme, w: number, h: number, u: number, x0: number): Drawing {
  if (theme === 'timemachine')
    return {
      shapes: [
        { d: `M0,0 H${n(w)} V${n(h)} H0 Z`, fill: '@plate' },
        scratches({ x: 0, y: 0, w, h }, u),
        { d: `M0,${n(h)} H${n(w)}`, stroke: METAL.line, sw: 3.4 * u },
        { d: `M0,${n(h - 2.4 * u)} H${n(w)}`, stroke: '#d8dbd9', sw: u, o: 0.6 },
        ...screwed([[x0 + 5 * u, h - 8 * u], [w - 7 * u, h - 8 * u]], u),
      ],
      grads: [{ id: 'plate', kind: 'v', stops: PLATE }],
    }
  // cotul portocaliu din stânga coboară sub pastile și se continuă în liniile colorate
  const y = h - 1 * u
  const t = 8 * u
  const stub = 34 * u
  const a = x0 + 104 * u
  const b = a + 84 * u
  const c = b + 22 * u
  const top = 24 * u
  const q = 18 * u
  const low = y + t + 3 * u
  return {
    shapes: [
      { d: `M0,0 H${n(w)} V${n(low + 13 * u)} Q${n(w)},${n(low)} ${n(w - 13 * u)},${n(low)} H0 Z`, fill: STAR.navy },
      { d: block(x0, 5 * u, stub, 16 * u, [3 * u, 0, 0, 0]), fill: STAR.amber },
      { d: `M${n(x0)},${n(top)} H${n(x0 + stub)} V${n(y - 2 * u)} Q${n(x0 + stub)},${n(y)} ${n(x0 + stub + 2 * u)},${n(y)} H${n(a)} V${n(y + t)} H${n(x0 + q)} Q${n(x0)},${n(y + t)} ${n(x0)},${n(y + t - q)} Z`, fill: STAR.orange },
      ...(c < w - 20 * u
        ? [
            { d: block(a + 3 * u, y, b - a - 3 * u, t, [0, 0, 0, 0]), fill: STAR.purple },
            { d: `${block(b + 3 * u, y, c - b - 3 * u, t * 0.42, [0, 0, 0, 0])}`, fill: STAR.amber },
            { d: `${block(b + 3 * u, y + t * 0.58, c - b - 3 * u, t * 0.42, [0, 0, 0, 0])}`, fill: STAR.purple },
            { d: block(c + 3 * u, y + t * 0.3, w - c - 3 * u, t * 0.7, [0, 0, 0, 0]), fill: STAR.blue },
          ]
        : [{ d: block(a + 3 * u, y, w - a - 3 * u, t, [0, 0, 0, 0]), fill: STAR.purple }]),
    ],
    grads: [],
  }
}

/** ce are nevoie bordul din plan(), cu y măsurat de la marginea lui de sus */
interface Desk {
  w: number
  h: number
  r: number
  cy: number
  y: number
  xs: readonly number[]
  mid: Rect
  info: Rect[]
  portrait: boolean
  /** conturul bordului, bombat în jurul cadranelor */
  base: (R: number) => string
}

export function dashFilm(theme: FilmTheme, p: Desk, u: number): Drawing {
  const { w, h, r, cy, y, xs, info, mid } = p
  const [x1, x2] = xs
  if (theme === 'timemachine') {
    const side: Rect = { x: -4 * u, y, w: w + 8 * u, h: h - y + 6 * u }
    // placa cu cadranele stă peste cealaltă, puțin mai sus
    const c0 = Math.max(p.portrait ? -4 * u : 0, x1 - r - 5 * u)
    const c1 = Math.min(p.portrait ? w + 4 * u : w, x2 + r + 5 * u)
    const top = Math.max(3 * u, Math.min(y, cy - r * 0.9))
    const low = p.portrait && info.length ? info[0].y - 15 * u : h + 6 * u
    const centre: Rect = { x: c0, y: top, w: c1 - c0, h: low - top }
    const bolts = info.flatMap((q) => [q.x + 4 * u, q.x + q.w - 4 * u].map((x) => [x, q.y - 7.5 * u] as const))
    const cols = [
      ['#4a1212', '#210606'],
      ['#0f3820', '#06180d'],
    ]
    return {
      shapes: [
        ...sheet(side, u),
        ...sheet(centre, u),
        ...screwed([...bolts, ...[[mid.x + mid.w + 1 * u, top + 6 * u]].filter(([x]) => xs.every((c) => Math.hypot(x - c, top + 6 * u - cy) > r * 1.1)).map(([a, b]) => [a, b] as const)], u),
        ...info.flatMap((q, k) => [
          { d: rrect({ x: q.x - 1.5 * u, y: q.y - 1.5 * u, w: q.w + 3 * u, h: q.h + 3 * u }, 5 * u), fill: '#1b1c1c', stroke: '#c9ccca', sw: 0.9 },
          { d: rrect(q, 4 * u), fill: `@led${k}` },
        ]),
      ],
      grads: [
        { id: 'plate', kind: 'v', stops: PLATE },
        ...info.map((_, k): Grad => ({ id: `led${k}`, kind: 'r', stops: [[0, cols[k % 2][0]], [1, cols[k % 2][1]]] })),
      ],
    }
  }

  if (theme === 'classic') {
    const slot = y + 4 * u
    // lamelele grilei de aerisire
    let fins = ''
    for (let x = 10 * u; x < w - 10 * u; x += 3.6 * u) fins += `M${n(x)},${n(slot + 1.5 * u)} V${n(slot + 7.5 * u)} `
    const a = x1 - r
    const b = mid.x + mid.w
    // gura carcasei: lată sus, puțin îngustată jos, ca la bordul adevărat
    const mouth = (m: number) => {
      const [t0, l, q, k] = [cy - r - m, cy + r + m, 13 * u, 7 * u]
      return `M${n(a - m + q)},${n(t0)} H${n(b + m - q)} Q${n(b + m)},${n(t0)} ${n(b + m)},${n(t0 + q)} L${n(b + m - k)},${n(l - q)} Q${n(b + m - k)},${n(l)} ${n(b + m - k - q)},${n(l)} H${n(a - m + k + q)} Q${n(a - m + k)},${n(l)} ${n(a - m + k)},${n(l - q)} L${n(a - m)},${n(t0 + q)} Q${n(a - m)},${n(t0)} ${n(a - m + q)},${n(t0)} Z`
    }
    // cozorocul de vinil: umeri rotunjiți, coboară pe lângă ceasuri până în planșă
    const t0 = cy - r - 19 * u
    const brow = `C${n(a - 17 * u)},${n(t0 + 9 * u)} ${n(a - 8 * u)},${n(t0 + 1.5 * u)} ${n(a + 16 * u)},${n(t0 + u)} Q${n((a + b) / 2)},${n(t0 - 1.5 * u)} ${n(b - 16 * u)},${n(t0 + u)} C${n(b + 8 * u)},${n(t0 + 1.5 * u)} ${n(b + 17 * u)},${n(t0 + 9 * u)} ${n(b + 20 * u)},${n(cy + r * 0.1)}`
    const cowl = `M${n(a - 12 * u)},${n(h)} L${n(a - 20 * u)},${n(cy + r * 0.1)} ${brow} L${n(b + 12 * u)},${n(h)} Z`
    const [side] = info
    const parts = side ? dashParts(side, u) : null
    const shapes: Shape[] = [
      { d: `M0,${n(y + 10 * u)} Q0,${n(y)} ${n(12 * u)},${n(y)} H${n(w - 12 * u)} Q${n(w)},${n(y)} ${n(w)},${n(y + 10 * u)} V${n(h)} H0 Z`, fill: '@vinyl' },
      { d: `M${n(12 * u)},${n(y + 1)} H${n(w - 12 * u)}`, stroke: '#8b9097', sw: 1.2, o: 0.7 },
      { d: rrect({ x: 7 * u, y: slot, w: w - 14 * u, h: 9 * u }, 2 * u), fill: '#0c0d0e' },
      { d: fins, stroke: '#6b7076', sw: 1.5 * u },
    ]
    if (parts) {
      const { panel, heater, glove } = parts
      shapes.push({ d: rrect(panel, 3 * u), fill: '#17181a', stroke: '#08090a', sw: 3 * u }, { d: rrect(panel, 3 * u), stroke: '#c9c8c2', sw: 1.2 * u })
      if (heater) {
        // încălzirea: două glisoare și pana albastru spre roșu
        const { x, y: v, w: k, h: t } = heater
        const row = (f: number) => v + t * f
        const knob = (f: number, g: number): Shape[] => [
          { d: rrect({ x: x + k * f - 3.5 * u, y: row(g) - 5 * u, w: 7 * u, h: 10 * u }, 1.5 * u), fill: '#2b2d30', stroke: '#090a0b', sw: 1 },
          { d: `M${n(x + k * f)},${n(row(g) - 3.5 * u)} V${n(row(g) + 3.5 * u)}`, stroke: '#d9d7d0', sw: 1.1 * u },
        ]
        shapes.push(
          { d: rrect(heater, 3 * u), fill: '#0f1011', stroke: '#3a3c3f', sw: 1 },
          { d: `M${n(x + 8 * u)},${n(row(0.24))} H${n(x + k - 8 * u)} M${n(x + 8 * u)},${n(row(0.76))} H${n(x + k - 8 * u)}`, stroke: '#000000', sw: 3 * u },
          { d: `M${n(x + 8 * u)},${n(row(0.42))} L${n(x + k * 0.5)},${n(row(0.48))} V${n(row(0.52))} L${n(x + 8 * u)},${n(row(0.58))} Z`, fill: '#2f7fd6' },
          { d: `M${n(x + k - 8 * u)},${n(row(0.42))} L${n(x + k * 0.5)},${n(row(0.48))} V${n(row(0.52))} L${n(x + k - 8 * u)},${n(row(0.58))} Z`, fill: '#d6392b' },
          ...knob(0.2, 0.24),
          ...knob(0.34, 0.76),
        )
      }
      if (glove) {
        const c = glove.x + glove.w / 2
        const v = glove.y + glove.h * 0.4
        shapes.push(
          { d: rrect(glove, 4 * u), fill: '@glove', stroke: '#08090a', sw: 2 * u },
          { d: `M${n(glove.x + 4 * u)},${n(glove.y + 1.6 * u)} H${n(glove.x + glove.w - 4 * u)}`, stroke: '#7d8288', sw: 1, o: 0.6 },
          { d: rrect({ x: c - 13 * u, y: v - 8 * u, w: 26 * u, h: 16 * u }, 3 * u), fill: '#121315', stroke: '#45484c', sw: 1 },
          { d: circle(c, v, 5 * u), fill: '#a9adb0', stroke: '#2a2c2f', sw: 1 },
          { d: `M${n(c)},${n(v - 2.4 * u)} V${n(v + 2.4 * u)}`, stroke: '#1c1d1f', sw: 1.4 * u },
        )
      }
    }
    shapes.push(
      { d: cowl, fill: '@cowl', stroke: '#0b0c0d', sw: 1.2 * u },
      { d: `M${n(a - 20 * u)},${n(cy + r * 0.1)} ${brow}`, stroke: '#aab0b7', sw: 1.1 * u, o: 0.55 },
      // cusătura și umbra de sub cozoroc
      { d: `M${n(a + 14 * u)},${n(t0 + 6 * u)} H${n(b - 14 * u)}`, stroke: '#1a1b1d', sw: 0.9 * u, dash: `${n(3 * u)} ${n(2.2 * u)}`, o: 0.6 },
      { d: mouth(7 * u), fill: '#090a0b', stroke: '#050506', sw: 2 * u },
      { d: mouth(5 * u), stroke: '#c3c8ca', sw: 1.2 * u, o: 0.45 },
      { d: mouth(3.4 * u), fill: '@cluster' },
    )
    return {
      shapes,
      grads: [
        { id: 'vinyl', kind: 'v', stops: [[0, '#4a4e54'], [0.3, '#303338'], [1, '#17181b']] },
        { id: 'cowl', kind: 'v', stops: [[0, '#747a82'], [0.1, '#50555b'], [0.3, '#2f3236'], [1, '#1b1c1f']] },
        { id: 'glove', kind: 'v', stops: [[0, '#3a3e43'], [1, '#222427']] },
        { id: 'cluster', kind: 'v', stops: [[0, '#141517'], [0.3, '#1e2022'], [1, '#292b2e']] },
      ],
    }
  }

  const { navy, panel, purple, orange, amber, red, blue } = STAR
  const R = r + 5 * u
  const none = [0, 0, 0, 0] as const
  const strip = 3.5 * u
  const shapes: Shape[] = [
    { d: p.base(R), fill: navy },
    // imaginea are colțurile de jos rotunjite
    { d: `M0,${n(y)} V${n(y - 12 * u)} Q0,${n(y)} ${n(12 * u)},${n(y)} Z M${n(w)},${n(y)} V${n(y - 12 * u)} Q${n(w)},${n(y)} ${n(w - 12 * u)},${n(y)} Z`, fill: navy },
    { d: block(0, y, w, strip, none), fill: blue },
    { d: block(Math.max(26 * u, x1 - r - 60 * u), y, 14 * u, strip, none), fill: orange },
    { d: block(Math.min(w - 40 * u, x2 + r + 40 * u), y, 14 * u, strip, none), fill: orange },
  ]
  // blocurile dintre cadrane și busolă; cadranele le mușcă rotund
  const t = cy - r * 0.92
  const H = r * 1.84
  const a = mid.x - 3 * u
  const b = mid.x + mid.w + 3 * u
  const pile = (x: number, wide: number, parts: readonly (readonly [number, string])[]) => {
    let at0 = t
    for (const [f, fill] of parts) {
      shapes.push({ d: block(x, at0, wide, H * f - 2.5 * u, none), fill })
      at0 += H * f
    }
  }
  pile(x1 + r * 0.3, a - x1 - r * 0.3, [[0.3, red], [0.2, blue], [0.22, amber], [0.28, orange]])
  pile(b, x2 - r * 0.3 - b, [[0.24, blue], [0.48, orange], [0.28, blue]])
  shapes.push({ d: xs.map((x) => circle(x, cy, R)).join(' '), fill: navy })
  info.forEach((q, k) => {
    const right = k > 0
    const s = 11 * u
    const top = q.y - 11 * u
    const full = q.y + q.h - top
    const x = right ? q.x + q.w + 2.5 * u : q.x - 2.5 * u - s
    const c = 8 * u
    // coloana dinspre margine și fâșia de deasupra
    shapes.push(
      { d: block(x, top, s, full * 0.3 - 2.5 * u, right ? [0, c, 0, 0] : [c, 0, 0, 0]), fill: purple },
      { d: block(x, top + full * 0.3, s, full * 0.36 - 2.5 * u, none), fill: right ? blue : orange },
      { d: block(x, top + full * 0.66, s, full * 0.34, right ? [0, 0, c, 0] : [0, 0, 0, c]), fill: red },
      { d: block(right ? q.x + 24 * u : q.x, top, q.w - 24 * u, 9 * u, none), fill: right ? orange : purple },
      { d: block(right ? q.x : q.x + q.w - 21.5 * u, top, 21.5 * u, 9 * u, none), fill: right ? blue : red },
      { d: rrect(q, 5 * u), fill: panel },
    )
  })
  // liniile de lângă busolă
  const row = mid.h / 3
  shapes.push({ d: [mid.y + row - 1 * u, mid.y + 2 * row + 1 * u].map((v) => `M${n(mid.x + 5 * u)},${n(v)} H${n(mid.x + mid.w - 5 * u)}`).join(' '), stroke: blue, sw: 1.6 * u })
  return { shapes, grads: [] }
}

/** Fundalul consolei cu butoane; `at2(a, b)`: a de-a lungul ei, b de la marginea ecranului spre imagine. */
export function railFilm(theme: FilmTheme, long: number, deep: number, at2: (a: number, b: number) => string, u: number, shade: (stops: Grad['stops']) => Grad[]): Drawing {
  const all = `M${at2(0, 0)} L${at2(long, 0)} L${at2(long, deep)} L${at2(0, deep)} Z`
  if (theme === 'starship') return { shapes: [{ d: all, fill: STAR.navy }], grads: [] }
  if (theme === 'classic')
    return {
      shapes: [
        { d: all, fill: '@rail' },
        { d: `M${at2(0, deep - 1)} L${at2(long, deep - 1)}`, stroke: '#0c0d0e', sw: 2.4 * u },
        { d: `M${at2(0, deep - 3.5 * u)} L${at2(long, deep - 3.5 * u)}`, stroke: '#c4c3bd', sw: 1.1, o: 0.85 },
      ],
      grads: shade([
        [0, '#17181b'],
        [1, '#34373c'],
      ]),
    }
  const xy = (a: number, b: number) => at2(a, b).split(',').map(Number) as [number, number]
  return {
    shapes: [
      { d: all, fill: '@rail' },
      { d: `M${at2(0, deep - u)} L${at2(long, deep - u)}`, stroke: METAL.line, sw: 2.6 * u },
      { d: `M${at2(0, deep - 3 * u)} L${at2(long, deep - 3 * u)}`, stroke: '#d8dbd9', sw: u, o: 0.6 },
      ...screwed([xy(9 * u, deep - 9 * u), xy(long - 9 * u, deep - 9 * u)], u),
    ],
    grads: shade([
      [0, '#7d8180'],
      [1, '#a2a5a3'],
    ]),
  }
}

/** Time Machine: placa cu două glisoare (Acces rapid). */
export function fadersArt(w: number, h: number, u: number): Drawing {
  const xs = [w * 0.32, w * 0.68]
  const a = 7 * u
  const b = h - 7 * u
  let ticks = ''
  for (let k = 0; k < 7; k++) ticks += `M${n(w * 0.5 - 2.4 * u)},${n(a + 3 * u + ((b - a - 6 * u) * k) / 6)} h${n(4.8 * u)} `
  const knob = (x: number, y: number): Shape[] => [
    { d: rrect({ x: x - 7 * u, y: y - 4 * u, w: 14 * u, h: 8 * u }, 2 * u), fill: '#2b2e2e', stroke: '#111', sw: 1 },
    { d: `M${n(x - 6 * u)},${n(y)} H${n(x + 6 * u)}`, stroke: '#cfd2d0', sw: 1.2 * u },
  ]
  return {
    shapes: [
      { d: rrect({ x: 1, y: 1, w: w - 2, h: h - 2 }, 4 * u), fill: '@pl', stroke: METAL.line, sw: 1.2 * u },
      { d: ticks, stroke: METAL.line, sw: 1 },
      { d: xs.map((x) => `M${n(x)},${n(a)} V${n(b)}`).join(' '), stroke: '#151616', sw: 3.4 * u },
      ...knob(xs[0], a + (b - a) * 0.34),
      ...knob(xs[1], a + (b - a) * 0.5),
    ],
    grads: [{ id: 'pl', kind: 'v', stops: [[0, '#b7bab8'], [1, '#8b8f8d']] }],
  }
}

/** Time Machine: comutatorul camerei, sus = pornită. */
export function toggleArt(s: number, on: boolean): Drawing {
  const c = s / 2
  const y = on ? s * 0.1 : s * 0.9
  return {
    shapes: [
      { d: circle(c, c, s * 0.34), fill: '#8f8a7c', stroke: METAL.line, sw: s * 0.04 },
      { d: circle(c, c, s * 0.2), fill: '#3b3c3a' },
      { d: `M${n(c - s * 0.07)},${n(c)} L${n(c - s * 0.12)},${n(y)} Q${n(c)},${n(y + (on ? -1 : 1) * s * 0.08)} ${n(c + s * 0.12)},${n(y)} L${n(c + s * 0.07)},${n(c)} Z`, fill: '#e3e5e3', stroke: '#3a3d3c', sw: s * 0.035 },
    ],
    grads: [],
  }
}

/** Time Machine: becul roșu de lângă stare. */
export function lampArt(s: number, on: boolean): Drawing {
  const c = s / 2
  return {
    shapes: [
      { d: circle(c, c, s * 0.47), fill: '#5a5d5c', stroke: METAL.line, sw: s * 0.05 },
      { d: circle(c, c, s * 0.36), fill: '@bulb' },
      { d: circle(c - s * 0.1, c - s * 0.13, s * 0.08), fill: '#ffffff', o: on ? 0.85 : 0.4 },
    ],
    grads: [{ id: 'bulb', kind: 'r', stops: on ? [[0, '#ffb3a6'], [0.4, '#ff4a3c'], [1, '#c4160f']] : [[0, '#a8463e'], [1, '#4d1210']] }],
  }
}

/** Time Machine: placa roșie cu dungi negre din spatele butonului de înregistrare. */
export function warnArt(s: number, u: number): Drawing {
  let d = ''
  const m = 2 * u
  for (let k = -1; k < 6; k++) {
    const x = m + k * 14 * u
    // dungile oblice, tăiate la marginea plăcii
    for (const y of [m, s - m - 9 * u]) {
      const a = Math.max(m, Math.min(s - m, x + 9 * u))
      const b = Math.max(m, Math.min(s - m, x + 16 * u))
      const e = Math.max(m, Math.min(s - m, x + 7 * u))
      const f = Math.max(m, Math.min(s - m, x))
      d += `M${n(a)},${n(y)} L${n(b)},${n(y)} L${n(e)},${n(y + 9 * u)} L${n(f)},${n(y + 9 * u)} Z `
    }
  }
  const e = 5 * u
  return {
    shapes: [
      { d: rrect({ x: 1, y: 1, w: s - 2, h: s - 2 }, 5 * u), fill: '#b3261f', stroke: METAL.line, sw: 1.6 * u },
      { d, fill: '#1c1413' },
      ...screwed([[e, e], [s - e, e], [e, s - e], [s - e, s - e]], u * 0.85),
    ],
    grads: [],
  }
}

/**
 * Classic: ce intră în planșa din dreapta ceasurilor, după cât loc e: panoul cromat cu trei clapete (butoane
 * adevărate), glisoarele încălzirii și torpedoul (desen). null = nu încape nici panoul.
 */
export function dashParts(q: Rect, u: number): { panel: Rect; keys: Rect; heater?: Rect; glove?: Rect } | null {
  const pad = 5 * u
  const keys: Rect = { x: q.x + pad, y: q.y + pad, w: 102 * u, h: q.h - 2 * pad }
  const least = keys.w + 2 * pad
  if (q.w < least) return null
  const heater = q.w >= least + 78 * u ? { x: q.x + least, y: keys.y, w: Math.min(120 * u, q.w - least - pad), h: keys.h } : undefined
  const panel: Rect = { ...q, w: least + (heater ? heater.w + pad : 0) }
  const rest = q.w - panel.w - 8 * u
  const glove = rest >= 60 * u ? { x: panel.x + panel.w + 8 * u, y: q.y - 1 * u, w: rest, h: q.h * 1.3 } : undefined
  return { panel, keys, heater, glove }
}

/** Un indicator mic: valoarea 0–1 și zonele roșii de la capete (părți din scală). */
export interface Gauge {
  v: number | null
  low?: number
  high?: number
}

/**
 * Classic: al treilea cadran, cu patru indicatoare mici: sus, dreapta, jos, stânga. Fiecare are acul lui, cu
 * articulația spre mijloc și scala spre margine; în centru rămâne loc de săgeți și de busolă.
 */
export function quadArt(r: number, gauges: readonly Gauge[]): Drawing {
  const shapes: Shape[] = [{ d: softSquare(r, r, r), fill: '@face', stroke: '#0d0e0f', sw: r * 0.03 }]
  gauges.forEach((g, k) => {
    const out = -90 + k * 90
    const t = (out * Math.PI) / 180
    // locașul: un sector de inel, puțin mai închis
    const ring = (R: number, a: number) => `${n(r + R * Math.cos(t + a))},${n(r + R * Math.sin(t + a))}`
    const w = 0.62
    const [a, b] = [r * 0.9, r * 0.47]
    shapes.push({ d: `M${ring(a, -w)} A${n(a)},${n(a)} 0 0 1 ${ring(a, w)} L${ring(b, w)} A${n(b)},${n(b)} 0 0 0 ${ring(b, -w)} Z`, fill: '#17181a', stroke: '#17181a', sw: r * 0.05 })
    // pe laterale scala urcă de jos în sus, sus și jos merge de la stânga la dreapta
    const flip = k === 1 || k === 2 ? -1 : 1
    const px = r + r * 0.14 * Math.cos(t)
    const py = r + r * 0.14 * Math.sin(t)
    const at0 = (v: number, R: number) => {
      const q = t + flip * (v - 0.5) * 1.36
      return `${n(px + r * R * Math.cos(q))},${n(py + r * R * Math.sin(q))}`
    }
    const band = (from: number, to: number) => `M${at0(from, 0.7)} A${n(r * 0.7)},${n(r * 0.7)} 0 0 ${flip > 0 ? 1 : 0} ${at0(to, 0.7)} `
    shapes.push({ d: band(0, 1), stroke: '#eceae4', sw: r * 0.02 })
    if (g.low) shapes.push({ d: band(0, g.low), stroke: '#ff5a2b', sw: r * 0.07 })
    if (g.high) shapes.push({ d: band(g.high, 1), stroke: '#ff5a2b', sw: r * 0.07 })
    shapes.push({ d: [0, 0.25, 0.5, 0.75, 1].map((v) => `M${at0(v, 0.7)} L${at0(v, v % 0.5 ? 0.64 : 0.6)}`).join(' '), stroke: '#eceae4', sw: r * 0.026 })
    if (g.v != null) shapes.push({ d: `M${at0(Math.max(0, Math.min(1, g.v)), 0.36)} L${at0(Math.max(0, Math.min(1, g.v)), 0.72)}`, stroke: '#ff4a2b', sw: r * 0.045 })
  })
  return { shapes, grads: [{ id: 'face', kind: 'r', stops: [[0, '#45474a'], [0.7, '#3a3c3f'], [1, '#2f3134']] }] }
}

/** Pictogramele de bord care lipsesc din Ionicons, pe o grilă de 24: ulei, combustibil, temperatura apei, baterie. */
export const CAR_ICONS = {
  oil: 'M2,9 h3 l2,2 h7 l6,-3 l1.5,1.5 l-6,7 h-9 v-5 M9,11 v-3 h4 M7.5,8 h7 M21.5,14 v2',
  fuel: 'M4,21 V4 h9 v17 M2.5,21 h12 M6,7 h5 v4 h-5 Z M13,12 h3 v5.5 q0,2 2,2 q2,0 2,-2 V9 l-3,-3',
  coolant: 'M12,3 v11 M12,4 h4 M12,8 h4 M12,14.5 a2,2 0 1 0 0.01,0 M2,17 q2.5,-2 4,0 M18,17 q2.5,-2 4,0 M3,21 q3,-2 6,0 t6,0 t6,0',
  battery: 'M3,8 h18 v11 h-18 Z M6,8 v-3 h3 v3 M15,8 v-3 h3 v3 M6,13 h4 M14,13 h4 M16,11 v4',
} as const
