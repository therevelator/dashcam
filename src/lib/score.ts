import { harshCounts, shockSlowedCar } from './harshEvents'
import { type Journal, type JournalKind, setJournalScorer } from './journal'
import type { TripSummary } from './trip'
import { N_, t as tr } from '../i18n'

/**
 * Scorul șoferului (safety score), calculat dintr-un jurnal de călătorie. Fiecare componentă
 * pornește de la 100 și scade după reguli simple, scrise mai jos și afișate în aplicație.
 * Scorul total = media ponderată a componentelor care s-au putut măsura (o componentă
 * nemăsurată, de ex. fără o limită recunoscută, nu trage scorul în jos și nici în sus).
 */
export interface ScoreComponent {
  key: string
  label: string
  /** ponderea în scorul total, % */
  weight: number
  /** 0–100, sau null = nu s-a putut măsura pe acest drum */
  score: number | null
  /** cum se calculează (regula, fixă) */
  rule: string
  /** de ce a scăzut pe acest drum */
  why: string[]
  /** momentele din jurnal care au scăzut scorul (timp absolut) */
  moments: number[]
}

export interface DriverScore {
  total: number
  components: ScoreComponent[]
  /** ce nu se poate măsura deloc cu telefonul */
  notMeasured: string[]
}

const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)))
const times = (j: Journal, k: JournalKind) => j.events.filter((e) => e.kind === k).map((e) => e.t)

export const NOT_MEASURED = [
  N_('distanța față de mașina din față (telefonul nu estimează distanțe în cadru)'),
  N_('semnalizarea și folosirea telefonului la volan'),
  N_('semafoarele (culoarea nu se recunoaște)'),
]

export const SCORE_RULES: { key: string; label: string; weight: number; rule: string }[] = [
  {
    key: 'speed',
    label: N_('Viteză față de limită'),
    weight: 10,
    rule:
      N_('−2 puncte pentru fiecare 1% din timpul mers cu limita cunoscută în care ai depășit-o (max −60) și −2 pentru fiecare km/h peste limită+10 la depășirea maximă (max −40). Contează doar limitele citite de pe semne sau puse în hartă, nu cele estimate.'),
  },
  {
    key: 'brakes',
    label: N_('Frânări bruște'),
    weight: 20,
    rule:
      N_('−4 puncte pentru fiecare frânare bruscă la 100 km (un drum mai scurt de 20 km se socotește ca 20 km). Frânare bruscă = peste 0,3 g din accelerometru, confirmată de scăderea vitezei GPS; o groapă nu e frânare.'),
  },
  {
    key: 'accels',
    label: N_('Accelerări bruște'),
    weight: 20,
    rule:
      N_('−3 puncte pentru fiecare accelerare bruscă la 100 km: peste 0,3 g din accelerometru, confirmată de creșterea vitezei GPS, sau, fără senzor, +3 m/s într-o secundă din GPS.'),
  },
  {
    key: 'turns',
    label: N_('Viraje strânse'),
    weight: 20,
    rule:
      N_('−3 puncte pentru fiecare viraj cu peste ~0,4 g lateral la 100 km: giroscop × viteza GPS, sau forța g înregistrată, confirmată de schimbarea direcției GPS.'),
  },
  {
    key: 'impacts',
    label: N_('Impacturi'),
    weight: 20,
    rule: N_('−50 de puncte pentru fiecare impact după care viteza mașinii a scăzut brusc. Un șoc după care ai mers mai departe la fel (groapă, telefon lovit) nu scade scorul.'),
  },
  {
    key: 'fatigue',
    label: N_('Oboseală și condus noaptea'),
    weight: 10,
    rule:
      N_('−10 puncte pentru fiecare 30 min de condus continuu peste 2 h fără o pauză de 15 min (max −60) și −0,4 puncte pentru fiecare 1% din drum condus între 22:00 și 06:00 (max −40).'),
  },
]

/** sub atât, o singură frânare ar conta ca zeci la 100 km */
const MIN_KM = 20
/** sub atât timp cu limita cunoscută nu judecăm viteza */
const MIN_LIMIT_MS = 60_000

