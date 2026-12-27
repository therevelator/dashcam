import { useEffect, useRef, useState } from 'react'
import type { GpsFix } from './useLocation'
import { lookupRoad, setLastMatch, useSpeedMapStatus } from '../lib/speedMap'
import type { RoadHit } from '../lib/speedMapCore'

export interface MapLimit {
  /** km/h; 0 = drumul e găsit, dar limita nu se știe (ex. bretele fără semn în hartă) */
  limit: number
  /** limita e pusă în hartă (altfel e cea legală pentru tipul drumului) */
  explicit: boolean
  cls: string
  urban: boolean
  oneway: boolean
  wayId: number
  /** de când e limita asta, ms */
  since: number
}

/** fără drum găsit atâta timp (tunel, GPS slab): uităm limita */
const HOLD_MS = 15_000
/** schimbăm drumul doar dacă celălalt iese câștigător de atâtea ori la rând (nu sărim pe paralele) */
const SWITCH_HITS = 2
/** sub viteza asta direcția GPS nu e de încredere */
const MIN_HEADING_MPS = 2.5
/**
 * Peste ~40 km/h nu suntem pe un drum de serviciu (curte de fabrică, parcare): limita lui de 5 nu
 * trebuie să ajungă pe drumul de lângă el
 */
const MAX_SERVICE_MPS = 11

const toRad = (d: number) => (d * Math.PI) / 180
function bearing(aLat: number, aLon: number, bLat: number, bLon: number) {
  const y = Math.sin(toRad(bLon - aLon)) * Math.cos(toRad(bLat))
  const x = Math.cos(toRad(aLat)) * Math.sin(toRad(bLat)) - Math.sin(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.cos(toRad(bLon - aLon))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}
function distM(aLat: number, aLon: number, bLat: number, bLon: number) {
  const k = Math.cos(toRad((aLat + bLat) / 2))
  return Math.hypot((aLat - bLat) * 111_320, (aLon - bLon) * 111_320 * k)
}

/**
 * Limita de viteză a drumului pe care mergi, din harta descărcată (fără cameră, merge și noaptea,
 * și fără internet). Se recalculează la fiecare fix GPS (~1/s).
 */
export function useMapSpeedLimit(fix: GpsFix | null, enabled: boolean): MapLimit | null {
  const mapStatus = useSpeedMapStatus()
  const ready = enabled && mapStatus.state === 'ready'
  const [cur, setCur] = useState<MapLimit | null>(null)
  const curRef = useRef<MapLimit | null>(null)
  const lastHit = useRef(0)
  const cand = useRef<{ wayId: number; hits: number }>({ wayId: 0, hits: 0 })
  const busy = useRef(false)
  const prevPos = useRef<{ lat: number; lon: number } | null>(null)

  const apply = (v: MapLimit | null) => {
    curRef.current = v
    setCur(v)
  }

  useEffect(() => {
    if (!ready) {
      apply(null)
      prevPos.current = null
    }
  }, [ready])

  useEffect(() => {
    if (!ready) return
    const now = Date.now()
    if (!fix) {
      if (curRef.current && now - lastHit.current > HOLD_MS) apply(null)
      return
    }
    if (busy.current) return
    // direcția: din GPS dacă mergem; altfel din ultimele două poziții, dacă ne-am mișcat destul
    let heading: number | null = null
    const moving = fix.speed != null && fix.speed >= MIN_HEADING_MPS
    if (moving && fix.heading != null) heading = fix.heading
    const pp = prevPos.current
    if (pp && distM(pp.lat, pp.lon, fix.latitude, fix.longitude) >= 8) {
      if (heading == null && moving) heading = bearing(pp.lat, pp.lon, fix.latitude, fix.longitude)
      prevPos.current = { lat: fix.latitude, lon: fix.longitude }
    } else if (!pp) prevPos.current = { lat: fix.latitude, lon: fix.longitude }
    const maxDist = Math.max(20, Math.min(45, (fix.accuracy ?? 15) * 1.5))
    const prefer = curRef.current?.wayId ?? 0
    busy.current = true
    lookupRoad(fix.latitude, fix.longitude, heading, maxDist, prefer, (fix.speed ?? 0) > MAX_SERVICE_MPS)
      .then((hit: RoadHit | null) => {
        const t = Date.now()
        setLastMatch({ at: t, lat: fix.latitude, lon: fix.longitude, accuracy: fix.accuracy, hit })
        const c = curRef.current
        if (!hit) {
          if (c && (t - lastHit.current > HOLD_MS || (c.cls === 'service' && (fix.speed ?? 0) > MAX_SERVICE_MPS))) apply(null)
          return
        }
        lastHit.current = t
        const next = (since: number): MapLimit => ({
          limit: hit.limit,
          explicit: hit.explicit,
          cls: hit.cls,
          urban: hit.urban,
          oneway: hit.oneway,
          wayId: hit.wayId,
          since,
        })
        if (c && hit.wayId === c.wayId) {
          cand.current = { wayId: 0, hits: 0 }
          // același drum, dar sensul s-a schimbat (limite diferite pe sens) sau datele s-au schimbat
          if (hit.limit !== c.limit || hit.explicit !== c.explicit) apply(next(t))
          return
        }
        const k = cand.current
        const hits = k.wayId === hit.wayId ? k.hits + 1 : 1
        cand.current = { wayId: hit.wayId, hits }
        if (!c || hits >= SWITCH_HITS) {
          cand.current = { wayId: 0, hits: 0 }
          // alt drum cu aceeași limită: nu „repornim” afișajul
          apply(c && c.limit === hit.limit && c.explicit === hit.explicit ? { ...next(c.since) } : next(t))
        }
      })
      .catch((e) => console.warn('Limita din hartă', e))
      .finally(() => {
        busy.current = false
      })
  }, [fix, ready])

  return ready ? cur : null
}
