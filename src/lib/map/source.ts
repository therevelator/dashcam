import { useNetworkState } from 'expo-network'
import { useEffect, useMemo, useState } from 'react'
import { inRomania, type LatLon } from './geo'
import { offlineMapUrl, useOfflineMap } from './offline'
import type { MapSchema } from './style'
import { ONLINE_JSON, useZones, zoneAt } from './zones'

export interface MapSource {
  kind: 'romania' | 'zone' | 'online'
  schema: MapSchema
  url?: string
  tiles?: string[]
  credit: string
}

const OSM = '© OpenStreetMap'
const OMT = `OpenFreeMap © OpenMapTiles · ${OSM}`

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
