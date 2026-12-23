import { File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'
import { N_, t as tr } from '../../i18n'
import { notify } from '../events'
import { journalEvent } from '../journal'
import { getSettings } from '../settings'
import { DTC_TEXT } from './pids'

/**
 * Starea motorului după OBD: codurile de eroare (mod 03 memorate, 07 în așteptare), martorul
 * Check Engine (mod 01 PID 01) și câteva praguri live (supraîncălzire, ulei, încărcare baterie).
 * Fiecare problemă are o gravitate și o recomandare simplă pentru șofer:
 * - `stop`: „Oprește acum” (5 bipuri, o singură dată cât timp problema rămâne aceeași);
 * - `service`: „Poți continua, verifică la service”;
 * - `minor`: „Poți continua, nu e urgent”.
 * Nimic de aici nu vorbește cu adaptorul: obd.ts dă datele, aici doar le judecăm.
 */

export type Severity = 'stop' | 'service' | 'minor'

export interface EngineIssue {
  /** cheia stabilă: codul DTC („P0217”) sau „live:coolant”, „mil” */
  id: string
  source: 'dtc' | 'live' | 'mil'
  code?: string
  /** cod în așteptare (07): încă neconfirmat de ECU */
  pending?: boolean
  severity: Severity
  /** descrierea (text românesc, tradus la afișare cu t) */
  title: string
  /** de ce / ce faci (text românesc, tradus la afișare) */
  advice: string
  /** valoarea care a declanșat pragul live („118 °C”) */
  value?: string
  since: number
}

const RANK: Record<Severity, number> = { stop: 3, service: 2, minor: 1 }
export const worse = (a: Severity, b: Severity) => (RANK[a] >= RANK[b] ? a : b)

// ---- clasificarea codurilor ----

const ADV_OVERHEAT = N_('Motorul se supraîncălzește. Oprește în siguranță, lasă motorul să se răcească și nu deschide vasul de expansiune cald.')
const ADV_OIL = N_('Presiune / temperatură ulei periculoasă. Oprește motorul imediat: risc de gripare.')
const ADV_MISFIRE = N_('Rateuri confirmate: motorul merge neregulat și poate distruge catalizatorul. Oprește și nu mai forța motorul.')
const ADV_TURBO = N_('Supra-presiune turbo: risc de avarie a motorului. Oprește și cheamă asistența.')
const ADV_HV = N_('Defect de izolație la înaltă tensiune (hibrid/EV). Oprește în siguranță și nu atinge componentele portocalii.')
const ADV_TRANS_HOT = N_('Cutia de viteze se supraîncălzește. Oprește și las-o să se răcească.')
const ADV_SERVICE = N_('Mașina poate merge, dar defectul trebuie verificat la service cât mai curând.')
const ADV_MISFIRE_PENDING = N_('Rateuri ocazionale (neconfirmate încă). Poți continua lin, fără accelerări mari; verifică la service.')
const ADV_COOLING = N_('Defect la răcire (ventilator / senzor). Poți continua, dar urmărește temperatura motorului; verifică la service.')
const ADV_CHARGE = N_('Problemă la încărcarea bateriei. Poți continua până la service, dar evită să oprești motorul pe drum.')
const ADV_CAT = N_('Catalizatorul nu mai filtrează bine. Poți continua; verifică la service (consum, emisii, ITP).')
const ADV_MINOR = N_('Nu e urgent. Poți continua; verifică la următoarea revizie.')
const ADV_EVAP = N_('Scurgere mică de vapori de benzină (de multe ori bușonul rezervorului). Verifică bușonul; nu e urgent.')

/** Coduri grave cu descriere (pe lângă DTC_TEXT). */
export const DTC_EXTRA: Record<string, string> = {
  P0217: N_('Motor supraîncălzit'),
  P0218: N_('Cutie de viteze supraîncălzită'),
  P0298: N_('Temperatură ulei motor prea mare'),
  P0520: N_('Senzor presiune ulei: circuit'),
  P0521: N_('Senzor presiune ulei: valori în afara plajei'),
  P0522: N_('Senzor presiune ulei: semnal mic'),
  P0523: N_('Senzor presiune ulei: semnal mare'),
  P0524: N_('Presiune ulei motor prea mică'),
  P0087: N_('Presiune combustibil în rampă prea mică'),
  P0088: N_('Presiune combustibil în rampă prea mare'),
  P0305: N_('Rateuri cilindrul 5'),
  P0306: N_('Rateuri cilindrul 6'),
  P0480: N_('Ventilator răcire 1: circuit'),
  P0481: N_('Ventilator răcire 2: circuit'),
  P0116: N_('Senzor temperatură lichid răcire: valori în afara plajei'),
  P0442: N_('Sistem evaporare (EVAP): scurgere mică'),
  P0456: N_('Sistem evaporare (EVAP): scurgere foarte mică'),
  P0457: N_('Sistem evaporare (EVAP): bușon rezervor slăbit / lipsă'),
  P0620: N_('Alternator: circuit de comandă'),
  P0621: N_('Martor alternator: circuit'),
  P0622: N_('Alternator: câmp de excitație'),
  P0A80: N_('Baterie hibrid: trebuie înlocuită'),
  P0AA6: N_('Hibrid/EV: defect de izolație înaltă tensiune'),
}

export const dtcTitle = (code: string): string | null => DTC_EXTRA[code] ?? DTC_TEXT[code] ?? null

const inRange = (code: string, from: number, to: number) => {
  if (!/^P0[0-9]{3}$/.test(code)) return false
  const n = parseInt(code.slice(1), 10)
  return n >= from && n <= to
}

/** Gravitatea unui cod + recomandarea. Codurile necunoscute = „verifică la service”. */
export function classifyDtc(code: string, pending = false): { severity: Severity; advice: string } {
  const c = code.toUpperCase()
  // grave: oprești acum
  if (c === 'P0217') return { severity: pending ? 'service' : 'stop', advice: ADV_OVERHEAT }
  if (c === 'P0524' || c === 'P0298') return { severity: pending ? 'service' : 'stop', advice: ADV_OIL }
  if (c === 'P0218') return { severity: pending ? 'service' : 'stop', advice: ADV_TRANS_HOT }
  if (c === 'P0234') return { severity: pending ? 'service' : 'stop', advice: ADV_TURBO }
  if (c === 'P0AA6') return { severity: 'stop', advice: ADV_HV }
  if (inRange(c, 300, 312)) return pending ? { severity: 'service', advice: ADV_MISFIRE_PENDING } : { severity: 'stop', advice: ADV_MISFIRE }
  // răcire / încărcare: mergi, dar cu ochii pe ele
  if (inRange(c, 115, 119) || inRange(c, 480, 485) || c === 'P0125') return { severity: 'service', advice: ADV_COOLING }
  if (inRange(c, 560, 563) || inRange(c, 620, 625)) return { severity: 'service', advice: ADV_CHARGE }
  if (inRange(c, 420, 439)) return { severity: 'service', advice: ADV_CAT }
  // minore: emisii / evaporare / sonde lambda / termostat / nivel combustibil
  if (inRange(c, 440, 457)) return { severity: 'minor', advice: ADV_EVAP }
  if (inRange(c, 130, 167) || c === 'P0128' || inRange(c, 460, 464)) return { severity: 'minor', advice: ADV_MINOR }
  return { severity: pending ? 'minor' : 'service', advice: pending ? ADV_MINOR : ADV_SERVICE }
}

// ---- praguri live ----

interface LiveRule {
  id: string
  title: string
  /** condiția (cu motorul pornit); null = nu știm (valoare lipsă) */
  test: (v: LiveInput) => { severity: Severity; value: string } | false | null
  /** cât trebuie să țină condiția până o arătăm (filtrează vârfurile de o secundă) */
  holdMs: number
  advice: (s: Severity) => string
}

export interface LiveInput {
  running: boolean
  coolant: number | null
  oilTemp: number | null
  volt: number | null
}

const fmtT = (v: number) => `${Math.round(v)} °C`
const fmtV = (v: number) => `${v.toFixed(1)} V`

const LIVE: LiveRule[] = [
  {
    id: 'live:coolant',
    title: N_('Temperatură motor prea mare'),
    holdMs: 10_000,
    test: (v) => (v.coolant == null ? null : v.coolant >= 112 ? { severity: 'stop', value: fmtT(v.coolant) } : v.coolant >= 106 ? { severity: 'service', value: fmtT(v.coolant) } : false),
    advice: (s) => (s === 'stop' ? ADV_OVERHEAT : N_('Motorul e mai cald decât normal. Poți continua lin, fără sarcini mari; dacă urcă spre 110 °C, oprește.')),
  },
  {
    id: 'live:oil',
    title: N_('Temperatură ulei prea mare'),
    holdMs: 10_000,
    test: (v) => (v.oilTemp == null ? null : v.oilTemp >= 135 ? { severity: 'stop', value: fmtT(v.oilTemp) } : v.oilTemp >= 125 ? { severity: 'service', value: fmtT(v.oilTemp) } : false),
    advice: (s) => (s === 'stop' ? ADV_OIL : N_('Uleiul e foarte cald. Redu turația și sarcina; verifică nivelul uleiului.')),
  },
  {
    id: 'live:charge',
    title: N_('Alternatorul nu încarcă bateria'),
    holdMs: 60_000,
    test: (v) => (v.volt == null ? null : v.volt < 12.4 ? { severity: 'service', value: fmtV(v.volt) } : false),
    advice: () => N_('Cu motorul pornit bateria ar trebui să aibă 13,5–14,7 V. Poți continua până la service, dar oprește consumatorii mari (climă, încălzire scaune) și nu opri motorul pe drum.'),
  },
  {
    id: 'live:overvolt',
    title: N_('Tensiune de încărcare prea mare'),
    holdMs: 30_000,
    test: (v) => (v.volt == null ? null : v.volt > 15.3 ? { severity: 'service', value: fmtV(v.volt) } : false),
    advice: () => N_('Regulatorul alternatorului supraîncarcă bateria. Poți continua; verifică la service curând.'),
  },
]

/** de când e adevărată fiecare condiție live (pentru holdMs) și nivelul arătat acum */
const liveSince = new Map<string, number>()
const liveNow = new Map<string, EngineIssue>()

// ---- starea comună ----

let dtcIssues: EngineIssue[] = []
let milIssue: EngineIssue | null = null
let issues: EngineIssue[] = []
let snapshot = ''
const listeners = new Set<() => void>()

function publish() {
  const all = [...dtcIssues, ...(milIssue && !dtcIssues.some((i) => !i.pending) ? [milIssue] : []), ...liveNow.values()]
  all.sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.since - b.since)
  const snap = all.map((i) => `${i.id}:${i.severity}:${i.value ?? ''}`).join('|')
  issues = all
  if (snap !== snapshot) {
    snapshot = snap
    listeners.forEach((l) => l())
    checkCritical()
  }
}

