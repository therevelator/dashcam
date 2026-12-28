import { angle, dialBox, type Scale } from '../dials/art'
import { at, circle, type Drawing, type Grad, type Label, n, rad, type Rect, rrect, screws, type Shape } from '../dials/shapes'
import type { Gauge } from '../dials/film'
import type { Cockpit } from './plan'

/** Desenul panoului de bord din tema Avionics: tablă verde-oliv, șuruburi, butoane, cadrane. Fără React, ca dials/art.ts. */
export const PAINT = { cream: '#e9e2c8', amber: '#ffb03a', orange: '#ff7a2a', line: '#23261e', light: '#9ea38c', red: '#d8372c' }

const PLATE: Grad['stops'] = [
  [0, '#6f7462'],
  [0.45, '#5e6353'],
  [1, '#4a4e41'],
]
const DARK: Grad['stops'] = [
  [0, '#4a4d47'],
  [0.5, '#34372f'],
  [1, '#24261f'],
]
const bolts = (p: readonly (readonly [number, number])[], u: number, r = 2.7) => [
  { d: p.map(([x, y]) => circle(x, y + 0.7 * u, (r + 0.9) * u)).join(' '), fill: '#000000', o: 0.35 },
  ...screws(p, r * u, '#8d8f80', '#24261f'),
]

/** pete de rugină, zgârieturi și vopsea sărită, mereu aceleași */
function wear({ x, y, w, h }: Rect, u: number, seed: number): Shape[] {
  let rust = ''
  let chip = ''
  let line = ''
  const r = (k: number) => ((Math.sin((k + 1) * 127.1 + seed * 311.7) * 43758.5453) % 1 + 1) % 1
  const many = Math.min(26, Math.round((w * h) / (1500 * u * u)) + 2)
  for (let k = 0; k < many; k++) {
    const [px, py] = [x + r(k) * w, y + r(k + 50) * h]
    const s = (1.2 + 4 * r(k + 90) ** 2) * u
    let d = ''
    for (let a = 0; a < 7; a++) {
      const q = s * (0.4 + 0.75 * r(k * 7 + a))
      const X = Math.max(x, Math.min(x + w, px + q * 1.8 * Math.cos((a * 2 * Math.PI) / 7)))
      const Y = Math.max(y, Math.min(y + h, py + q * Math.sin((a * 2 * Math.PI) / 7)))
      d += `${a ? 'L' : 'M'}${n(X)},${n(Y)} `
    }
    if (k % 3) rust += `${d}Z `
    else chip += `${d}Z `
    const l = Math.min(x + w - px, (5 + 14 * r(k + 20)) * u)
    line += `M${n(px)},${n(py)} l${n(l)},${n(Math.min(y + h - py, (r(k + 30) - 0.3) * 4 * u))} `
  }
  return [
    { d: rust, fill: '#5b3d24', o: 0.3 },
    { d: chip, fill: '#a5aa95', o: 0.14 },
    { d: line, stroke: '#b7bba6', sw: 0.6, o: 0.28 },
  ]
}

/** o placă de tablă: umbră, muchie luminată sus, uzură */
const plate = (q: Rect, u: number, seed: number, r = 3): Shape[] => [
  { d: rrect(q, r * u), fill: '@plate', stroke: PAINT.line, sw: 1.6 * u },
  { d: `M${n(q.x + r * u)},${n(q.y + 1.5 * u)} H${n(q.x + q.w - r * u)}`, stroke: '#b4b8a2', sw: 0.9 * u, o: 0.6 },
  ...wear({ x: q.x + 2 * u, y: q.y + 2 * u, w: q.w - 4 * u, h: q.h - 4 * u }, u, seed),
]

/** sticla afișajului; sub ea, pe ramă, stă starea */
export const screenBox = (m: Rect, u: number): Rect => ({ x: m.x + 6 * u, y: m.y + 3.5 * u, w: m.w - 12 * u, h: m.h - 14 * u })

