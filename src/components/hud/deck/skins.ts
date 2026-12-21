/** Cele trei teme cu panouri jos (Frost, Neon, Cockpit): aceeași așezare, alt aspect. */
export type DeckTheme = 'frost' | 'neon' | 'cockpit'

export interface Skin {
  id: DeckTheme
  accent: string
  /** a doua culoare (cadranul Cockpit) */
  accent2: string
  /** pictogramele din bara de comenzi */
  icon: string
  text: string
  muted: string
  ok: string
  speed: string
  glow: string
  pillBg: string
  pillBorder: string
  pillBorderW: number
  recBg: string
}

export const SKINS: Record<DeckTheme, Skin> = {
  frost: {
    id: 'frost',
    accent: '#5ce6e0',
    accent2: '#5ce6e0',
    icon: '#ffffff',
    text: '#ffffff',
    muted: 'rgba(255,255,255,0.74)',
    ok: '#6ff0a4',
    speed: '#ffffff',
    glow: 'rgba(0,0,0,0.75)',
    pillBg: 'rgba(62,76,94,0.74)',
    pillBorder: 'rgba(255,255,255,0.3)',
    pillBorderW: 1,
    recBg: 'rgba(240,72,72,0.92)',
  },
  neon: {
    id: 'neon',
    accent: '#35dcf5',
    accent2: '#35dcf5',
    icon: '#35dcf5',
    text: '#f2fbff',
    muted: 'rgba(190,225,238,0.78)',
    ok: '#4be38a',
    speed: '#8df1ff',
    glow: 'rgba(20,200,235,0.85)',
    pillBg: 'rgba(10,28,40,0.82)',
    pillBorder: '#35dcf5',
    pillBorderW: 1.5,
    recBg: 'rgba(150,26,42,0.94)',
  },
  cockpit: {
    id: 'cockpit',
    accent: '#ffb04a',
    accent2: '#4fd6de',
    icon: '#8fdfe6',
    text: '#f6f3ec',
    muted: 'rgba(205,220,226,0.76)',
    ok: '#6ce98f',
    speed: '#ffbf5e',
    glow: 'rgba(40,190,205,0.6)',
    pillBg: 'rgba(30,42,52,0.86)',
    pillBorder: 'rgba(120,165,178,0.5)',
    pillBorderW: 1,
    recBg: 'rgba(196,28,36,0.95)',
  },
}

export const isDeckTheme = (t: string): t is DeckTheme => t in SKINS

/** Mărimile, dintr-un singur loc: același calcul pe telefon, Fold și tabletă, portret și landscape. */
export interface DeckSize {
  /** unitatea: 1 pe un telefon de 390 dp, mai mult pe tabletă */
  u: number
  pad: number
  gap: number
  /** grosimea barei de comenzi */
  rail: number
  /** înălțimea unui rând de panouri */
  row: number
  /** toate panourile pe un rând (altfel două rânduri, în portret) */
  oneRow: boolean
}

export function deckSize(w: number, h: number, insets: { left: number; right: number }): DeckSize {
  const min = Math.min(w, h)
  const portrait = h > w
  const u = min >= 600 ? Math.max(1.15, Math.min(1.55, min / 600)) : Math.max(0.84, Math.min(1.1, min / 390))
  const pad = Math.round(8 * u)
  return {
    u,
    pad,
    gap: Math.round(6 * u),
    rail: Math.round((portrait ? 66 : 62) * u),
    row: Math.round(94 * u),
    oneRow: !portrait || w - insets.left - insets.right - pad * 2 >= 5 * 118 * u,
  }
}
