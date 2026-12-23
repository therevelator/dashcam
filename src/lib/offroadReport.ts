import type { Journal } from './journal'
import { boxOf } from './map/geo'
import { contourImage } from './map/snapshot'
import { fmtAlt, fmtDist, obstacleInfo, obstaclesOn, readTrail } from './offroad'
import { type Climb, GRADE_STEPS, gradeColor, type Moment, type OffroadSummary, painted, profileChart, ROLL_STEPS, rollColor, summarize, type TiltSample } from './offroadSummary'
import { cleanRoute } from './routeStats'
import { getSettings } from './settings'
import { formatDuration } from './trip'
import { decSep, locale, t as tr } from '../i18n'

/** Rezumatul offroad al unui drum: datele, textele și secțiunea din PDF. Ecranul e în components/offroad/TripSummary. */

const tiltOf = (j: Journal): TiltSample[] => {
  const from = j.offroad?.tiltFrom
  if (from == null) return []
  return (j.tele ?? []).flatMap((p) => (p[0] >= from && p[5] != null && p[6] != null ? [[j.start + p[0], p[5], p[6]] as const] : []))
}

export const journalSummary = (j: Journal): OffroadSummary | null =>
  summarize(
    cleanRoute(j.route ?? []).map((p) => ({ t: j.start + p[0], lat: p[1], lon: p[2], alt: p[4] === -9999 ? null : p[4], spd: p[3] })),
    tiltOf(j),
  )

/** Rezumatul unui traseu salvat; `journals` = drumurile filmate în timpul lui, de unde vine înclinarea. */
export const trailSummary = (start: number, journals: readonly Journal[]): OffroadSummary | null =>
  summarize(
    readTrail(start).map((p) => ({ ...p, spd: -1 })),
    [...journals].sort((a, b) => a.start - b.start).flatMap(tiltOf),
  )

const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
export const fmtSpeed = (v: number) => {
  const mph = getSettings().speedUnit === 'mph'
  return `${Math.round(v * (mph ? 2.23694 : 3.6))} ${mph ? 'mph' : 'km/h'}`
}
export const fmtGrade = (g: number) => `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(Math.round(g))}%`
const deg = (v: number) => `${Math.round(v)}°`
/** distanța pe axa drumului, cu zecimale și la drumurile lungi */
export const fmtKm = (m: number) => {
  const mph = getSettings().speedUnit === 'mph'
  const v = m / (mph ? 1609.34 : 1000)
  return `${v.toFixed(v < 10 ? 2 : 1).replace('.', decSep())} ${mph ? 'mi' : 'km'}`
}

/** Cifrele de drum, pentru traseele fără jurnal: la drumurile din Călătorii le arată deja lista obișnuită. */
export const basicStats = (s: OffroadSummary): [string, string][] => [
  [tr('Distanță'), fmtKm(s.meters)],
  [tr('Durată'), formatDuration(s.end - s.start)],
  [tr('În mișcare'), formatDuration(s.movingMs)],
  [tr('Pe loc'), formatDuration(s.stoppedMs)],
  [tr('Medie în mișcare'), s.movingMs ? fmtSpeed(s.meters / (s.movingMs / 1000)) : '—'],
  [tr('Viteză maximă'), fmtSpeed(s.maxSpeed)],
  [tr('Urcare / coborâre'), `${fmtAlt(s.climb)} / ${fmtAlt(s.descent)}`],
]

