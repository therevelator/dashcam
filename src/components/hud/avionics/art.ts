import { angle, dialBox, type Scale } from '../dials/art'
import { at, circle, type Drawing, type Label, n, rad, type Rect, rrect, type Shape } from '../dials/shapes'
import type { Gauge } from '../dials/film'
import type { Cockpit } from './plan'

/** Desenul panoului de bord din tema Avionics: rosturi, muchii, scale și ace. Tabla, tastele și carcasa sunt din pozele proprietarului (parts.tsx). Fără React. */
export const PAINT = { cream: '#e2dabf', amber: '#ffb03a', orange: '#f0692a', line: '#23261e', red: '#b93a2c' }

/** vopsea sărită de-a lungul unei muchii, mereu aceeași */
function chips(x: number, y: number, w: number, u: number, seed: number): Shape {
  const r = (k: number) => ((Math.sin((k + 1) * 127.1 + seed * 311.7) * 43758.5453) % 1 + 1) % 1
  let d = ''
  let at = x + 8 * u * r(0)
  for (let k = 1; at < x + w - 12 * u && k < 90; k++) {
    const l = (3 + 16 * r(k) ** 2) * u
    const h = (0.6 + 1.7 * r(k + 40) ** 2) * u
    d += `M${n(at)},${n(y)} l${n(l * 0.2)},${n(-h * 0.7)} l${n(l * 0.25)},${n(h * 0.25)} l${n(l * 0.2)},${n(-h * 0.55)} l${n(l * 0.35)},${n(h)} Z `
    at += l + (4 + 60 * r(k + 80) ** 2) * u
  }
  return { d, fill: '#8f9483', o: 0.5 }
}

/** sticla afișajului; sub ea, pe ramă, stă starea */
export const screenBox = (m: Rect, u: number): Rect => ({ x: m.x + 7 * u, y: m.y + 4.5 * u, w: m.w - 14 * u, h: m.h - 16 * u })

/** Conturul geamului prin care se vede drumul. */
const holeOf = ({ glass: g }: Cockpit, u: number) => {
  const q = 20 * u
  return `M${n(g.x + q)},${n(g.y + 3 * u)} H${n(g.x + g.w - q)} Q${n(g.x + g.w)},${n(g.y + 3 * u)} ${n(g.x + g.w)},${n(g.y + q)} V${n(g.y + g.h - q)} Q${n(g.x + g.w)},${n(g.y + g.h)} ${n(g.x + g.w - q)},${n(g.y + g.h)} H${n(g.x + q)} Q${n(g.x)},${n(g.y + g.h)} ${n(g.x)},${n(g.y + g.h - q)} V${n(g.y + q)} Q${n(g.x)},${n(g.y + 3 * u)} ${n(g.x + q)},${n(g.y + 3 * u)} Z`
}

/** unde începe tabla de jos */
export const baseOf = (c: Cockpit, u: number) => (c.portrait ? c.cluster.y + c.cluster.h * 0.27 : c.keys.y - 9 * u)

/** Rama neagră a geamului, umbrită spre margini ca un ecran cu tub. */
export function frameArt(c: Cockpit, W: number, u: number): Drawing {
  const hole = holeOf(c, u)
  return {
    shapes: [
      ...Array.from({ length: 11 }, (_, k) => ({ d: hole, stroke: '#000000', sw: (4 + k * 3) * u, o: 0.07 })),
      { d: `M0,${n(c.top - 2 * u)} H${n(W - c.rail)} V${n(baseOf(c, u) + 4 * u)} H0 Z ${hole}`, fill: '#060705', rule: true },
      { d: hole, stroke: '#2c2f28', sw: 1.2 * u, o: 0.8 },
    ],
    grads: [],
  }
}

export interface Screw {
  x: number
  y: number
  r: number
  /** care dintre cele patru șuruburi */
  kind: number
}

