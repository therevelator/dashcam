/**
 * Modul telefon / tabletă, dintr-un singur loc. Pur (fără React), ca să se poată testa în Node
 * (tools/layout/check_layout.mts).
 *
 * Se alege după latura mică a ferestrei, deci rămâne același la rotire și se schimbă singur la
 * plierea unui Fold sau la micșorarea ferestrei (ecran împărțit).
 */

/** latura mică de la care ecranul e tratat ca tabletă (dp); același prag ca deckSize() */
export const TABLET_MIN = 600
/** lățimea barei de navigare din stânga, pe tabletă în landscape */
export const SIDE_NAV = 92
/** de la lățimea asta încap două coloane alăturate (listă + detalii) */
export const SPLIT_MIN = 880

export interface ScreenLayout {
  tablet: boolean
  landscape: boolean
  /** mărimea scrisului și a pictogramelor față de telefon */
  k: number
  /** cât rămâne pentru conținut, fără bara de navigare laterală */
  contentW: number
  /** două coloane alăturate */
  split: boolean
}

export function screenLayout(w: number, h: number): ScreenLayout {
  const min = Math.min(w, h)
  const tablet = min >= TABLET_MIN
  const landscape = w > h
  const contentW = tablet && landscape ? w - SIDE_NAV : w
  return {
    tablet,
    landscape,
    // 600 dp: 1,1 · iPad mini 744: 1,16 · iPad 834: 1,21 · iPad Pro 12,9": 1,3
    k: tablet ? Math.round(Math.min(1.3, 1.1 + (min - TABLET_MIN) / 2120) * 100) / 100 : 1,
    contentW,
    split: tablet && contentW >= SPLIT_MIN,
  }
}
