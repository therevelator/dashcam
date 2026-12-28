import { circle, type Drawing, type Grad, n, type Rect, rrect, screws, type Shape } from './shapes'

/**
 * Bordul, banda de sus și consola pentru Time Machine (tablă zgâriată, șuruburi, afișaje cu leduri),
 * Starship (blocuri colorate pe fond bleumarin, cu coturi rotunjite) și Classic (bord negru de vinil, din
 * anii '80, cu grilă de aerisire). Fără React, ca art.ts.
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
    const [i0] = info
    const slot = i0 ? i0.y - 12 * u : y
    // lamelele grilei de aerisire
    let fins = ''
    for (let x = 10 * u; x < w - 10 * u; x += 3.6 * u) fins += `M${n(x)},${n(slot + 1.5 * u)} V${n(slot + 7.5 * u)} `
    // carcasa cadranelor: colțurile de sus rotunjite, jos ușor îngustată
    const hood = (m: number) => {
      const a = x1 - r - m
      const b = x2 + r + m
      const t0 = cy - r - m
      const l = cy + r + m
      const q = 14 * u
      const k = 9 * u
      return `M${n(a)},${n(t0 + q)} Q${n(a)},${n(t0)} ${n(a + q)},${n(t0)} H${n(b - q)} Q${n(b)},${n(t0)} ${n(b)},${n(t0 + q)} V${n(l - q)} L${n(b - k)},${n(l)} H${n(a + k)} L${n(a)},${n(l - q)} Z`
    }
    const cell = (at0: number, tall: number): Rect => ({ x: mid.x, y: mid.y + mid.h * at0, w: mid.w, h: mid.h * tall })
    const window = (q: Rect): Shape => ({ d: rrect(q, 3 * u), fill: '#0d0e0f', stroke: '#45474a', sw: 1 })
    return {
      shapes: [
        { d: `M0,${n(y + 10 * u)} Q0,${n(y)} ${n(12 * u)},${n(y)} H${n(w - 12 * u)} Q${n(w)},${n(y)} ${n(w)},${n(y + 10 * u)} V${n(h)} H0 Z`, fill: '@vinyl' },
        { d: `M${n(12 * u)},${n(y + 1)} H${n(w - 12 * u)}`, stroke: '#7b7f85', sw: 1.2, o: 0.7 },
        { d: rrect({ x: 7 * u, y: slot, w: w - 14 * u, h: 9 * u }, 2 * u), fill: '#0c0d0e' },
        { d: fins, stroke: '#5b5f64', sw: 1.5 * u },
        { d: hood(7 * u), fill: '@hood', stroke: '#0e0f10', sw: 1.4 * u },
        { d: hood(3 * u), fill: '#141517', stroke: '#5a5d61', sw: 1 },
        window(cell(0, 0.4)),
        window(cell(0.43, 0.2)),
        window(cell(0.66, 0.34)),
        ...info.flatMap((q) => [
          { d: rrect(q, 5 * u), fill: '#121315', stroke: '#08090a', sw: 3 * u },
          { d: rrect(q, 5 * u), stroke: '#c4c3bd', sw: 1.1 },
        ]),
      ],
      grads: [
        { id: 'vinyl', kind: 'v', stops: [[0, '#4a4e54'], [0.3, '#303338'], [1, '#17181b']] },
        { id: 'hood', kind: 'v', stops: [[0, '#41454a'], [0.4, '#26282b'], [1, '#1a1b1d']] },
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

/** Classic: indicatorul mic cu ac, 0–1 (bateria telefonului). */
export function miniGaugeArt(w: number, h: number, v: number | null): Drawing {
  const x = w / 2
  const y = h * 0.92
  const R = Math.min(w * 0.46, h * 0.78)
  const p = (f: number, k: number) => {
    const a = ((215 + 110 * f) * Math.PI) / 180
    return `${n(x + R * k * Math.cos(a))},${n(y + R * k * Math.sin(a))}`
  }
  const tick = (f: number, k: number) => `M${p(f, 1)} L${p(f, k)} `
  return {
    shapes: [
      { d: [0.25, 0.5, 0.75, 1].map((f) => tick(f, f % 0.5 ? 0.86 : 0.78)).join(''), stroke: '#eceae4', sw: 1.4 },
      { d: tick(0, 0.76) + tick(0.12, 0.84), stroke: '#ff4a2b', sw: 2 },
      ...(v == null ? [] : [{ d: `M${n(x)},${n(y)} L${p(Math.max(0, Math.min(1, v)), 0.94)}`, stroke: '#ff4a2b', sw: 2 }]),
      { d: circle(x, y, R * 0.13), fill: '#2b2d30', stroke: '#0b0b0c', sw: 1 },
    ],
    grads: [],
  }
}
