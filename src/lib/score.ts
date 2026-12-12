import { type Journal, type JournalKind, setJournalScorer } from './journal'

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
  /** 0–100, sau null = nu s-a putut măsura pe drumul ăsta */
  score: number | null
  /** cum se calculează (regula, fixă) */
  rule: string
  /** de ce a scăzut pe drumul ăsta */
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
  'distanța față de mașina din față (telefonul nu estimează distanțe în cadru)',
  'semnalizarea și folosirea telefonului la volan',
  'semafoarele (culoarea nu se recunoaște)',
]

export const SCORE_RULES: { key: string; label: string; weight: number; rule: string }[] = [
  {
    key: 'speed',
    label: 'Viteză față de limită',
    weight: 30,
    rule:
      '−2 puncte pentru fiecare 1% din timpul de mers peste limita recunoscută (max −60) și −2 pentru fiecare km/h peste limită+10 la depășirea maximă (max −40). Se măsoară doar dacă s-a recunoscut o limită.',
  },
  {
    key: 'brakes',
    label: 'Frânări bruște',
    weight: 20,
    rule: '−15 puncte pentru fiecare frânare bruscă la 100 km (distanța minimă luată în calcul e 5 km).',
  },
  {
    key: 'accels',
    label: 'Accelerări bruște',
    weight: 10,
    rule:
      '−10 puncte pentru fiecare accelerare bruscă la 100 km: ~0,3 g ținut din accelerometru și confirmat de GPS (+9 km/h), sau, fără senzor, +3 m/s într-o secundă din GPS.',
  },
  {
    key: 'turns',
    label: 'Viraje strânse',
    weight: 10,
    rule:
      '−10 puncte pentru fiecare viraj cu accelerație laterală peste ~0,4 g la 100 km: giroscop (cât de repede se rotește mașina) × viteza GPS, sau doar GPS dacă telefonul n-are giroscop.',
  },
  {
    key: 'impacts',
    label: 'Impacturi',
    weight: 10,
    rule: '−50 de puncte pentru fiecare impact detectat de accelerometru.',
  },
  {
    key: 'signs',
    label: 'Stop și Cedează',
    weight: 10,
    rule:
      'Procentul de semne respectate: la Stop trebuie să cobori sub 5 km/h în 20 s după semn, la Cedează trecerea sub 30 km/h (estimare din GPS). Se măsoară doar dacă s-au recunoscut astfel de semne.',
  },
  {
    key: 'fatigue',
    label: 'Oboseală și condus noaptea',
    weight: 10,
    rule:
      '−10 puncte pentru fiecare 30 min de condus continuu peste 2 h fără o pauză de 15 min (max −60) și −0,4 puncte pentru fiecare 1% din drum condus între 22:00 și 06:00 (max −40).',
  },
]

export function scoreJournal(j: Journal): DriverScore {
  const s = j.summary
  const km = Math.max(5, (s?.distance ?? 0) / 1000)
  const per100 = (n: number) => (n / km) * 100
  const comps: ScoreComponent[] = []
  const rule = (key: string) => SCORE_RULES.find((r) => r.key === key)!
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
    if (pct > 0) why.push(`${pct.toFixed(1)}% din timpul de mers peste limită (−${Math.min(60, Math.round(pct * 2))})`)
    if (over > 0) why.push(`depășire maximă +${Math.round(s.maxOverKmh ?? 0)} km/h (−${Math.min(40, Math.round(over * 2))})`)
    add('speed', clamp(100 - Math.min(60, pct * 2) - Math.min(40, over * 2)), why, times(j, 'overLimit'))
  } else add('speed', null, ['nicio limită de viteză recunoscută pe drumul ăsta'])

  const rate = (key: string, n: number, k: number, what: string, kind: JournalKind) => {
    const r = per100(n)
    add(key, clamp(100 - r * k), n ? [`${n} ${what} (${r.toFixed(1)} la 100 km, −${Math.round(r * k)})`] : [], times(j, kind))
  }
  rate('brakes', s?.brakes ?? times(j, 'brake').length, 15, 'frânări bruște', 'brake')
  rate('accels', s?.accels ?? times(j, 'accel').length, 10, 'accelerări bruște', 'accel')
  rate('turns', s?.turns ?? times(j, 'turn').length, 10, 'viraje strânse', 'turn')
  const imp = s?.impacts ?? times(j, 'impact').length
  add('impacts', clamp(100 - imp * 50), imp ? [`${imp} ${imp === 1 ? 'impact' : 'impacturi'} (−${imp * 50})`] : [], times(j, 'impact'))

  // stop / cedează
  if (j.signChecks.length) {
    const ok = j.signChecks.filter((c) => c.ok).length
    const bad = j.signChecks.filter((c) => !c.ok)
    add(
      'signs',
      clamp((ok / j.signChecks.length) * 100),
      bad.map((c) => `${c.sign}: minim ${c.minKmh} km/h după semn`),
      bad.map((c) => c.t),
    )
  } else add('signs', null, ['niciun semn Stop sau Cedează recunoscut'])

  // oboseală + noapte
  const extra = Math.max(0, j.longestStintMs - 2 * 3600_000)
  const fat = Math.min(60, Math.ceil(extra / 1800_000) * 10)
  const nightPct = s && s.movingMs > 0 ? Math.min(100, (j.nightMs / s.movingMs) * 100) : 0
  const night = Math.min(40, nightPct * 0.4)
  const fw: string[] = []
  if (fat) fw.push(`${Math.round(j.longestStintMs / 60000)} min de condus fără pauză de 15 min (−${fat})`)
  if (night >= 1) fw.push(`${Math.round(nightPct)}% din drum noaptea (−${Math.round(night)})`)
  add('fatigue', clamp(100 - fat - night), fw)

  const measured = comps.filter((c) => c.score != null)
  const w = measured.reduce((a, c) => a + c.weight, 0)
  const total = w ? clamp(measured.reduce((a, c) => a + c.weight * (c.score as number), 0) / w) : 100
  return {
    total,
    components: comps,
    notMeasured: NOT_MEASURED,
  }
}

setJournalScorer((j) => scoreJournal(j).total)

export const scoreColor = (s: number) => (s >= 85 ? '#2e7d32' : s >= 70 ? '#f9a825' : '#c62828')
export const scoreWord = (s: number) => (s >= 90 ? 'Foarte prudent' : s >= 80 ? 'Prudent' : s >= 70 ? 'Corect, cu scăpări' : s >= 50 ? 'Riscant' : 'Periculos')
