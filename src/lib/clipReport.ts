import { clipStats } from './clipinfo'
import { gStats } from './gstats'
import type { Journal, JournalEvent } from './journal'
import { type Pothole, POTHOLE_LABELS, potholeLevel } from './potholes'
import { cleanRoute } from './routeStats'
import type { MapTiles } from './mapTiles'
import type { ClipTrack } from './track'
import { attitudeSection, barsSvg, cols, esc, obdSection, REPORT_CSS, routeSvg } from './tripReport'
import { formatDuration } from './trip'
import { locale, t as tr } from '../i18n'
import { APP_NAME } from './variant'

/**
 * Raportul PDF din pachetul de probă: tot ce știm despre clip (loc, viteze, forța g, evenimente,
 * semne, numere, OBD) plus fișierele din arhivă cu amprentele lor. Doar HTML-ul; PDF-ul îl face
 * expo-print, din export.ts.
 */
export interface ReportFile {
  name: string
  sha: string
  size: number
  /** doar la clipuri: numărul intrării din lanțul de amprente, null = nu apare acolo */
  chainSeq?: number | null
  /** intrarea e semnată cu cheia telefonului */
  signed?: boolean
}

export interface ReportShot {
  /** data:image/jpeg;base64,… */
  src: string
  label: string
}

export interface ClipReportInput {
  /** numele clipului pe telefon */
  title: string
  track: ClipTrack | null
  files: ReportFile[]
  events: JournalEvent[]
  potholes: Pothole[]
  shots: ReportShot[]
  /** harta de sub traseu; null = doar traseul */
  tiles: MapTiles | null
  mph: boolean
  device: string
  app: string
}

const MAX_ROWS = 120

