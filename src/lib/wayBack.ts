import { listJournals, readJournal } from './journal'
import { currentTrail, loadOffroad, readTrail, savedTrails } from './offroad'
import { acceptPoint, distM, type TrailPoint } from './offroadCore'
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

/** cât de vechi poate fi capătul ultimului drum: o noapte la cort și încă o zi */
const LAST_MS = 48 * 3600_000
/** două drumuri sunt unul singur dacă al doilea începe de unde s-a terminat primul */
const JOIN_M = 400
const JOIN_MS = 72 * 3600_000

interface Part {
  start: number
  end: number
  read: () => readonly TrailPoint[]
}

/** O călătorie salvată, din memorie sau, după o repornire, din jurnal. */
function tripPoints(start: number, end: number): TrailPoint[] {
  const out: TrailPoint[] = []
  const add = (p: TrailPoint, spd: number | null) => {
    if (acceptPoint(out[out.length - 1], p, null, spd)) out.push(p)
  }
  const mem = samplesBetween(start, end)
  if (mem.length > 1 && mem[0].t - start < 60_000) for (const s of mem) add({ lat: s.lat, lon: s.lon, alt: Number.isFinite(s.alt) ? s.alt : null, t: s.t }, s.spd)
  else {
    const item = listJournals().find((x) => !x.offroad && Math.abs(x.start - start) < 60_000)
    const j = item && readJournal(item.id)
    for (const [t, lat, lon, spd, alt] of j?.route ?? []) add({ lat, lon, alt: alt > -9999 ? alt : null, t: j!.start + t }, spd)
  }
  return out
}

/**
 * Tot drumul de acasă până aici, pentru întoarcerea din Zi și Noapte: ultimul drum, cu traseele Offroad cu tot,
 * plus cele de dinaintea lui, cât se leagă cap la cap.
 */
export function wholeWay(): TrailPoint[] {
  loadOffroad()
  const now = Date.now()
  const open = currentTrail()?.pts
  const live = liveTrip()
  const parts: Part[] = [
    ...listTrips().filter((x) => !x.offroad).map((x) => ({ start: x.start, end: x.end, read: () => tripPoints(x.start, x.end) })),
    // un traseu adus din alt GPX nu e drumul tău
    ...savedTrails().filter((x) => !x.added).map((x) => ({ start: x.start, end: x.end, read: () => readTrail(x.start) })),
    ...(open && open.length > 1 ? [{ start: open[0].t, end: open[open.length - 1].t, read: () => open }] : []),
    ...(live ? [{ start: live.start, end: now, read: tripTrack }] : []),
  ].sort((a, b) => b.end - a.end)
  let out: TrailPoint[] = []
  for (const x of parts) {
    if (!out.length) {
      if (now - x.end > LAST_MS) break
      out = [...x.read()]
      continue
    }
    if (out[0].t - x.end > JOIN_MS) break
    const pts = x.read()
    const last = pts[pts.length - 1]
    if (!last) continue
    // se suprapune cu cel de după el (drumul normal ținut deoparte) sau s-a terminat în altă parte
    if (last.t > out[0].t || distM(last, out[0]) > JOIN_M) break
    out = [...pts, ...out]
  }
  return out
}