/** Tot metalul din jurul geamului, într-un singur desen pe tot ecranul. */
export function panelArt(c: Cockpit, W: number, H: number, u: number): Drawing {
  const { glass: g, cluster: k, r, cy } = c
  const shapes: Shape[] = []
  // rama neagră a geamului, cu colțuri rotunjite ca la un ecran cu tub
  const q = 20 * u
  const hole = `M${n(g.x + q)},${n(g.y + 3 * u)} H${n(g.x + g.w - q)} Q${n(g.x + g.w)},${n(g.y + 3 * u)} ${n(g.x + g.w)},${n(g.y + q)} V${n(g.y + g.h - q)} Q${n(g.x + g.w)},${n(g.y + g.h)} ${n(g.x + g.w - q)},${n(g.y + g.h)} H${n(g.x + q)} Q${n(g.x)},${n(g.y + g.h)} ${n(g.x)},${n(g.y + g.h - q)} V${n(g.y + q)} Q${n(g.x)},${n(g.y + 3 * u)} ${n(g.x + q)},${n(g.y + 3 * u)} Z`
  const right = W - c.rail
  const base = c.portrait ? k.y + 36 * u : c.keys.y - 9 * u
  shapes.push(
    { d: `M0,${n(c.top)} H${n(right)} V${n(base + 4 * u)} H0 Z ${hole}`, fill: '#0a0b09', rule: true },
    { d: hole, stroke: '#3a3d34', sw: 1.2 * u, o: 0.9 },
  )
  // tabla de jos
  shapes.push(...plate({ x: -4 * u, y: base, w: right + 8 * u, h: H - base + 6 * u }, u, 3))
  // tabla de sus, cu marginea groasă spre geam
  shapes.push(
    ...plate({ x: -4 * u, y: -4 * u, w: right + 8 * u, h: c.top + 4 * u }, u, 1),
    { d: `M0,${n(c.top - 2.6 * u)} H${n(right)}`, stroke: '#24271f', sw: 1.2 * u },
  )
  if (c.portrait) {
    // rosturile dintre plăci și balamaua capacului de la REC
    const rec = c.cells.rec
    const first = Object.values(c.cells)[0]
    const seam = first ? first.y - 1.5 * u : 0
    if (rec) {
      const [a, b] = [rec.x - 4 * u, rec.x + rec.w + 4 * u]
      shapes.push(
        { d: `M0,${n(seam)} H${n(a - 6 * u)} M${n(b + 6 * u)},${n(seam)} H${n(W)}`, stroke: PAINT.line, sw: 1.5 * u, o: 0.8 },
        { d: `M0,${n(seam + 1.4 * u)} H${n(a - 6 * u)} M${n(b + 6 * u)},${n(seam + 1.4 * u)} H${n(W)}`, stroke: '#a9ad97', sw: 0.8, o: 0.5 },
        // suportul de sub placă, prins de geam
        { d: `M${n(a)},${n(c.top)} H${n(b)} L${n(b - 9 * u)},${n(c.top + 9 * u)} H${n(a + 9 * u)} Z`, fill: '@dark', stroke: '#141510', sw: u },
      )
    }
    const y = seam + 8 * u
    shapes.push(...bolts([[8 * u, y], [W - 8 * u, y], [8 * u, c.top - 9 * u], [W - 8 * u, c.top - 9 * u]], u))
  } else {
    // placa butoanelor: câte o bucată pentru fiecare
    const x = right
    shapes.push({ d: `M${n(x)},0 H${n(W)} V${n(H)} H${n(x)} Z`, fill: PAINT.line })
    Object.values(c.cells).forEach((s, m, all) => {
      const y0 = m ? s.y : -4 * u
      const y1 = m === all.length - 1 ? H + 4 * u : s.y + s.h
      shapes.push(...plate({ x: x + 1.5 * u, y: y0 + 0.8 * u, w: W - x + 4 * u, h: y1 - y0 - 1.6 * u }, u, 10 + m, 2))
      const [l, e] = [x + 7.5 * u, c.cells.set ? c.cells.set.x + c.cells.set.w - 5.5 * u : W - 8 * u]
      const inset = 7 * u
      shapes.push(...bolts([[l, Math.max(6 * u, s.y + inset)], [e, Math.max(6 * u, s.y + inset)], [l, s.y + s.h - inset], [e, s.y + s.h - inset]], u, 2.2))
    })
    shapes.push(...bolts([[g.x + 2 * u, 8 * u], [g.x + 2 * u, c.top - 9 * u]], u))
  }

  // carcasa cadranelor: cozoroc gros, adâncitură, placă
  const top = k.y
  const foot = k.y + k.h
  const s = 9 * u
  const hood = `M${n(k.x - 5 * u)},${n(foot + 2 * u)} L${n(k.x - 1 * u)},${n(top + 24 * u)} Q${n(k.x + 1 * u)},${n(top)} ${n(k.x + 25 * u)},${n(top)} H${n(k.x + k.w - 25 * u)} Q${n(k.x + k.w - 1 * u)},${n(top)} ${n(k.x + k.w + 1 * u)},${n(top + 24 * u)} L${n(k.x + k.w + 5 * u)},${n(foot + 2 * u)} Z`
  const face: Rect = { x: k.x + s * 0.7, y: top + s, w: k.w - s * 1.4, h: k.h - s - 1 * u }
  shapes.push(
    { d: hood, fill: '@hood', stroke: '#171912', sw: 1.6 * u },
    { d: `M${n(k.x + 2 * u)},${n(top + 20 * u)} Q${n(k.x + 4 * u)},${n(top + 1.8 * u)} ${n(k.x + 25 * u)},${n(top + 1.8 * u)} H${n(k.x + k.w - 25 * u)} Q${n(k.x + k.w - 4 * u)},${n(top + 1.8 * u)} ${n(k.x + k.w - 2 * u)},${n(top + 20 * u)}`, stroke: '#c3c7b1', sw: 1.3 * u, o: 0.7 },
    { d: rrect({ x: face.x - 1.5 * u, y: face.y - 2.5 * u, w: face.w + 3 * u, h: face.h + 3 * u }, 13 * u), fill: '#1a1c16' },
    { d: rrect(face, 12 * u), fill: '@face', stroke: '#23251d', sw: u },
    ...wear({ x: face.x + 5 * u, y: face.y + 5 * u, w: face.w - 10 * u, h: face.h - 10 * u }, u, 6),
  )
  const [d1, d2, d3] = c.dials
  const holes: [number, number][] = []
  for (const x of [d1, d2, d3]) for (const a of [45, 135, 225, 315]) holes.push([x + r * 1.17 * Math.cos(rad(a)), cy + r * 1.17 * Math.sin(rad(a))])
  shapes.push(...bolts(holes, u, 1.9))
  // butoanele de metal dintre cadrane
  for (const x of [(d1 + d2) / 2, (d2 + d3) / 2]) shapes.push({ d: circle(x, cy + r * 0.78, r * 0.11), fill: '#a2a496', stroke: '#1c1e17', sw: u }, { d: circle(x, cy + r * 0.78, r * 0.06), fill: '#1a1c16' })

  // rama afișajului
  const m = c.screen
  shapes.push(
    { d: rrect({ x: m.x, y: m.y, w: m.w, h: m.h }, 4 * u), fill: '@dark', stroke: '#1a1c15', sw: 1.4 * u },
    ...bolts([[m.x + 4 * u, m.y + 4 * u], [m.x + m.w - 4 * u, m.y + 4 * u], [m.x + 4 * u, m.y + m.h - 4 * u], [m.x + m.w - 4 * u, m.y + m.h - 4 * u]], u, 1.5),
    { d: rrect(screenBox(m, u), 4 * u), fill: '#15130b', stroke: '#0b0b07', sw: 1.4 * u },
  )
  return {
    shapes,
    grads: [
      { id: 'plate', kind: 'v', stops: PLATE },
      { id: 'dark', kind: 'v', stops: DARK },
      { id: 'hood', kind: 'v', stops: [[0, '#858a75'], [0.14, '#5b6050'], [0.5, '#3c4035'], [1, '#2b2e26']] },
      { id: 'face', kind: 'v', stops: [[0, '#4f5446'], [1, '#626756']] },
    ],
  }
}

