import { harshCounts } from './harshEvents'
import { angleChart, angleStats, deg, PITCH, ROLL } from './attitudeStats'
import { gStats } from './gstats'
import type { Journal } from './journal'
import { potholeLevel, POTHOLE_LABELS, potholesBetween, type Pothole } from './potholes'
import { cleanRoute } from './routeStats'
import type { ClipTrack } from './track'
import { scoreJournal, scoreWord } from './score'
import { formatDuration, tripAvg, tripObdLines } from './trip'
import { metricLabel, PID_BY_KEY } from './obd/pids'
import type { ObdTripLog } from './obd/history'
import type { TeleTuple } from './telemetry'
import { lang, locale, t as tr } from '../i18n'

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

/** Traseul ca SVG (proiecție plată pe cutia traseului, suficientă pentru un oraș / o țară). */
export function routeSvg(j: Journal, w: number, h: number, holes: readonly Pothole[] = []): string {
  const r = cleanRoute(j.route ?? [])
  if (r.length < 2) return ''
  let minLat = Infinity
  let maxLat = -Infinity
  let minLon = Infinity
  let maxLon = -Infinity
  for (const p of r) {
    minLat = Math.min(minLat, p[1])
    maxLat = Math.max(maxLat, p[1])
    minLon = Math.min(minLon, p[2])
    maxLon = Math.max(maxLon, p[2])
  }
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180)
  const dx = Math.max(1e-5, (maxLon - minLon) * k)
  const dy = Math.max(1e-5, maxLat - minLat)
  const sc = Math.min((w - 20) / dx, (h - 20) / dy)
  const ox = (w - dx * sc) / 2
  const oy = (h - dy * sc) / 2
  const X = (lon: number) => ox + (lon - minLon) * k * sc
  const Y = (lat: number) => h - oy - (lat - minLat) * sc
  const step = Math.max(1, Math.ceil(r.length / 1500))
  const segs: string[] = []
  for (let i = step; i < r.length; i += step) {
    const a = r[i - step]
    const b = r[i]
    const kmh = Math.max(0, b[3]) * 3.6
    const c = kmh < 30 ? '#34c759' : kmh < 50 ? '#8bd450' : kmh < 90 ? '#e0b000' : kmh < 130 ? '#ff9500' : '#ff3b30'
    segs.push(`<line x1="${X(a[2]).toFixed(1)}" y1="${Y(a[1]).toFixed(1)}" x2="${X(b[2]).toFixed(1)}" y2="${Y(b[1]).toFixed(1)}" stroke="${c}"/>`)
  }
  const ev = j.events
    .filter((e) => e.lat != null && (e.sev ?? 0) >= 1)
    .map((e) => `<circle cx="${X(e.lon!).toFixed(1)}" cy="${Y(e.lat!).toFixed(1)}" r="4" fill="${e.sev === 2 ? '#c62828' : '#f9a825'}"/>`)
  // gropile: romburi maro (închis = mare), lângă traseu
  const near = (lat: number, lon: number) => {
    const x = X(lon)
    const y = Y(lat)
    return x >= -6 && x <= w + 6 && y >= -6 && y <= h + 6
  }
  const ph = holes
    .filter((p) => near(p.lat, p.lon))
    .map((p) => {
      const z = potholeLevel(p.g) === 2 ? 6 : 4.5
      const x = X(p.lon)
      const y = Y(p.lat)
      return `<polygon points="${x.toFixed(1)},${(y - z).toFixed(1)} ${(x + z).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${(y + z).toFixed(1)} ${(x - z).toFixed(1)},${y.toFixed(1)}" fill="${potholeLevel(p.g) === 2 ? '#7a3b0c' : '#b5651d'}" stroke="#fff" stroke-width="1.2"/>`
    })
  const a = r[0]
  const b = r[r.length - 1]
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="background:#f4f4f6;border-radius:8px">
<g stroke-width="3" stroke-linecap="round">${segs.join('')}</g>${ph.join('')}${ev.join('')}
<circle cx="${X(a[2])}" cy="${Y(a[1])}" r="6" fill="#2e7d32"/><circle cx="${X(b[2])}" cy="${Y(b[1])}" r="6" fill="#111"/></svg>`
}

/** Grafic de bare SVG (valori pe coloane). */
export function barsSvg(values: number[], w: number, h: number, color: string, signed = false): string {
  if (!values.length) return ''
  const m = Math.max(signed ? 0.3 : 1, ...values.map(Math.abs))
  const bw = w / values.length
  const mid = signed ? h / 2 : h
  const bars = values
    .map((v, i) => {
      const bh = (Math.abs(v) / m) * (signed ? h / 2 : h)
      const y = v >= 0 ? mid - bh : mid
      const c = signed && v < 0 ? '#ff3b30' : color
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

const OBD_COLORS = ['#1e88e5', '#e53935', '#43a047', '#fb8c00', '#8e24aa', '#00897b', '#6d4c41', '#3949ab']

/** Secțiunea OBD-II a raportului: rezumatul, tabelul min/medie/max și câte un grafic pe valoare. */
export function obdSection(j: Journal): string {
  const log = j.obd
  if (!log || !log.rows.length)
    return `<h2>OBD-II</h2><p style="color:#888">${esc(tr('OBD indisponibil: adaptorul nu a fost conectat în această călătorie.'))}</p>`
  const span = Math.max(1, j.end - j.start)
  // la clipuri / drumuri scurte: mai puține coloane, altfel cele goale rup linia
  const n = Math.max(2, Math.min(120, Math.ceil(log.rows.length / 2)))
  const lines = j.summary ? tripObdLines(j.summary) : []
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
      const c = Math.min(n - 1, Math.floor(((r[0] as number) / span) * n))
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
          sum.map((x, c) => (cnt[c] ? x / cnt[c] : null)),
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
export function attitudeSection(tele: readonly TeleTuple[] | undefined, start: number, span: number): string {
  const xs = tele ?? []
  const w = 540
  const h = 60
  const parts = (
    [
      [tr('Tangaj'), tr('Tangaj (sus: camera spre cer, jos: spre drum)'), PITCH, '#1e88e5'],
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
<p class="muted">${esc(tr('Unghiurile telefonului față de orizontală: includ și cum stă în suport, și panta drumului.'))}</p>`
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
.og{display:flex;flex-wrap:wrap;gap:10px 18px;margin-top:10px}.oc{width:260px;page-break-inside:avoid}.ol{font-size:11px;font-weight:600;margin-bottom:2px}`

/** Raportul călătoriei ca pagină HTML (A4), transformat în PDF de expo-print. */
export function journalHtml(j: Journal, mph: boolean): string {
  const s = j.summary
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const dist = (m: number) => (mph ? `${(m / 1609.34).toFixed(1)} mi` : `${(m / 1000).toFixed(1)} km`)
  const sc = scoreJournal(j)
  const g = gStats(j.tele ?? [])
  const span = j.end - j.start
  const speedCols = cols(
    (j.route ?? []).filter((p) => p[3] >= 0).map((p) => [p[0], p[3] * (mph ? 2.23694 : 3.6)] as [number, number]),
    span,
  )
  const altCols = cols((j.route ?? []).filter((p) => p[4] !== -9999).map((p) => [p[0], p[4]] as [number, number]), span)
  const altMin = Math.min(...altCols.filter((x) => x), Infinity)
  const lonCols = cols((j.tele ?? []).map((p) => [p[0], p[1]] as [number, number]), span)
  const stat = (label: string, value: string) => `<div class="st"><b>${esc(value)}</b><span>${esc(label)}</span></div>`
  const stats: string[] = []
  if (s) {
    stats.push(stat(tr('Distanță'), dist(s.distance)))
    stats.push(stat(tr('Durată'), formatDuration(s.end - s.start)))
    stats.push(stat(tr('În mișcare'), formatDuration(s.movingMs)))
    stats.push(stat(tr('Viteză medie'), spd(tripAvg(s))))
    if (s.movingAvgSpeed) stats.push(stat(tr('Medie în mișcare'), spd(s.movingAvgSpeed)))
    stats.push(stat(tr('Viteză maximă'), spd(s.maxSpeed)))
    const hc = harshCounts(j.tele, j.route)
    stats.push(stat(tr('Impacturi / frânări'), `${s.impacts} / ${Math.max(s.brakes, hc.brakes)}`))
    stats.push(stat(tr('Accelerări / viraje'), `${Math.max(s.accels ?? 0, hc.accels)} / ${Math.max(s.turns ?? 0, hc.turns)}`))
    if (s.overLimitMs) stats.push(stat(tr('Peste limită'), `${formatDuration(s.overLimitMs)}, max +${Math.round(s.maxOverKmh ?? 0)}`))
    stats.push(stat(tr('Urcare / coborâre'), `${Math.round(s.climb ?? 0)} / ${Math.round(s.descent ?? 0)} m`))
  }
  stats.push(stat(tr('Opriri'), String(j.halts.length)))
  stats.push(stat(tr('Semne văzute'), String(j.signs.length)))
  if (g.axes) {
    stats.push(stat(tr('Frânare maximă'), `${g.maxBrake.toFixed(2)} g`))
    stats.push(stat(tr('Accelerare maximă'), `${g.maxAccel.toFixed(2)} g`))
    stats.push(stat(tr('Lateral max'), `${Math.max(g.maxLeft, g.maxRight).toFixed(2)} g`))
  } else stats.push(stat(tr('Forță g maximă'), `${j.gMax.toFixed(2)} g`))
  if (j.nightMs) stats.push(stat(tr('Condus noaptea'), formatDuration(j.nightMs)))
  if (j.longestStintMs) stats.push(stat(tr('Cel mai lung fără pauză'), formatDuration(j.longestStintMs)))

  const events = j.events
    .filter((e) => e.kind !== 'sign' || j.events.length < 300)
    .map(
      (e) =>
        `<tr class="s${e.sev ?? 0}"><td>${clock(e.t)}</td><td>${esc(tr(e.text))}</td><td>${
          e.lat != null ? `<a href="https://www.google.com/maps?q=${e.lat},${e.lon}">${tr('hartă')}</a>` : ''
        }</td></tr>`,
    )
    .join('')
  const holes = potholesBetween(j.start, j.end)
  stats.push(stat(tr('Gropi'), String(holes.length)))
  const holeRows = holes
    .map((p) => {
      const at = p.hits?.filter((x) => x[2] >= j.start && x[2] <= j.end).pop()
      const kmh = at && at[0] >= 0 ? at[0] : p.kmh
      return `<tr><td>${clock(at?.[2] ?? p.last)}</td><td>${esc(tr(POTHOLE_LABELS[potholeLevel(p.g)]))}</td><td>${(at?.[1] ?? p.g).toFixed(2)} g</td><td>${
        kmh != null ? spd(kmh / 3.6) : ''
      }</td><td>${p.n}</td><td><a href="https://www.google.com/maps?q=${p.lat},${p.lon}">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</a></td></tr>`
    })
    .join('')
  const comps = sc.components
    .map((c) => `<tr><td>${esc(c.label)}</td><td>${c.score ?? '—'}</td><td>${esc(c.why.join('; '))}</td></tr>`)
    .join('')

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${REPORT_CSS}</style></head><body>
<h1>${tr('Călătorie')} · ${esc(dateLong(j.start))}</h1>
<div class="sub">${clock(j.start)} – ${clock(j.end)}${j.mode ? tr(' · mod {0}', { 0: esc(tr(j.mode)) }) : ''}${
    j.places?.from || j.places?.to ? `<br>${esc(j.places?.from ?? '?')} → ${esc(j.places?.to ?? '?')}` : ''
  }</div>
<span class="score" style="background:${sc.total >= 85 ? '#2e7d32' : sc.total >= 70 ? '#f9a825' : '#c62828'}">${sc.total}/100</span>
<span style="margin-left:8px">${esc(scoreWord(sc.total))}</span>
${routeSvg(j, 540, 300, holes)}
${holes.length ? `<div class="muted">◆ ${tr('groapă')} (${tr('închis = mare')})</div>` : ''}
<div class="grid">${stats.join('')}</div>
${speedCols.some((x) => x) ? `<h2>${tr('Viteza')}</h2>${barsSvg(speedCols, 540, 70, '#1e88e5')}` : ''}
${Number.isFinite(altMin) ? `<h2>${tr('Altitudine (min {0} m)', { 0: Math.round(altMin) })}</h2>${barsSvg(altCols.map((a) => (a ? a - altMin + 1 : 0)), 540, 50, '#5c8ddb')}` : ''}
${g.axes ? `<h2>${tr('Forța g față/spate (sus accelerare, jos frânare)')}</h2>${barsSvg(lonCols, 540, 60, '#34c759', true)}` : ''}
${attitudeSection(j.tele, j.start, span)}
${obdSection(j)}
${holes.length ? `<h2>${tr('Gropi')}</h2><table><tr><th>${tr('Ora')}</th><th>${tr('Mărime')}</th><th>${tr('Șoc')}</th><th>${tr('Viteză')}</th><th>${tr('Treceri')}</th><th>${tr('Loc')}</th></tr>${holeRows}</table>` : ''}
<h2>${tr('Scor șofer')}</h2><table>${comps}</table>
<h2>${tr('Cronologie')}</h2><table>${events}</table>
<p class="muted">${tr('Generat de DashCam')} · ${esc(new Date().toLocaleString(locale()))}</p>
</body></html>`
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
