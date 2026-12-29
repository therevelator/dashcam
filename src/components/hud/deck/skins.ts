import { TABLET_MIN } from '../../../lib/screenLayout'
import type { DialTheme } from '../dials/art'

/** fundalul, scrisul și marginea unei pastile anume */
export interface Tone {
  bg: string
  fg: string
  border?: string
  /** rama din poză, în locul fundalului (Avionics) */
  plate?: PlateKind
}

export type PlateKind = 'rec' | 'plate' | 'key'

export interface Skin {
  id: DialTheme | 'avionics'
  accent: string
  /** treapta aleasă de zoom, dacă accentul nu se vede pe butoanele închise */
  zoom?: string
  /** pictogramele din bara de comenzi */
  icon: string
  text: string
  muted: string
  ok: string
  pillBg: string
  pillBorder: string
  pillBorderW: number
  recBg: string
  /** spațiul din marginile pastilelor, în unități */
  padH?: number
  /** înălțimea pastilei; lipsă = 34 */
  pillH?: number
  /** rotunjirea pastilelor, în unități (implicit capsulă) */
  radius?: number
  /** pastila de stare cât nu înregistrează */
  stopBg?: string
  stopDot?: string
  stopText?: string
  /** colțare luminoase la pastila de stare și la meniu */
  brackets?: string
  /** butoanele din bară stau în casete */
  box?: { backgroundColor: string; borderColor: string }
  /** toate pastilele într-o singură capsulă, despărțite de linii */
  joined?: boolean
  /** scris cu majuscule */
  upper?: boolean
  /** pastilele cu culoarea lor: starea, camera, harta, expunerea, zoom-ul */
  tones?: Record<'rec' | 'cam' | 'map' | 'ev' | 'zoom', Tone>
  /** scris din segmente (leduri) */
  led?: boolean
  /** etichete mici sub pastile și butoane */
  tags?: boolean
  /** pastilele au ramă de metal din poze; asta e a celor fără tonul lor */
  plate?: PlateKind
  /** pictogramă oprită */
  off: string
}