/** Butonul pătrat, ca o tastă de metal. `lit` = verde (Parcarea pornită). */
export function keyArt(s: number, u: number, pale = false, lit = false): Drawing {
  const e = 5 * u
  return {
    shapes: [
      { d: rrect({ x: 0.5, y: 0.5, w: s - 1, h: s - 1 }, 6 * u), fill: '@rim', stroke: '#14150f', sw: 1.4 * u },
      { d: rrect({ x: 4 * u, y: 3.4 * u, w: s - 8 * u, h: s - 8 * u }, 4 * u), fill: '@cap', stroke: '#191a15', sw: u },
      { d: `M${n(7 * u)},${n(4.8 * u)} H${n(s - 7 * u)}`, stroke: '#ffffff', sw: 0.9 * u, o: 0.35 },
      ...(pale ? bolts([[e + 2 * u, e + 2 * u], [s - e - 2 * u, e + 2 * u], [e + 2 * u, s - e - 2 * u], [s - e - 2 * u, s - e - 2 * u]], u, 1.4) : []),
    ],
    grads: [
      { id: 'rim', kind: 'v', stops: [[0, '#8f9284'], [0.3, '#4a4c44'], [1, '#2a2b25']] },
      { id: 'cap', kind: 'v', stops: lit ? [[0, '#2fa763'], [1, '#176238']] : pale ? [[0, '#85897a'], [1, '#5f6356']] : [[0, '#4b4d49'], [0.5, '#363835'], [1, '#292b28']] },
    ],
  }
}