const time = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateLong = (ms: number) =>
  new Date(ms).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const size = (b: number) => (b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
const place = (lat: number, lon: number) =>
  `<a href="https://www.google.com/maps?q=${lat},${lon}">${lat.toFixed(6)}, ${lon.toFixed(6)}</a>`
const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>${body}` : '')
const table = (head: string[], rows: string[]) =>
  rows.length ? `<table><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.join('')}</table>` : ''

export function clipReportHtml(o: ClipReportInput): string {
  const { track, mph } = o
  const unit = mph ? 'mph' : 'km/h'
  const conv = (v: number) => (mph ? v * 2.23694 : v * 3.6)
  const spd = (v: number) => `${Math.round(conv(v))} ${unit}`
  const dist = (m: number) => (mph ? `${(m / 1609.34).toFixed(2)} mi` : `${(m / 1000).toFixed(2)} km`)
  const stat = (label: string, value: string) => `<div class="st"><b>${esc(value)}</b><span>${esc(label)}</span></div>`

  const body: string[] = []
  // cel mult o coloană pe probă, ca graficele clipurilor scurte să nu aibă goluri
  const bars = (v: [number, number][], span: number) => cols(v, span, Math.max(1, Math.min(120, Math.ceil(v.length / 2))))
  const samples = track ? cleanRoute(track.samples) : []
  // `bare` = fișier făcut după, doar pentru numere: durata nu e cunoscută
  if (track && track.end > track.start) {
    const span = track.end - track.start
    const st = clipStats({ ...track, samples })
    const moving = samples.filter((x) => x[3] >= 0)
    const fastest = moving.reduce<(typeof moving)[number] | null>((a, b) => (!a || b[3] > a[3] ? b : a), null)
    const peak = (track.g ?? []).reduce<[number, number] | null>((a, b) => (!a || b[1] > a[1] ? b : a), null)
    const g = gStats(track.tele ?? [])

    // harta și OBD-ul din raportul călătoriei cer un jurnal: îi dăm doar bucata clipului
    const j = {
      start: track.start,
      end: track.end,
      events: o.events,
      route: samples.map((p) => [p[0], p[1], p[2], p[3], p[4] ?? -9999, p[5] ?? -1]),
      obd: track.obd ? { keys: track.obd.keys, rows: track.obd.rows.map((r, s) => [s * 1000, ...r]) } : undefined,
      summary: null,
    } as unknown as Journal
    body.push(routeSvg(j, o.potholes, o.tiles))

    const stats = [stat(tr('Durată'), formatDuration(span))]
    if (samples.length > 1) stats.push(stat(tr('Distanță'), dist(st.distance)))
    if (fastest) {
      stats.push(stat(`${tr('Viteză maximă')} (${time(track.start + fastest[0])})`, spd(fastest[3])))
      stats.push(stat(tr('Viteză medie'), spd(st.avgSpeed)))
      stats.push(stat(tr('Viteza la început'), spd(moving[0][3])))
      stats.push(stat(tr('Viteza la final'), spd(moving[moving.length - 1][3])))
    }
    if (peak) stats.push(stat(`${tr('Forță g maximă')} (${time(track.start + peak[0])})`, `${peak[1].toFixed(2)} g`))
    if (g.axes) {
      stats.push(stat(tr('Frânare maximă'), `${g.maxBrake.toFixed(2)} g`))
      stats.push(stat(tr('Accelerare maximă'), `${g.maxAccel.toFixed(2)} g`))
      stats.push(stat(tr('Lateral max'), `${Math.max(g.maxLeft, g.maxRight).toFixed(2)} g`))
    }
    if (st.altMin != null && st.altMax != null) stats.push(stat(tr('Altitudine'), `${Math.round(st.altMin)}–${Math.round(st.altMax)} m`))
    if (st.overLimitSec) stats.push(stat(tr('Peste limită'), `${st.overLimitSec} s (max +${Math.round(st.maxOverKmh)} km/h)`))
    body.push(`<div class="grid">${stats.join('')}</div>`)

    if (samples.length) {
      const a = samples[0]
      const b = samples[samples.length - 1]
      body.push(`<p>${tr('Poziția la început')}: ${place(a[1], a[2])}<br>${tr('Poziția la final')}: ${place(b[1], b[2])}</p>`)
    } else body.push(`<p>${tr('Clipul nu are traseu GPS salvat.')}</p>`)

    const speed = bars(moving.map((p) => [p[0], conv(p[3])] as [number, number]), span)
    if (speed.some((x) => x)) body.push(section(`${tr('Viteza')} (${unit})`, barsSvg(speed, 540, 70, '#1e88e5')))
    const gs = bars(track.g ?? [], span)
    if (gs.some((x) => x)) body.push(section(tr('Forța g'), barsSvg(gs, 540, 60, '#fb8c00')))
    if (g.axes)
      body.push(
        section(
          tr('Forța g față/spate (sus accelerare, jos frânare)'),
          barsSvg(bars((track.tele ?? []).map((p) => [p[0], p[1]] as [number, number]), span), 540, 60, '#34c759', true),
        ),
      )
    body.push(attitudeSection(track.tele, track.start, span))
    if (track.obd) body.push(obdSection(j))

    // tabelul: g-ul fiecărui rând e maximul până la rândul următor, ca vârful să nu se piardă
    const step = Math.max(1, Math.ceil(samples.length / MAX_ROWS))
    const picked = samples.filter((_, i) => i % step === 0)
    let gi = 0
    const rows = picked.map((p, i) => {
      const next = picked[i + 1]?.[0] ?? Infinity
      let top = -1
      for (; gi < (track.g?.length ?? 0) && track.g![gi][0] < next; gi++) if (track.g![gi][0] >= p[0]) top = Math.max(top, track.g![gi][1])
      return `<tr><td>${time(track.start + p[0])}</td><td>${p[3] >= 0 ? spd(p[3]) : ''}</td><td>${top >= 0 ? `${top.toFixed(2)} g` : ''}</td><td>${place(p[1], p[2])}</td></tr>`
    })
    body.push(
      section(tr('Evenimente'), table([], o.events.map((e) => `<tr class="s${e.sev ?? 0}"><td>${time(e.t)}</td><td>${esc(tr(e.text))}</td><td>${e.lat != null && e.lon != null ? place(e.lat, e.lon) : ''}</td></tr>`))),
      section(
        tr('Gropi'),
        table([], o.potholes.map((p) => {
          const at = p.hits?.filter((h) => h[2] >= track.start && h[2] <= track.end).pop()
          return `<tr><td>${time(at?.[2] ?? p.last)}</td><td>${esc(tr(POTHOLE_LABELS[potholeLevel(p.g)]))}</td><td>${(at?.[1] ?? p.g).toFixed(2)} g</td><td>${place(p.lat, p.lon)}</td></tr>`
        })),
      ),
      section(
        tr('Semne văzute'),
        table([], (track.signs ?? []).map(([ms, l]) => `<tr><td>${ms < 0 ? tr('dinainte de clip') : time(track.start + ms)}</td><td>${esc(tr(l))}</td></tr>`)),
      ),
      section(tr('Poziție și viteză'), table([tr('Ora'), tr('Viteză'), tr('Forța g'), tr('Loc')], rows)),
    )
  } else body.push(`<p>${tr('Clipul nu are traseu GPS salvat.')}</p>`)

  // numerele se pot căuta și după, în clipuri fără alte date
  if (track?.plates?.length)
    body.push(section(tr('Numere citite'), table([], track.plates.map(([ms, p]) => `<tr><td>${time(track.start + ms)}</td><td><b>${esc(p)}</b></td></tr>`))))

  const files = o.files.map((f) => {
    const state =
      f.chainSeq === undefined
        ? ''
        : `<br><span class="muted">${
            f.chainSeq != null
              ? tr('neschimbat de la înregistrare (lanțul de amprente, intrarea #{0})', { 0: f.chainSeq }) + (f.signed ? tr(', semnată de telefon') : '')
              : tr('nu apare în lanțul de amprente (clip vechi, lanț oprit sau fișier modificat după înregistrare)')
          }</span>`
    return `<tr><td>${esc(f.name)}${state}</td><td style="white-space:nowrap">${size(f.size)}</td><td class="sha">${f.sha}</td></tr>`
  })

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${REPORT_CSS}
h1{text-transform:none}.sha{font-family:monospace;font-size:9px;word-break:break-all}tr,svg{page-break-inside:avoid}
.shots{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.shots div{width:174px;font-size:10px;color:#666;page-break-inside:avoid}.shots img{width:174px;border-radius:4px;display:block}
</style></head><body>
<h1>${tr('Raport de probă')}${track ? ` · ${esc(dateLong(track.start))}` : ''}</h1>
<div class="sub">${track ? (track.end > track.start ? `${time(track.start)} – ${time(track.end)}` : time(track.start)) + '<br>' : ''}${esc(o.title)}<br>${esc(o.device)} · ${APP_NAME} ${esc(o.app)}</div>
${o.shots.length ? `<div class="shots">${o.shots.map((s) => `<div><img src="${s.src}">${esc(s.label)}</div>`).join('')}</div>` : ''}
${body.join('\n')}
${section(tr('Fișierele din arhivă'), table([tr('Fișier'), tr('Mărime'), 'SHA-256'], files))}
<p class="muted">${tr('Amprentele tuturor fișierelor sunt în manifest.json; cum se verifică: VERIFICARE.txt.')}<br>
${tr('Clipurile sunt originalele salvate de aplicație (fără overlay), ca amprentele să se potrivească.')}<br>
${tr('Forța g e abaterea accelerației față de 1 g (telefon în repaus = 0), măsurată de accelerometrul telefonului.')}<br>
${tr('Pachet creat la {0}.', { 0: esc(new Date().toLocaleString(locale())) })}</p>
</body></html>`
}