export const engineIssues = () => issues

/** Problemele de acum, cea mai gravă prima. Se re-randează doar când se schimbă lista. */
export function useEngineIssues(): EngineIssue[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => issues,
  )
}

/** Codurile citite (mod 03 / 07): înlocuiesc lista de coduri, păstrând momentul primei apariții. */
export function setDtcIssues(stored: string[], pending: string[], car: { id: string; name: string } | null) {
  const prev = new Map(dtcIssues.map((i) => [i.id, i]))
  const now = Date.now()
  const out: EngineIssue[] = []
  const seen = new Set<string>()
  for (const [code, isPending] of [...stored.map((c) => [c, false] as const), ...pending.map((c) => [c, true] as const)]) {
    if (seen.has(code)) continue
    seen.add(code)
    const { severity, advice } = classifyDtc(code, isPending)
    out.push({
      id: code,
      source: 'dtc',
      code,
      pending: isPending,
      severity,
      title: dtcTitle(code) ?? N_('Cod de eroare'),
      advice,
      since: prev.get(code)?.since ?? now,
    })
  }
  dtcIssues = out
  if (car) recordHistory(out, car)
  publish()
}

/** Martorul Check Engine (PID 01): aprins fără coduri citite încă = verifică la service. */
export function setMil(on: boolean, count: number) {
  milIssue = on
    ? {
        id: 'mil',
        source: 'mil',
        severity: 'service',
        title: N_('Martorul Check Engine e aprins'),
        advice: ADV_SERVICE,
        value: count ? tr('{n} coduri', { n: count }) : undefined,
        since: milIssue?.since ?? Date.now(),
      }
    : null
  publish()
}

