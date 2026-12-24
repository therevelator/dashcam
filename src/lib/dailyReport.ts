import { File, Paths } from 'expo-file-system'
import * as Print from 'expo-print'
import qrcode from 'qrcode-generator'
import { videoThumbnail, zipFiles } from '../../modules/dashcam-storage/src'
import { driveEntry, driveLinkFor, reserveClips } from './driveBackup'
import { driveConnected } from './gdrive'
import { type Journal, type JournalEvent, listJournals, readJournal } from './journal'
import { listPotholes, POTHOLE_LABELS, potholeLevel, potholesIn } from './potholes'
import { cleanRoute, findJams } from './routeStats'
import { scoreJournal, scoreWord } from './score'
import { getSettings } from './settings'
import { isVideoName, withoutSound } from './export'
import { listImpactClips, listSavedClips } from './storage'
import { toPath } from './storage-paths'
import { trackPathFor } from './track'
import { formatDuration, listTrips, tripAvg } from './trip'
import { locale, N_, t as tr } from '../i18n'

/**
 * Raportul zilei (PDF): toate drumurile dintr-o zi într-o singură pagină de rezumat, cu harta,
 * scorul, evenimentele, gropile, aglomerația și clipurile păstrate. Video-ul nu intră în PDF:
 * fiecare clip are miniatura, ora, ID-ul (numele fișierului) și, dacă Google Drive e conectat,
 * un cod QR spre copia lui de pe Drive. Pachetul ZIP pune lângă PDF și clipurile.
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
const hms = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateLong = (ms: number) => new Date(ms).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const pad = (n: number) => String(n).padStart(2, '0')
export const dayStamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function dayRange(d: Date): [number, number] {
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return [from, from + 86_400_000]
}

/** ora de început a unui clip, din nume (…_AAAALLZZ_HHMMSS…), altfel data fișierului */
export function clipTime(name: string, modified: number): number {
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(name)
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : modified
}

export interface DayClip {
  uri: string
  name: string
  t: number
  size: number
  isVideo: boolean
  impact: boolean
  /** motivul din jurnal (Frânare bruscă 0.62g, Salvare manuală…) */
  reason?: string
}

export interface DayData {
  from: number
  to: number
  journals: Journal[]
  clips: DayClip[]
}

const baseName = (p: string) => p.split('/').pop() ?? p

export function collectDay(d: Date): DayData {
  const [from, to] = dayRange(d)
  const journals = listJournals()
    .filter((x) => x.start >= from && x.start < to)
    .map((x) => readJournal(x.id))
    .filter((j): j is Journal => !!j)
    .sort((a, b) => a.start - b.start)
  const reasons = new Map<string, string>()
  for (const j of journals) for (const c of j.clips) reasons.set(baseName(c.path), c.label || c.reason)
  const pick = (impact: boolean) => (c: { uri: string; name: string; size: number; modified: number; isVideo: boolean }) => ({
    uri: c.uri,
    name: c.name,
    size: c.size,
    isVideo: c.isVideo,
    impact,
    t: clipTime(c.name, c.modified),
    reason: reasons.get(c.name),
  })
  const clips = [...listImpactClips().map(pick(true)), ...listSavedClips().map(pick(false))]
    .filter((c) => c.t >= from && c.t < to && !/_FATA\.(mp4|mov)$/i.test(c.name))
    .sort((a, b) => a.t - b.t)
  return { from, to, journals, clips }
}

// ---------------------------------------------------------------- bucăți de HTML

const KIND_TEXT: Partial<Record<JournalEvent['kind'], string>> = {
  impact: N_('Impact'),
  accident: N_('Posibil accident'),
  brake: N_('Frânare bruscă'),
  accel: N_('Accelerare bruscă'),
  turn: N_('Viraj strâns'),
  pothole: N_('Groapă'),
  overLimit: N_('Peste limită'),
  save: N_('Salvare'),
}

