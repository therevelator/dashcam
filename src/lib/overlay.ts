import * as Location from 'expo-location'
import type { StampOptions } from '../../modules/dashcam-storage/src'
import { getSettings, type OverlaySettings } from './settings'
import { BUILTIN_CLASSES, isLimitSign, isMinorSign, LOCAL_SHOW_MS, SIGNS, STOP_LIKE } from './signs'
import { isUnusedLimit } from './signFilter'
import type { ClipTrack } from './track'
import { t } from '../i18n'
import { type ObdKey, PID_BY_KEY } from './obd/pids'
import { obdOverlayLines } from './obd/obd'

/**
 * Overlay-ul arș în video: câte un text pe secundă de clip, calculat aici din traseul salvat
 * lângă clip (GPS 1/s, forța g, semnele recunoscute). Partea nativă doar îl desenează.
 *
 * Rânduri:
 *   1. eticheta, data și ora, viteza
 *   2. poziția, altitudinea, panta, direcția, forța g
 *   3. strada și localitatea (opțional, geocodare la export)
 *   4. ultimul semn văzut (rămâne până apare altul; stop, cedează și ocolirile doar câteva secunde)
 * Limita de viteză se desenează separat, ca semn rotund; peste limită fundalul devine roșu.
 */

const NO_ALT = -9999
/** semnele văzute înaintea clipului (în aceeași sesiune) contează cel mult atât */
const SIGN_MAX_AGE_MS = 30 * 60_000

