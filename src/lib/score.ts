import { harshCounts } from './harshEvents'
import { type Journal, type JournalKind, setJournalScorer } from './journal'
import { N_, t as tr } from '../i18n'

/**
 * Scorul șoferului (safety score), calculat dintr-un jurnal de călătorie. Fiecare componentă
 * pornește de la 100 și scade după reguli simple, scrise mai jos și afișate în aplicație.
 * Scorul total = media ponderată a componentelor care s-au putut măsura (o componentă
 * nemăsurată, de ex. fără semne recunoscute, nu trage scorul în jos și nici în sus).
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
    weight: 30,
    rule:
      N_('−2 puncte pentru fiecare 1% din timpul de mers peste limita recunoscută (max −60) și −2 pentru fiecare km/h peste limită+10 la depășirea maximă (max −40). Se măsoară doar dacă s-a recunoscut o limită.'),
  },
  {
    key: 'brakes',
    label: N_('Frânări bruște'),
    weight: 20,
    rule:
      N_('−15 puncte pentru fiecare frânare bruscă la 100 km (distanța minimă luată în calcul e 5 km). Frânare bruscă = ~0,3 g ținut, din forța g pe axele mașinii (sau din viteza GPS dacă axele nu sunt învățate), ori o frânare care a blocat clipul.'),
  },
  {
    key: 'accels',
    label: N_('Accelerări bruște'),
    weight: 10,
    rule:
      N_('−10 puncte pentru fiecare accelerare bruscă la 100 km: ~0,3 g ținut din accelerometru și confirmat de GPS (+9 km/h), sau, fără senzor, +3 m/s într-o secundă din GPS; se numără și secundele peste 0,3 g înainte din forța g înregistrată.'),
  },
  {
    key: 'turns',
    label: N_('Viraje strânse'),
    weight: 10,
    rule:
      N_('−10 puncte pentru fiecare viraj cu accelerație laterală peste ~0,4 g la 100 km: giroscop (cât de repede se rotește mașina) × viteza GPS, sau doar GPS dacă telefonul nu are giroscop; se numără și secundele peste 0,4 g lateral din forța g înregistrată.'),
  },
  {
    key: 'impacts',
    label: N_('Impacturi'),
    weight: 10,
    rule: N_('−50 de puncte pentru fiecare impact detectat de accelerometru.'),
  },
  {
    key: 'signs',
    label: N_('Stop și Cedează'),
    weight: 10,
    rule:
      N_('Procentul de semne respectate: la Stop trebuie să cobori sub 5 km/h în 20 s după semn, la Cedează trecerea sub 30 km/h (estimare din GPS). Se măsoară doar dacă s-au recunoscut astfel de semne.'),
  },
  {
    key: 'fatigue',
    label: N_('Oboseală și condus noaptea'),
    weight: 10,
    rule:
      N_('−10 puncte pentru fiecare 30 min de condus continuu peste 2 h fără o pauză de 15 min (max −60) și −0,4 puncte pentru fiecare 1% din drum condus între 22:00 și 06:00 (max −40).'),
  },
]

export function scoreJournal(j: Journal): DriverScore {
  const s = j.summary
  const km = Math.max(5, (s?.distance ?? 0) / 1000)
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
  const hasLimit = j.signs.some(([, l]) => l.startsWith('Limită')) || (s?.overLimitMs ?? 0) > 0
  if (hasLimit && s && s.movingMs > 0) {
    const pct = ((s.overLimitMs ?? 0) / s.movingMs) * 100
    const over = Math.max(0, (s.maxOverKmh ?? 0) - 10)
    const why: string[] = []
    if (pct > 0) why.push(tr('{0}% din timpul de mers peste limită (−{1})', { 0: pct.toFixed(1), 1: Math.min(60, Math.round(pct * 2)) }))
    if (over > 0) why.push(tr('depășire maximă +{0} km/h (−{1})', { 0: Math.round(s.maxOverKmh ?? 0), 1: Math.min(40, Math.round(over * 2)) }))
    add('speed', clamp(100 - Math.min(60, pct * 2) - Math.min(40, over * 2)), why, times(j, 'overLimit'))
  } else add('speed', null, [tr('nicio limită de viteză recunoscută pe acest drum')])

  // frânări / accelerări / viraje: contorul detectoarelor live SAU ce arată telemetria (forța g pe
  // axe, altfel viteza GPS), care e mai mare. Detectoarele live au praguri mari (frâna blochează clipul)
  // sau pot fi oprite din Setări, deci singure lăsau scorul 100 pe un drum plin de frânări.
  const hc = harshCounts(j.tele, j.route)
  const src = hc.source === 'tele' ? tr('forța g') : tr('viteza GPS')
  const rate = (key: string, live: number, measured: number, measuredAt: number[], k: number, what: string, kind: JournalKind, thr: string) => {
    const n = Math.max(live, measured)
    const r = per100(n)
    const why = n ? [`${n} ${what}${measured > live ? tr(' peste {thr} (din {src})', { thr, src }) : ''} ${tr(' ({rate} la 100 km, −{pts})', { rate: r.toFixed(1), pts: Math.round(r * k) })}`] : []
    const moments = measured > live ? measuredAt.map((t) => j.start + t) : times(j, kind)
    add(key, clamp(100 - r * k), why, moments)
  }
  rate('brakes', s?.brakes ?? times(j, 'brake').length, hc.brakes, hc.brakeAt, 15, tr('frânări bruște'), 'brake', '0,3 g')
  rate('accels', s?.accels ?? times(j, 'accel').length, hc.accels, hc.accelAt, 10, tr('accelerări bruște'), 'accel', '0,3 g')
  rate('turns', s?.turns ?? times(j, 'turn').length, hc.turns, hc.turnAt, 10, tr('viraje strânse'), 'turn', tr('0,4 g lateral'))
  const imp = s?.impacts ?? times(j, 'impact').length
  add('impacts', clamp(100 - imp * 50), imp ? [`${imp} ${imp === 1 ? tr('impact') : tr('impacturi')} (−${imp * 50})`] : [], times(j, 'impact'))

  // stop / cedează
  if (j.signChecks.length) {
    const ok = j.signChecks.filter((c) => c.ok).length
    const bad = j.signChecks.filter((c) => !c.ok)
    add(
      'signs',
      clamp((ok / j.signChecks.length) * 100),
      bad.map((c) => tr('{sign}: minim {minKmh} km/h după semn', { sign: tr(c.sign), minKmh: c.minKmh })),
      bad.map((c) => c.t),
    )
  } else add('signs', null, [tr('niciun semn Stop sau Cedează recunoscut')])

  // oboseală + noapte
  const extra = Math.max(0, j.longestStintMs - 2 * 3600_000)
  const fat = Math.min(60, Math.ceil(extra / 1800_000) * 10)
  const nightPct = s && s.movingMs > 0 ? Math.min(100, (j.nightMs / s.movingMs) * 100) : 0
  const night = Math.min(40, nightPct * 0.4)
  const fw: string[] = []
  if (fat) fw.push(tr('{0} min de condus fără pauză de 15 min (−{fat})', { 0: Math.round(j.longestStintMs / 60000), fat }))
  if (night >= 1) fw.push(tr('{0}% din drum noaptea (−{1})', { 0: Math.round(nightPct), 1: Math.round(night) }))
  add('fatigue', clamp(100 - fat - night), fw)

  const measured = comps.filter((c) => c.score != null)
  const w = measured.reduce((a, c) => a + c.weight, 0)
  const total = w ? clamp(measured.reduce((a, c) => a + c.weight * (c.score as number), 0) / w) : 100
  return {
    total,
    components: comps,
    notMeasured: NOT_MEASURED.map((x) => tr(x)),
  }
}

setJournalScorer((j) => scoreJournal(j).total)

export const scoreColor = (s: number) => (s >= 85 ? '#2e7d32' : s >= 70 ? '#f9a825' : '#c62828')
export const scoreWord = (s: number) => (s >= 90 ? tr('Foarte prudent') : s >= 80 ? tr('Prudent') : s >= 70 ? tr('Corect, cu scăpări') : s >= 50 ? tr('Riscant') : tr('Periculos'))