/** toate traseele zilei pe aceeași hartă (proiecție plată pe cutia lor) */
function dayMapSvg(js: Journal[], potholes: { lat: number; lon: number; g: number }[], w: number, h: number): string {
  const routes = js.map((j) => cleanRoute(j.route ?? [])).filter((r) => r.length > 1)
  if (!routes.length) return ''
  let minLat = Infinity
  let maxLat = -Infinity
  let minLon = Infinity
  let maxLon = -Infinity
  for (const r of routes)
    for (const p of r) {
      minLat = Math.min(minLat, p[1])
      maxLat = Math.max(maxLat, p[1])
      minLon = Math.min(minLon, p[2])
      maxLon = Math.max(maxLon, p[2])
    }
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180)
  const dx = Math.max(1e-5, (maxLon - minLon) * k)
  const dy = Math.max(1e-5, maxLat - minLat)
  const sc = Math.min((w - 24) / dx, (h - 24) / dy)
  const ox = (w - dx * sc) / 2
  const oy = (h - dy * sc) / 2
  const X = (lon: number) => (ox + (lon - minLon) * k * sc).toFixed(1)
  const Y = (lat: number) => (h - oy - (lat - minLat) * sc).toFixed(1)
  // groapa e proiectată puțin înainte pe direcție: poate ieși cu câțiva metri din cutia traseului
  const inBox = (lat: number, lon: number) => {
    const x = +X(lon)
    const y = +Y(lat)
    return x >= -6 && x <= w + 6 && y >= -6 && y <= h + 6
  }
  const total = routes.reduce((a, r) => a + r.length, 0)
  const step = Math.max(1, Math.ceil(total / 2500))
  const out: string[] = []
  for (const r of routes) {
    for (let i = step; i < r.length; i += step) {
      const a = r[i - step]
      const b = r[i]
      const kmh = Math.max(0, b[3]) * 3.6
      const c = kmh < 30 ? '#34c759' : kmh < 50 ? '#8bd450' : kmh < 90 ? '#e0b000' : kmh < 130 ? '#ff9500' : '#ff3b30'
      out.push(`<line x1="${X(a[2])}" y1="${Y(a[1])}" x2="${X(b[2])}" y2="${Y(b[1])}" stroke="${c}"/>`)
    }
  }
  // aglomerația: dungi roșii închise peste traseu
  const jams: string[] = []
  for (const j of js) {
    const r = j.route ?? []
    for (const jam of findJams(r)) {
      const seg = r.filter((p) => p[0] >= jam.from && p[0] <= jam.to)
      for (let i = 1; i < seg.length; i++)
        jams.push(`<line x1="${X(seg[i - 1][2])}" y1="${Y(seg[i - 1][1])}" x2="${X(seg[i][2])}" y2="${Y(seg[i][1])}" stroke="#8e0000"/>`)
    }
  }
  const ev = js
    .flatMap((j) => j.events)
    .filter((e) => e.lat != null && (e.sev ?? 0) >= 1)
    .map((e) => `<circle cx="${X(e.lon!)}" cy="${Y(e.lat!)}" r="4.5" fill="${e.sev === 2 ? '#c62828' : '#f9a825'}" stroke="#fff"/>`)
  const ph = potholes
    .filter((p) => inBox(p.lat, p.lon))
    .map((p) => {
      const z = potholeLevel(p.g) === 2 ? 6 : 4.5
      const x = +X(p.lon)
      const y = +Y(p.lat)
      return `<polygon points="${x.toFixed(1)},${(y - z).toFixed(1)} ${(x + z).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${(y + z).toFixed(1)} ${(x - z).toFixed(1)},${y.toFixed(1)}" fill="${potholeLevel(p.g) === 2 ? '#7a3b0c' : '#b5651d'}" stroke="#fff" stroke-width="1.2"/>`
    })
  const ends = routes.map((r) => {
    const a = r[0]
    const b = r[r.length - 1]
    return `<circle cx="${X(a[2])}" cy="${Y(a[1])}" r="5" fill="#2e7d32"/><circle cx="${X(b[2])}" cy="${Y(b[1])}" r="5" fill="#111"/>`
  })
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="background:#f4f4f6;border-radius:8px">
<g stroke-width="3" stroke-linecap="round">${out.join('')}</g><g stroke-width="5" stroke-linecap="round" opacity=".75">${jams.join('')}</g>${ph.join('')}${ev.join('')}${ends.join('')}</svg>`
}

function qrSvg(text: string, size = 92): string {
  try {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    const n = q.getModuleCount() + 4
    const cell = size / n
    const rects: string[] = []
    for (let r = 0; r < n - 4; r++)
      for (let c = 0; c < n - 4; c++)
        if (q.isDark(r, c)) rects.push(`<rect x="${((c + 2) * cell).toFixed(2)}" y="${((r + 2) * cell).toFixed(2)}" width="${(cell + 0.05).toFixed(2)}" height="${(cell + 0.05).toFixed(2)}"/>`)
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="#fff"/><g fill="#000">${rects.join('')}</g></svg>`
  } catch {
    return ''
  }
}

