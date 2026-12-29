/** Portret: pastilele de stare stau pe lângă decupajul camerei, ca fâșia de sus să nu rămână goală. Fără React Native: rulează și în Node (tools/hud). */

/** decupajul din marginea de sus, în puncte */
export interface Hole {
  x: number
  y: number
  w: number
  h: number
}

export type PillKey = 'rec' | 'lens' | 'map' | 'ev'

export interface Wing {
  x: number
  w: number
  pills: PillKey[]
}

export interface Wings {
  /** mijlocul pastilelor */
  cy: number
  /** de aici încep butoanele */
  bottom: number
  left: Wing | null
  right: Wing | null
  /** ce n-a încăput rămâne pe rândul de sub consolă */
  row: PillKey[]
}

/** înălțimea pastilelor scurte, în unități */
export const SHORT_PILL = 30

/** iPhone nu spune unde e decupajul, dar marginea sigură îl trădează: 59+ = insula, 44–58 = decupajul lat. */
export function iphoneHole(width: number, top: number): Hole | null {
  if (top >= 59) return { x: (width - 126) / 2, y: top - 48, w: 126, h: 37 }
  if (top >= 44) return { x: (width - 214) / 2, y: 6, w: 214, h: 33 }
  return null
}

/** Android dă dreptunghiurile exacte; contează doar cele prinse de marginea de sus, nu ecranele curbate. */
export function topHole(rects: readonly (readonly number[])[], width: number, top: number): Hole | null {
  const up = rects.filter(([, y, w, h]) => y < 4 && w > 0 && w < width * 0.7 && h <= top + 4)
  if (!up.length || top <= 0) return null
  const x = Math.min(...up.map((r) => r[0]))
  const y = Math.min(...up.map((r) => r[1]))
  return { x, y, w: Math.max(...up.map((r) => r[0] + r[2])) - x, h: Math.max(...up.map((r) => r[1] + r[3])) - y }
}

/** Cum se împart pastilele pe lângă decupaj; null = nu au loc și rămân toate dedesubt. */
export function wingsOf(hole: Hole | null, width: number, top: number, u: number): Wings | null {
  if (!hole) return null
  const half = (SHORT_PILL * u) / 2
  const cy = Math.max(hole.y + hole.h / 2, half + 3)
  // ecranul are colțurile rotunjite
  const edge = Math.max(8 * u, top * 0.27)
  const near = 6
  const a = { x: edge, w: hole.x - near - edge }
  const b = { x: hole.x + hole.w + near, w: width - edge - near - hole.x - hole.w }
  const base = { cy, bottom: Math.round(Math.max(cy + half + 4 * u, hole.y + hole.h + 2)) }
  const min = Math.min(a.w, b.w)
  if (min >= 108 * u) return { ...base, left: { ...a, pills: ['rec', 'lens'] }, right: { ...b, pills: ['map', 'ev'] }, row: [] }
  if (Math.max(a.w, b.w) >= 230 * u) {
    const all: PillKey[] = ['rec', 'lens', 'map', 'ev']
    return { ...base, left: a.w > b.w ? { ...a, pills: all } : null, right: a.w > b.w ? null : { ...b, pills: all }, row: [] }
  }
  if (min >= 62 * u) return { ...base, left: { ...a, pills: ['rec'] }, right: { ...b, pills: ['ev'] }, row: ['lens', 'map'] }
  return null
}
