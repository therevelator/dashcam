import { listJournals, readJournal } from './journal'
import { acceptPoint, type TrailPoint } from './offroadCore'
import { samplesBetween } from './track'
import { listTrips, liveTrip } from './trip'

/**
 * Drumul pe care ai venit, în afara modului Offroad: călătoria de acum sau, dacă tocmai s-a încheiat,
 * ultima. Aceleași puncte ca în Călătorii, doar citite.
 */
const RECENT_MS = 12 * 3600_000

/** tabloul crește pe loc cât e același drum, ca harta să nu primească de fiecare dată toate punctele */
let kept: { start: number; read: number; pts: TrailPoint[] } | null = null

function recent(): { start: number; id?: string } | null {
  const live = liveTrip()
  if (live) return { start: live.start }
  const fresh = (x: { end: number; offroad?: boolean }) => !x.offroad && Date.now() - x.end < RECENT_MS
  const trip = listTrips().filter(fresh).sort((a, b) => b.end - a.end)[0]
  if (trip) return { start: trip.start }
  return null
}

export function tripTrack(): readonly TrailPoint[] {
  const from = recent()
  if (!from) return []
  if (kept?.start !== from.start) kept = { start: from.start, read: from.start - 1, pts: [] }
  const k = kept
  const add = (p: TrailPoint, spd: number | null) => {
    if (acceptPoint(k.pts[k.pts.length - 1], p, null, spd)) k.pts.push(p)
  }
  for (const s of samplesBetween(k.read + 1, Date.now())) {
    add({ lat: s.lat, lon: s.lon, alt: Number.isFinite(s.alt) ? s.alt : null, t: s.t }, s.spd)
    k.read = s.t
  }
  // aplicația repornită între timp: punctele nu mai sunt în memorie, dar jurnalul le are
  if (!k.pts.length && !liveTrip()) {
    const item = listJournals().find((x) => !x.offroad && Math.abs(x.start - from.start) < 60_000)
    const j = item && readJournal(item.id)
    for (const [t, lat, lon, spd, alt] of j?.route ?? []) add({ lat, lon, alt: alt > -9999 ? alt : null, t: j!.start + t }, spd)
  }
  return k.pts
}
