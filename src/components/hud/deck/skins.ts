import { TABLET_MIN } from '../../../lib/screenLayout'
import type { DialTheme } from '../dials/art'

/** Temele cu panouri jos (Frost, Neon) și cele cu ceasuri (Crystal, Military, Carbon, Retro). */
export type DeckTheme = 'frost' | 'neon' | DialTheme

export interface Skin {
  id: DeckTheme
  accent: string
  /** treapta aleasă de zoom, dacă accentul nu se vede pe butoanele închise */
  zoom?: string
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
  /** scrisul din pastila REC, dacă nu e cel al temei */
  recText?: string
  /** pictogramă oprită */
  off: string
}

export const SKINS: Record<DeckTheme, Skin> = {
  frost: {
    id: 'frost',
    accent: '#5ce6e0',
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
    off: 'rgba(255,255,255,0.4)',
  },
  neon: {
    id: 'neon',
    accent: '#35dcf5',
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
    off: 'rgba(255,255,255,0.4)',
  },
  crystal: {
    id: 'crystal',
    accent: '#17647f',
    zoom: '#8ff5e2',
    icon: '#22314f',
    text: '#22314f',
    muted: 'rgba(34,49,79,0.7)',
    ok: '#12796c',
    speed: '#22314f',
    glow: 'rgba(255,255,255,0.7)',
    pillBg: 'rgba(250,251,253,0.88)',
    pillBorder: 'rgba(255,255,255,0.95)',
    pillBorderW: 1.2,
    recBg: 'rgba(255,240,240,0.94)',
    recText: '#d9342b',
    off: 'rgba(34,49,79,0.38)',
  },
  military: {
    id: 'military',
    accent: '#ffab3d',
    icon: '#ded9b8',
    text: '#f1ecd6',
    muted: 'rgba(222,217,184,0.78)',
    ok: '#6fe08a',
    speed: '#f1ecd6',
    glow: 'rgba(0,0,0,0.7)',
    pillBg: 'rgba(66,70,50,0.94)',
    pillBorder: '#8b8f6c',
    pillBorderW: 1.2,
    recBg: 'rgba(196,30,40,0.95)',
    off: 'rgba(222,217,184,0.4)',
  },
  carbon: {
    id: 'carbon',
    accent: '#ffae42',
    icon: '#a9e4ea',
    text: '#f5f8f9',
    muted: 'rgba(205,220,226,0.76)',
    ok: '#6ce98f',
    speed: '#f5f8f9',
    glow: 'rgba(0,0,0,0.7)',
    pillBg: 'rgba(38,48,56,0.92)',
    pillBorder: 'rgba(150,180,192,0.5)',
    pillBorderW: 1,
    recBg: 'rgba(196,28,36,0.95)',
    off: 'rgba(255,255,255,0.4)',
  },
  retro: {
    id: 'retro',
    accent: '#ffae45',
    icon: '#dcdedd',
    text: '#fbeed3',
    muted: 'rgba(235,220,196,0.76)',
    ok: '#76df8e',
    speed: '#fbeed3',
    glow: 'rgba(0,0,0,0.7)',
    pillBg: 'rgba(66,66,66,0.9)',
    pillBorder: 'rgba(205,212,215,0.6)',
    pillBorderW: 1.2,
    recBg: 'rgba(172,24,26,0.95)',
    off: 'rgba(255,255,255,0.4)',
  },
}

export const isDeckTheme = (t: string): t is DeckTheme => t in SKINS

export const isDialTheme = (t: string): t is DialTheme => t === 'crystal' || t === 'military' || t === 'carbon' || t === 'retro'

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
  /** ecran de tabletă: panourile și valorile OBD se văd împreună */
  tablet: boolean
  /** înălțimea rândului OBD de pe tabletă */
  obdRow: number
  /** toate panourile pe un rând (altfel două rânduri, în portret) */
  oneRow: boolean
}

/** De câte ori crește HUD-ul pe tabletă; 1 pe telefon. */
export const hudScale = (w: number, h: number) => (Math.min(w, h) >= TABLET_MIN ? deckSize(w, h, { left: 0, right: 0 }).u : 1)

/** La fel, pentru temele mai vechi și modul doar text: mai puțin, ca widgeturile OBD să rămână pe un rând. */
export const classicScale = (w: number, h: number) => Math.min(1.35, hudScale(w, h))

export function deckSize(w: number, h: number, insets: { left: number; right: number }): DeckSize {
  const min = Math.min(w, h)
  const portrait = h > w
  const tablet = min >= TABLET_MIN
  const u = tablet ? Math.max(1.15, Math.min(1.55, min / 600)) : Math.max(0.84, Math.min(1.1, min / 390))
  const pad = Math.round(8 * u)
  return {
    u,
    pad,
    gap: Math.round(6 * u),
    rail: Math.round((portrait ? 68 : 62) * u),
    row: Math.round(94 * u),
    tablet,
    obdRow: Math.round(76 * u),
    oneRow: !portrait || w - insets.left - insets.right - pad * 2 >= 5 * 118 * u,
  }
}