/** plăcile de tablă de pe care se compune panoul */
export function platesOf(c: Cockpit, W: number, H: number, u: number): Rect[] {
  const right = W - c.rail
  const base = baseOf(c, u)
  const list: Rect[] = [{ x: 0, y: base, w: right, h: H - base }, { x: 0, y: 0, w: right, h: c.top }]
  if (!c.portrait) {
    const all = Object.values(c.cells)
    all.forEach((s, m) => {
      const y = m ? s.y : 0
      list.push({ x: right, y, w: c.rail, h: (m === all.length - 1 ? H : s.y + s.h) - y })
    })
  }
  return list
}

export function screwsOf(c: Cockpit, W: number, u: number): Screw[] {
  const right = W - c.rail
  const base = baseOf(c, u)
  const out: Screw[] = []
  const put = (x: number, y: number, r = 5, kind = out.length % 4) => out.push({ x, y, r: r * u, kind })
  if (c.portrait) {
    const row = Object.values(c.cells)[0]?.y ?? 0
    for (const x of [8.5 * u, W - 8.5 * u]) {
      put(x, row + 7 * u, 5, 0)
      put(x, c.top - 9 * u, 5, 0)
    }
    const side = c.cluster.x - 3 * u
    if (side > 9 * u) for (const x of [side / 2, W - side / 2]) put(x, base + 12 * u, 5, 0)
  } else {
    put(c.glass.x + 6 * u, 9 * u, 4.4, 0)
    put(c.glass.x + 6 * u, c.top - 10 * u, 4.4, 0)
    const x = right + 7.5 * u
    const e = c.cells.set ? c.cells.set.x + c.cells.set.w - 5.5 * u : W - 8 * u
    Object.entries(c.cells).forEach(([k, s], m) => {
      // placa butonului roșu are șuruburile ei
      if (k === 'rec') return
      for (const y of [Math.max(8 * u, s.y + 7 * u), s.y + s.h - 7.5 * u]) {
        put(x, y, 3.8, m ? 2 : 0)
        put(e, y, 3.8, m ? 3 : 1)
      }
    })
  }
  for (const q of [trayOf(c, u), ...(c.portrait ? [] : [c.screen])]) for (const [x, y] of [[q.x + 5 * u, q.y + 5 * u], [q.x + q.w - 5 * u, q.y + 5 * u], [q.x + 5 * u, q.y + q.h - 5 * u], [q.x + q.w - 5 * u, q.y + q.h - 5 * u]] as const) put(x, y, 2.6, 2)
  return out
}

/** placa pe care stau comutatoarele; în portret ține și afișajul */
const trayOf = (c: Cockpit, u: number): Rect => (c.portrait ? { x: c.keys.x - 3 * u, y: c.keys.y - 2 * u, w: c.screen.x + c.screen.w - c.keys.x + 6 * u, h: c.keys.h + 4 * u } : c.keys)

