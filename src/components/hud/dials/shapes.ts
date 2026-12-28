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

/** pătrat cu colțurile foarte rotunjite, ca al cadranelor din Classic */
export const softSquare = (x: number, y: number, r: number) => {
  const a = r * 0.34
  const k = r * 0.86
  return `M${n(x - a)},${n(y - r)} H${n(x + a)} C${n(x + k)},${n(y - r)} ${n(x + r)},${n(y - k)} ${n(x + r)},${n(y - a)} V${n(y + a)} C${n(x + r)},${n(y + k)} ${n(x + k)},${n(y + r)} ${n(x + a)},${n(y + r)} H${n(x - a)} C${n(x - k)},${n(y + r)} ${n(x - r)},${n(y + k)} ${n(x - r)},${n(y + a)} V${n(y - a)} C${n(x - r)},${n(y - k)} ${n(x - k)},${n(y - r)} ${n(x - a)},${n(y - r)} Z`
}
