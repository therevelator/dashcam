/** Locul hărții mici: fracții 0..1 din spațiul liber (ca la chenarul camerei din față) și mărimea de la mutare. */
export interface MiniSpot {
  x: number
  y: number
  w: number
  h: number
}
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
/** ecranul pe care stă harta mică: camera sau camera pe tot ecranul din Offroad, fiecare cu locul ei */
export type MiniScreen = 'road' | 'offroad'
export type MiniMapPos = Partial<Record<MiniScreen, { portrait?: MiniSpot; landscape?: MiniSpot }>>

/** aduce harta cu totul în zona permisă, micșorată dacă nu încape */
export function keepInside(r: Rect, area: Rect): Rect {
  const w = Math.min(r.w, area.w)
  const h = Math.min(r.h, area.h)
  return {
    x: Math.min(area.x + area.w - w, Math.max(area.x, r.x)),
    y: Math.min(area.y + area.h - h, Math.max(area.y, r.y)),
    w,
    h,
  }
}

export function toSpot(r: Rect, area: Rect): MiniSpot {
  const k = keepInside(r, area)
  const fx = area.w - k.w
  const fy = area.h - k.h
  return { x: fx > 0 ? (k.x - area.x) / fx : 0, y: fy > 0 ? (k.y - area.y) / fy : 0, w: k.w, h: k.h }
}

export function fromSpot(s: MiniSpot, area: Rect): Rect {
  const w = Math.min(s.w, area.w)
  const h = Math.min(s.h, area.h)
  return keepInside({ x: area.x + s.x * (area.w - w), y: area.y + s.y * (area.h - h), w, h }, area)
}

export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