/** Cifrele terenului: ce au în plus drumurile offroad. */
export function terrainStats(s: OffroadSummary): [string, string][] {
  const alts = s.profile.filter((p) => p.alt != null)
  const out: [string, string][] = []
  if (s.high && s.low) {
    out.push([tr('Altitudine'), `${fmtAlt(s.low.value)} – ${fmtAlt(s.high.value)}`])
    const net = alts[alts.length - 1].alt! - alts[0].alt!
    out.push([tr('Sosire față de plecare'), `${net > 0 ? '+' : net < 0 ? '−' : ''}${fmtAlt(Math.abs(net))}`])
  }
  const steep = s.gradeM.reduce((a, m, i) => a + (gradeUp(i) || gradeDown(i) ? m : 0), 0)
  const known = s.gradeM.reduce((a, b) => a + b, 0)
  if (known) out.push([tr('Drum cu pantă peste 15%'), `${fmtKm(steep)} · ${Math.round((100 * steep) / known)}%`])
  if (s.climbs.length) {
    const top = s.climbs.reduce((a, b) => (b.gain > a.gain ? b : a))
    out.push([tr('Cea mai mare urcare'), tr('{0} pe {1}', { 0: fmtAlt(top.gain), 1: fmtDist(top.to - top.from) })])
  }
  return out
}
const gradeUp = (i: number) => i > 0 && GRADE_STEPS[i - 1] >= 15
const gradeDown = (i: number) => GRADE_STEPS[i] <= -15

/** Extremele drumului, cu ora și locul lor. */
export function moments(s: OffroadSummary): { label: string; value: string; at: Moment }[] {
  const rows: [string, Moment | null | undefined, (v: number) => string][] = [
    [tr('Cel mai înalt loc'), s.high, fmtAlt],
    [tr('Cel mai jos loc'), s.low, fmtAlt],
    [tr('Cea mai abruptă urcare'), s.steepUp, fmtGrade],
    [tr('Cea mai abruptă coborâre'), s.steepDown, fmtGrade],
    [tr('Înclinare maximă spre stânga'), s.tilt?.left, deg],
    [tr('Înclinare maximă spre dreapta'), s.tilt?.right, deg],
    [tr('Botul cel mai sus'), s.tilt?.up, deg],
    [tr('Botul cel mai jos'), s.tilt?.down, deg],
  ]
  return rows.flatMap(([label, at, f]) => (at ? [{ label, value: f(at.value), at }] : []))
}

export const climbText = (c: Climb) => tr('{0} pe {1}, în medie {2}', { 0: `↗ ${fmtAlt(c.gain)}`, 1: fmtDist(c.to - c.from), 2: fmtGrade((100 * c.gain) / Math.max(1, c.to - c.from)) })

/** Treptele de pantă, de la cea mai abruptă urcare la cea mai abruptă coborâre. */
export function gradeBands(s: OffroadSummary): { label: string; color: string; share: number; value: string }[] {
  const all = s.gradeM.reduce((a, b) => a + b, 0) || 1
  const labels = [tr('coborâre peste 25%'), tr('coborâre 15–25%'), tr('coborâre 5–15%'), tr('aproape drept'), tr('urcare 5–15%'), tr('urcare 15–25%'), tr('urcare peste 25%')]
  return s.gradeM
    .map((m, i) => ({ label: labels[i], color: gradeColor(i === GRADE_STEPS.length - 1 ? 99 : GRADE_STEPS[i] - 0.1), share: m / all, value: fmtDist(m) }))
    .reverse()
}
export function rollBands(s: OffroadSummary): { label: string; color: string; share: number; value: string }[] {
  if (!s.tilt) return []
  const all = s.tilt.rollMs.reduce((a, b) => a + b, 0) || 1
  const labels = [tr('sub 5°'), '5–10°', '10–20°', '20–30°', tr('peste 30°')]
  return s.tilt.rollMs.map((ms, i) => ({
    label: labels[i],
    color: rollColor(i === ROLL_STEPS.length - 1 ? 90 : ROLL_STEPS[i] - 0.1),
    share: ms / all,
    value: ms < 60_000 ? `${Math.round(ms / 1000)} s` : formatDuration(ms),
  }))
}

export const GRADE_NOTE = () => tr('Panta se calculează din altitudine pe bucăți de vreo 60 m, deci o rampă scurtă poate fi mai abruptă decât arată aici.')

