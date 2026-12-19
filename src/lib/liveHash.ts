/**
 * Generator de linkuri cu `#hash` fragment pentru pagina statică opțională (`live.html`, ex. pe Netlify).
 * Tot payload-ul stă exclusiv în fragmentul `#` din URL — browserul îl citește local în JS,
 * iar serverul static nu primește niciun byte de telemetrie sau locație.
 */

export interface LiveHashPayload {
  v: 1
  ts: number
  event?: string
  lat?: number
  lon?: number
  speedKmh?: number | null
  heading?: number | null
  mode?: string
  recording?: boolean
  parking?: boolean
  tempC?: number | null
  batteryPct?: number | null
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Construiește URL-ul complet `https://.../live.html#<base64url>` dacă `baseUrl` este valid https.
 * Returnează `null` dacă utilizatorul nu a configurat o pagină statică.
 */
export function buildLiveHashUrl(baseUrl: string, payload: Omit<LiveHashPayload, 'v'>): string | null {
  const clean = baseUrl.trim()
  if (!/^https:\/\//.test(clean)) return null
  const full: LiveHashPayload = { v: 1, ...payload }
  const compact: Record<string, unknown> = { v: 1, ts: full.ts }
  if (full.event) compact.e = full.event
  if (full.lat != null && full.lon != null) {
    compact.lat = +full.lat.toFixed(6)
    compact.lon = +full.lon.toFixed(6)
  }
  if (full.speedKmh != null) compact.spd = Math.round(full.speedKmh)
  if (full.heading != null) compact.hdg = Math.round(full.heading)
  if (full.mode) compact.m = full.mode
  if (full.recording != null) compact.rec = full.recording ? 1 : 0
  if (full.parking != null) compact.pk = full.parking ? 1 : 0
  if (full.tempC != null) compact.t = +full.tempC.toFixed(1)
  if (full.batteryPct != null) compact.bat = Math.round(full.batteryPct)

  const sep = clean.includes('#') ? '&' : '#'
  return `${clean}${sep}p=${toBase64Url(JSON.stringify(compact))}`
}
