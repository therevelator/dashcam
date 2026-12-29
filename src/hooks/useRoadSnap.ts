import { useEffect, useMemo, useReducer } from 'react'
import type { LatLon } from '../lib/map/geo'
import { ownFile, roadTile } from '../lib/map/roadTiles'
import { RoadSnap, SnapLine } from '../lib/map/roadSnap'
import type { MapSource } from '../lib/map/source'

/** puncte puse pe drum la rând, cât să nu se simtă pe ecran */
const STEP = 400

/** hărțile care așteaptă o placă */
const waiting = new Set<() => void>()
const tileCame = () => waiting.forEach((f) => f())
function useTiles() {
  const [n, again] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    waiting.add(again)
    return () => void waiting.delete(again)
  }, [])
  return [n, again] as const
}

/**
 * Drumurile hărții care se vede: fișierul României sau internetul. null = nu se pot citi, că zonele descărcate stau
 * în memoria motorului hărții; acolo linia rămâne cea măsurată.
 */
function readerOf({ kind, url }: MapSource) {
  const own = ownFile(url)
  if (!own && kind !== 'online') return null
  return { from: own ?? 'net', read: (x: number, y: number) => roadTile(own, x, y, tileCame) }
}

/** același drum pe două hărți (busolă și ecran întreg) se calculează o singură dată */
const lines = new WeakMap<readonly LatLon[], { from: string; line: SnapLine }>()

/**
 * Punctele unui drum mers, puse pe drumul din hartă: rezultatul are câte un rând pentru fiecare punct gata, în ordine.
 * Pentru restul se desenează punctul măsurat. Tabloul crește pe loc.
 */
export function useSnappedLine(source: MapSource, pts: readonly LatLon[]): readonly [number, number][][] {
  const [, again] = useTiles()
  const line = useMemo(() => {
    const roads = readerOf(source)
    if (!roads || !pts.length) return null
    const had = lines.get(pts)
    if (had?.from === roads.from) return had.line
    const made = new SnapLine(pts, roads.read)
    lines.set(pts, { from: roads.from, line: made })
    return made
  }, [source, pts])
  // fără listă de dependențe: după fiecare bucată urmează alta, până se termină punctele sau lipsește o placă
  useEffect(() => {
    if (!line || line.at.length >= pts.length) return
    const id = setTimeout(() => {
      const had = line.at.length
      line.run(STEP)
      if (line.at.length > had) again()
    }, 0)
    return () => clearTimeout(id)
  })
  return line?.at ?? NONE
}

/** Locul mașinii pe hartă, pus pe drum la fel ca linia. */
export function useSnappedPos(source: MapSource, pos: LatLon | null, heading: number | null): LatLon | null {
  const [tiles] = useTiles()
  const snap = useMemo(() => {
    const roads = readerOf(source)
    return roads && new RoadSnap(roads.read)
  }, [source])
  return useMemo(
    () => (pos && snap?.next(pos, heading)) || pos,
    // direcția se schimbă des și pe loc: contează cea de la ultima poziție
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snap, pos, tiles],
  )
}

const NONE: [number, number][][] = []