export const SKINS: Record<DialTheme | 'avionics', Skin> = {
  slate: {
    id: 'slate',
    accent: '#ffb340',
    icon: '#e3e7e9',
    text: '#ffffff',
    muted: 'rgba(255,255,255,0.74)',
    ok: '#45dd7c',
    pillBg: 'rgba(56,66,74,0.82)',
    pillBorder: 'rgba(255,255,255,0.22)',
    pillBorderW: 1,
    recBg: 'rgba(206,44,44,0.94)',
    radius: 11,
    off: 'rgba(255,255,255,0.4)',
  },
  glass: {
    id: 'glass',
    accent: '#ffc04d',
    icon: '#ffffff',
    text: '#ffffff',
    muted: 'rgba(255,255,255,0.78)',
    ok: '#5df09a',
    pillBg: 'rgba(98,112,122,0.66)',
    pillBorder: 'rgba(255,255,255,0.5)',
    pillBorderW: 1,
    recBg: 'rgba(224,56,56,0.92)',
    joined: true,
    off: 'rgba(255,255,255,0.45)',
  },
  carbon: {
    id: 'carbon',
    accent: '#ffa630',
    icon: '#cfd8dc',
    text: '#f2f6f8',
    muted: 'rgba(205,220,226,0.76)',
    ok: '#45dd7c',
    pillBg: 'rgba(22,28,32,0.92)',
    pillBorder: 'rgba(130,146,154,0.55)',
    pillBorderW: 1.2,
    recBg: 'rgba(190,24,30,0.96)',
    radius: 8,
    stopBg: 'rgba(52,22,26,0.94)',
    stopDot: '#ff4b46',
    upper: true,
    off: 'rgba(255,255,255,0.4)',
  },
  neon: {
    id: 'neon',
    accent: '#ffb02e',
    icon: '#8fd0e0',
    text: '#e9f5f9',
    muted: 'rgba(169,214,226,0.8)',
    ok: '#4fdcf2',
    pillBg: 'rgba(12,32,44,0.9)',
    pillBorder: '#4f9fb5',
    pillBorderW: 1.2,
    recBg: 'rgba(168,24,44,0.95)',
    radius: 6,
    stopDot: '#ffb02e',
    stopText: '#ffb02e',
    brackets: '#5fe3f5',
    upper: true,
    off: 'rgba(169,214,226,0.4)',
  },
  retro: {
    id: 'retro',
    accent: '#f0a63a',
    icon: '#e6d8b4',
    text: '#f6edd4',
    muted: 'rgba(230,216,180,0.76)',
    ok: '#8fd49a',
    pillBg: 'rgba(30,64,50,0.96)',
    pillBorder: '#bfc1ba',
    pillBorderW: 2,
    recBg: 'rgba(176,28,28,0.97)',
    stopBg: 'rgba(118,28,32,0.97)',
    stopDot: '#ff5a4e',
    upper: true,
    off: 'rgba(230,216,180,0.4)',
  },
  military: {
    id: 'military',
    accent: '#ecc25a',
    icon: '#d9d6bd',
    text: '#ece8d2',
    muted: 'rgba(207,205,180,0.78)',
    ok: '#86d68c',
    pillBg: 'rgba(31,35,26,0.97)',
    pillBorder: '#868a74',
    pillBorderW: 1.2,
    recBg: 'rgba(176,28,28,0.97)',
    radius: 6,
    padH: 9,
    stopDot: '#ff5148',
    box: { backgroundColor: '#262a20', borderColor: '#7d816c' },
    upper: true,
    off: 'rgba(207,205,180,0.4)',
  },
  timemachine: {
    id: 'timemachine',
    accent: '#ffa92e',
    icon: '#24282a',
    text: '#eef1f0',
    muted: 'rgba(190,226,240,0.8)',
    ok: '#58ec84',
    pillBg: '#141717',
    pillBorder: '#3b3f3e',
    pillBorderW: 2,
    recBg: '#c4211b',
    radius: 5,
    padH: 9,
    tones: {
      rec: { bg: '#2b0b0a', fg: '#ff5a4c' },
      cam: { bg: '#0a1a24', fg: '#8fdcf8' },
      map: { bg: '#2a1a05', fg: '#ffb440' },
      ev: { bg: '#07200f', fg: '#58ec84' },
      zoom: { bg: '#2a1a05', fg: '#ffb440' },
    },
    led: true,
    tags: true,
    upper: true,
    off: 'rgba(255,255,255,0.4)',
  },
  classic: {
    id: 'classic',
    accent: '#ffab3d',
    icon: '#e4e2dc',
    text: '#eceae4',
    muted: 'rgba(214,212,206,0.76)',
    ok: '#6fd685',
    pillBg: 'rgba(14,15,17,0.95)',
    pillBorder: '#55585c',
    pillBorderW: 1.6,
    recBg: 'rgba(196,32,26,0.97)',
    radius: 5,
    padH: 10,
    stopDot: '#ff5148',
    stopText: '#ff6a5c',
    box: { backgroundColor: '#1d1f22', borderColor: '#0b0c0d' },
    upper: true,
    off: 'rgba(214,212,206,0.4)',
  },
  avionics: {
    id: 'avionics',
    accent: '#ffb03a',
    icon: '#e9e2c8',
    text: '#efe9d3',
    muted: 'rgba(222,216,190,0.78)',
    ok: '#86d68c',
    pillBg: '#5d6252',
    pillBorder: '#23261e',
    pillBorderW: 1.6,
    recBg: '#b3241b',
    radius: 4,
    padH: 14,
    tones: {
      rec: { bg: '#3a1512', fg: '#ff6f5e', plate: 'rec' },
      cam: { bg: '#5d6252', fg: '#e8dfc4', plate: 'plate' },
      map: { bg: '#3a3d35', fg: '#e8dfc4', plate: 'key' },
      ev: { bg: '#3a3d35', fg: '#e8dfc4', plate: 'key' },
      zoom: { bg: 'rgba(16,18,13,0.72)', fg: '#f0a04a' },
    },
    plate: 'key',
    upper: true,
    off: 'rgba(222,216,190,0.4)',
  },
}

/** Mărimile, dintr-un singur loc: același calcul pe telefon, Fold și tabletă, portret și landscape. */
export interface DeckSize {
  /** unitatea: 1 pe un telefon de 390 dp, mai mult pe tabletă */
  u: number
  pad: number
  gap: number
  /** grosimea barei de comenzi */
  rail: number
  /** ecran de tabletă */
  tablet: boolean
}

/** De câte ori crește HUD-ul pe tabletă; 1 pe telefon. */
export const hudScale = (w: number, h: number) => (Math.min(w, h) >= TABLET_MIN ? deckSize(w, h).u : 1)

/** La fel, pentru modul doar text: mai puțin, ca widgeturile OBD să rămână pe un rând. */
export const textScale = (w: number, h: number) => Math.min(1.35, hudScale(w, h))

export function deckSize(w: number, h: number): DeckSize {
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
    tablet,
  }
}
