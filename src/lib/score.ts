import { harshCounts, harshTotals, shockSlowedCar } from './harshEvents'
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
      N_('−1 punct pentru fiecare 1% din timp mers cu 10–20 km/h peste limită și −5 pentru fiecare 1% cu mai mult de 20 km/h peste. Până la 10 km/h peste și depășirile sub 5 s nu contează, iar când limita scade ai 10 s să încetinești. Se ia limita mai mare dintre semn și hartă; limitele de 30 sau mai mici nu se judecă.'),
  },
  {
    key: 'brakes',
    label: N_('Frânări bruște'),
    weight: 20,
    rule:
      N_('−4 puncte pentru fiecare frânare bruscă la 100 km, −8 dacă trece de 0,6 g (un drum mai scurt de 20 km se socotește ca 20 km). Frânare bruscă = peste 0,5 g din accelerometru, confirmată de scăderea vitezei GPS; o groapă nu e frânare.'),
  },
  {
    key: 'accels',
    label: N_('Accelerări bruște'),
    weight: 20,
    rule:
      N_('−3 puncte pentru fiecare accelerare bruscă la 100 km: peste 0,45 g din accelerometru, confirmată de creșterea vitezei GPS, sau, fără senzor, din viteza GPS.'),
  },
  {
    key: 'turns',
    label: N_('Viraje strânse'),
    weight: 20,
    rule:
      N_('−3 puncte pentru fiecare viraj cu peste 0,47 g lateral la 100 km: forța g înregistrată, confirmată de schimbarea direcției GPS, sau, fără senzor, din GPS.'),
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
/** sub atât timp cu o limită de judecat nu dăm notă la viteză */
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

  // viteză: cât s-a mers peste limită după regulile din speedJudge.ts; drumurile vechi nu au măsura asta
  const sp = s?.speeding
  if (sp && sp.judgedMs >= MIN_LIMIT_MS) {
    const pct = (ms: number) => (ms / sp.judgedMs) * 100
    const far = pct(sp.farOverMs)
    const mild = pct(sp.overMs) - far
    const why: string[] = []
    if (mild > 0) why.push(tr('{0}% din timp cu 10–20 km/h peste limită (−{1})', { 0: mild.toFixed(1), 1: Math.round(mild) }))
    if (far > 0) why.push(tr('{0}% din timp cu peste 20 km/h peste limită (−{1})', { 0: far.toFixed(1), 1: Math.min(100, Math.round(far * 5)) }))
    add('speed', clamp(100 - mild - far * 5), why, sp.at)
  } else add('speed', null, [sp || !s ? tr('nicio limită de viteză sigură pe acest drum') : tr('drum vechi sau clip: nu s-a măsurat cât ai mers peste toleranța de 10 km/h')])

  // frânări / accelerări / viraje: din telemetrie sau GPS (harshEvents.ts), altfel contoarele live
  const hc = harshCounts(j.tele, j.route)
  const n = harshTotals(s, hc)
  const src = hc.source === 'tele' ? tr('forța g') : tr('viteza GPS')
  const rate = (key: string, count: number | null, measured: number, measuredAt: number[], points: number, what: string, kind: JournalKind, thr: string) => {
    // nici detector, nici telemetrie, nici GPS: nu știm
    if (count == null) return add(key, null, [tr('fără date pentru acest drum')])
    const lost = per100(points)
    const fromRoute = hc.source != null && count === measured
    const why = count
      ? [`${count} ${what}${fromRoute ? tr(' peste {thr} (din {src})', { thr, src }) : ''} ${tr(' ({rate} la 100 km, −{pts})', { rate: per100(count).toFixed(1), pts: Math.min(100, Math.round(lost)) })}`]
      : []
    add(key, clamp(100 - lost), why, fromRoute ? measuredAt.map((t) => j.start + t) : times(j, kind))
  }
  rate('brakes', n.brakes, hc.brakes, hc.brakeAt, 4 * ((n.brakes ?? 0) + hc.severeBrakes), tr('frânări bruște'), 'brake', tr('0,5 g'))
  rate('accels', n.accels, hc.accels, hc.accelAt, 3 * (n.accels ?? 0), tr('accelerări bruște'), 'accel', tr('0,45 g'))
  rate('turns', n.turns, hc.turns, hc.turnAt, 3 * (n.turns ?? 0), tr('viraje strânse'), 'turn', tr('0,47 g lateral'))
  // ce simte telefonul cu mașina în Parcare (înclinări la urcare, uși, atingeri) nu e condus
  const parked = (t: number) => !!s && (t > s.end || !!s.pauses?.some((p) => t >= p.start && t <= p.end))
  const felt = times(j, 'impact')
  const shocks = felt.filter((t) => !parked(t))
  const hits = shocks.filter((t) => shockSlowedCar(j.route ?? [], t - j.start) !== false)
  const imp = felt.length ? hits.length : (s?.impacts ?? 0)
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

/** Scorul unui drum fără jurnal: aceleași reguli, din cifrele rezumatului. null = drum vechi, din modul Offroad scos. */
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
export const SCORE_VERSION = 5

setJournalScorer((j) => scoreJournal(j).total, SCORE_VERSION)

export const scoreColor = (s: number) => (s >= 85 ? '#2e7d32' : s >= 70 ? '#f9a825' : '#c62828')
export const scoreWord = (s: number) => (s >= 90 ? tr('Foarte prudent') : s >= 80 ? tr('Prudent') : s >= 70 ? tr('Corect, cu scăpări') : s >= 50 ? tr('Riscant') : tr('Periculos'))