/** Pragurile live, la fiecare ciclu de citire. Cu motorul oprit nu se judecă nimic. */
export function evaluateLive(v: LiveInput, car: { id: string; name: string } | null) {
  const now = Date.now()
  let changed = false
  for (const r of LIVE) {
    const res = v.running ? r.test(v) : false
    if (res == null) continue // valoare lipsă: păstrăm ce era (citirile lente vin rar)
    if (res === false) {
      liveSince.delete(r.id)
      if (liveNow.delete(r.id)) changed = true
      continue
    }
    const since = liveSince.get(r.id) ?? now
    liveSince.set(r.id, since)
    const cur = liveNow.get(r.id)
    if (!cur && now - since < r.holdMs) continue
    // urcarea la „stop” e imediată după hold, coborârea doar când condiția dispare de tot
    const severity = cur ? (res.severity === 'stop' ? 'stop' : cur.severity === 'stop' ? 'stop' : res.severity) : res.severity
    if (!cur || cur.severity !== severity || cur.value !== res.value) {
      const issue: EngineIssue = { id: r.id, source: 'live', severity, title: r.title, advice: r.advice(severity), value: res.value, since: cur?.since ?? now }
      if (!cur || cur.severity !== severity) {
        journalEvent('obd', `${tr(r.title)}: ${res.value}`, severity === 'stop' ? 2 : 1)
        if (car) recordHistory([issue], car)
      }
      liveNow.set(r.id, issue)
      changed = true
    }
  }
  if (changed) publish()
}