/** Ce se vede peste tablă: rosturi, muchii luminate, vopsea sărită, sticla afișajului. */
export function panelArt(c: Cockpit, W: number, H: number, u: number): Drawing {
  const right = W - c.rail
  const base = baseOf(c, u)
  const shapes: Shape[] = []
  /** un rost: linie neagră cu muchia de dedesubt luminată */
  const seam = (d: string, dx = 0, dy = 1.3) => {
    const lit = d.replace(/([MLHVQ])([^MLHVQ]*)/g, (_, k: string, v: string) => {
      const p = v.trim().split(/[\s,]+/).map(Number)
      return k + (k === 'H' ? p.map((q) => n(q + dx * u)) : k === 'V' ? p.map((q) => n(q + dy * u)) : p.map((q, m) => n(q + (m % 2 ? dy : dx) * u))).join(' ')
    })
    shapes.push({ d: lit, stroke: '#a4a996', sw: 0.9 * u, o: 0.4 }, { d, stroke: '#1b1d17', sw: 1.7 * u, o: 0.92 })
  }
  // tabla de sus, cu muchia groasă spre geam
  shapes.push(
    { d: `M0,0 H${n(right)} V${n(c.top)} H0 Z`, fill: '@fall', o: 0.5 },
    chips(0, c.top - 2.4 * u, right, u, 2),
    { d: `M0,${n(c.top - 2.6 * u)} H${n(right)}`, stroke: '#9ba08d', sw: 0.8 * u, o: 0.55 },
    { d: `M0,${n(c.top - 1 * u)} H${n(right)}`, stroke: '#191b15', sw: 2 * u },
    // tabla de jos
    { d: `M0,${n(base)} H${n(right)} V${n(H)} H0 Z`, fill: '@fall', o: 0.6 },
    { d: `M0,${n(base + 0.6 * u)} H${n(right)}`, stroke: '#a9ae9b', sw: 1.2 * u, o: 0.7 },
    chips(0, base + 3 * u, right, u, 5),
  )
  if (c.portrait) {
    const { rec, park, quick } = c.cells
    const row = rec?.y ?? 0
    if (rec) {
      const a = rec.x - 3 * u
      seam(`M0,${n(row - 1 * u)} H${n(a - 9 * u)} Q${n(a)},${n(row - 1 * u)} ${n(a)},${n(row - 10 * u)} V0`)
      const b = (park ?? quick) && quick ? quick.x : rec.x + rec.w + 3 * u
      seam(`M${n(b)},0 V${n(c.top)}`, 1.3, 0)
      seam(`M${n(b)},${n(row - 1 * u)} H${n(W)}`)
    }
    seam(`M0,${n(base + 24 * u)} H${n(W)}`)
  } else {
    seam(`M0,${n(base + 9 * u)} H${n(right)}`)
    // plăcile butoanelor
    platesOf(c, W, H, u).slice(2).forEach((q, m) => {
      if (m) seam(`M${n(q.x)},${n(q.y)} H${n(W)}`)
      shapes.push(chips(q.x + 3 * u, q.y + q.h - 1.4 * u, q.w * 0.8, u, 20 + m))
    })
    shapes.push({ d: `M${n(right + 1.8 * u)},0 V${n(H)}`, stroke: '#a4a996', sw: u, o: 0.45 }, { d: `M${n(right)},0 V${n(H)}`, stroke: '#11130f', sw: 2.6 * u })
  }
  // ramele comutatoarelor și afișajului
  const m = c.screen
  for (const [k, q] of [trayOf(c, u), ...(c.portrait ? [] : [m])].entries()) {
    const w = 5 * u
    shapes.push(
      { d: rrect({ x: q.x - 0.5 * u, y: q.y + 1.5 * u, w: q.w + u, h: q.h }, w), stroke: '#000000', sw: 3 * u, o: 0.35 },
      { d: rrect(q, w), fill: '#7a7f6e', o: 0.16 },
      { d: rrect(q, w), stroke: '#1e2019', sw: 1.6 * u },
      { d: `M${n(q.x + w)},${n(q.y + 1.5 * u)} H${n(q.x + q.w - w)}`, stroke: '#b0b5a2', sw: 0.9 * u, o: 0.7 },
      chips(q.x + w, q.y + q.h - 1 * u, q.w - 2 * w, u, 40 + k),
    )
  }
  const g = screenBox(m, u)
  let mesh = ''
  for (let x = g.x + 2 * u; x < g.x + g.w; x += 2.6 * u) mesh += `M${n(x)},${n(g.y)} v${n(g.h)} `
  for (let y = g.y + 2 * u; y < g.y + g.h; y += 2.6 * u) mesh += `M${n(g.x)},${n(y)} h${n(g.w)} `
  shapes.push(
    { d: rrect({ x: g.x - 1.6 * u, y: g.y - 1.6 * u, w: g.w + 3.2 * u, h: g.h + 3.2 * u }, 5 * u), fill: '#262820', stroke: '#8b907e', sw: 0.8 * u },
    { d: rrect(g, 4 * u), fill: '@glow' },
    { d: mesh, stroke: '#5a4a2c', sw: 0.5, o: 0.32 },
    { d: rrect(g, 4 * u), stroke: '#000000', sw: 3 * u, o: 0.5 },
  )
  return {
    shapes,
    grads: [
      { id: 'fall', kind: 'v', stops: [[0, '#ffffff', 0.1], [0.25, '#000000', 0], [1, '#000000', 0.42]] },
      { id: 'glow', kind: 'r', stops: [[0, '#2b2515'], [0.7, '#1d190f'], [1, '#12100a']] },
    ],
  }
}

