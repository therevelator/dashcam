import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system'
import { useSyncExternalStore } from 'react'
import { notify } from './events'
import {
  type Cell,
  cellsAround,
  findCell,
  headerSize,
  indexSize,
  type MapHeader,
  matchRoad,
  parseCell,
  parseHeader,
  parseIndex,
  type RoadHit,
} from './speedMapCore'
import { t } from '../i18n'

/**
 * Harta limitelor de viteză (România, din OpenStreetMap), descărcată o dată și folosită fără internet.
 * Fișierul îl face workflow-ul „Harta limitelor” (tools/speed-map) și îl publică în release-ul de mai jos.
 * Se citesc din el doar celulele din jurul poziției (≈ 5 × 4 km fiecare), nu tot fișierul.
 */
export const SPEED_MAP_TAG = 'speed-map-ro-v1'
const FILE_NAME = 'ro-speed.bin'
const URL = `https://github.com/therevelator/dashcam/releases/download/${SPEED_MAP_TAG}/${FILE_NAME}`

const dir = new Directory(Paths.document, 'speed-map')
const mapFile = () => new File(dir, FILE_NAME)

export type SpeedMapStatus =
  | { state: 'missing' }
  | { state: 'downloading' }
  /** built = data datelor OSM (AAAALLZZ), size = octeți */
  | { state: 'ready'; built: number; size: number; ways: number }
  | { state: 'error'; message: string }

let handle: FileHandle | null = null
let header: MapHeader | null = null
const cache = new Map<number, Cell | null>()
const CACHE_MAX = 16

function closeMap() {
  try {
    handle?.close()
  } catch {}
  handle = null
  header = null
  cache.clear()
}

/** deschide fișierul și citește antetul + indexul (~100 KB); null dacă lipsește / e stricat */
function openMap(): MapHeader | null {
  if (header) return header
  const f = mapFile()
  if (!f.exists) return null
  try {
    const h = f.open(FileMode.ReadOnly)
    h.offset = 0
    const hd = parseHeader(h.readBytesSync(headerSize()))
    parseIndex(hd, h.readBytesSync(indexSize(hd.cells)))
    handle = h
    header = hd
    return hd
  } catch (e) {
    closeMap()
    console.warn('Harta limitelor', e)
    return null
  }
}

function initialStatus(): SpeedMapStatus {
  const h = openMap()
  if (!h) return mapFile().exists ? { state: 'error', message: t('Fișierul hărții e deteriorat. Descarcă harta din nou.') } : { state: 'missing' }
  return { state: 'ready', built: h.built, size: mapFile().size ?? 0, ways: h.ways }
}

let status: SpeedMapStatus = { state: 'missing' }
let statusInit = false
const listeners = new Set<() => void>()
const setStatus = (s: SpeedMapStatus) => {
  status = s
  listeners.forEach((l) => l())
}
const getStatus = () => {
  if (!statusInit) {
    statusInit = true
    status = initialStatus()
  }
  return status
}

export function useSpeedMapStatus(): SpeedMapStatus {
  return useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, getStatus)
}

export const speedMapReady = () => getStatus().state === 'ready'

/** Descarcă (sau actualizează) harta. Cea veche rămâne până vine toată cea nouă. */
export async function downloadSpeedMap(): Promise<boolean> {
  const before = getStatus()
  if (before.state === 'downloading') return false
  setStatus({ state: 'downloading' })
  const tmp = new File(Paths.cache, `speed-map-${Date.now()}.bin`)
  try {
    const f = await File.downloadFileAsync(URL, tmp)
    if (!f.exists || (f.size ?? 0) < 1024) throw new Error(t('fișierul descărcat e gol'))
    // verificăm antetul înainte să înlocuim harta bună
    const h = f.open(FileMode.ReadOnly)
    try {
      parseHeader(h.readBytesSync(headerSize()))
    } finally {
      h.close()
    }
    closeMap()
    if (!dir.exists) dir.create({ intermediates: true })
    const dest = mapFile()
    if (dest.exists) dest.delete()
    f.moveSync(dest)
    statusInit = false
    setStatus(getStatus())
    return true
  } catch (e) {
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
    const msg = (e as Error).message ?? String(e)
    if (before.state === 'ready') {
      setStatus(before)
      throw new Error(/404|not found/i.test(msg) ? t('Nu e publicată o hartă nouă.') : msg)
    }
    setStatus({
      state: 'error',
      message: /404|not found/i.test(msg) ? t('Harta nu e publicată încă (workflow-ul „Harta limitelor”).') : msg,
    })
    return false
  }
}