export function scoreJournal(j: Journal): DriverScore {
  const s = j.summary
  const km = Math.max(MIN_KM, (s?.distance ?? 0) / 1000)
  const per100 = (n: number) => (n / km) * 100
  const comps: ScoreComponent[] = []
  const rule = (key: string) => {
    const r = SCORE_RULES.find((x) => x.key === key)!
    return { ...r, label: tr(r.label), rule: tr(r.rule) }
  }
  const add = (key: string, score: number | null, why: string[], moments: number[] = []) => {
    const r = rule(key)
    comps.push({ ...r, score, why, moments })
  }

  // viteză
  // drumurile vechi nu știu cât s-a mers cu o limită sigură și cât cu una estimată: nu le judecăm
  const limitMs = s?.limitMs
  if (s && limitMs != null && limitMs >= MIN_LIMIT_MS) {
    const pct = Math.min(100, ((s.overLimitMs ?? 0) / limitMs) * 100)
    const over = Math.max(0, (s.maxOverKmh ?? 0) - 10)
    const why: string[] = []
    if (pct > 0) why.push(tr('{0}% din timpul cu limita cunoscută, peste ea (−{1})', { 0: pct.toFixed(1), 1: Math.min(60, Math.round(pct * 2)) }))
    if (over > 0) why.push(tr('depășire maximă +{0} km/h (−{1})', { 0: Math.round(s.maxOverKmh ?? 0), 1: Math.min(40, Math.round(over * 2)) }))
    add('speed', clamp(100 - Math.min(60, pct * 2) - Math.min(40, over * 2)), why, times(j, 'overLimit'))
  } else add('speed', null, [limitMs == null ? tr('drum vechi: nu se știe ce limite erau sigure și ce era estimat') : tr('nicio limită de viteză sigură pe acest drum')])

  // frânări / accelerări / viraje: contorul detectoarelor live SAU ce arată telemetria (forța g pe
  // axe, altfel viteza GPS), care e mai mare. Detectoarele live au praguri mari (frâna blochează clipul)
  // sau pot fi oprite din Setări, deci singure lăsau scorul 100 pe un drum plin de frânări.
  const hc = harshCounts(j.tele, j.route)
  const src = hc.source === 'tele' ? tr('forța g') : tr('viteza GPS')
  const rate = (key: string, live: number | undefined, measured: number, measuredAt: number[], k: number, what: string, kind: JournalKind, thr: string) => {
    // nici detector, nici telemetrie, nici GPS: nu știm
    if (live == null && !hc.source) return add(key, null, [tr('fără date pentru acest drum')])
    const known = live ?? 0
    const n = Math.max(known, measured)
    const r = per100(n)
    const why = n ? [`${n} ${what}${measured > known ? tr(' peste {thr} (din {src})', { thr, src }) : ''} ${tr(' ({rate} la 100 km, −{pts})', { rate: r.toFixed(1), pts: Math.min(100, Math.round(r * k)) })}`] : []
    const moments = measured > known ? measuredAt.map((t) => j.start + t) : times(j, kind)
    add(key, clamp(100 - r * k), why, moments)
  }
  rate('brakes', s?.brakes, hc.brakes, hc.brakeAt, 4, tr('frânări bruște'), 'brake', tr('0,3 g'))
  rate('accels', s?.accels, hc.accels, hc.accelAt, 3, tr('accelerări bruște'), 'accel', tr('0,3 g'))
  rate('turns', s?.turns, hc.turns, hc.turnAt, 3, tr('viraje strânse'), 'turn', tr('0,4 g lateral'))
  const shocks = times(j, 'impact')
  const hits = shocks.filter((t) => shockSlowedCar(j.route ?? [], t - j.start) !== false)
  const imp = shocks.length ? hits.length : (s?.impacts ?? 0)
  const iw = imp ? [`${imp} ${imp === 1 ? tr('impact') : tr('impacturi')} (−${Math.min(100, imp * 50)})`] : []
  if (shocks.length > hits.length) iw.push(tr('{n} șocuri după care mașina a mers mai departe la fel: nu se scad', { n: shocks.length - hits.length }))
  add('impacts', clamp(100 - imp * 50), iw, hits)

  // oboseală + noapte
  const extra = Math.max(0, j.longestStintMs - 2 * 3600_000)
  const fat = Math.min(60, Math.ceil(extra / 1800_000) * 10)
  const nightPct = s && s.movingMs > 0 ? Math.min(100, (j.nightMs / s.movingMs) * 100) : 0
  const night = Math.min(40, nightPct * 0.4)
  const fw: string[] = []
  if (fat) fw.push(tr('{0} min de condus fără pauză de 15 min (−{fat})', { 0: Math.round(j.longestStintMs / 60000), fat }))
  if (night >= 1) fw.push(tr('{0}% din drum noaptea (−{1})', { 0: Math.round(nightPct), 1: Math.round(night) }))
  if (j.summaryOnly) add('fatigue', null, [tr('fără date pentru acest drum')])
  else add('fatigue', clamp(100 - fat - night), fw)

  const measured = comps.filter((c) => c.score != null)
  const w = measured.reduce((a, c) => a + c.weight, 0)
  const total = w ? clamp(measured.reduce((a, c) => a + c.weight * (c.score as number), 0) / w) : 100
  return {
    total,
    components: comps,
    notMeasured: NOT_MEASURED.map((x) => tr(x)),
  }
}

/** Scorul unui drum fără jurnal: aceleași reguli, din cifrele rezumatului. null = drum Offroad. */
export const scoreSummary = (t: TripSummary): number | null => (t.offroad ? null : scoreJournal(summaryJournal(t)).total)

/** Un drum din care s-a păstrat doar rezumatul, ca jurnal gol: aceleași rapoarte, fără ce nu se știe. */
export const summaryJournal = (t: TripSummary): Journal => ({
  v: 1,
  id: `trip-${t.start}`,
  start: t.start,
  end: t.end,
  summary: t,
  summaryOnly: true,
  events: [],
  halts: [],
  signs: [],
  signChecks: [],
  gPeaks: [],
  gMax: 0,
  clips: [],
  nightMs: 0,
  longestStintMs: 0,
})

/** Crește când se schimbă ponderile sau regulile: scorurile din index se recalculează o dată. */
const SCORE_VERSION = 3

setJournalScorer((j) => scoreJournal(j).total, SCORE_VERSION)

export const scoreColor = (s: number) => (s >= 85 ? '#2e7d32' : s >= 70 ? '#f9a825' : '#c62828')
export const scoreWord = (s: number) => (s >= 90 ? tr('Foarte prudent') : s >= 80 ? tr('Prudent') : s >= 70 ? tr('Corect, cu scăpări') : s >= 50 ? tr('Riscant') : tr('Periculos'))
