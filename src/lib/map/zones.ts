import { OfflineManager, type OfflinePack, type OfflinePackStatus } from '@maplibre/maplibre-react-native'
import { useSyncExternalStore } from 'react'
import { t as tr } from '../../i18n'
import { type Box, inBox, type LatLon, tileCount } from './geo'

/**
 * Zone din alte țări, descărcate din OpenFreeMap și ținute de MapLibre. Fără grade de forestier și
 * fără curbe de nivel. OpenFreeMap permite cel mult 3000 de plăci și 50 MB pe descărcare, pornită de om.
 */
/** harta lumii de la OpenFreeMap, folosită și online */
export const ONLINE_JSON = 'https://tiles.openfreemap.org/planet'
/** puțin sub limită: pachetul ia și câteva plăci de relief ale stilului lor */
const MAX_TILES = 2900
const MAX_BYTES = 50e6
/** la 14 se opresc datele; de acolo harta doar le mărește */
const ZOOM: [number, number] = [6, 14]
/** stilul lor cere aceleași plăci ca al nostru; pachetul le ține după adresă */
const PACK_STYLE = 'https://tiles.openfreemap.org/styles/liberty'

export interface Zone {
  id: string
  name: string
  box: Box
  created: number
  /** șablonul plăcilor din ziua descărcării: serverul îl schimbă săptămânal, iar offline e bun doar acesta */
  tiles: string[]
  /** 0–100 */
  percent: number
  bytes: number
  done: boolean
  error: string | null
}

let zones: Zone[] = []
let loaded = false
const listeners = new Set<() => void>()
const emit = (next: Zone[]) => {
  zones = next
  listeners.forEach((l) => l())
}
const patch = (id: string, p: Partial<Zone>) => emit(zones.map((z) => (z.id === id ? { ...z, ...p } : z)))

const onStatus = (pack: OfflinePack, s: OfflinePackStatus) => {
  patch(pack.id, { percent: s.percentage, bytes: s.completedResourceSize, done: s.state === 'complete', error: null })
  if (s.state !== 'complete' && s.completedResourceSize > MAX_BYTES) {
    void pack.pause()
    patch(pack.id, { error: tr('Zona trece de 50 MB. Alege una mai mică.') })
  }
}
const onError = (pack: OfflinePack, e: { message: string }) => patch(pack.id, { error: e.message })

async function load() {
  if (loaded) return
  loaded = true
  try {
    // limita e pentru toate zonele la un loc, nu pentru una
    OfflineManager.setTileCountLimit(MAX_TILES * 20)
    const packs = await OfflineManager.getPacks()
    const next = await Promise.all(
      packs.map(async (p): Promise<Zone> => {
        const m = p.metadata as { name?: string; tiles?: string[]; created?: number }
        const s = await p.status()
        return { id: p.id, name: m.name ?? '', tiles: m.tiles ?? [], created: m.created ?? 0, box: p.bounds, percent: s.percentage, bytes: s.completedResourceSize, done: s.state === 'complete', error: null }
      }),
    )
    emit(next.sort((a, b) => b.created - a.created))
    for (const p of packs) if (!next.find((z) => z.id === p.id)?.done) await OfflineManager.addListener(p.id, onStatus, onError)
  } catch (e) {
    loaded = false
    console.warn('Zonele hărții', e)
  }
}

export function useZones(): Zone[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      void load()
      return () => listeners.delete(l)
    },
    () => zones,
  )
}

export const zoneAt = (all: readonly Zone[], p: LatLon) => all.find((z) => z.done && z.tiles.length > 0 && inBox(p, z.box)) ?? null

/** Încape într-o singură descărcare? */
export const zoneFits = (box: Box) => tileCount(box, ...ZOOM) <= MAX_TILES

export async function downloadZone(name: string, box: Box): Promise<void> {
  await load()
  const r = await fetch(ONLINE_JSON)
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const { tiles } = (await r.json()) as { tiles: string[] }
  const created = Date.now()
  const pack = await OfflineManager.createPack({ mapStyle: PACK_STYLE, bounds: box, minZoom: ZOOM[0], maxZoom: ZOOM[1], metadata: { name, tiles, created } }, onStatus, onError)
  if (!zones.some((z) => z.id === pack.id)) emit([{ id: pack.id, name, tiles, created, box, percent: 0, bytes: 0, done: false, error: null }, ...zones])
}

export async function resumeZone(id: string) {
  await (await OfflineManager.getPack(id)).resume()
}

export async function deleteZone(id: string) {
  OfflineManager.removeListener(id)
  await OfflineManager.deletePack(id)
  emit(zones.filter((z) => z.id !== id))
}