/** miniatura clipului ca imagine inline (JPEG ≤320 px, din modulul nativ; pe iOS lipsește) */
function thumbData(c: DayClip): string | null {
  if (!c.isVideo) return null
  try {
    const out = new File(Paths.cache, 'report-thumbs', `${c.name}.jpg`)
    if (!out.exists) {
      out.parentDirectory.create({ intermediates: true, idempotent: true })
      if (!videoThumbnail(toPath(c.uri), toPath(out.uri), 1500)) return null
    }
    return `data:image/jpeg;base64,${out.base64Sync()}`
  } catch {
    return null
  }
}

export interface DayReport {
  /** calea PDF-ului (în cache) */
  path: string
  name: string
  data: DayData
  /** două-trei rânduri pentru mesajul Telegram care însoțește PDF-ul */
  caption: string
}

/**
 * Face PDF-ul zilei. Cu Drive conectat, clipurile primesc întâi un loc rezervat pe Drive (merge și
 * pe date mobile, câțiva KB), ca să aibă link în codul QR; conținutul urcă la primul Wi-Fi.
 */
export async function buildDayReport(d = new Date()): Promise<DayReport> {
  const s = getSettings()
  const mph = s.speedUnit === 'mph'
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const dist = (m: number) => (mph ? `${(m / 1609.34).toFixed(1)} mi` : `${(m / 1000).toFixed(1)} km`)
  const data = collectDay(d)
  const { from, to, journals, clips } = data

  const drive = driveConnected()
  if (drive) await reserveClips(clips.map((c) => ({ name: c.name, impact: c.impact, t: c.t })))

  // cifrele zilei: din rezumatele de călătorie (există și fără jurnal), ca mesajul text
  const trips = listTrips().filter((t) => t.start >= from && t.start < to)
  const km = trips.reduce((a, t) => a + t.distance, 0)
  const moving = trips.reduce((a, t) => a + t.movingMs, 0)
  const total = trips.reduce((a, t) => a + (t.end - t.start), 0)
  // jurnalul are viteza verificată și la drumurile vechi
  const maxV = trips.reduce((a, t) => Math.max(a, journals.find((j) => Math.abs(j.start - t.start) < 10_000)?.summary?.maxSpeed ?? t.maxSpeed), 0)
  const sum = (k: 'impacts' | 'brakes' | 'accels' | 'turns' | 'potholes') => trips.reduce((a, t) => a + (t[k] ?? 0), 0)
  const avg = total ? tripAvg({ distance: km, start: 0, end: total }) : 0

  // scorul zilei: media scorurilor de drum, ponderată cu distanța
  const scored = journals.filter((j) => !j.offroad).map((j) => ({ sc: scoreJournal(j).total, w: Math.max(100, j.summary?.distance ?? 0) }))
  const score = scored.length ? Math.round(scored.reduce((a, x) => a + x.sc * x.w, 0) / scored.reduce((a, x) => a + x.w, 0)) : null

  const potholes = potholesIn(listPotholes(), from, to - 1)
  const jams = journals.flatMap((j) => findJams(j.route ?? []).map((x) => ({ ...x, t0: j.start + x.from, t1: j.start + x.to })))
  const jamMs = jams.reduce((a, x) => a + (x.t1 - x.t0), 0)

  const stat = (label: string, value: string) => `<div class="st"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
  const stats = [
    stat(tr('Drumuri'), String(trips.length)),
    stat(tr('Distanță'), dist(km)),
    stat(tr('La volan (în mișcare)'), formatDuration(moving)),
    stat(tr('Timp total pe drum'), formatDuration(total)),
    stat(tr('Viteză medie'), spd(avg)),
    stat(tr('Viteză maximă'), spd(maxV)),
    stat(tr('Impacturi / frânări'), `${sum('impacts')} / ${sum('brakes')}`),
    stat(tr('Accelerări / viraje'), `${sum('accels')} / ${sum('turns')}`),
    stat(tr('Gropi'), String(potholes.length)),
    stat(tr('În aglomerat'), jams.length ? `${formatDuration(jamMs)} (${jams.length})` : '—'),
    stat(tr('Clipuri păstrate'), String(clips.length)),
  ]

  const tripRows = journals
    .map((j) => {
      const sc = j.offroad ? null : scoreJournal(j).total
      const route = j.places?.from || j.places?.to ? `${j.places?.from ?? '?'} → ${j.places?.to ?? '?'}` : ''
      return `<tr><td>${hm(j.start)}–${hm(j.end)}</td><td>${esc(route)}</td><td>${dist(j.summary?.distance ?? 0)}</td><td>${formatDuration(j.end - j.start)}</td><td>${sc == null ? 'Offroad' : `<b style="color:${sc >= 85 ? '#2e7d32' : sc >= 70 ? '#b08800' : '#c62828'}">${sc}</b>`}</td></tr>`
    })
    .join('')

  const events = journals
    .flatMap((j) => j.events)
    .filter((e) => KIND_TEXT[e.kind] && e.kind !== 'pothole')
    .sort((a, b) => a.t - b.t)
    .slice(0, 150)
    .map(
      (e) =>
        `<tr class="s${e.sev ?? 0}"><td>${hms(e.t)}</td><td>${esc(tr(KIND_TEXT[e.kind]!))}</td><td>${esc(tr(e.text))}</td><td>${
          e.lat != null ? `<a href="https://www.google.com/maps?q=${e.lat},${e.lon}">${tr('hartă')}</a>` : ''
        }</td></tr>`,
    )
    .join('')

  const potRows = potholes
    .slice(0, 60)
    .map(
      (p) =>
        `<tr><td>${hm(p.last)}</td><td>${tr(POTHOLE_LABELS[potholeLevel(p.g)])}</td><td>${p.g.toFixed(2)} g</td><td>${p.kmh != null ? `${Math.round(p.kmh)} km/h` : ''}</td><td><a href="https://www.google.com/maps?q=${p.lat},${p.lon}">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</a></td></tr>`,
    )
    .join('')

  const jamRows = jams
    .map((x) => `<tr><td>${hm(x.t0)}–${hm(x.t1)}</td><td>${formatDuration(x.t1 - x.t0)}</td><td>${dist(x.distance)}</td><td>${tr('medie {0}', { 0: spd(x.avg) })}</td><td><a href="https://www.google.com/maps?q=${x.lat},${x.lon}">${tr('început')}</a></td></tr>`)
    .join('')

  const clipCards = clips
    .slice(0, 60)
    .map((c) => {
      const th = thumbData(c)
      const link = drive ? driveLinkFor(c.name) : null
      const e = driveEntry(c.name)
      const state = !link ? '' : e?.uploadedAt ? tr('pe Google Drive') : tr('urcă pe Drive la primul Wi-Fi')
      return `<div class="clip"><div class="th">${th ? `<img src="${th}">` : `<div class="noth">${c.isVideo ? tr('clip') : tr('poză')}</div>`}</div>
<div class="ci"><b>${hms(c.t)}</b> · ${c.impact ? tr('<span class="imp">eveniment</span>') : tr('salvat')}${c.reason ? `<br>${esc(tr(c.reason))}` : ''}<br><span class="id">ID: ${esc(c.name)}</span>${state ? `<br><span class="muted">${state}</span>` : ''}</div>
${link ? `<a class="qr" href="${link}">${qrSvg(link)}</a>` : ''}</div>`
    })
    .join('')

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{font-family:-apple-system,Roboto,sans-serif;color:#111;margin:28px;font-size:12px}
h1{font-size:20px;margin:0;text-transform:capitalize}h2{font-size:14px;margin:18px 0 6px}
.sub{color:#666;margin:2px 0 10px}.grid{display:flex;flex-wrap:wrap;gap:8px 18px;margin:10px 0}
.st{width:150px}.st b{display:block;font-size:15px}.st span{color:#666;font-size:11px}
.score{display:inline-block;padding:6px 12px;border-radius:12px;color:#fff;font-weight:800;font-size:18px}
table{border-collapse:collapse;width:100%}td{padding:3px 6px;border-bottom:1px solid #eee;vertical-align:top}
tr.s1 td{background:#fff8e1}tr.s2 td{background:#ffebee}a{color:#1565c0}
.muted{color:#888;font-size:10px}.legend{color:#666;font-size:10px;margin-top:4px}
.clip{display:flex;gap:10px;align-items:center;border:1px solid #e3e3e8;border-radius:8px;padding:6px;margin:6px 0;page-break-inside:avoid}
.th img{width:150px;height:84px;object-fit:cover;border-radius:4px;display:block}.noth{width:150px;height:84px;background:#eee;border-radius:4px;display:flex;align-items:center;justify-content:center;color:#888}
.ci{flex:1}.id{font-family:monospace;font-size:10px;color:#444}.imp{color:#c62828;font-weight:700}.qr{display:block}
</style></head><body>
<h1>${tr('Rezumatul zilei')} · ${esc(dateLong(from))}</h1>
<div class="sub">${trips.length ? `${hm(Math.min(...trips.map((t) => t.start)))} – ${hm(Math.max(...trips.map((t) => t.end)))}` : tr('Niciun drum în această zi')}</div>
${score != null ? `<span class="score" style="background:${score >= 85 ? '#2e7d32' : score >= 70 ? '#f9a825' : '#c62828'}">${score}/100</span><span style="margin-left:8px">${esc(scoreWord(score))}</span>` : ''}
${dayMapSvg(journals, potholes, 540, 320)}
${journals.some((j) => (j.route?.length ?? 0) > 1) ? tr('<div class="legend">Traseul colorat după viteză · roșu închis = aglomerat · puncte galbene/roșii = evenimente · romburi maro = gropi (închis = mare) · verde = plecare, negru = sosire</div>') : ''}
<div class="grid">${stats.join('')}</div>
${tripRows ? `<h2>${tr('Drumurile zilei')}</h2><table>${tripRows}</table>` : ''}
${clipCards ? `<h2>${tr('Clipuri păstrate')}</h2>${drive ? tr('<div class="muted">Scanează codul QR ca să deschizi clipul de pe Google Drive.</div>') : tr('<div class="muted">Clipurile sunt pe telefon (Clipuri → Salvate / Impact), după ID. Cu Google Drive conectat, fiecare clip primește un cod QR.</div>')}${clipCards}${clips.length > 60 ? `<div class="muted">${tr('… încă {0} clipuri', { 0: clips.length - 60 })}</div>` : ''}` : ''}
${events ? `<h2>${tr('Evenimente')}</h2><table>${events}</table>` : ''}
${potRows ? `<h2>${tr('Gropi')}</h2><table>${potRows}</table>` : ''}
${jamRows ? `<h2>${tr('Aglomerat')}</h2><table>${jamRows}</table>` : ''}
<p class="muted">${tr('Generat de IronGate Drive')} · ${esc(new Date().toLocaleString(locale()))}</p>
</body></html>`

  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 })
  const name = `${tr('Rezumat')}_${dayStamp(new Date(from))}.pdf`
  const dest = new File(Paths.cache, name)
  if (dest.exists) dest.delete()
  new File(uri).moveSync(dest)

  const evCount = sum('impacts') + sum('brakes') + sum('accels') + sum('turns')
  const caption = trips.length
    ? tr('{length} {0} · {1} · la volan {2}{3}\n{4} · {length2} gropi · {length3} clipuri păstrate', { length: trips.length, 0: trips.length === 1 ? tr('drum') : tr('drumuri'), 1: dist(km), 2: formatDuration(moving), 3: score != null ? tr(' · scor {score}', { score }) : '', 4: evCount ? tr('{evCount} evenimente', { evCount }) : tr('Fără evenimente'), length2: potholes.length, length3: clips.length })
    : tr('Niciun drum · {length} clipuri păstrate', { length: clips.length })
  return { path: toPath(dest.uri), name, data, caption }
}

/** Pachetul zilei: PDF-ul + clipurile păstrate (cu traseul lor .json, unde există), într-un ZIP. */
export async function buildDayZip(d: Date, onProgress?: (p: number) => void): Promise<string> {
  const rep = await buildDayReport(d)
  const entries: { path: string; name: string }[] = [{ path: rep.path, name: rep.name }]
  for (const c of rep.data.clips) {
    const p = toPath(c.uri)
    entries.push({ path: isVideoName(c.name) ? toPath(await withoutSound(c.uri)) : p, name: `${tr('clipuri')}/${c.name}` })
    try {
      const t = new File(trackPathFor(c.uri))
      if (t.exists) entries.push({ path: toPath(t.uri), name: `${tr('clipuri')}/${baseName(toPath(t.uri))}` })
    } catch {}
  }
  const out = new File(Paths.cache, `${tr('Ziua')}_${dayStamp(new Date(rep.data.from))}.zip`)
  if (out.exists) out.delete()
  const id = `day${Date.now().toString(36)}`
  onProgress?.(0)
  await zipFiles(entries, toPath(out.uri), id)
  onProgress?.(1)
  return out.uri
}
