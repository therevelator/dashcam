import { useNetworkState } from 'expo-network'
import { useEffect, useMemo, useState } from 'react'
import { inRomania, type LatLon } from './geo'
import { offlineMapUrl, offlineReliefUrl, useOfflineMap, useOfflineRelief } from './offline'
import type { MapSchema, ReliefTiles } from './style'
import { ONLINE_JSON, useZones, zoneAt } from './zones'

export interface MapSource {
  kind: 'romania' | 'zone' | 'online'
  schema: MapSchema
  url?: string
  tiles?: string[]
  credit: string
}

const OSM = '© OpenStreetMap'
/** cere menționată sursa înălțimilor de pe internet */
export const RELIEF_CREDIT = ' · Mapzen DEM'
const OMT = `OpenFreeMap © OpenMapTiles · ${OSM}${RELIEF_CREDIT}`

/** înălțimi publice (Mapzen / AWS Open Data), pentru cine nu are relieful pe telefon */
const ONLINE_RELIEF: ReliefTiles = { tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], size: 256, maxzoom: 13 }

/** Înălțimile pentru umbre: fișierul de pe telefon sau internetul. Fără semnal, plăcile de pe internet doar lipsesc. */
export function useRelief(): ReliefTiles {
  const own = offlineReliefUrl(useOfflineRelief())
  return useMemo(() => (own ? { url: own, size: 512, maxzoom: 10 } : ONLINE_RELIEF), [own])
}

export function useOnline(): boolean {
  const n = useNetworkState()
  return n.isConnected !== false && n.isInternetReachable !== false
}

/**
 * De unde vine harta pentru un loc: fișierul României, apoi internetul, apoi zona descărcată.
 * null = nimic de arătat acolo. Fără loc (încă fără GPS), fișierul dacă există.
 */
export function useMapSource(at: LatLon | null): MapSource | null {
  const own = offlineMapUrl(useOfflineMap())
  const zones = useZones()
  const online = useOnline()
  const home = !at || inRomania(at)
  const zone = at && !online ? zoneAt(zones, at) : null
  return useMemo(() => {
    if (own && home) return { kind: 'romania', schema: 'own', url: own, credit: `${OSM} · Copernicus DEM © DLR, Airbus` }
    if (online) return { kind: 'online', schema: 'omt', url: ONLINE_JSON, credit: OMT }
    if (zone) return { kind: 'zone', schema: 'omt', tiles: zone.tiles, credit: OMT }
    // în afara țării fără nimic descărcat: măcar partea din fișier de lângă graniță
    return own ? { kind: 'romania', schema: 'own', url: own, credit: OSM } : null
  }, [own, home, online, zone])
}

/** Internetul care clipește nu are voie să schimbe harta de sub ochi: o ține 15 s pe cea dinainte. */
export function useSteadySource(at: LatLon | null): MapSource | null {
  const now = useMapSource(at)
  const [held, setHeld] = useState(now)
  useEffect(() => {
    if (!held || !now || held === now) return setHeld(now)
    const id = setTimeout(() => setHeld(now), held.kind === 'online' ? 15_000 : 0)
    return () => clearTimeout(id)
  }, [now, held])
  return held
}

/**
 * Harta cerută nu se poate arăta. MapLibre tace când serverul hărții nu răspunde și lasă fundalul gol: întrebăm
 * noi, cât e nevoie de el (`needed`), și mai încercăm singuri, că semnalul se întoarce.
 */
export function useMapBroken(source: MapSource | null, needed: boolean): [boolean, (b: boolean) => void] {
  const [broken, setBroken] = useState(false)
  const online = useOnline()
  useEffect(() => setBroken(false), [source, online])
  const ask = needed && source?.kind === 'online' && !broken
  useEffect(() => {
    if (!ask) return
    const stop = new AbortController()
    const late = setTimeout(() => stop.abort(), 12_000)
    let on = true
    fetch(ONLINE_JSON, { signal: stop.signal })
      .then((r) => on && !r.ok && setBroken(true))
      .catch(() => on && setBroken(true))
      .finally(() => clearTimeout(late))
    return () => {
      on = false
      clearTimeout(late)
      stop.abort()
    }
  }, [ask])
  // reîncercarea întreabă întâi serverul: harta nu se mai arată goală la fiecare 45 s
  const net = source?.kind === 'online'
  useEffect(() => {
    if (!broken) return
    let on = true
    const id = setInterval(() => {
      if (!net) return setBroken(false)
      fetch(ONLINE_JSON).then(
        (r) => on && r.ok && setBroken(false),
        () => {},
      )
    }, 45_000)
    return () => {
      on = false
      clearInterval(id)
    }
  }, [broken, net])
  return [broken, setBroken]
}
