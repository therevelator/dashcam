import { navNative } from '../../../modules/offline-nav/src'
import { lang } from '../../i18n'
import { debugLog } from '../debugLog'
import type { LatLon } from '../map/geo'
import { onNavDrop, savedNavFile } from '../map/offline'
import { type Leg, type Mode, metres, NEAR_M, NoRoute, type Plan, readGround, readRoutes } from './core'
import base from './valhalla.json'

/** Motorul de rute: deschide fișierul de pe telefon și cere rutele. Fără internet. */

/** fișierul deschis acum */
let open: string | null = null
onNavDrop(() => {
  open = null
  void navNative?.close().catch(() => {})
})

/** build-ul are motorul (un build mai vechi nu îl are) */
export const navSupported = () => !!navNative
export const navReady = () => !!navNative && !!savedNavFile()

/** calea fișierului de rute, fără file:// */
export const navPath = () => {
  const saved = savedNavFile()
  return saved && decodeURIComponent(saved.file.uri.replace(/^file:\/\//, ''))
}

async function ready() {
  const path = navPath()
  if (!navNative || !path) throw new Error('nav')
  if (open !== path) {
    // prima dată durează câteva secunde
    const tiles = path.replace(/\.tar$/, '')
    const t0 = Date.now()
    await navNative.unpack(path, tiles)
    await navNative.open(JSON.stringify({ ...base, mjolnir: { ...base.mjolnir, tile_dir: tiles } }))
    open = path
    debugLog('I', 'navigație', `motorul de rute deschis în ${Date.now() - t0} ms`)
  }
  return navNative
}

/** Offroad = forestierele sunt la fel de bune ca drumurile. Pe jos intră și potecile grele (SAC 3), cu avertizare. */
const options = (mode: Mode, offroad: boolean) =>
  mode === 'pedestrian' ? { max_hiking_difficulty: 3, use_tracks: 1 } : offroad ? { use_tracks: 1, service_penalty: 0 } : {}

async function routes(from: LatLon, to: LatLon, mode: Mode, offroad: boolean, alternates: number, heading: number | null): Promise<Leg[]> {
  const n = await ready()
  const costing_options = { [mode]: options(mode, offroad) }
  const start = { lat: from.lat, lon: from.lon, ...(mode === 'auto' && heading != null && { heading: Math.round(heading), heading_tolerance: 60 }) }
  const found = readRoutes(
    await n.route(JSON.stringify({ locations: [start, { lat: to.lat, lon: to.lon }], costing: mode, costing_options, alternates, units: 'kilometers', language: lang() === 'ro' ? 'ro-RO' : 'en-US' })),
    mode,
  )
  return Promise.all(
    found.map(async ({ leg, shape }) => {
      // peste 200 km motorul nu mai răspunde; atunci spunem că nu știm
      if (leg.m > 190_000 || leg.pts.length > 15_000) return leg
      try {
        const ground = await n.attributes(JSON.stringify({ encoded_polyline: shape, shape_match: 'walk_or_snap', costing: mode, costing_options, filters: { attributes: ['edge.length', 'edge.use', 'edge.sac_scale'], action: 'include' } }))
        return { ...leg, ...readGround(ground) }
      } catch {
        return leg
      }
    }),
  )
}

/** un „nu există drum” nu e o defecțiune: celelalte variante rămân */
const none = (e: unknown): Leg[] => {
  debugLog('W', 'navigație', 'fără rută', e)
  if (e instanceof NoRoute) return []
  throw e
}

/** peste atât nu are rost să propunem mersul pe jos */
const FOOT_KM = 40

/** Toate variantele până la un loc: cu mașina, cu mașina și apoi pe jos, doar pe jos. */
export async function findPlans(from: LatLon, to: LatLon, offroad: boolean, heading: number | null): Promise<Plan[]> {
  const t0 = Date.now()
  const cars = await routes(from, to, 'auto', offroad, 2, heading).catch(none)
  const out: Plan[] = []
  for (const [i, car] of cars.entries()) {
    const end = car.pts[car.pts.length - 1]
    const gap = metres(end, to)
    if (gap <= NEAR_M) {
      out.push({ id: `car${i}`, kind: 'car', legs: [car], gap })
      continue
    }
    const [walk] = await routes(end, to, 'pedestrian', offroad, 0, null).catch(none)
    if (walk) out.push({ id: `carfoot${i}`, kind: 'carfoot', legs: [car, walk], gap: metres(walk.pts[walk.pts.length - 1], to) })
    else out.push({ id: `car${i}`, kind: 'car', legs: [car], gap })
  }
  if (metres(from, to) < FOOT_KM * 1000) {
    const [foot] = await routes(from, to, 'pedestrian', offroad, 0, null).catch(none)
    if (foot) out.push({ id: 'foot', kind: 'foot', legs: [foot], gap: metres(foot.pts[foot.pts.length - 1], to) })
  }
  debugLog('I', 'navigație', `${out.length} variante în ${Date.now() - t0} ms`)
  return out
}

/** Drumul de acum până la capătul aceleiași bucăți, după ce ai ieșit de pe rută. */
export const reroute = (from: LatLon, to: LatLon, mode: Mode, offroad: boolean, heading: number | null) => routes(from, to, mode, offroad, 0, heading).then((l) => l[0])