/** Legătura cu mașina s-a pierdut / contact oprit: valorile live nu mai sunt adevărate. */
export function clearLive(all = false) {
  liveSince.clear()
  liveNow.clear()
  if (all) {
    dtcIssues = []
    milIssue = null
  }
  publish()
}

// ---- 5 bipuri la ceva grav (o dată pe problemă, nu în buclă) ----

let onCritical: ((issues: EngineIssue[]) => void) | null = null
export function setEngineCriticalHandler(fn: typeof onCritical) {
  onCritical = fn
}
/** problemele grave pentru care s-a bipăit deja; ies de aici când dispar, ca să bipăie iar la revenire */
const alerted = new Set<string>()

function checkCritical() {
  const crit = issues.filter((i) => i.severity === 'stop')
  const ids = new Set(crit.map((i) => i.id))
  for (const id of [...alerted]) if (!ids.has(id)) alerted.delete(id)
  const fresh = crit.filter((i) => !alerted.has(i.id))
  if (!fresh.length) return
  fresh.forEach((i) => alerted.add(i.id))
  if (getSettings().obd.engineAlerts === false) return
  const text = fresh.map((i) => `${i.code ?? ''}${i.code ? ' ' : ''}${tr(i.title)}${i.value ? ` (${i.value})` : ''}`).join(', ')
  notify(tr('Motor: oprește acum! {0}', { 0: text }), 'error')
  onCritical?.(fresh)
}

// ---- istoric (fișier JSON, ultimele 100) ----

export interface IssueHistoryEntry {
  id: string
  code?: string
  title: string
  severity: Severity
  pending?: boolean
  value?: string
  carId: string
  carName: string
  first: number
  last: number
}

const histFile = () => new File(Paths.document, 'obd-issues.json')
let history: IssueHistoryEntry[] | null = null
let histVer = 0
const histListeners = new Set<() => void>()

function loadHistory(): IssueHistoryEntry[] {
  if (history) return history
  try {
    const f = histFile()
    history = f.exists ? (JSON.parse(f.textSync()) as IssueHistoryEntry[]) : []
  } catch {
    history = []
  }
  return history
}

function saveHistory() {
  try {
    histFile().writeSync(JSON.stringify(history ?? []))
  } catch (e) {
    console.warn('obd-issues', e)
  }
  histVer++
  histListeners.forEach((l) => l())
}

function recordHistory(list: EngineIssue[], car: { id: string; name: string }) {
  if (!list.length) return
  const h = loadHistory()
  const now = Date.now()
  let dirty = false
  for (const i of list) {
    const e = h.find((x) => x.id === i.id && x.carId === car.id)
    if (e) {
      // o dată pe minut e destul pentru „văzut ultima oară”
      if (now - e.last > 60_000 || RANK[i.severity] > RANK[e.severity] || e.pending !== i.pending) {
        e.last = now
        e.severity = worse(e.severity, i.severity)
        e.pending = e.pending && i.pending
        e.value = i.value ?? e.value
        dirty = true
      }
    } else {
      h.unshift({ id: i.id, code: i.code, title: i.title, severity: i.severity, pending: i.pending, value: i.value, carId: car.id, carName: car.name, first: now, last: now })
      dirty = true
    }
  }
  if (!dirty) return
  h.sort((a, b) => b.last - a.last)
  history = h.slice(0, 100)
  saveHistory()
}

export function useIssueHistory(): IssueHistoryEntry[] {
  useSyncExternalStore(
    (l) => {
      histListeners.add(l)
      return () => histListeners.delete(l)
    },
    () => histVer,
  )
  return loadHistory()
}

export function clearIssueHistory() {
  history = []
  saveHistory()
}

/** Textul scurt al recomandării, pentru pastila de pe ecran. */
export const verdict = (s: Severity) =>
  s === 'stop' ? tr('Oprește acum') : s === 'service' ? tr('Poți continua, verifică la service') : tr('Poți continua, nu e urgent')
