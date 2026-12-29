import type { Rect } from '../dials/shapes'

/**
 * Așezarea temei Avionics, dintr-un singur calcul pentru orice ecran. Fără React: rulează și în Node
 * (tools/hud/check_avionics.mts), care verifică pe o listă de telefoane și tablete că nimic nu se suprapune.
 */
export type RailKey = 'set' | 'quick' | 'rec' | 'park' | 'photo' | 'power'

export interface Cockpit {
  portrait: boolean
  /** înălțimea plăcii de sus (cu margine sigură cu tot) */
  top: number
  /** landscape: lățimea plăcii din dreapta, cu margine sigură cu tot */
  rail: number
  /** celulele butoanelor */
  cells: Partial<Record<RailKey, Rect>>
  /** mijlocul rândului de pastile din portret */
  pillsY: number
  /** carcasa cu cele trei cadrane */
  cluster: Rect
  r: number
  dials: readonly [number, number, number]
  cy: number
  /** comutatoarele și afișajul */
  keys: Rect
  screen: Rect
  /** geamul prin care se vede imaginea */
  glass: Rect
}

export interface Edges {
  top: number
  bottom: number
  left: number
  right: number
}

/** carcasa cadranelor, din poză, în raze de cadran: lățimea, înălțimea, unde stau centrele și distanța dintre ele */
const CASE = {
  portrait: { w: 1480 / 190, h: 500 / 190, cy: 267 / 190, k: 436 / 190 },
  landscape: { w: 1348 / 170, h: 454 / 170, cy: 246 / 170, k: 383.5 / 170 },
}

/** mărimea celulei butonului REC față de celelalte */
const REC = 1.42

function cellsOf(keys: readonly RailKey[], q: Rect, portrait: boolean, most: number) {
  const total = keys.reduce((s, k) => s + (k === 'rec' ? REC : 1), 0)
  const long = portrait ? q.w : q.h
  // pe tablete butoanele rămân grupate, nu se întind pe toată placa
  const one = Math.min(long / total, most)
  let at = (portrait ? q.x : q.y) + (long - one * total) / 2
  const out: Cockpit['cells'] = {}
  for (const k of keys) {
    const s = one * (k === 'rec' ? REC : 1)
    out[k] = portrait ? { x: at, y: q.y, w: s, h: q.h } : { x: q.x, y: at, w: q.w, h: s }
    at += s
  }
  return out
}

export function cockpit({ width: W, height: H }: { width: number; height: number }, i: Edges, u: number, park: boolean, /** pastilele stau lângă decupajul camerei, iar butoanele încep de aici */ wing: { cy: number; bottom: number } | null): Cockpit {
  const portrait = H > W
  const order: RailKey[] = ['set', 'quick', 'rec', ...(park ? (['park'] as const) : []), 'photo', 'power']
  if (portrait) {
    const head = i.top + 5 * u
    const pillsY = wing ? wing.cy : head + 15 * u
    const row = wing ? wing.bottom : head + 34 * u
    const top = Math.round(row + 68 * u)
    const low = Math.max(6 * u, i.bottom - 14)
    const keysH = 58 * u
    const y = H - low - keysH
    const wide = W - i.left - i.right
    const { k, cy: at, w: kW, h: kH } = CASE.portrait
    const r = Math.min(66 * u, (wide - 24 * u) / kW)
    const w = kW * r
    const x = i.left + (wide - w) / 2
    const cluster = { x, y: y - 5 * u - kH * r, w, h: kH * r }
    const cy = cluster.y + at * r
    const c = x + w / 2
    const m = 7 * u
    const kw = 114 * u
    return {
      portrait,
      top,
      rail: 0,
      cells: cellsOf((['power', 'photo', 'rec', 'park', 'quick', 'set'] as const).filter((k) => k !== 'park' || park), { x: i.left + 3 * u, y: row, w: wide - 6 * u, h: 66 * u }, true, 84 * u),
      pillsY,
      cluster,
      r,
      dials: [c - k * r, c, c + k * r],
      cy,
      keys: { x: i.left + m, y, w: kw, h: keysH },
      screen: { x: i.left + m + kw + 5 * u, y, w: wide - 2 * m - kw - 5 * u, h: keysH },
      glass: { x: 5 * u, y: top, w: W - 10 * u, h: cluster.y + 20 * u - top },
    }
  }
  const rail = Math.round(74 * u) + i.right
  const top = Math.round(i.top + 47 * u)
  const low = Math.max(5 * u, i.bottom - 12)
  const x = i.left + 8 * u
  const room = W - rail - x
  // jumătate din lățime rămâne pentru comutatoare și afișaj
  const r = Math.min(66 * u, Math.max(40 * u, H * 0.125), (room - 280 * u) / CASE.landscape.w)
  const { k, cy: at, w: kW, h: kH } = CASE.landscape
  // carcasa iese puțin sub marginea de jos, ca în poză; cadranele rămân întregi
  const cy = H - low - 1.1 * r
  // ce rămâne liber pe tablete se împarte: carcasa nu stă lipită de margine
  const spare = W - rail - i.left - kW * r - (114 + 13 + 210) * u
  const cluster = { x: i.left + Math.max(0, Math.min(60 * u, spare * 0.6)), y: cy - at * r, w: kW * r, h: Math.min(kH * r, H - (cy - at * r)) }
  const c = cluster.x + cluster.w / 2
  const keysH = Math.min(72 * u, 2 * r)
  const y = H - low - 3 * u - keysH
  const kx = cluster.x + cluster.w + 4 * u
  const kw = 114 * u
  // pe tablete afișajul nu se întinde cât masa
  const sw = Math.min(340 * u, W - rail - kx - kw - 13 * u)
  return {
    portrait,
    top,
    rail,
    cells: cellsOf(order, { x: W - rail + 3 * u, y: Math.max(4 * u, i.top), w: 71 * u, h: H - Math.max(4 * u, i.top) - Math.max(4 * u, i.bottom - 12) }, false, 96 * u),
    pillsY: 0,
    cluster,
    r,
    dials: [c - k * r, c, c + k * r],
    cy,
    keys: { x: kx, y, w: kw, h: keysH },
    screen: { x: kx + kw + 5 * u, y, w: sw, h: keysH },
    glass: { x: i.left + 4 * u, y: top, w: W - rail - i.left - 8 * u, h: y - 8 * u - top },
  }
}

