import { navNative } from '../../../modules/offline-nav/src'
import type { LatLon } from '../map/geo'
import { savedNavFile } from '../map/offline'
import { askedHouse, findHouse, foldText, metres, type Place, type PlaceKind, readPlace, readTrail, searchPlaces, type Trail } from './core'
import { navPath } from './engine'

/** Textele din fișierul de rute: se citesc la prima nevoie și rămân în memorie cât e aceeași versiune. */
interface Texts {
  v: string
  places: string
  /** ce se arată peste imaginea camerei, gata citite */
  sights: Place[]
  trails: Trail[]
}
let kept: Texts | null = null
let loading: Promise<Texts | null> | null = null

/** ce se arată peste imaginea camerei; străzile, benzinăriile și spitalele nu */
const SIGHTS = new Set<PlaceKind>(['peak', 'hill', 'lake', 'refuge', 'hut', 'pass', 'waterfall', 'cave', 'castle', 'monastery', 'view', 'camp', 'spring', 'city', 'town', 'village'])

async function load(): Promise<Texts | null> {
  const file = savedNavFile()
  const path = navPath()
  if (!file?.v.places || !file.v.trails || !path || !navNative) return null
  if (kept?.v === file.v.version) return kept
  const [places, trails] = await Promise.all([file.v.places, file.v.trails].map(([at, n]) => navNative!.readText(path, at, n)))
  const sights: Place[] = []
  for (let a = 0; a < places.length; ) {
    const b = places.indexOf('\n', a)
    const row = places.slice(a, b)
    a = b + 1
    const kind = row.split('\t', 3)[2] as PlaceKind
    // străzile sunt ultimele și cele mai multe
    if (kind === 'street' || b < 0) break
    if (SIGHTS.has(kind)) sights.push(readPlace(row))
  }
  kept = { v: file.v.version, places, sights, trails: trails.split('\n').map(readTrail).filter((t): t is Trail => !!t) }
  return kept
}
/** Pregătește textele; ce urmează mai jos le are abia după. */
export const loadPlaces = () => (loading ??= load().finally(() => (loading = null)))

/** Textele sau eroare: un fișier care nu se citește nu are voie să se vadă ca „nu am găsit nimic”. */
async function texts(): Promise<Texts> {
  const t = await loadPlaces()
  if (!t) throw new Error('places')
  return t
}

/** cum a mers cu numărul casei: găsit, unul vecin, niciunul pe stradă, sau fișierul e dinainte să aibă numere */
export interface HouseAnswer {
  asked: string
  how: 'exact' | 'near' | 'none' | 'old'
}

export async function findPlaces(query: string, from: LatLon | null): Promise<{ list: Place[]; house: HouseAnswer | null }> {
  const list = searchPlaces((await texts()).places, query, from)
  const asked = askedHouse(query, list[0])
  if (!asked) return { list, house: null }
  const file = savedNavFile()
  const path = navPath()
  if (!file?.v.houses || !path || !navNative) return { list, house: { asked, how: 'old' } }
  const start = file.v.houses[0]
  const name = foldText(list[0].name)
  const streets = list.filter((p) => foldText(p.name) === name).slice(0, 12)
  const rows = await Promise.all(streets.map(async (p) => ({ p, list: p.houses ? await navNative!.readText(path, start + p.houses[0], p.houses[1]) : '' })))
  const { exact, near, away } = findHouse(rows, asked)
  if (exact.length) return { list: [...exact, ...away, ...list], house: { asked, how: 'exact' } }
  if (near) return { list: [near, ...away, ...list], house: { asked, how: 'near' } }
  return { list: [list[0], ...away, ...list.slice(1)], house: { asked, how: 'none' } }
}
  return near ? { list: [near, ...list], house: { asked, how: 'near' } } : { list, house: { asked, how: 'none' } }
}

/** Locurile la cel mult ~25 km; aruncă eroare dacă fișierul nu se poate citi. */
export async function placesAround(at: LatLon): Promise<Place[]> {
  const t = await texts()
  const dLon = 0.23 / Math.cos((at.lat * Math.PI) / 180)
  return t.sights.filter((p) => Math.abs(p.lat - at.lat) < 0.23 && Math.abs(p.lon - at.lon) < dLon)
}

/** Traseele marcate, cele mai apropiate primele. */
export async function findTrails(at: LatLon | null, match: (t: Trail) => boolean, limit = 30): Promise<Trail[]> {
  const list = (await texts()).trails.filter(match)
  if (at) {
    const d = new Map(list.map((t) => [t, metres(at, t)]))
    list.sort((a, b) => d.get(a)! - d.get(b)!)
  }
  return list.slice(0, limit)
}
