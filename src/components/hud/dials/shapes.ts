/** Formele simple din care se compun toate desenele temelor, fără React. */

/** `fill` / `stroke` care încep cu @ trimit la un degradeu din `grads` */
export interface Shape {
  d: string
  fill?: string
  stroke?: string
  sw?: number
  dash?: string
  /** opacitate */
  o?: number
  /** conturul din interior rămâne gol (fill-rule evenodd) */
  rule?: boolean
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

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

// ───────────────────────────── forme de bază ─────────────────────────────

export const n = (v: number) => Math.round(v * 100) / 100
export const rad = (a: number) => (a * Math.PI) / 180
export const at = (c: number, r: number, a: number) => [n(c + r * Math.cos(rad(a))), n(c + r * Math.sin(rad(a)))] as const
export const circle = (x: number, y: number, r: number) => `M${n(x - r)},${n(y)} a${n(r)},${n(r)} 0 1 1 ${n(2 * r)},0 a${n(r)},${n(r)} 0 1 1 ${n(-2 * r)},0 Z`
export const rrect = ({ x, y, w, h }: Rect, r: number) => {
  const q = Math.max(0, Math.min(r, w / 2, h / 2))
  return `M${n(x + q)},${n(y)} H${n(x + w - q)} Q${n(x + w)},${n(y)} ${n(x + w)},${n(y + q)} V${n(y + h - q)} Q${n(x + w)},${n(y + h)} ${n(x + w - q)},${n(y + h)} H${n(x + q)} Q${n(x)},${n(y + h)} ${n(x)},${n(y + h - q)} V${n(y + q)} Q${n(x)},${n(y)} ${n(x + q)},${n(y)} Z`
}

/** capete de șurub în cruce */
export function screws(at0: readonly (readonly [number, number])[], r: number, head0 = '#777b68', line = '#1c1f16'): Shape[] {
  let head = ''
  let slot = ''
  for (const [x, y] of at0) {
    head += `${circle(x, y, r)} `
    slot += `M${n(x - r * 0.5)},${n(y - r * 0.5)} L${n(x + r * 0.5)},${n(y + r * 0.5)} M${n(x + r * 0.5)},${n(y - r * 0.5)} L${n(x - r * 0.5)},${n(y + r * 0.5)} `
  }
  return [
    { d: head, fill: head0, stroke: line, sw: 1 },
    { d: slot, stroke: line, sw: r * 0.32 },
  ]
}

/** conturul cadranelor din Classic: între cerc și pătrat; `f` = fracția din contur, `a` = unghiul */
const swell = (a: number) => (Math.abs(Math.cos(rad(a))) ** 3 + Math.abs(Math.sin(rad(a))) ** 3) ** (-1 / 3)
export const edgeAt = (c: number, r: number, f: number, a: number) => at(c, r * f * swell(a), a)
/** o bucată din contur, de la unghiul `a` la `b` (merge și invers) */
export const edgeArc = (c: number, r: number, f: number, a: number, b: number) => {
  const k = Math.max(1, Math.ceil(Math.abs(b - a) / 5))
  return Array.from({ length: k + 1 }, (_, i) => edgeAt(c, r, f, a + ((b - a) * i) / k).join(',')).join(' L')
}
export const softSquare = (c: number, r: number) => `M${edgeArc(c, r, 1, 0, 360)} Z`