/** Unde stau semnele HUD-ului pe geam. Centrul e mijlocul ecranului: acolo e axa camerei. */
export interface Hud {
  cx: number
  cy: number
  /** raza cercului mare */
  R: number
  /** benzile de viteză și altitudine: distanța lor de centru și jumătate din înălțime */
  side: number
  half: number
  /** banda direcției: marginea de sus și jumătate din lățime */
  head: number
  headHalf: number
  /** cât se vede din scară */
  clip: Rect
}

/** înălțimea benzii de direcție, cu semnul și cifra de sub ea */
export const HEAD_H = 41

/** `down` = cât ocupă avertismentele de sub placa de sus; `map` = marginea de sus a hărții mici din stânga jos, dacă e pe ecran. */
export function hudOf(c: Cockpit, { width: W, height: H }: { width: number; height: number }, u: number, down = 0, map?: number): Hud | null {
  const { glass, cluster } = c
  const cx = W / 2
  const cy = H / 2
  const top = c.top + down + 5 * u
  const low = c.portrait ? Math.min(glass.y + glass.h, cluster.y) : glass.y + glass.h
  const room = Math.min(cx - glass.x, glass.x + glass.w - cx)
  // în landscape carcasa cadranelor urcă peste geam doar în stânga
  const fit = (bottom: number) => Math.min(room * 0.36, 104 * u, (bottom - cy - (c.portrait ? 21 : 5) * u) / 1.14, (cy - top - HEAD_H * u) / 1.16)
  const edge = cluster.x + cluster.w
  const free = fit(low)
  const R = cx - 1.36 * free < edge ? Math.max(fit(Math.min(low, cluster.y)), Math.min(free, (cx - edge) / 1.36)) : free
  // un avertisment desfăcut sau un ecran prea mic: mai bine fără HUD decât unul călcat
  if (R < 34 * u) return null
  const side = Math.min(R * 1.75, room - 55 * u)
  const head = Math.max(top, Math.min(cy - R * 1.95 - 12 * u, cy - R * 1.16 - HEAD_H * u))
  return {
    cx,
    cy,
    R,
    side,
    half: Math.min(R * 1.04, (cx - side < edge ? Math.min(low, cluster.y) : low) - cy - 5 * u, map == null ? Infinity : Math.max(24 * u, map - 5 * u - cy)),
    head,
    headHalf: Math.min(side - 6 * u, R * 1.35),
    clip: { x: cx - side + 9 * u, y: head + HEAD_H * u, w: 2 * (side - 9 * u), h: low - head - HEAD_H * u },
  }
}