/** Fața unui cadran: inel de metal, gradații, cifre și zona roșie de la `red` în sus. */
export function faceArt(r: number, s: Scale, red?: number): Drawing & { labels: Label[] } {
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
      labels.push({ x: p[0], y: p[1], size: r * (s.text ? 0.135 : 0.155), text: s.text ? s.text(v) : String(v) })
    }
  }
  const arc = (from: number, to: number, f: number) => `M${at(c, r * f, from)} A${n(r * f)},${n(r * f)} 0 ${to - from > 180 ? 1 : 0} 1 ${at(c, r * f, to)}`
  return {
    shapes: [
      ...(red != null && red < s.max ? [{ d: arc(angle(s, Math.max(0, red)), angle(s, s.max), 0.84), stroke: PAINT.red, sw: r * 0.09 }] : []),
      { d: small, stroke: PAINT.cream, sw: Math.max(0.7, r * 0.016), o: 0.85 },
      { d: big, stroke: PAINT.cream, sw: Math.max(1.2, r * 0.034) },
    ],
    labels,
    grads: [],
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
    const [bx, by] = at(c, 0, a)
    const d = `M${n(bx + nx * 1.6)},${n(by + ny * 1.6)} L${n(tx + nx * 0.4)},${n(ty + ny * 0.4)} L${n(tx - nx * 0.4)},${n(ty - ny * 0.4)} L${n(bx - nx * 1.6)},${n(by - ny * 1.6)} Z`
    shapes.push({ d, stroke: '#000000', sw: r * 0.05, o: 0.4 }, { d, fill: color })
  }
  return { shapes, grads: [] }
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
      if (Math.abs(e) <= 40) labels.push({ x: b - s - b * 0.2, y, size: b * 0.19, text: String(Math.abs(e)) + (e < 0 ? ' ' : '') }, { x: b + s + b * 0.2, y, size: b * 0.19, text: ` ${Math.abs(e)}${e < 0 ? ' ' : ''}` })
    }
  }
  return {
    h,
    shapes: [
      { d: `M0,0 H${n(w)} V${n(c)} H0 Z`, fill: '@sky' },
      { d: `M0,${n(c)} H${n(w)} V${n(h)} H0 Z`, fill: '@soil' },
      { d: `M0,${n(c)} H${n(w)}`, stroke: '#ffffff', sw: r * 0.022 },
      { d: long, stroke: '#ffffff', sw: r * 0.016 },
      { d: short, stroke: '#ffffff', sw: r * 0.016, o: 0.8 },
    ],
    labels,
    grads: [
      { id: 'sky', kind: 'v', stops: [[0, '#3c6f93'], [1, '#6ea6c8']] },
      { id: 'soil', kind: 'v', stops: [[0, '#54392a'], [0.4, '#3a271d'], [1, '#2a1c15']] },
    ],
  }
}

/** Fața orizontului artificial: inelul, gaura bilei, scara de înclinare și cele patru indicatoare mici. */
export function adiArt(r: number, gauges: readonly Gauge[]): Drawing {
  const c = dialBox(r) / 2
  const b = r * BALL
  const shapes: Shape[] = [
    // discul are bila în mijloc, deci e decupat
    { d: `${circle(c, c, r * 0.93)} ${circle(c, c, b)}`, fill: '#1d1e1c', rule: true },
    { d: circle(c, c, b), stroke: '#0a0a08', sw: r * 0.04 },
    { d: circle(c, c, b * 1.05), stroke: '#4a4c45', sw: r * 0.012, o: 0.8 },
  ]
  // plăcuța cu numele cadranului acoperă partea de jos a bilei, ca în poză
  shapes.push({ d: `M${n(c - r * 0.42)},${n(c + r * 0.42)} H${n(c + r * 0.42)} L${n(c + r * 0.6)},${n(c + r * 0.62)} Q${n(c)},${n(c + r * 0.86)} ${n(c - r * 0.6)},${n(c + r * 0.62)} Z`, fill: '#1d1e1c', stroke: '#3a3b37', sw: r * 0.015 })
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
  return { shapes, grads: [] }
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