let lastAuto = 0
/**
 * Harta e pornită dar lipsește de pe telefon: o descarcă singură (o dată la 10 minute dacă nu merge).
 * Înainte se descărca doar din Setări, iar fără ea funcția nu făcea nimic, fără niciun semn.
 */
export function ensureSpeedMap() {
  const s = getStatus()
  if (s.state === 'ready' || s.state === 'downloading') return
  if (Date.now() - lastAuto < 10 * 60_000) return
  lastAuto = Date.now()
  notify(t('Descarc harta limitelor de viteză (~19 MB)…'))
  void downloadSpeedMap().then((ok) => {
    if (ok) notify(t('Harta limitelor de viteză e pe telefon'))
    else {
      const st = getStatus()
      notify(t('Harta limitelor nu s-a descărcat: {0}', { 0: st.state === 'error' ? st.message : t('eroare') }), 'error')
    }
  })
}

/** ultima potrivire (pentru verificarea din Setări și diagnostic) */
export interface LastMatch {
  at: number
  lat: number
  lon: number
  accuracy: number | null
  hit: RoadHit | null
}
let lastMatch: LastMatch | null = null
const matchListeners = new Set<() => void>()
export function setLastMatch(m: LastMatch) {
  lastMatch = m
  matchListeners.forEach((l) => l())
}
export function useLastMatch(): LastMatch | null {
  return useSyncExternalStore(
    (l) => {
      matchListeners.add(l)
      return () => matchListeners.delete(l)
    },
    () => lastMatch,
  )
}

export function deleteSpeedMap() {
  closeMap()
  try {
    if (dir.exists) dir.delete()
  } catch {}
  setStatus({ state: 'missing' })
}

async function loadCell(h: MapHeader, cy: number, cx: number): Promise<Cell | null> {
  const key = cy * 100_000 + cx
  if (cache.has(key)) {
    const c = cache.get(key)!
    // LRU: o mutăm la coadă
    cache.delete(key)
    cache.set(key, c)
    return c
  }
  const i = findCell(h, cy, cx)
  let cell: Cell | null = null
  if (i >= 0 && handle) {
    handle.offset = h.index[i * 4 + 2]
    const bytes = await handle.readBytes(h.index[i * 4 + 3])
    cell = parseCell(cy, cx, bytes)
  }
  cache.set(key, cell)
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
  return cell
}

// citirile pe același FileHandle trebuie să fie una după alta
let queue: Promise<unknown> = Promise.resolve()

/**
 * Drumul pe care pare să fie poziția dată, cu limita pe sensul de mers.
 * `maxDist` = cât de departe poate fi drumul (după precizia GPS-ului).
 */
export function lookupRoad(
  lat: number,
  lon: number,
  heading: number | null,
  maxDist: number,
  preferWay = 0,
  skipService = false,
): Promise<RoadHit | null> {
  const run = async () => {
    const h = openMap()
    if (!h) return null
    const cells: Cell[] = []
    for (const [y, x] of cellsAround(lat, lon, h.cellDeg, maxDist + 10)) {
      const c = await loadCell(h, y, x)
      if (c) cells.push(c)
    }
    return matchRoad(cells, h.cellDeg, lat, lon, heading, maxDist, preferWay, skipService)
  }
  const p = queue.then(run, run)
  queue = p.catch(() => null)
  return p
}

/** „12.12.2026” din AAAALLZZ */
export const formatBuilt = (d: number) =>
  `${String(d % 100).padStart(2, '0')}.${String(Math.floor(d / 100) % 100).padStart(2, '0')}.${Math.floor(d / 10000)}`
