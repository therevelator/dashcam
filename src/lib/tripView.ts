import { type Journal, journalDuration, type JournalKind } from './journal'
import { findJams, type Jam } from './routeStats'
import { formatDuration } from './trip'
import { decSep, N_, t as tr } from '../i18n'

/** Ce arată ecranul „Detalii călătorie” și PDF-ul drumului deopotrivă: culori, legendă, profilul drumului. */

export const POTHOLE_COLOR = '#b5651d'

export const MARK: Partial<Record<JournalKind, [string, string]>> = {
  impact: ['#ff3b30', N_('Impact')],
  brake: ['#ff9500', N_('Frânare bruscă')],
  accel: ['#ffd60a', N_('Accelerare')],
  turn: ['#bf5af2', N_('Viraj strâns')],
  overLimit: ['#ff2d92', N_('Peste limită')],
  halt: ['#8e8e93', N_('Oprire')],
  clip: ['#0a84ff', N_('Clip')],
  save: ['#0a84ff', N_('Salvare')],
}

export const JAM_COLOR = '#ff3b30'
export const jamKmhLabel = (mph: boolean) => (mph ? tr('9 mph') : '15 km/h')

/** Porțiunile aglomerate ale drumului, fără pauzele din Parcare. Pe un drum forestier mersul încet nu e aglomerație. */
export const tripJams = (j: Pick<Journal, 'start' | 'route' | 'offroad'> & { summary?: Journal['summary'] }): Jam[] =>
  j.offroad ? [] : findJams(j.route ?? [], (j.summary?.pauses ?? []).map((p) => ({ from: p.start - j.start, to: p.end - j.start })))

/** Semnele văzute; „—” cu camera oprită tot drumul: nu s-a căutat, deci 0 ar fi o măsurătoare falsă. */
export const signsSeen = (j: Pick<Journal, 'signs' | 'summary'>) => (j.summary?.noVideo && !j.signs.length ? '—' : String(j.signs.length))

/** „7 min · 0,9 km · medie 6 km/h · 5 min pe loc” */
export function jamText(x: Jam, mph: boolean) {
  const km = mph ? `${(x.distance / 1609.34).toFixed(1)} mi` : `${(x.distance / 1000).toFixed(1)} km`
  const v = `${Math.round(x.avg * (mph ? 2.23694 : 3.6))} ${mph ? 'mph' : 'km/h'}`
  const still = x.stoppedMs >= 60_000 ? tr(' · {0} pe loc', { 0: formatDuration(x.stoppedMs) }) : ''
  return tr('{0} · {1} · medie {v}{still}', { 0: journalDuration(x.to - x.from), 1: km.replace('.', decSep()), v, still })
}

/** legenda hărții: [culoare, text] */
export function mapLegendItems(): [string, string][] {
  return [
    ['#ff3b30', tr('impact')],
    ['#ff9500', tr('frânare')],
    ['#ffd60a', tr('accelerare')],
    ['#bf5af2', tr('viraj')],
    ['#ff2d92', tr('peste limită')],
    ['#8e8e93', tr('oprire')],
    [JAM_COLOR, tr('aglomerat')],
    [POTHOLE_COLOR, tr('groapă')],
    ['#0a84ff', tr('clip')],
    ['#ffffff', tr('viteza max')],
  ]
}

const BANDS = [
  { max: 30, label: N_('sub 30'), labelMph: N_('sub 19'), color: '#3ccf6e' },
  { max: 50, label: '30–50', labelMph: '19–31', color: '#9bd84a' },
  { max: 90, label: '50–90', labelMph: '31–56', color: '#e8c21b' },
  { max: 130, label: '90–130', labelMph: '56–81', color: '#f5a524' },
  { max: Infinity, label: N_('peste 130'), labelMph: N_('peste 81'), color: '#ff5a4f' },
]
/** Profilul drumului din traseu: viteza și altitudinea pe ~80 de coloane, treptele de viteză, momentul vitezei maxime. */
export function routeProfile(j: Pick<Journal, 'start' | 'route'> & { summary?: Journal['summary'] }) {
  const r = j.route ?? []
  const COLS = 80
  const speed: number[] = []
  const alt: number[] = []
  const bands = BANDS.map((b) => ({ ...b, ms: 0 }))
  let maxAt: { t: number; v: number; lat: number; lon: number } | null = null
  if (r.length < 2) return { speed, alt, bands, maxAt }
  const span = Math.max(1, r[r.length - 1][0] - r[0][0])
  const sMax = new Array<number>(COLS).fill(-1)
  const aSum = new Array<number>(COLS).fill(0)
  const aN = new Array<number>(COLS).fill(0)
  for (let i = 0; i < r.length; i++) {
    const [ms, lat, lon, v, a] = r[i]
    const c = Math.min(COLS - 1, Math.floor(((ms - r[0][0]) / span) * COLS))
    if (v >= 0) {
      sMax[c] = Math.max(sMax[c], v)
      if (!maxAt || v > maxAt.v) maxAt = { t: j.start + ms, v, lat, lon }
      if (i > 0) {
        const dt = ms - r[i - 1][0]
        if (dt > 0 && dt < 30_000 && v >= 0.8) {
          const kmh = v * 3.6
          bands.find((b) => kmh < b.max)!.ms += dt
        }
      }
    }
    if (a !== -9999) {
      aSum[c] += a
      aN[c]++
    }
  }
  for (let c = 0; c < COLS; c++) speed.push(Math.max(0, sMax[c]))
  if (aN.some((n) => n > 0)) {
    let last = aSum.find((_, c) => aN[c] > 0)! / aN[aN.findIndex((n) => n > 0)]
    for (let c = 0; c < COLS; c++) {
      if (aN[c]) last = aSum[c] / aN[c]
      alt.push(last)
    }
  }
  // aceeași cifră ca în antet
  const s = j.summary
  if (s?.maxAt) maxAt = { ...s.maxAt, v: s.maxSpeed }
  return { speed, alt, bands, maxAt }
}
