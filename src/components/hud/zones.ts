/**
 * Zonele fixe ale HUD-ului, calculate într-un singur loc din mărimea ecranului, safe area și temă.
 * Pur (fără React), ca să se poată testa în Node (tools/hud/check_hud.mts).
 *
 * ┌──────────────────────────────────────────────┬───────┐
 * │ TOP STRIP (REC · mod · cameră · rez · stare) │ RIGHT │
 * ├──────────┬───────────────────────────────────┤ RAIL  │
 * │ LEFT     │  ALERT SLOT (unul, sus la mijloc) │ (rec, │
 * │ RAIL     │        CENTER (gol)               │ save, │
 * │ (OBD, g) │                                   │ poză) │
 * ├──────────┴───────────────────────────────────┤       │
 * │ BOTTOM STRIP (viteză + limită │ călătoria)   │       │
 * └──────────────────────────────────────────────┴───────┘
 *
 * Reguli: centrul nu primește nimic persistent (doar alerta și flash-ul semnelor); totul pornește
 * din insets + SAFE_PAD; ce nu încape se ascunde după prioritate, nu se micșorează sub MIN_SCALE.
 */

export type UiThemeName = 'frost' | 'neon' | 'crystal' | 'military' | 'carbon' | 'retro' | 'drive' | 'glass' | 'cluster' | 'hud'
export type Zone = { x: number; y: number; w: number; h: number }
export type Insets = { top: number; right: number; bottom: number; left: number }
export type HudZones = {
  top: Zone
  bottom: Zone
  left: Zone
  right: Zone
  center: Zone
  alert: Zone
  /** după lățimea în dp */
  klass: 'compact' | 'medium' | 'expanded'
  /** Fold depliat ≈ square */
  posture: 'portrait' | 'landscape' | 'square'
}

/** distanța minimă față de marginea sigură (insets), mereu */
export const SAFE_PAD = 8
/** sub scara asta nu se mai micșorează: se ascunde ce are prioritatea cea mai mică */
export const MIN_SCALE = 0.8
/** lățimea maximă a slotului de alertă (pe Fold depliat să nu cadă peste balama) */
export const ALERT_MAX_W = 440
export const ALERT_MAX_H = 88

/** cât loc ocupă bara de comenzi din dreapta în landscape */
export const RAIL_RIGHT: Record<UiThemeName, number> = { frost: 78, neon: 78, crystal: 78, military: 78, carbon: 78, retro: 78, drive: 102, glass: 124, hud: 110, cluster: 14 }

/** z-index, un singur tabel */
export const Z = { camera: 0, signDiag: 5, rails: 10, strips: 12, alert: 20, sign: 30, picker: 40, modal: 50 } as const

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export function postureOf(w: number, h: number): HudZones['posture'] {
  const ratio = w / Math.max(1, h)
  return ratio > 1.15 ? 'landscape' : ratio < 0.87 ? 'portrait' : 'square'
}

export function classOf(w: number): HudZones['klass'] {
  return w < 600 ? 'compact' : w < 840 ? 'medium' : 'expanded'
}

/**
 * measured.top / bottom = cât ocupă benzile desenate de temă (raportate cu useSlot), de la marginea
 * sigură. Pentru alertă contează banda de sus.
 */
export function computeZones(w: number, h: number, i: Insets, theme: UiThemeName, measured: { top: number; bottom: number }): HudZones {
  const L = i.left + SAFE_PAD
  const R = i.right + SAFE_PAD
  const T = i.top + SAFE_PAD
  const B = i.bottom + SAFE_PAD
  const posture = postureOf(w, h)
  const klass = classOf(w)
  // în portret comenzile sunt în banda de jos
  const railR = posture === 'portrait' ? 0 : RAIL_RIGHT[theme]
  const railLMax = posture === 'portrait' ? 0.42 : posture === 'square' ? 0.24 : 0.24
  const contentW = Math.max(0, w - L - R - railR)
  const railL = Math.min(contentW / 2, clamp(w * railLMax, 150, 260))
  const topH = clamp(measured.top, 0, Math.max(0, h - T - B))
  const botH = clamp(measured.bottom, 0, Math.max(0, h - T - B - topH))
  const top = { x: L, y: T, w: contentW, h: topH }
  const bottom = { x: L, y: h - B - botH, w: contentW, h: botH }
  const midY = top.y + top.h + (topH > 0 ? SAFE_PAD : 0)
  const midH = Math.max(0, bottom.y - (botH > 0 ? SAFE_PAD : 0) - midY)
  const left = { x: L, y: midY, w: railL, h: midH }
  const right = { x: w - R - railR, y: T, w: railR, h: Math.max(0, h - T - B) }
  const cx = left.x + left.w + SAFE_PAD
  const center = { x: cx, y: midY, w: Math.max(0, (railR > 0 ? right.x - SAFE_PAD : w - R) - cx), h: midH }
  // slotul de alertă: sus în centru (lângă coloana din stânga, nu peste ea), limitat ca lățime
  const alertBase = center
  const alertW = Math.min(alertBase.w, ALERT_MAX_W)
  // Fold pe jumătate (tabletop): alerta nu trece de mijlocul vertical
  const alertH = Math.min(ALERT_MAX_H, Math.max(0, h / 2 - midY))
  const alert = { x: alertBase.x + (alertBase.w - alertW) / 2, y: midY, w: alertW, h: alertH }
  return { top, bottom, left, right, center, alert, klass, posture }
}

export const intersects = (a: Zone, b: Zone) =>
  a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export const inside = (a: Zone, w: number, h: number, i: Insets) =>
  a.x >= i.left && a.y >= i.top && a.x + a.w <= w - i.right + 0.01 && a.y + a.h <= h - i.bottom + 0.01
