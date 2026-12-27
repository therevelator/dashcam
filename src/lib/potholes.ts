import { File, Paths } from 'expo-file-system'
import { N_ } from '../i18n'
import { POTHOLE_MIN_G } from './potholeDetector'

/**
 * Harta gropilor: fiecare șoc vertical la mers (din accelerometru) cu locul din GPS.
 * Gropile la mai puțin de MERGE_M una de alta sunt aceeași groapă: crește numărul de treceri
 * și păstrăm șocul cel mai mare. Un JSON mic în Documente, doar pe telefon.
 */
export interface Pothole {
  lat: number
  lon: number
  /** cel mai mare șoc vertical măsurat, în g */
  g: number
  /** de câte ori am trecut prin ea */
  n: number
  first: number
  last: number
  /** viteza la șocul cel mai mare, km/h (lipsește la gropile vechi) */
  kmh?: number
  /** viteza la fiecare trecere, ultimele 10 (km/h, g, timp) */
  hits?: [number, number, number][]
}

const MERGE_M = 15
const MAX = 5000
const file = () => new File(Paths.document, 'potholes.json')

let cache: Pothole[] | null = null
/** ce se arată din cache */
let shown: Pothole[] | null = null
const listeners = new Set<() => void>()

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const r = Math.PI / 180
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** mică / medie / mare după șocul vertical */
export const potholeLevel = (g: number): 0 | 1 | 2 => (g >= 1.6 ? 2 : g >= 1 ? 1 : 0)
export const POTHOLE_LABELS = [N_('mică'), N_('medie'), N_('mare')] as const

/** gropile prin care s-a trecut între from și to (ms epoch): după trecerile salvate sau prima/ultima trecere */
export function potholesIn(list: readonly Pothole[], from: number, to: number): Pothole[] {
  return list.filter(
    (p) =>
      (p.hits?.some((h) => h[2] >= from && h[2] <= to) ?? false) ||
      (p.first >= from && p.first <= to) ||
      (p.last >= from && p.last <= to),
  )
}

export function potholesBetween(from: number, to: number): Pothole[] {
  return potholesIn(listPotholes(), from, to)
}

/** Gropile adevărate. Cele vechi, sub pragul de acum, rămân în fișier, dar nu se arată și nu se numără. */
export function listPotholes(): Pothole[] {
  return (shown ??= allPotholes().filter((p) => p.g >= POTHOLE_MIN_G))
}

/**
 * Câte gropi arată un drum: contorul salvat, fără cele ascunse de listPotholes. Drumurile vechi au
 * numărat orice vibrație.
 */
export const tripPotholes = (t: { start: number; end: number; potholes?: number }): number =>
  t.potholes ? Math.min(t.potholes, potholesBetween(t.start, t.end).length) : 0

/** Textul unui eveniment vechi din jurnal, „Groapă mică (0.45 g)”, sub pragul de acum. */
export const isWeakPotholeText = (text: string): boolean => {
  const g = /\((\d+(?:[.,]\d+)?) g\)/.exec(text)
  return g != null && parseFloat(g[1].replace(',', '.')) < POTHOLE_MIN_G
}

function allPotholes(): Pothole[] {
  if (cache) return cache
  try {
    const f = file()
    cache = f.exists ? (JSON.parse(f.textSync()) as Pothole[]) : []
  } catch {
    cache = []
  }
  return cache
}

function save(list: Pothole[]) {
  cache = list
  shown = null
  try {
    file().writeSync(JSON.stringify(list))
  } catch (e) {
    console.warn('Gropile nu au putut fi salvate', e)
  }
  listeners.forEach((l) => l())
}

/** O groapă nouă sau încă o trecere prin una cunoscută. Întoarce groapa (cu n actualizat). */
export function addPothole(lat: number, lon: number, g: number, kmh?: number): Pothole {
  const list = allPotholes().slice()
  const t = Date.now()
  // căutăm de la coadă: cele recente sunt cel mai probabil pe drumul de acum
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i]
    if (p.g < POTHOLE_MIN_G) continue
    if (Math.abs(p.lat - lat) > 0.0003 || Math.abs(p.lon - lon) > 0.0005) continue
    if (hav(p.lat, p.lon, lat, lon) > MERGE_M) continue
    // aceeași trecere (șocurile de la roțile din față și din spate): nu numărăm de două ori
    const sameRun = t - p.last < 20_000
    const hits = [...(p.hits ?? []), [Math.round(kmh ?? -1), +g.toFixed(2), t] as [number, number, number]].slice(-10)
    const q: Pothole = {
      ...p,
      g: Math.max(p.g, g),
      kmh: g > p.g && kmh != null ? Math.round(kmh) : p.kmh,
      n: sameRun ? p.n : p.n + 1,
      last: t,
      hits,
    }
    list.splice(i, 1)
    list.push(q)
    save(list)
    return q
  }
  const q: Pothole = {
    lat: +lat.toFixed(6),
    lon: +lon.toFixed(6),
    g: +g.toFixed(2),
    n: 1,
    first: t,
    last: t,
    ...(kmh != null ? { kmh: Math.round(kmh), hits: [[Math.round(kmh), +g.toFixed(2), t] as [number, number, number]] } : {}),
  }
  list.push(q)
  if (list.length > MAX) list.splice(0, list.length - MAX)
  save(list)
  return q
}

export function deletePotholesNear(lat: number, lon: number, m = MERGE_M) {
  save(allPotholes().filter((p) => hav(p.lat, p.lon, lat, lon) > m))
}

/** șterge exact o groapă (cea atinsă pe hartă) */
export function deletePothole(p: Pothole) {
  save(allPotholes().filter((x) => !(x.lat === p.lat && x.lon === p.lon && x.first === p.first)))
}

export function clearPotholes() {
  save([])
}

export function onPotholesChanged(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
