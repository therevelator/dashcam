/**
 * Mărimile comune ale interfeței peste cameră. Pur (fără React), ca să se poată testa în Node
 * (tools/hud/check_hud.mts).
 */
export type Insets = { top: number; right: number; bottom: number; left: number }

/** distanța minimă față de marginea sigură (insets), mereu */
export const SAFE_PAD = 8
/** lățimea maximă a slotului de alertă (pe Fold depliat să nu cadă peste balama) */
export const ALERT_MAX_W = 440
/** grosimea barei de butoane din modul doar text, în landscape */
export const TEXT_RAIL = 60

/** z-index, un singur tabel */
export const Z = { camera: 0, signDiag: 5, rails: 10, strips: 12, alert: 20, sign: 30, picker: 40, modal: 50 } as const

/**
 * Slotul de alertă din modul doar text: în dreapta textelor, sub cercul cu limita, fără să intre
 * peste bara de butoane din landscape.
 */
export function textAlertBox(w: number, i: Insets, portrait: boolean) {
  const x0 = i.left + SAFE_PAD + Math.max(150, Math.min(260, w * (portrait ? 0.42 : 0.24))) + SAFE_PAD
  const x1 = w - i.right - SAFE_PAD - (portrait ? 0 : TEXT_RAIL + SAFE_PAD)
  const width = Math.min(ALERT_MAX_W, Math.max(0, x1 - x0))
  return { x: x0 + (x1 - x0 - width) / 2, y: i.top + 118, w: width }
}
