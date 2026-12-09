import { File, Paths } from 'expo-file-system'

/**
 * Rezumatul unei călătorii: se adună din probele GPS (1/s) cât timp înregistrăm în modul
 * de condus și se închide când se oprește înregistrarea / intri în parcare.
 * Doar adunări, fără nimic greu: merge și pe telefoane vechi.
 */
export interface TripSummary {
  start: number
  end: number
  /** metri */
  distance: number
  /** m/s, media pe timpul în mișcare */
  avgSpeed: number
  /** m/s */
  maxSpeed: number
  /** ms în mișcare (peste ~3 km/h) */
  movingMs: number
  impacts: number
  brakes: number
}

const MOVING_MS = 3 / 3.6
/** salt GPS mai mare de atât între două probe = eroare, nu drum (≈ 250 km/h) */
const MAX_JUMP_SPEED = 70

let cur: (TripSummary & { lastLat?: number; lastLon?: number; lastT?: number }) | null = null

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function tripActive() {
  return !!cur
}

export function startTrip() {
  if (cur) return
  const now = Date.now()
  cur = { start: now, end: now, distance: 0, avgSpeed: 0, maxSpeed: 0, movingMs: 0, impacts: 0, brakes: 0 }
}

/** o probă GPS; `speed` în m/s (null/negativ = necunoscută) */
export function tripSample(lat: number, lon: number, speed: number | null, accuracy?: number | null) {
  if (!cur) return
  const t = Date.now()
  // poziție prea imprecisă: o sărim, altfel distanța „crește” cu omul pe loc
  if (accuracy != null && accuracy > 50) return
  if (cur.lastT != null && t - cur.lastT < 900) return
  if (cur.lastLat != null && cur.lastLon != null && cur.lastT != null) {
    const dt = (t - cur.lastT) / 1000
    const d = hav(cur.lastLat, cur.lastLon, lat, lon)
    const v = speed != null && speed >= 0 ? speed : d / dt
    if (d / dt < MAX_JUMP_SPEED && dt < 30) {
      if (v >= MOVING_MS) {
        cur.distance += d
        cur.movingMs += dt * 1000
      }
    }
    if (v < MAX_JUMP_SPEED) cur.maxSpeed = Math.max(cur.maxSpeed, v)
  }
  cur.lastLat = lat
  cur.lastLon = lon
  cur.lastT = t
}

export function tripEvent(kind: 'impact' | 'brake') {
  if (!cur) return
  if (kind === 'impact') cur.impacts++
  else cur.brakes++
}

/** Închide călătoria. Întoarce rezumatul doar dacă a fost un drum adevărat (nu un test de 20 s). */
export function endTrip(): TripSummary | null {
  const c = cur
  cur = null
  if (!c) return null
  const s: TripSummary = {
    start: c.start,
    end: Date.now(),
    distance: c.distance,
    movingMs: c.movingMs,
    avgSpeed: c.movingMs > 0 ? c.distance / (c.movingMs / 1000) : 0,
    maxSpeed: c.maxSpeed,
    impacts: c.impacts,
    brakes: c.brakes,
  }
  if (s.end - s.start < 60_000 || (s.distance < 300 && s.impacts + s.brakes === 0)) return null
  saveTrip(s)
  return s
}

// ---- istoric: ultimele 50 de călătorii într-un JSON mic ----
const file = new File(Paths.document, 'trips.json')
const MAX_TRIPS = 50

export function listTrips(): TripSummary[] {
  try {
    return file.exists ? (JSON.parse(file.textSync()) as TripSummary[]) : []
  } catch {
    return []
  }
}

function saveTrip(s: TripSummary) {
  try {
    const all = [s, ...listTrips()].slice(0, MAX_TRIPS)
    file.write(JSON.stringify(all))
  } catch (e) {
    console.warn('Nu am putut salva călătoria', e)
  }
}

export function formatDuration(ms: number) {
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

/** Rezumatul ca mesaj Telegram. */
export function tripTelegramText(t: TripSummary, mph: boolean) {
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const dist = mph ? `${(t.distance / 1609.34).toFixed(1)} mi` : `${(t.distance / 1000).toFixed(1)} km`
  const hm = (ms: number) => new Date(ms).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })
  const events = [
    t.impacts ? `${t.impacts} ${t.impacts === 1 ? 'impact' : 'impacturi'}` : '',
    t.brakes ? `${t.brakes} ${t.brakes === 1 ? 'frânare bruscă' : 'frânări bruște'}` : '',
  ].filter(Boolean)
  return [
    `🏁 DashCam: călătorie încheiată (${hm(t.start)} – ${hm(t.end)})`,
    `Distanță: ${dist} · Durată: ${formatDuration(t.end - t.start)}`,
    `Viteză medie: ${spd(t.avgSpeed)} · maximă: ${spd(t.maxSpeed)}`,
    events.length ? `⚠️ ${events.join(' · ')}` : 'Fără impacturi sau frânări bruște',
  ].join('\n')
}