/** Placa galben-negru, cu inelul zimțat și capul roșu al butonului de înregistrare; `hinge` = capacul ridicat, din portret. */
export function recArt(s: number, u: number, on: boolean, hinge: boolean): Drawing {
  const m = 1.5 * u
  const [a, b] = [m, s - m]
  let d = ''
  const step = s / 5.5
  // dungi oblice, tăiate la marginea plăcii: x + y între două valori
  const cut = (k: number) => {
    const lo = Math.max(a, k - b)
    const hi = Math.min(b, k - a)
    return [[lo, k - lo], [hi, k - hi]] as const
  }
  for (let k = 2 * a + step * 0.4; k < 2 * b; k += step * 1.42) {
    const p = cut(k)
    const q = cut(Math.min(2 * b, k + step * 0.7))
    const corner = (x: number, y: number) => `L${n(x)},${n(y)} `
    // colțul plăcii, când dunga trece peste diagonală
    const mid = k < a + b && k + step * 0.7 > a + b
    d += `M${n(p[0][0])},${n(p[0][1])} ${mid ? corner(a, b) : ''}${corner(q[0][0], q[0][1])}${corner(q[1][0], q[1][1])}${mid ? corner(b, a) : ''}${corner(p[1][0], p[1][1])}Z `
  }
  const c = s / 2
  const R = s * 0.39
  let teeth = ''
  for (let k = 0; k < 360; k += 9) teeth += `M${at(c, R * 0.93, k)} L${at(c, R * 1.03, k)} `
  const e = 6 * u
  return {
    shapes: [
      { d: rrect({ x: m, y: m, w: s - 2 * m, h: s - 2 * m }, 3 * u), fill: '#e0a92a' },
      { d, fill: '#1d1c16' },
      { d: rrect({ x: m, y: m, w: s - 2 * m, h: s - 2 * m }, 5 * u), stroke: '#2b2a20', sw: 1.8 * u },
      ...bolts([[e, e], [s - e, e], [e, s - e], [s - e, s - e]], u, 2.4),
      { d: circle(c, c + u, R * 1.1), fill: '#000000', o: 0.45 },
      { d: circle(c, c, R * 1.04), fill: '@ring', stroke: '#1b1c17', sw: u },
      { d: teeth, stroke: '#24251f', sw: 1.1 * u },
      { d: circle(c, c, R * 0.88), fill: '#4d0f0b' },
      { d: circle(c, c, R * 0.83), fill: '@dome' },
      ...(hinge
        ? [
            { d: rrect({ x: s * 0.06, y: 0, w: s * 0.88, h: 5.5 * u }, 2.4 * u), fill: '@ring', stroke: '#1b1c17', sw: u },
            { d: `M${n(s * 0.2)},0 V${n(5.5 * u)} M${n(s * 0.8)},0 V${n(5.5 * u)}`, stroke: '#1b1c17', sw: u },
          ]
        : []),
    ],
    grads: [
      { id: 'ring', kind: 'v', stops: [[0, '#c5c7ba'], [0.5, '#7d8075'], [1, '#4b4d44']] },
      { id: 'dome', kind: 'r', stops: on ? [[0, '#ff7a68'], [0.5, '#f5392b'], [1, '#b81a10']] : [[0, '#ee5a4a'], [0.55, '#cf2d22'], [1, '#941a12']] },
    ],
  }
}