// ---------------------------------------------------------------- PDF

const W = 540
const MAP_H = 330

/** Imaginea topografică a drumului pentru `offroadSection`; null la drumurile obișnuite. */
export async function terrainImage(j: Journal): Promise<string | null> {
  const s = j.offroad ? journalSummary(j) : null
  const box = s && boxOf(s.profile)
  return s && box ? contourImage(painted(s, 'grade'), box, W, MAP_H, getSettings().speedUnit === 'mph') : null
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Secțiunea offroad a raportului PDF, ca pe ecran. */
export function offroadSection(j: Journal, image: string | null): string {
  const s = journalSummary(j)
  if (!s) return ''
  const maps = (p: { lat: number; lon: number }) => `<a href="https://www.google.com/maps?q=${p.lat.toFixed(5)},${p.lon.toFixed(5)}">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</a>`
  const c = profileChart(s, W, 110)
  const bands = (xs: ReturnType<typeof gradeBands>) =>
    xs
      .map((b) => `<div class="band"><span style="width:130px">${esc(b.label)}</span><div style="width:290px"><i style="width:${(100 * b.share).toFixed(1)}%;background:${b.color}"></i></div><span>${b.value}</span></div>`)
      .join('')
  const obstacles = obstaclesOn(s.profile)
  const profile = c
    ? `<h2>${esc(tr('Profilul drumului'))}</h2><svg width="${W}" height="110" style="background:#f4f4f6;border-radius:6px">${c.areas.map((a) => `<path d="${a.d}" fill="${a.color}" fill-opacity="0.75"/>`).join('')}<path d="${c.line}" fill="none" stroke="#222" stroke-width="1.4" stroke-linejoin="round"/><text x="4" y="11" font-size="9" fill="#333">${fmtAlt(c.hi)}</text><text x="4" y="106" font-size="9" fill="#333">${fmtAlt(c.lo)}</text></svg><div class="ax"><span>0</span><span>${fmtKm(s.meters / 2)}</span><span>${fmtKm(s.meters)}</span></div>`
    : ''
  return `${image ? `<h2>${esc(tr('Harta cu curbe de nivel'))}</h2><img src="${image}" width="${W}" height="${MAP_H}" style="border-radius:8px;display:block"><p class="muted">© OpenStreetMap · Copernicus DEM © DLR, Airbus. ${esc(tr('Culoarea traseului e panta, ca în profil.'))}</p>` : ''}
${profile}
<div class="grid">${terrainStats(s).map(([l, v]) => `<div class="st"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>
${c ? `<h2>${esc(tr('Pantele drumului'))}</h2>${bands(gradeBands(s))}<p class="muted">${esc(GRADE_NOTE())}</p>` : ''}
${s.tilt ? `<h2>${esc(tr('Timp pe înclinare laterală'))}</h2>${bands(rollBands(s))}` : ''}
<h2>${esc(tr('Extremele drumului'))}</h2><table>${moments(s).map((m) => `<tr><td>${esc(m.label)}</td><td><b>${esc(m.value)}</b></td><td>${hm(m.at.t)}</td><td>${maps(m.at)}</td></tr>`).join('')}</table>
${s.climbs.length ? `<h2>${esc(tr('Urcările mari'))}</h2><table>${s.climbs.map((x) => `<tr><td>${hm(x.t)}</td><td>${fmtKm(x.from)}</td><td>${esc(climbText(x))}</td><td>${maps(x)}</td></tr>`).join('')}</table>` : ''}
${obstacles.length ? `<h2>${esc(tr('Obstacole marcate'))}</h2><table>${obstacles.map((o) => `<tr><td>${esc(tr(obstacleInfo(o.kind).label))}</td><td>${o.alt != null ? fmtAlt(o.alt) : ''}</td><td>${maps(o)}</td></tr>`).join('')}</table>` : ''}`
}
