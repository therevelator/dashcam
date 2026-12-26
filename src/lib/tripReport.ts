import { harshCounts } from './harshEvents'
import { angleChart, angleStats, deg, PITCH, ROLL } from './attitudeStats'
import { gColumns, gStats } from './gstats'
import { type Journal, journalDuration } from './journal'
import { loadMapTiles, type MapTiles, mapFrame } from './mapTiles'
import { potholeLevel, POTHOLE_LABELS, potholesBetween, type Pothole } from './potholes'
import { accelProfile, cleanRoute, findJams } from './routeStats'
import type { ClipTrack } from './track'
import { scoreJournal, scoreWord } from './score'
import { formatDuration, tripAvg, tripObdLines } from './trip'
import { JAM_COLOR, jamKmhLabel, jamText, mapLegendItems, MARK, POTHOLE_COLOR, routeProfile } from './tripView'
import { metricLabel, PID_BY_KEY } from './obd/pids'
import type { ObdTripLog } from './obd/history'
import { offroadSection } from './offroadReport'
import type { TeleTuple } from './telemetry'
import { decSep, lang, locale, t as tr } from '../i18n'

/** Exporturile unei călătorii: CSV pe secundă (GPS + telemetrie + evenimente) și raportul PDF (HTML). */

const iso = (ms: number) => new Date(ms).toISOString()
const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateLong = (ms: number) =>
  new Date(ms).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * O linie pe secundă: ora, poziția, viteza, altitudinea, direcția, forța g pe axe și evenimentele
 * din secunda aia. Se deschide direct în Excel / Sheets sau în programele de overlay video.
 */