/** Un comutator cu manetă și led: sus = pornit. */
export function toggleArt(w: number, h: number, u: number, on: boolean): Drawing {
  const c = w / 2
  const y = h * 0.4
  const tip = on ? y - 11 * u : y + 11 * u
  return {
    shapes: [
      { d: rrect({ x: 0.5, y: 0.5, w: w - 1, h: h - 1 }, 4 * u), fill: '@cap', stroke: '#191a14', sw: 1.4 * u },
      ...bolts([[4.5 * u, 4.5 * u], [w - 4.5 * u, 4.5 * u], [4.5 * u, h - 4.5 * u], [w - 4.5 * u, h - 4.5 * u]], u, 1.4),
      { d: rrect({ x: c - 6 * u, y: 3 * u, w: 12 * u, h: 4 * u }, u), fill: on ? '#ffa62b' : '#14150f', stroke: '#0f100b', sw: 0.8 * u },
      ...(on ? [{ d: rrect({ x: c - 8 * u, y: 1.4 * u, w: 16 * u, h: 7 * u }, 3 * u), fill: '#ffb03a', o: 0.28 }] : []),
      { d: circle(c, y, 7 * u), fill: '@nut', stroke: '#191a14', sw: u },
      { d: circle(c, y, 4 * u), fill: '#1b1c17' },
      { d: `M${n(c - 2 * u)},${n(y)} L${n(c - 3.4 * u)},${n(tip)} Q${n(c)},${n(tip + (on ? -4 : 4) * u)} ${n(c + 3.4 * u)},${n(tip)} L${n(c + 2 * u)},${n(y)} Z`, fill: '@nut', stroke: '#1d1e19', sw: 0.9 * u },
    ],
    grads: [
      { id: 'cap', kind: 'v', stops: [[0, '#777b6d'], [1, '#53574a']] },
      { id: 'nut', kind: 'v', stops: [[0, '#d9dace'], [0.5, '#8f9185'], [1, '#5d5f56']] },
    ],
  }
}

/** Un avion mic, văzut din lateral, ca pe cadranul din poză. */
const JET = 'M-1,0.08 L-0.62,0.02 L-0.2,-0.1 L0,-0.2 Q0.14,-0.24 0.26,-0.1 L0.56,-0.06 L0.78,-0.42 L0.94,-0.42 L0.9,0 L1,0.1 L0.72,0.14 L0.2,0.16 L0.44,0.3 L0.28,0.32 L-0.12,0.17 L-0.6,0.13 Z'