const pad2 = (n: number) => String(n).padStart(2, '0')
const fmtDate = (ms: number) => {
  const d = new Date(ms)
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}  ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}
const fmtPos = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(5)}${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(5)}${lon >= 0 ? 'E' : 'W'}`
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SV', 'V', 'NV']
const fmtHeading = (deg: number) => DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8]

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** semn care ține doar de locul lui (stop, cedează, ocolire): dispare din overlay ca de pe ecran */
const isLocalSign = (label: string) => {
  const id = SIGNS.findIndex((s) => s.label === label)
  return id >= 0 && (STOP_LIKE.has(id) || isMinorSign(id, SIGNS[id]))
}
const signInfo = (label: string) => SIGNS.find((s) => s.label === label)

/**
 * Panta (în %) pentru fiecare probă: altitudinea netezită (medie pe ±3 s), comparată cu cea de
 * acum 30–80 m. Altitudinea GPS are zgomot de câțiva metri, deci pe distanțe mai scurte nu are rost.
 */
export function gradesOf(samples: ClipTrack['samples']): (number | null)[] {
  const alt = samples.map((s) => (s[4] != null && s[4] !== NO_ALT ? s[4] : null))
  const smooth = alt.map((_, i) => {
    let sum = 0
    let n = 0
    for (let k = Math.max(0, i - 3); k <= Math.min(alt.length - 1, i + 3); k++) {
      const a = alt[k]
      if (a != null) {
        sum += a
        n++
      }
    }
    return n >= 3 ? sum / n : null
  })
  return samples.map((s, i) => {
    const a = smooth[i]
    if (a == null) return null
    let dist = 0
    for (let j = i - 1; j >= 0 && i - j <= 30; j--) {
      dist += hav(samples[j][1], samples[j][2], samples[j + 1][1], samples[j + 1][2])
      if (dist > 80) return null
      const b = smooth[j]
      if (dist >= 30 && b != null) {
        const g = ((a - b) / dist) * 100
        return Math.abs(g) <= 30 ? g : null
      }
    }
    return null
  })
}

/** Strada / localitatea la câteva puncte din clip (la 20 s), cu geocodarea telefonului. */
async function streetsOf(track: ClipTrack): Promise<{ ms: number; text: string }[]> {
  const out: { ms: number; text: string }[] = []
  let lastMs = -Infinity
  for (const s of track.samples) {
    if (s[0] - lastMs < 20_000) continue
    lastMs = s[0]
    try {
      const [r] = await Location.reverseGeocodeAsync({ latitude: s[1], longitude: s[2] })
      if (!r) continue
      const text = [r.street ?? r.name, r.city ?? r.subregion].filter(Boolean).join(', ')
      if (text) out.push({ ms: s[0], text })
    } catch {
      // fără internet / geocoder: renunțăm la stradă, restul overlay-ului merge
      break
    }
    if (out.length >= 20) break
  }
  return out
}

export interface OverlayFrames {
  frameLines: string[]
  frameLimits: number[]
  frameOver: boolean[]
  /** pictograma ultimului semn (nu limită) pe secundă: clasa GTSRB, -1 = niciunul */
  frameSigns: number[]
}

/** Textul overlay-ului pentru fiecare secundă de clip. */
export async function buildOverlayFrames(
  track: ClipTrack,
  label: string,
  o: OverlaySettings = getSettings().overlay,
): Promise<OverlayFrames> {
  const st = getSettings()
  const mph = st.speedUnit === 'mph'
  const tolerance = st.signs.limitTolerance ?? 0
  const samples = track.samples
  const grades = o.grade ? gradesOf(samples) : []
  const streets = o.street ? await streetsOf(track) : []
  const g = track.g ?? []
  const signs = (track.signs ?? []).filter((x) => -x[0] < SIGN_MAX_AGE_MS && !isUnusedLimit(signInfo(x[1])))
  const secs = Math.max(1, Math.ceil((track.end - track.start) / 1000) + 1)
  const obdSel = st.obd.hudKeys ?? []

  const frameLines: string[] = []
  const frameLimits: number[] = []
  const frameOver: boolean[] = []
  const frameSigns: number[] = []
  let si = -1
  let gi = 0
  let sti = -1
  let sgi = -1
  let limit = 0
  let lastSign = ''
  let lastSignMs = 0
  // clipurile noi au limita aplicată (semn sau hartă, ca pe ecran) în fiecare probă GPS: o luăm de
  // acolo, ca overlay-ul să arate exact ce arăta ecranul în secunda aia. Clipurile vechi: din semne.
  const perSample = samples.some((x) => x[6] != null)
  let sampleLimit = 0
  for (let sec = 0; sec < secs; sec++) {
    const ms = sec * 1000
    while (si + 1 < samples.length && samples[si + 1][0] <= ms + 500) si++
    const s = si >= 0 && ms - samples[si][0] < 10_000 ? samples[si] : null
    if (perSample && si >= 0) sampleLimit = samples[si][6] ?? sampleLimit
    while (sti + 1 < streets.length && streets[sti + 1].ms <= ms + 500) sti++
    // semnele: limita rămâne până la altă limită / sfârșit; celelalte până apare alt semn
    while (sgi + 1 < signs.length && signs[sgi + 1][0] <= ms + 500) {
      sgi++
      const info = signInfo(signs[sgi][1])
      // fără GPS (tunel) nu mai vin probe: limita citită între timp o luăm din semn
      if (!s && isLimitSign(info)) sampleLimit = info?.limit ?? 0
      if (isLimitSign(info)) limit = info?.limit ?? 0
      else {
        if (info?.endsLimit) limit = 0
        if (info?.limit) limit = info.limit
        lastSign = signs[sgi][1]
        lastSignMs = signs[sgi][0]
      }
    }
    if (lastSign && ms - lastSignMs > LOCAL_SHOW_MS && isLocalSign(lastSign)) lastSign = ''

    const l1: string[] = []
    if (label) l1.push(label)
    l1.push(fmtDate(track.start + ms))
    const spd = s && s[3] >= 0 ? s[3] : null
    const kmh = spd != null ? spd * 3.6 : null
    if (o.speed) {
      l1.push(
        spd != null ? `${Math.round(mph ? spd * 2.23694 : spd * 3.6)} ${mph ? 'mph' : 'km/h'}` : `-- ${mph ? 'mph' : 'km/h'}`,
      )
    }

    const l2: string[] = []
    if (s) {
      if (o.position) l2.push(fmtPos(s[1], s[2]))
      if (o.altitude && s[4] != null && s[4] !== NO_ALT) l2.push(t('alt {0} m', { 0: Math.round(s[4]) }))
      const gr = grades[si]
      if (o.grade && gr != null) l2.push(t('pantă {0}{1}%', { 0: gr >= 0 ? '+' : '', 1: Math.round(gr) }))
      if (o.heading && s[5] != null && s[5] >= 0 && (spd ?? 0) > 2) l2.push(fmtHeading(s[5]))
    } else if (o.position) {
      l2.push(t('GPS --'))
    }
    if (o.gforce && g.length) {
      let gmax = -1
      while (gi < g.length && g[gi][0] < ms) gi++
      for (let k = gi; k < g.length && g[k][0] < ms + 1000; k++) gmax = Math.max(gmax, g[k][1])
      if (gmax >= 0) l2.push(`${gmax.toFixed(2)}g`)
    }

    const lines = [l1.join('   '), l2.join('   ')]
    if (o.obd !== false && track.obd?.rows.length && sec < track.obd.rows.length) {
      const row = track.obd.rows[sec]
      // doar valorile bifate acum (lista din ecranul OBD), în ordinea de acolo
      const tk = track.obd.keys
      const sel = obdSel.filter((k) => tk.includes(k))
      const order = sel.length ? sel : tk
      const items: [ObdKey, number][] = []
      for (const k of order) {
        const i = track.obd.keys.indexOf(k)
        const v = i >= 0 ? row?.[i] : null
        if (v != null && PID_BY_KEY[k]) items.push([k, v])
      }
      lines.push(...obdOverlayLines(items))
    }
    if (o.street && sti >= 0) lines.push(streets[sti].text)
    if (o.signs && lastSign) lines.push(t('Semn: {lastSign}', { lastSign: t(lastSign) }))
    frameLines.push(lines.filter(Boolean).join('\n'))
    const lim = o.speedLimit ? (perSample ? sampleLimit : limit) : 0
    frameLimits.push(lim)
    frameOver.push(lim > 0 && kmh != null && kmh > lim + tolerance)
    frameSigns.push(o.signs && lastSign ? SIGNS.findIndex((x) => x.label === lastSign) : -1)
  }
  return { frameLines, frameLimits, frameOver, frameSigns }
}

/** Opțiunile pentru modulul nativ (câmpurile vechi rămân pentru compatibilitate). */
export async function overlayOptions(track: ClipTrack, label: string, o?: OverlaySettings): Promise<StampOptions> {
  const frames = await buildOverlayFrames(track, label, o ?? getSettings().overlay)
  return {
    startMs: track.start,
    times: [],
    lats: [],
    lons: [],
    speeds: [],
    mph: getSettings().speedUnit === 'mph',
    label,
    ...frames,
    // semnele din Mapillary (74+) n-au pictogramă: nativul desenează forma după tip + textul
    extraSigns: SIGNS.slice(BUILTIN_CLASSES).map((x) => `${x.kind ?? 'info'}\t${t(x.label)}`),
  }
}