export function journalCsv(j: Pick<Journal, 'start' | 'route' | 'tele' | 'events'> & { obd?: ObdTripLog }): string {
  const rows = new Map<number, (string | number)[]>()
  const sec = (ms: number) => Math.floor(ms / 1000)
  const row = (s: number) => {
    let r = rows.get(s)
    if (!r) {
      r = new Array(13).fill('')
      r[0] = iso(j.start + s * 1000)
      r[1] = s
      rows.set(s, r)
    }
    return r
  }
  for (const [ms, lat, lon, spd, alt, hdg] of j.route ?? []) {
    const r = row(sec(ms))
    r[2] = lat
    r[3] = lon
    r[4] = spd >= 0 ? +(spd * 3.6).toFixed(1) : ''
    r[5] = alt !== -9999 ? alt : ''
    r[6] = hdg >= 0 ? hdg : ''
  }
  for (const [ms, glon, glat, gvert, ghor] of j.tele ?? []) {
    const r = row(sec(ms))
    r[7] = glon
    r[8] = glat
    r[9] = gvert
    r[10] = ghor ?? ''
  }
  for (const e of j.events) {
    const r = row(sec(e.t - j.start))
    r[11] = r[11] ? `${r[11]} | ${e.kind}` : e.kind
    r[12] = r[12] ? `${r[12]} | ${tr(e.text)}` : tr(e.text)
  }
  // OBD-II: câte o coloană pe valoare (doar cele citite), la secunda cea mai apropiată
  const obdKeys = j.obd?.keys ?? []
  for (const r of j.obd?.rows ?? []) {
    const rr = row(sec(r[0] as number))
    obdKeys.forEach((_, i) => {
      const v = r[i + 1]
      if (v != null) rr[13 + i] = v
    })
  }
  for (const r of rows.values()) while (r.length < 13 + obdKeys.length) r.push('')
  const obdHead = obdKeys.map((k) => `obd_${k}`)
  // antetul CSV în limba aleasă (coloanele rămân în aceeași ordine)
  const head0 =
    lang() === 'ro'
      ? ['ora_utc', 'secunda', 'lat', 'lon', 'viteza_kmh', 'altitudine_m', 'directie_grade', 'g_fata_spate', 'g_lateral', 'g_vertical', 'g_orizontal', 'eveniment', 'detalii'] // i18n-ignore
      : ['time_utc', 'second', 'lat', 'lon', 'speed_kmh', 'altitude_m', 'heading_deg', 'g_long', 'g_lateral', 'g_vertical', 'g_horizontal', 'event', 'details']
  const head = [...head0, ...obdHead]
  const out = [head.join(',')]
  for (const s of [...rows.keys()].sort((a, b) => a - b)) out.push(rows.get(s)!.map(csvCell).join(','))
  return out.join('\n')
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** mărimea hărții din rapoarte, px */
export const MAP_W = 540
export const MAP_H = 300

/** Harta de sub traseul din raport (cu internet); null = raportul arată doar traseul. */
export const routeTiles = (j: Pick<Journal, 'route'>): Promise<MapTiles | null> =>
  loadMapTiles(cleanRoute(j.route ?? []).map((p) => ({ lat: p[1], lon: p[2] })), MAP_W, MAP_H).catch(() => null)

/**
 * Traseul ca SVG, cu aceleași semne ca harta din aplicație: viteza pe culori, evenimentele,
 * porțiunile aglomerate, gropile și viteza maximă. `tiles` = harta de dedesubt (fără ele, doar traseul).
 */
export function routeSvg(j: Pick<Journal, 'start' | 'route' | 'events' | 'offroad'>, holes: readonly Pothole[] = [], tiles: MapTiles | null = null): string {
  const w = MAP_W
  const h = MAP_H
  const r = cleanRoute(j.route ?? [])
  if (r.length < 2) return ''
  const f = mapFrame(r.map((p) => ({ lat: p[1], lon: p[2] })), w, h)
  const X = (lon: number) => f.x(lon).toFixed(1)
  const Y = (lat: number) => f.y(lat).toFixed(1)
  const inside = (lat: number, lon: number) => {
    const x = f.x(lon)
    const y = f.y(lat)
    return x >= -6 && x <= w + 6 && y >= -6 && y <= h + 6
  }
  const map = tiles
    ? f.tiles
        .map((t) => {
          const src = tiles[`${t.z}/${t.x}/${t.y}`]
          // jumătate de pixel în plus, ca să nu se vadă rosturile dintre plăci
          return src ? `<image href="${src}" x="${t.left.toFixed(2)}" y="${t.top.toFixed(2)}" width="${(t.size + 0.5).toFixed(2)}" height="${(t.size + 0.5).toFixed(2)}" preserveAspectRatio="none"/>` : ''
        })
        .join('')
    : ''
  const step = Math.max(1, Math.ceil(r.length / 1500))
  const segs: string[] = []
  for (let i = step; i < r.length; i += step) {
    const a = r[i - step]
    const b = r[i]
    const kmh = Math.max(0, b[3]) * 3.6
    const c = kmh < 30 ? '#34c759' : kmh < 50 ? '#8bd450' : kmh < 90 ? '#e0b000' : kmh < 130 ? '#ff9500' : '#ff3b30'
    segs.push(`<line x1="${X(a[2])}" y1="${Y(a[1])}" x2="${X(b[2])}" y2="${Y(b[1])}" stroke="${c}"/>`)
  }
  const jams = (j.offroad ? [] : findJams(r)).map(
    (x) =>
      `<polyline points="${r
        .filter((p) => p[0] >= x.from && p[0] <= x.to)
        .map((p) => `${X(p[2])},${Y(p[1])}`)
        .join(' ')}" fill="none" stroke="${JAM_COLOR}" stroke-opacity="0.4" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`,
  )
  const dot = (lat: number, lon: number, rad: number, fill: string, stroke = '#fff') =>
    `<circle cx="${X(lon)}" cy="${Y(lat)}" r="${rad}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`
  const ev = j.events.flatMap((e) => {
    const m = MARK[e.kind]
    return m && e.lat != null && e.lon != null && inside(e.lat, e.lon) ? [dot(e.lat, e.lon, e.kind === 'impact' ? 6 : 4, m[0])] : []
  })
  // gropile: romburi maro (închis = mare), lângă traseu
  const ph = holes
    .filter((p) => inside(p.lat, p.lon))
    .map((p) => {
      const z = potholeLevel(p.g) === 2 ? 6 : 4.5
      const x = f.x(p.lon)
      const y = f.y(p.lat)
      return `<polygon points="${x.toFixed(1)},${(y - z).toFixed(1)} ${(x + z).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${(y + z).toFixed(1)} ${(x - z).toFixed(1)},${y.toFixed(1)}" fill="${potholeLevel(p.g) === 2 ? '#7a3b0c' : POTHOLE_COLOR}" stroke="#fff" stroke-width="1.2"/>`
    })
  const top = routeProfile({ start: j.start, route: r }).maxAt
  const a = r[0]
  const b = r[r.length - 1]
  const legend = mapLegendItems()
    .map(([c, l]) => `<span><i style="background:${c}${c === POTHOLE_COLOR ? ';transform:rotate(45deg);border-radius:1px' : ''}"></i>${esc(l)}</span>`)
    .join('')
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="background:#f4f4f6;border-radius:8px;display:block;margin-top:8px">${map}
${jams.join('')}<g stroke="#fff" stroke-width="6" stroke-linecap="round">${map ? segs.map((x) => x.replace(/ stroke="[^"]+"/, '')).join('') : ''}</g>
<g stroke-width="3.5" stroke-linecap="round">${segs.join('')}</g>${ph.join('')}${ev.join('')}${top ? dot(top.lat, top.lon, 5, '#fff', '#111') : ''}
<circle cx="${X(a[2])}" cy="${Y(a[1])}" r="6" fill="#2e7d32" stroke="#fff" stroke-width="1.5"/><circle cx="${X(b[2])}" cy="${Y(b[1])}" r="6" fill="#111" stroke="#fff" stroke-width="1.5"/>${
    map ? `<text x="${w - 5}" y="${h - 5}" text-anchor="end" font-size="8" fill="#333" stroke="#fff" stroke-width="2" paint-order="stroke">© OpenStreetMap</text>` : ''
  }</svg>
<div class="leg"><span><i style="background:#2e7d32"></i>${esc(tr('început'))}</span><span><i style="background:#111"></i>${esc(tr('final'))}</span>${legend}</div>`
}

/** Grafic de bare SVG (valori pe coloane). */
export function barsSvg(values: number[], w: number, h: number, color: string, signed = false, negColor = '#ff3b30'): string {
  if (!values.length) return ''
  const m = Math.max(signed ? 0.3 : 1, ...values.map(Math.abs))
  const bw = w / values.length
  const mid = signed ? h / 2 : h
  const bars = values
    .map((v, i) => {
      const bh = (Math.abs(v) / m) * (signed ? h / 2 : h)
      const y = v >= 0 ? mid - bh : mid
      const c = signed && v < 0 ? negColor : color
      return `<rect x="${(i * bw).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="${c}"/>`
    })
    .join('')
  return `<svg width="${w}" height="${h}" style="background:#f4f4f6;border-radius:6px">${bars}${signed ? `<line x1="0" x2="${w}" y1="${mid}" y2="${mid}" stroke="#999"/>` : ''}</svg>`
}

export function cols(values: [number, number][], span: number, n = 120): number[] {
  const out = new Array<number>(n).fill(0)
  for (const [t, v] of values) {
    const c = Math.min(n - 1, Math.floor((t / Math.max(1, span)) * n))
    if (Math.abs(v) > Math.abs(out[c])) out[c] = v
  }
  return out
}

/** Linie SVG (fond deschis, pentru PDF): media pe coloane, cu suprafață sub ea. */
function lineSvg(values: (number | null)[], w: number, h: number, color: string): string {
  const v = values.filter((x): x is number => x != null)
  if (v.length < 2) return ''
  let lo = Math.min(...v)
  let hi = Math.max(...v)
  if (hi - lo < 1e-6) {
    lo -= 1
    hi += 1
  }
  const pad = 4
  const X = (i: number) => (i / Math.max(1, values.length - 1)) * w
  const Y = (x: number) => pad + (h - pad * 2) * (1 - (x - lo) / (hi - lo))
  let d = ''
  let area = ''
  let open = false
  let firstX = 0
  let lastX = 0
  values.forEach((x, i) => {
    if (x == null) {
      if (open) area += ` L${lastX.toFixed(1)},${h} L${firstX.toFixed(1)},${h} Z`
      open = false
      return
    }
    const px = X(i)
    const py = Y(x).toFixed(1)
    d += `${open ? ' L' : ' M'}${px.toFixed(1)},${py}`
    area += `${open ? ' L' : ' M'}${px.toFixed(1)},${py}`
    if (!open) firstX = px
    open = true
    lastX = px
  })
  if (open) area += ` L${lastX.toFixed(1)},${h} L${firstX.toFixed(1)},${h} Z`
  return `<svg width="${w}" height="${h}" style="background:#f4f4f6;border-radius:6px"><path d="${area}" fill="${color}" fill-opacity="0.18"/><path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`
}

/** Leagă punctele peste coloanele goale, dar nu peste cele în care adaptorul era deconectat. */
function bridge(values: (number | null)[], online: readonly boolean[]): (number | null)[] {
  const out = [...values]
  let prev = -1
  values.forEach((v, i) => {
    if (v == null) return
    if (prev >= 0 && online.slice(prev, i).every((x, k, a) => x || (a[k - 1] && a[k + 1])))
      for (let k = prev + 1; k < i; k++) out[k] = values[prev]! + ((v - values[prev]!) * (k - prev)) / (i - prev)
    prev = i
  })
  return out
}

const OBD_COLORS = ['#1e88e5', '#e53935', '#43a047', '#fb8c00', '#8e24aa', '#00897b', '#6d4c41', '#3949ab']

/** Secțiunea OBD-II a raportului: rezumatul, tabelul min/medie/max și câte un grafic pe valoare. */
export function obdSection(j: Journal): string {
  const log = j.obd
  if (!log || !log.rows.length) return ''
  const span = Math.max(1, j.end - j.start)
  // la clipuri / drumuri scurte: mai puține coloane, altfel cele goale rup linia
  const n = Math.max(2, Math.min(120, Math.ceil(log.rows.length / 2)))
  const lines = j.summary ? tripObdLines(j.summary) : []
  const col = (ms: number) => Math.max(0, Math.min(n - 1, Math.floor((ms / span) * n)))
  // coloanele în care adaptorul a răspuns: acolo valorile citite rar se leagă între ele
  const online = new Array<boolean>(n).fill(false)
  for (const r of log.rows) online[col(r[0] as number)] = true
  const rowsHtml: string[] = []
  const charts: string[] = []
  log.keys.forEach((k, i) => {
    const def = PID_BY_KEY[k]
    const fmt = (v: number) => v.toFixed(def?.digits ?? 0)
    const sum = new Array<number>(n).fill(0)
    const cnt = new Array<number>(n).fill(0)
    let min = Infinity
    let max = -Infinity
    let tot = 0
    let m = 0
    for (const r of log.rows) {
      const v = r[i + 1]
      if (v == null) continue
      const c = col(r[0] as number)
      sum[c] += v
      cnt[c]++
      min = Math.min(min, v)
      max = Math.max(max, v)
      tot += v
      m++
    }
    if (!m) return
    const label = def ? metricLabel(def) : k
    const unit = def?.unit ?? ''
    rowsHtml.push(`<tr><td>${esc(label)}</td><td>${fmt(min)}</td><td>${fmt(tot / m)}</td><td>${fmt(max)}</td><td>${esc(unit)}</td><td>${m}</td></tr>`)
    if (def?.kind !== 'number' && m >= 3)
      charts.push(
        `<div class="oc"><div class="ol">${esc(label)} <span class="muted">${fmt(min)}–${fmt(max)} ${esc(unit)}</span></div>${lineSvg(
          bridge(sum.map((x, c) => (cnt[c] ? x / cnt[c] : null)), online),
          260,
          54,
          OBD_COLORS[i % OBD_COLORS.length],
        )}</div>`,
      )
  })
  const car = j.summary?.obd?.car
  return `<h2>OBD-II${car ? ` · ${esc(car)}` : ''}</h2>
${lines.length ? `<p>${lines.map(esc).join('<br>')}</p>` : ''}
<table><tr><th>${esc(tr('Valoare'))}</th><th>min</th><th>${esc(tr('medie'))}</th><th>max</th><th></th><th>${esc(tr('citiri'))}</th></tr>${rowsHtml.join('')}</table>
<div class="og">${charts.join('')}</div>
<p class="muted">${esc(tr('Valorile citite de la mașină prin adaptorul OBD-II, la circa 2 s. Tabelul complet, pe secundă, e în CSV.'))}</p>`
}

/** Tangajul și ruliul telefonului pe tot drumul: tabel + câte un grafic (linia = media, banda = min–max). */
export function attitudeSection(tele: readonly TeleTuple[] | undefined, start: number, span: number, carFrom?: number): string {
  // offroad: de la `carFrom` ms unghiurile sunt ale mașinii, altfel ale telefonului
  const car = carFrom != null
  const xs = (tele ?? []).filter((p) => p[0] >= (carFrom ?? 0))
  const w = 540
  const h = 60
  const parts = (
    [
      [tr('Tangaj'), car ? tr('Tangaj (sus: urcare, jos: coborâre)') : tr('Tangaj (sus: camera spre cer, jos: spre drum)'), PITCH, '#1e88e5'],
      [tr('Ruliu'), tr('Ruliu (sus: spre dreapta, jos: spre stânga)'), ROLL, '#fb8c00'],
    ] as const
  ).flatMap(([name, title, axis, color]) => {
    const s = angleStats(xs, axis)
    if (!s) return []
    const c = angleChart(xs, axis, span, w, h)
    const label = (y: number, v: number) => `<text x="${w - 4}" y="${y}" text-anchor="end" font-size="9" fill="#666">${v}°</text>`
    return [
      {
        row: `<tr><td>${esc(name)}</td><td>${deg(s.avg)}</td><td>${deg(s.min)} (${clock(start + s.minAt)})</td><td>${deg(s.max)} (${clock(start + s.maxAt)})</td></tr>`,
        chart: c
          ? `<div style="page-break-inside:avoid;margin-top:8px"><div class="ol">${esc(title)}</div><svg width="${w}" height="${h}" style="background:#f4f4f6;border-radius:6px"><path d="${c.band}" fill="${color}" fill-opacity="0.22"/>${
              c.zero != null ? `<line x1="0" x2="${w}" y1="${c.zero}" y2="${c.zero}" stroke="#999" stroke-dasharray="4 4"/>` : ''
            }<path d="${c.line}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/>${label(11, c.hi)}${label(h - 4, c.lo)}</svg></div>`
          : '',
      },
    ]
  })
  const body = parts.length
    ? `<table><tr><th></th><th>${esc(tr('Media'))}</th><th>${esc(tr('Minim'))}</th><th>${esc(tr('Maxim'))}</th></tr>${parts.map((p) => p.row).join('')}</table>${parts.map((p) => p.chart).join('')}
<p class="muted">${esc(car ? tr('Înclinarea mașinii față de poziția de zero aleasă pe loc drept.') : tr('Unghiurile telefonului față de orizontală: includ și cum stă în suport, și panta drumului.'))}</p>`
    : `<p style="color:#888">${esc(tr('Fără istoric de tangaj și ruliu: drum înregistrat înainte de această funcție sau cu telemetria oprită.'))}</p>`
  return `<h2>${esc(tr('Tangaj și ruliu'))}</h2>${body}`
}

/** stilul comun al rapoartelor PDF (călătorie, pachet de probă) */
export const REPORT_CSS = `body{font-family:-apple-system,Roboto,sans-serif;color:#111;margin:28px;font-size:12px}
h1{font-size:20px;margin:0;text-transform:capitalize}h2{font-size:14px;margin:18px 0 6px}
.sub{color:#666;margin:2px 0 10px}.grid{display:flex;flex-wrap:wrap;gap:8px 18px;margin:10px 0}
.st{width:150px}.st b{display:block;font-size:15px}.st span{color:#666;font-size:11px}
.score{display:inline-block;padding:6px 12px;border-radius:12px;color:#fff;font-weight:800;font-size:18px}
table{border-collapse:collapse;width:100%}td{padding:3px 6px;border-bottom:1px solid #eee;vertical-align:top}
tr.s1 td{background:#fff8e1}tr.s2 td{background:#ffebee}a{color:#1565c0}
.muted{color:#888;font-size:10px}th{text-align:left;padding:3px 6px;border-bottom:1px solid #ccc;font-size:11px}
.leg{display:flex;flex-wrap:wrap;gap:3px 12px;margin:6px 0;font-size:10px;color:#555}.leg i{display:inline-block;width:8px;height:8px;border-radius:4px;border:1px solid #999;margin-right:4px}
.ax{display:flex;justify-content:space-between;width:540px;color:#888;font-size:10px}.band{display:flex;align-items:center;gap:8px;margin:3px 0}.band i{display:block;height:9px;border-radius:3px}
.band span:first-child{width:90px}.band div{width:330px;background:#eee;border-radius:3px}.og{display:flex;flex-wrap:wrap;gap:10px 18px;margin-top:10px}.oc{width:260px;page-break-inside:avoid}.ol{font-size:11px;font-weight:600;margin-bottom:2px}`

export interface JournalReportOptions {
  /** harta de sub traseu (`loadMapTiles`) */
  tiles?: MapTiles | null
  /** numerele de înmatriculare citite, doar dacă omul le păstrează */
  plates?: readonly { t: number; plate: string }[]
  /** clipul mai există pe telefon? (lipsește = nu scriem nimic) */
  clipExists?: (path: string) => boolean
  /** harta cu curbe de nivel a unui drum offroad (`terrainImage`) */
  terrain?: string | null
  /** raportul acoperă doar un clip; `trip` = drumul din care face parte */
  clip?: { trip?: { start: number; end: number } | null }
}

/**
 * Raportul călătoriei ca pagină HTML (A4), transformat în PDF de expo-print. Are tot ce arată
 * ecranul „Detalii călătorie”, în aceeași ordine: ce se adaugă acolo se adaugă și aici.
 */
export function journalHtml(j: Journal, mph: boolean, o: JournalReportOptions = {}): string {
  const s = j.summary
  const unit = mph ? 'mph' : 'km/h'
  const conv = (v: number) => (mph ? v * 2.23694 : v * 3.6)
  const spd = (v: number) => `${Math.round(conv(v))} ${unit}`
  const span = j.end - j.start
  // pe bucăți scurte contează secundele și zecile de metri
  const short = span < 20 * 60_000
  const dur = short ? journalDuration : formatDuration
  const dist = (m: number) => `${(mph ? m / 1609.34 : m / 1000).toFixed(short ? 2 : 1).replace('.', decSep())} ${mph ? 'mi' : 'km'}`
  const f2 = (v: number) => v.toFixed(2).replace('.', decSep())
  const maps = (lat: number, lon: number) => `<a href="https://www.google.com/maps?q=${lat},${lon}">${lat.toFixed(5)}, ${lon.toFixed(5)}</a>`
  const stat = (label: string, value: string) => `<div class="st"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
  const grid = (xs: string[]) => `<div class="grid">${xs.join('')}</div>`
  const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>${body}` : '')
  const table = (rows: string[], head: string[] = []) =>
    rows.length ? `<table>${head.length ? `<tr>${head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr>` : ''}${rows.join('')}</table>` : ''
  const hm = (ms: number) => (short ? clock(ms) : clock(ms).slice(0, 5))
  const axis = `<div class="ax"><span>${hm(j.start)}</span><span>${hm(j.end)}</span></div>`
  const chart = (title: string, svg: string) => `<div class="ch"><div class="ol">${esc(title)}</div>${svg}${axis}</div>`

  const sc = scoreJournal(j)
  const route = j.route ?? []
  const tele = j.tele ?? []
  const g = gStats(tele)
  // pe un drum forestier mersul încet nu e aglomerație
  const jams = j.offroad ? [] : findJams(route)
  const prof = routeProfile(j)
  /** ultima trecere din drumul ăsta prin fiecare groapă */
  const passOf = (p: Pothole) => p.hits?.filter((x) => x[2] >= j.start && x[2] <= j.end).pop()
  const holeAt = (p: Pothole) => passOf(p)?.[2] ?? p.last
  const holes = potholesBetween(j.start, j.end).sort((a, b) => holeAt(a) - holeAt(b))
  // cel mult o coloană la două probe, ca graficele drumurilor scurte să nu aibă goluri
  const fit = (n: number) => Math.max(1, Math.min(120, Math.ceil(n / 2)))

  // ---- cifrele ----
  const stats: string[] = []
  if (s) {
    stats.push(stat(tr('Distanță'), dist(s.distance)))
    stats.push(stat(tr('Durată'), dur(s.end - s.start)))
    stats.push(stat(tr('În mișcare'), dur(s.movingMs)))
    stats.push(stat(tr('Viteză medie'), spd(tripAvg(s))))
    if (s.movingMs > 0) stats.push(stat(tr('Medie în mișcare'), spd(s.movingAvgSpeed ?? s.distance / (s.movingMs / 1000))))
    stats.push(stat(tr('Viteză maximă'), spd(s.maxSpeed)))
    const hc = harshCounts(j.tele, j.route)
    stats.push(stat(tr('Impacturi / frânări'), `${s.impacts} / ${Math.max(s.brakes, hc.brakes)}`))
    stats.push(stat(tr('Accelerări / viraje'), `${s.accels == null && !hc.source ? '—' : Math.max(s.accels ?? 0, hc.accels)} / ${s.turns == null && !hc.source ? '—' : Math.max(s.turns ?? 0, hc.turns)}`))
    if (!j.offroad) stats.push(stat(tr('Peste limită'), s.overLimitMs ? `${journalDuration(s.overLimitMs)}, max +${Math.round(s.maxOverKmh ?? 0)} km/h` : '—'))
    stats.push(stat(tr('Urcare / coborâre'), s.climb == null ? '—' : `${Math.round(s.climb)} / ${Math.round(s.descent ?? 0)} m`))
    if (s.pauses?.length) stats.push(stat(tr('Pauze'), `${s.pauses.length}× · ${dur(s.pauses.reduce((a, p) => a + p.end - p.start, 0))}`))
  }
  stats.push(stat(tr('Forță g maximă'), j.gMax ? `${f2(j.gMax)} g` : '—'))
  if (!j.summaryOnly) stats.push(stat(tr('Opriri'), String(j.halts.length)))
  if (jams.length) stats.push(stat(tr('În aglomerat'), `${formatDuration(jams.reduce((a, x) => a + x.to - x.from, 0))} · ${jams.length}×`))
  if (!j.offroad && !j.summaryOnly) stats.push(stat(tr('Semne văzute'), String(j.signs.length)))
  stats.push(stat(tr('Gropi'), String(holes.length)))
  const degrees = (j.temps ?? []).map((x) => x[1]).filter((x): x is number => x != null)
  if (degrees.length) stats.push(stat(tr('Temperatură'), `${Math.min(...degrees).toFixed(0)}–${Math.max(...degrees).toFixed(0)} °C`))
  const batt = (j.temps ?? []).filter((x) => x[3] != null)
  if (batt.length) stats.push(stat(tr('Baterie'), `${batt[0][3]}% → ${batt[batt.length - 1][3]}%`))
  if (j.longestStintMs) stats.push(stat(tr('Cel mai lung fără pauză'), dur(j.longestStintMs)))
  if (j.nightMs) stats.push(stat(tr('Condus noaptea'), dur(j.nightMs)))

  // ---- viteză, altitudine ----
  const speeds = route.filter((p) => p[3] >= 0).map((p) => [p[0], conv(p[3])] as [number, number])
  const speedCols = cols(speeds, span, fit(speeds.length))
  const alts = route.filter((p) => p[4] !== -9999).map((p) => p[4])
  const altMin = Math.min(...alts.slice(0, 1), ...prof.alt)
  const altMax = Math.max(...alts.slice(0, 1), ...prof.alt)
  const bandTotal = prof.bands.reduce((a, b) => a + b.ms, 0)
  const bands = prof.bands
    .map(
      (b) =>
        `<div class="band"><span>${esc(tr(mph ? b.labelMph : b.label))} ${unit}</span><div><i style="width:${((100 * b.ms) / Math.max(1, bandTotal)).toFixed(1)}%;background:${b.color}"></i></div><span>${dur(b.ms)}</span></div>`,
    )
    .join('')
  const jamRows = jams.map(
    (x) => `<tr><td>${clock(j.start + x.from)} – ${clock(j.start + x.to)}</td><td>${esc(jamText(x, mph))}</td><td>${maps(x.lat, x.lon)}</td></tr>`,
  )

  // ---- accelerare / frânare din GPS, forța g din accelerometru ----
  const ap = accelProfile(route, Math.min(80, fit(route.length)))
  const at = (label: string, ms: number, v: number) => stat(v ? `${label} (${clock(j.start + ms)})` : label, `${f2(v)} g`)
  const accel =
    ap.maxAccel || ap.maxBrake
      ? grid([
          at(tr('Accelerare maximă'), ap.maxAccel?.t ?? 0, ap.maxAccel?.g ?? 0),
          at(tr('Frânare maximă'), ap.maxBrake?.t ?? 0, ap.maxBrake?.g ?? 0),
          stat(tr('Secunde peste 0,25 g'), tr('{hardAccelS} acc · {hardBrakeS} frână', { hardAccelS: ap.hardAccelS, hardBrakeS: ap.hardBrakeS })),
        ]) +
        chart(
          tr('Sus accelerare (verde), jos frânare (roșu), din viteza GPS'),
          barsSvg(ap.cols.map(([a, b]) => (a >= -b ? a : b)), 540, 60, '#34c759', true),
        )
      : ''
  const gCols = Math.min(80, fit(tele.length))
  const force =
    tele.length > 1
      ? grid([
          ...(g.axes
            ? [
                at(tr('Frânare maximă'), g.brakeAt, g.maxBrake),
                at(tr('Accelerare maximă'), g.accelAt, g.maxAccel),
                stat(tr('Lateral stânga / dreapta'), `${f2(g.maxLeft)} / ${f2(g.maxRight)} g`),
                stat(tr('Secunde peste 0,3 g'), tr('{hardBrakeS} frână · {hardAccelS} acc · {hardTurnS} viraj', { hardBrakeS: g.hardBrakeS, hardAccelS: g.hardAccelS, hardTurnS: g.hardTurnS })),
              ]
            : [stat(tr('Forță orizontală maximă'), `${f2(g.maxHoriz)} g`)]),
          stat(tr('Denivelări (vertical max)'), `${f2(g.maxVert)} g`),
          stat(tr('Netezime (medie orizontală)'), `${f2(g.smooth)} g`),
        ]) +
        (g.axes
          ? chart(tr('Față / spate (sus accelerare, jos frânare)'), barsSvg(gColumns(tele, 1, gCols), 540, 60, '#34c759', true)) +
            chart(tr('Lateral (sus dreapta, jos stânga)'), barsSvg(gColumns(tele, 2, gCols), 540, 60, '#5c8ddb', true, '#ff9500')) +
            `<div class="ch"><div class="ol">${esc(tr('Cercul g-g'))}</div>${ggSvg(tele)}</div>`
          : `<p class="muted">${esc(tr('Axa de mers a telefonului nu era încă determinată pe acest drum, așa că frânările și virajele nu pot fi separate. Se determină automat după câteva accelerări și frânări (sau Setări → Video și imagine → Calibrează orizontul).'))}</p>` +
            chart(tr('Forța orizontală pe parcurs'), barsSvg(gColumns(tele, 4, gCols), 540, 60, '#ff9500')))
      : ''

  // ---- listele ----
  const events = j.events.map(
    (e) =>
      `<tr class="s${e.sev ?? 0}"><td>${clock(e.t)}</td><td>${esc(tr(e.text))}</td><td>${
        e.lat != null && e.lon != null ? `<a href="https://www.google.com/maps?q=${e.lat},${e.lon}">${esc(tr('hartă'))}</a>` : ''
      }</td></tr>`,
  )
  const holeRows = holes.map((p) => {
    const hit = passOf(p)
    const g = hit?.[1] ?? p.g
    const kmh = hit && hit[0] >= 0 ? hit[0] : p.kmh
    return `<tr><td>${clock(holeAt(p))}</td><td>${esc(tr(POTHOLE_LABELS[potholeLevel(g)]))}</td><td>${f2(g)} g</td><td>${
      kmh != null ? spd(kmh / 3.6) : ''
    }</td><td>${p.n}</td><td>${maps(p.lat, p.lon)}</td></tr>`
  })
  const comps = sc.components.map(
    (c) =>
      `<tr><td>${esc(c.label)} <span class="muted">${esc(tr('· pondere'))} ${c.weight}%</span></td><td>${c.score ?? esc(tr('nemăsurat'))}</td><td>${esc(c.why.join('; '))}${
        c.moments.length ? `<br><span class="muted">${c.moments.slice(0, 12).map(clock).join(' · ')}</span>` : ''
      }<br><span class="muted">${esc(c.rule)}</span></td></tr>`,
  )
  const halts = j.halts.map((x) => `<tr><td>${clock(x.start)} – ${clock(x.end)}</td><td>${journalDuration(x.end - x.start)}</td><td>${maps(x.lat, x.lon)}</td></tr>`)
  const checks = j.signChecks.map(
    (c) =>
      `<tr><td>${clock(c.t)}</td><td>${esc(tr(c.sign))}${esc(tr(': minim'))} ${c.minKmh} km/h</td><td style="color:${c.ok ? '#2e7d32' : '#c62828'}">${esc(c.ok ? tr('✓ respectat') : tr('✗ nerespectat'))}</td></tr>`,
  )
  const plates = (o.plates ?? []).map((p) => `<tr><td>${clock(p.t)}</td><td><b>${esc(p.plate)}</b></td></tr>`)
  // o probă pe minut: la drumuri lungi, una din cinci, ca pe ecran
  const temps = (degrees.length || batt.length ? (j.temps ?? []) : [])
    .filter((_, i, a) => short || i % 5 === 0 || i === a.length - 1)
    .map(
      (x) =>
        `<tr><td>${clock(x[0])}</td><td>${x[1] != null ? `${x[1].toFixed(1)} °C` : '—'}${x[3] != null ? esc(tr(' · baterie {0}%', { 0: x[3] })) : ''}${esc(x[4] ? tr(' · la încărcat') : tr(' · pe baterie'))}</td></tr>`,
    )
  const clips = j.clips.map(
    (c) =>
      `<tr><td>${clock(c.t)}</td><td>${esc(tr(c.label))} · ${esc(tr(c.reason))}${o.clipExists && !o.clipExists(c.path) ? esc(tr(' (șters)')) : ''}</td><td class="muted">${esc(c.path.split('/').pop() ?? '')}</td></tr>`,
  )

  const trip = o.clip?.trip
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${REPORT_CSS}
tr,svg,.ch,.band{page-break-inside:avoid}h2{page-break-after:avoid}.ch{margin-top:8px}</style></head><body>
<h1>${tr(j.offroad ? 'Rezumat Offroad' : 'Detalii călătorie')} · ${esc(dateLong(j.start))}</h1>
<div class="sub">${clock(j.start)} – ${clock(j.end)}${j.mode ? tr(' · mod {0}', { 0: esc(tr(j.mode)) }) : ''}${
    j.places?.from || j.places?.to ? `<br>${esc(j.places?.from ?? '?')} → ${esc(j.places?.to ?? '?')}` : ''
  }${o.clip ? `<br>${esc(tr('Doar bucata de drum din clip. Toate cifrele sunt calculate pe acest interval.'))}` : ''}${
    trip ? `<br>${esc(tr('Drumul întreg: {0} – {1}', { 0: clock(trip.start), 1: clock(trip.end) }))}` : ''
  }</div>
${
    j.offroad
      ? ''
      : `<span class="score" style="background:${sc.total >= 85 ? '#2e7d32' : sc.total >= 70 ? '#f9a825' : '#c62828'}">${sc.total}/100</span>
<span style="margin-left:8px">${esc(scoreWord(sc.total))}</span>`
  }
${j.offroad ? '' : section(tr('Scor șofer'), table(comps))}
${routeSvg(j, holes, o.tiles)}
${grid(stats)}
${j.offroad ? offroadSection(j, o.terrain ?? null) : ''}
${prof.maxAt ? `<p>${esc(tr('Viteza maximă'))} <b>${spd(prof.maxAt.v)}</b> ${esc(tr('la'))} <b>${clock(prof.maxAt.t)}</b> · ${maps(prof.maxAt.lat, prof.maxAt.lon)}</p>` : ''}
${speedCols.some((x) => x) ? section(`${tr('Viteza pe parcurs')} (max ${Math.round(Math.max(...speedCols))} ${unit})`, barsSvg(speedCols, 540, 70, '#1e88e5') + axis) : ''}
${alts.length > 1 ? section(`${tr('Altitudine')} (${Math.round(altMin)}–${Math.round(altMax)} m)`, barsSvg(altBars(route, span, fit(alts.length), altMin), 540, 50, '#5c8ddb') + axis) : ''}
${bandTotal ? section(tr('Timp pe trepte de viteză'), bands) : ''}
${jams.length ? section(`${tr('Porțiuni aglomerate (')}${jams.length})`, `<p class="muted">${esc(tr('Mers sub'))} ${jamKmhLabel(mph)} ${esc(tr('în medie, cel puțin 2 minute. Pe hartă: dungile roșii.'))}</p>${table(jamRows)}`) : ''}
${section(tr('Accelerare și frânare'), accel)}
${section(tr('Forța g'), force)}
${j.summaryOnly ? '' : attitudeSection(j.tele, j.start, span, j.offroad?.tiltFrom)}
${obdSection(j)}
${section(tr('Gropi'), table(holeRows, [tr('Ora'), tr('Mărime'), tr('Șoc'), tr('Viteză'), tr('Treceri'), tr('Loc')]))}
${section(`${tr('Cronologie')} (${j.events.length})`, table(events))}
${section(tr('Opriri'), table(halts))}
${section(tr('Stop și Cedează'), table(checks))}
${section(tr('Numere de înmatriculare'), table(plates))}
${section(tr('Temperatură și baterie'), table(temps))}
${section(tr('Clipuri păstrate'), table(clips))}
<p class="muted">${tr('Generat de IronGate Drive')} · ${esc(new Date().toLocaleString(locale()))}</p>
</body></html>`
}

/** Altitudinea medie pe coloane, peste cea minimă (coloanele fără date țin ultima valoare). */
function altBars(route: NonNullable<Journal['route']>, span: number, n: number, min: number): number[] {
  const sum = new Array<number>(n).fill(0)
  const cnt = new Array<number>(n).fill(0)
  for (const p of route) {
    if (p[4] === -9999) continue
    const c = Math.max(0, Math.min(n - 1, Math.floor((p[0] / Math.max(1, span)) * n)))
    sum[c] += p[4]
    cnt[c]++
  }
  let last = min
  return sum.map((x, c) => {
    if (cnt[c]) last = x / cnt[c]
    return Math.max(0, last - min) + 1
  })
}

/** Cercul g-g: lateral pe orizontală, accelerare sus / frânare jos, inele la 0,2–0,8 g. */
function ggSvg(tele: readonly TeleTuple[]): string {
  const size = 200
  const c = size / 2
  const max = 0.8
  const k = (v: number) => (Math.max(-max, Math.min(max, v)) / max) * (c - 2)
  const xs = tele.filter((p) => Math.hypot(p[1], p[2]) >= 0.05)
  const step = Math.max(1, Math.ceil(xs.length / 600))
  const rings = [0.2, 0.4, 0.6, 0.8]
    .map((v) => `<circle cx="${c}" cy="${c}" r="${k(v).toFixed(1)}" fill="none" stroke="#ccc"/><text x="${c + 3}" y="${(c - k(v) + 10).toFixed(1)}" font-size="8" fill="#888">${v.toFixed(1).replace('.', decSep())}</text>`)
    .join('')
  const dots = xs
    .filter((_, i) => i % step === 0)
    .map(([, lon, lat]) => {
      const v = Math.hypot(lat, lon)
      return `<circle cx="${(c + k(lat)).toFixed(1)}" cy="${(c - k(lon)).toFixed(1)}" r="2" fill="${v > 0.4 ? '#ff3b30' : v > 0.25 ? '#e0a800' : '#34c759'}"/>`
    })
    .join('')
  return `<svg width="${size}" height="${size}" style="background:#f4f4f6;border-radius:6px"><line x1="${c}" x2="${c}" y1="0" y2="${size}" stroke="#ddd"/><line x1="0" x2="${size}" y1="${c}" y2="${c}" stroke="#ddd"/>${rings}${dots}</svg>`
}

/** CSV-ul unui clip (secunda 0 = începutul clipului): pentru overlay în editoare video sau Excel. */
export function clipCsv(t: ClipTrack): string {
  return journalCsv({
    start: t.start,
    route: t.samples.map((p) => [p[0], p[1], p[2], p[3], p[4] ?? -9999, p[5] ?? -1]),
    tele: t.tele,
    events: (t.signs ?? []).map(([ms, label]) => ({ t: t.start + ms, kind: 'sign' as const, text: tr(label) })),
  })
}