/** Fața unui cadran: inel de metal, gradații, cifre și zona roșie de la `red` în sus. */
export function faceArt(r: number, s: Scale, red?: number, jet = false): Drawing & { labels: Label[] } {
  const c = dialBox(r) / 2
  const parts = Math.max(1, s.zones ? 4 : 5)
  const total = Math.round((s.max / s.step) * parts)
  let big = ''
  let small = ''
  const labels: Label[] = []
  for (let k = 0; k <= total; k++) {
    const v = (k * s.step) / parts
    const a = angle(s, v)
    const main = k % parts === 0
    const d = `M${at(c, r * 0.9, a)} L${at(c, r * (main ? 0.78 : 0.835), a)} `
    if (main) big += d
    else small += d
    if (main && (k / parts) % (s.every ?? 1) === 0) {
      const p = at(c, r * 0.645, a)
      labels.push({ x: p[0], y: p[1], size: r * (s.text ? 0.145 : 0.165), text: s.text ? s.text(v) : String(v) })
    }
  }
  const arc = (from: number, to: number, f: number) => `M${at(c, r * f, from)} A${n(r * f)},${n(r * f)} 0 ${to - from > 180 ? 1 : 0} 1 ${at(c, r * f, to)}`
  const j = r * 0.27
  const plane = JET.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${n(c + Number(x) * j)},${n(c + r * 0.6 + Number(y) * j)}`)
  return {
    shapes: [
      { d: circle(c, c + 1.5, r * 1.08), fill: '#000000', o: 0.5 },
      { d: circle(c, c, r * 1.05), fill: '@bezel', stroke: '#12130e', sw: 1 },
      { d: circle(c, c, r * 0.96), fill: '@face', stroke: '#0a0a08', sw: r * 0.035 },
      ...(red != null && red < s.max ? [{ d: arc(angle(s, Math.max(0, red)), angle(s, s.max), 0.88), stroke: PAINT.red, sw: r * 0.07 }] : []),
      { d: small, stroke: PAINT.cream, sw: Math.max(0.7, r * 0.016), o: 0.85 },
      { d: big, stroke: PAINT.cream, sw: Math.max(1.2, r * 0.034) },
      ...(jet ? [{ d: plane, fill: '#8d9087', o: 0.9 }] : []),
    ],
    labels,
    grads: [
      { id: 'bezel', kind: 'v', stops: [[0, '#8f9287'], [0.35, '#4c4e47'], [1, '#26271f']] },
      { id: 'face', kind: 'r', stops: [[0, '#2a2b28'], [0.7, '#1b1c1a'], [1, '#111210']] },
    ],
  }
}

/** Acul cadranului, semnul limitei de viteză și butucul. */
export function needleArt(r: number, s: Scale, value: number | null, color: string, limit = 0): Drawing {
  const c = dialBox(r) / 2
  const shapes: Shape[] = []
  if (limit > 0 && limit <= s.max) {
    const p = at(c, r * 0.84, angle(s, limit))
    shapes.push({ d: circle(p[0], p[1], r * 0.075), fill: '#ffffff', stroke: '#e3241b', sw: r * 0.045 })
  }
  if (value != null) {
    const a = angle(s, value)
    const [nx, ny] = [-Math.sin(rad(a)) * r * 0.035, Math.cos(rad(a)) * r * 0.035]
    const [tx, ty] = at(c, r * 0.8, a)
    const [bx, by] = at(c, -r * 0.2, a)
    const d = `M${n(bx + nx * 1.6)},${n(by + ny * 1.6)} L${n(tx + nx * 0.4)},${n(ty + ny * 0.4)} L${n(tx - nx * 0.4)},${n(ty - ny * 0.4)} L${n(bx - nx * 1.6)},${n(by - ny * 1.6)} Z`
    shapes.push({ d, stroke: '#000000', sw: r * 0.05, o: 0.4 }, { d, fill: color })
  }
  shapes.push({ d: circle(c, c, r * 0.1), fill: '@hub', stroke: '#0b0b09', sw: 1 })
  return { shapes, grads: [{ id: 'hub', kind: 'v', stops: [[0, '#5a5c55'], [1, '#1d1e1a']] }] }
}

/** Martorii de pe marginea de jos a unui cadran; `a` = unghiul la care stau. */
export function flagsArt(r: number, tabs: readonly { a: number; color: string }[]): Drawing {
  const h = 10
  const p = (f: number, a: number) => at(r, r * f, a)
  return {
    shapes: tabs.map(({ a, color }) => ({ d: `M${p(0.95, a - h)} A${n(r * 0.95)},${n(r * 0.95)} 0 0 1 ${p(0.95, a + h)} L${p(0.71, a + h * 0.78)} L${p(0.71, a - h * 0.78)} Z`, fill: color, stroke: '#0c0d0a', sw: r * 0.025 })),
    grads: [],
  }
}

/** raza bilei din orizontul artificial, din raza cadranului */
export const BALL = 0.6
/** câte grade de tangaj se văd de la centrul bilei la margine */
export const BALL_DEG = 30

/** Bila orizontului artificial: cer, pământ și treptele de 10°, pe o fâșie cât pentru ±60°. */
export function ballArt(r: number): Drawing & { labels: Label[]; h: number } {
  const b = r * BALL
  const k = b / BALL_DEG
  const h = 2 * (60 + BALL_DEG) * k
  const c = h / 2
  const w = 2 * b
  let long = ''
  let short = ''
  const labels: Label[] = []
  for (let e = -60; e <= 60; e += 5) {
    if (!e) continue
    const y = c - e * k
    const s = b * (e % 10 ? 0.16 : 0.34)
    const d = `M${n(b - s)},${n(y)} H${n(b + s)} `
    if (e % 10) short += d
    else {
      long += d
      if (Math.abs(e) <= 40) labels.push({ x: b - s - b * 0.2, y, size: b * 0.23, text: String(Math.abs(e)) + (e < 0 ? ' ' : '') }, { x: b + s + b * 0.2, y, size: b * 0.23, text: ` ${Math.abs(e)}${e < 0 ? ' ' : ''}` })
    }
  }
  return {
    h,
    shapes: [
      { d: `M0,0 H${n(w)} V${n(c)} H0 Z`, fill: '#4d9fd0' },
      { d: `M0,${n(c)} H${n(w)} V${n(h)} H0 Z`, fill: '#5d3d22' },
      { d: `M0,${n(c)} H${n(w)}`, stroke: '#ffffff', sw: r * 0.03 },
      { d: long, stroke: '#ffffff', sw: r * 0.022 },
      { d: short, stroke: '#ffffff', sw: r * 0.016, o: 0.8 },
    ],
    labels,
    grads: [],
  }
}

/** Fața orizontului artificial: inelul, gaura bilei, scara de înclinare și cele patru indicatoare mici. */
export function adiArt(r: number, gauges: readonly Gauge[]): Drawing {
  const c = dialBox(r) / 2
  const b = r * BALL
  const shapes: Shape[] = [
    { d: `${circle(c, c + 1.5, r * 1.08)} ${circle(c, c, b)}`, fill: '#000000', o: 0.5, rule: true },
    // inelul are bila în mijloc, deci e decupat
    { d: `${circle(c, c, r * 1.05)} ${circle(c, c, b)}`, fill: '@bezel', rule: true },
    { d: `${circle(c, c, r * 0.96)} ${circle(c, c, b)}`, fill: '#171816', rule: true },
    { d: circle(c, c, r * 0.96), stroke: '#0a0a08', sw: r * 0.035 },
    { d: circle(c, c, b), stroke: '#0a0a08', sw: r * 0.04 },
  ]
  // scara fixă de înclinare: 10, 20, 30, 45, 60 de grade
  let ticks = ''
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) ticks += `M${at(c, b, a - 90)} L${at(c, b * (a % 30 ? 0.93 : 0.87), a - 90)} `
  shapes.push({ d: ticks, stroke: '#ffffff', sw: r * 0.022, o: 0.95 })
  // sus, dreapta, jos, stânga; valoarea crește spre dreapta sau în sus
  const spans = [[-122, -58], [32, -32], [122, 58], [148, 212]] as const
  gauges.slice(0, 4).forEach((g, k) => {
    const [a0, a1] = spans[k]
    const pt = (f: number, v: number) => at(c, r * f, a0 + (a1 - a0) * v)
    const part = (v0: number, v1: number) => {
      const m = 8
      return `M${Array.from({ length: m + 1 }, (_, i) => pt(0.84, v0 + ((v1 - v0) * i) / m).join(',')).join(' L')}`
    }
    shapes.push({ d: part(g.low ?? 0, g.high ?? 1), stroke: PAINT.cream, sw: r * 0.055 })
    if (g.low) shapes.push({ d: part(0, g.low), stroke: PAINT.red, sw: r * 0.1 })
    if (g.high != null && g.high < 1) shapes.push({ d: part(g.high, 1), stroke: PAINT.red, sw: r * 0.1 })
    if (g.v != null) {
      const v = Math.max(0, Math.min(1, g.v))
      shapes.push({ d: `M${pt(0.68, v)} L${pt(0.94, v)}`, stroke: PAINT.orange, sw: r * 0.06 })
    }
  })
  return { shapes, grads: [{ id: 'bezel', kind: 'v', stops: [[0, '#8f9287'], [0.35, '#4c4e47'], [1, '#26271f']] }] }
}

/** locul pictogramei fiecărui indicator mic, la capătul scării lui: unghi și rază */
export const GAUGE_ICONS = [[-44, 0.84], [46, 0.84], [135, 0.84], [226, 0.84]] as const

/** Avionul fix din orizontul artificial și semnul din vârf care arată spre cer. */
export function planeArt(r: number, roll: number | null): Drawing {
  const c = dialBox(r) / 2
  const b = r * BALL
  const w = b * 0.62
  const d = `M${n(c - w)},${n(c)} H${n(c - b * 0.24)} Q${n(c - b * 0.22)},${n(c + b * 0.2)} ${n(c)},${n(c + b * 0.2)} Q${n(c + b * 0.22)},${n(c + b * 0.2)} ${n(c + b * 0.24)},${n(c)} H${n(c + w)}`
  const shapes: Shape[] = [
    { d, stroke: '#000000', sw: r * 0.085, o: 0.5 },
    { d, stroke: PAINT.orange, sw: r * 0.05 },
    { d: circle(c, c, r * 0.035), fill: PAINT.orange },
  ]
  if (roll != null) {
    const a = -90 - Math.max(-75, Math.min(75, roll))
    shapes.push({ d: `M${at(c, b * 0.86, a)} L${at(c, b * 0.7, a - 8)} L${at(c, b * 0.7, a + 8)} Z`, fill: '#ffffff', stroke: '#000000', sw: 0.6 })
  }
  return { shapes, grads: [] }
}
