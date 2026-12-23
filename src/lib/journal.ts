import { Directory, File, Paths } from 'expo-file-system'
import * as Location from 'expo-location'
import { getSettings } from './settings'
import { gMax, gPeaks, lastSample, readTrack, samplesBetween, signsIn } from './track'
import { type TeleTuple, teleBetween } from './telemetry'
import type { TripSummary } from './trip'
import { carTiltSince } from './offroad'
import { obdLogBetween, type ObdTripLog } from './obd/history'
import { cleanRoute } from './routeStats'
import { measuredSpeeds, topSpeed } from './speedCore'
import { t as tr } from '../i18n'

/**
 * Jurnalul de călătorie: tot ce știm despre un drum, în afară de video. Se deschide odată cu
 * rezumatul de călătorie (înregistrare la condus) și se închide odată cu el. Evenimentele se
 * adună pe parcurs (cu ora la secundă și locul), restul (traseu, opriri, semne, forța g) se ia
 * la final din bufferele de traseu. Un fișier JSON per drum, în Documente/journal.
 */
export type JournalKind =
  | 'start'
  | 'stop'
  | 'save'
  | 'impact'
  | 'brake'
  | 'accel'
  | 'turn'
  | 'pothole'
  | 'accident'
  | 'overLimit'
  | 'sign'
  | 'thermal'
  | 'power'
  | 'mode'
  | 'halt'
  | 'clip'
  | 'info'
  | 'telegram'
  | 'engine'
  | 'obd'

export interface JournalEvent {
  /** timpul absolut, ms */
  t: number
  kind: JournalKind
  text: string
  lat?: number
  lon?: number
  /** 0 info, 1 atenție, 2 grav */
  sev?: 0 | 1 | 2
}

/** o oprire pe traseu (viteză ~0 cel puțin HALT_MIN_MS) */
export interface JournalHalt {
  start: number
  end: number
  lat: number
  lon: number
}

export interface JournalClip {
  t: number
  /** calea clipului (pentru numere și deschidere) */
  path: string
  label: string
  reason: string
  event: boolean
}

/** verificarea unui semn Stop / Cedează: viteza minimă în secundele de după semn */
export interface JournalSignCheck {
  t: number
  sign: string
  minKmh: number
  ok: boolean
}

export interface Journal {
  v: 1
  id: string
  start: number
  end: number
  summary: TripSummary | null
  events: JournalEvent[]
  /** [ms de la start, lat, lon, viteză m/s sau -1, altitudine m sau -9999, direcție sau -1] */
  route?: [number, number, number, number, number, number][]
  /** 2 = vitezele din traseu sunt verificate (speedCore); lipsește la drumurile vechi */
  speeds?: 2
  /** făcut din rezumatul drumului (jurnalul era oprit): opririle, semnele și cronologia nu se știu */
  summaryOnly?: true
  halts: JournalHalt[]
  /** [timp absolut, semn] */
  signs: [number, string][]
  signChecks: JournalSignCheck[]
  /** telemetria pe secundă (vârfurile cu semn): [ms de la start, față/spate, stânga/dreapta, sus/jos, orizontal] */
  tele?: TeleTuple[]
  /** vârfurile de forță g peste 0,3 g: [timp absolut, g] */
  gPeaks: [number, number][]
  gMax: number
  /** [timp absolut, temperatura bateriei °C sau null, starea termică sau null, baterie % sau null, la încărcat 0/1] */
  temps?: [number, number | null, number | null, number | null, number][]
  clips: JournalClip[]
  /** ms de condus noaptea (22:00–06:00) */
  nightMs: number
  /** cel mai lung condus fără o pauză de 15 min, ms */
  longestStintMs: number
  /** modul de condus și camera la pornire */
  mode?: string
  /** de unde / până unde (geocodarea telefonului, completată după salvare când e internet) */
  places?: { from?: string; to?: string }
  /** toate valorile OBD-II citite pe drum (la ~2 s); lipsește = adaptorul nu a fost conectat */
  obd?: ObdTripLog
  /**
   * drum cu modul Offroad pornit. `tiltFrom` = de la ce ms unghiurile din `tele` sunt ale mașinii, față de
   * zero-ul ales; lipsește = sunt ale telefonului.
   */
  offroad?: { tiltFrom?: number }
}

export interface JournalIndexItem {
  id: string
  start: number
  end: number
  distance: number
  events: number
  score?: number
  /** versiunea regulilor cu care s-a calculat `score`; alta decât cea curentă = se recalculează */
  scoreV?: number
  /** lipsesc la jurnalele salvate înainte de tab-ul Călătorii: se citesc din fișier la nevoie */
  movingMs?: number
  avgSpeed?: number
  maxSpeed?: number
  impacts?: number
  brakes?: number
  clips?: number
  from?: string
  to?: string
  offroad?: boolean
}

const HALT_MIN_MS = 20_000
const HALT_SPEED = 0.8
const BREAK_MS = 15 * 60_000
const ORPHAN_MS = 3 * 60_000

const dir = () => new Directory(Paths.document, 'journal')
const indexFile = () => new File(Paths.document, 'journal', 'index.json')

interface Running {
  start: number
  events: JournalEvent[]
  temps: NonNullable<Journal['temps']>
  clips: JournalClip[]
  mode?: string
  offroad: boolean
  /** cât a fost pornit Offroad: ce s-a măsurat atunci e al traseului, nu al drumului */
  gaps: [number, number][]
}
let live: Running | null = null
/** drumul normal, ținut deoparte cât e pornit Offroad */
let aside: { run: Running; since: number } | null = null
/** evenimente fără drum deschis (ex. curentul a revenit chiar înainte de pornire) */
let orphans: JournalEvent[] = []
/** ultimul jurnal închis: clipurile salvate după oprire (post-eveniment) se mai lipesc de el */
let lastClosed: Journal | null = null

const enabled = () => getSettings().journal.enabled

export const journalActive = () => !!live

export function journalStart(mode?: string, offroad = false) {
  if (!enabled() || live) return
  const now = Date.now()
  live = {
    start: now,
    events: orphans.filter((e) => now - e.t < ORPHAN_MS),
    temps: [],
    clips: [],
    mode,
    offroad,
    gaps: [],
  }
  orphans = []
  journalEvent('start', offroad ? tr('Traseu Offroad pornit') : tr('Pornire înregistrare{0}', { 0: mode ? ` (${tr(mode)})` : '' }))
}

/** Începe Offroad: jurnalul drumului normal așteaptă. */
export function setJournalAside() {
  if (!live) return
  journalEvent('halt', tr('Pauză: început traseu Offroad'))
  aside = { run: live, since: Date.now() }
  live = null
}

/** S-a terminat Offroad: jurnalul drumului normal continuă. */
export function takeJournalBack() {
  if (live || !aside) return
  live = aside.run
  live.gaps.push([aside.since, Date.now()])
  aside = null
  journalEvent('halt', tr('Drumul continuă după traseul Offroad'))
}

/** Bucățile unui drum, fără cât a fost pornit Offroad. */
function spans(from: number, to: number, gaps: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  let a = from
  for (const [g0, g1] of gaps) {
    if (g0 > a) out.push([a, Math.min(g0, to)])
    a = Math.max(a, g1)
  }
  if (a < to) out.push([a, to])
  return out
}

type JournalListener = (kind: JournalKind, text: string, sev: 0 | 1 | 2) => void
const journalListeners = new Set<JournalListener>()
/** Ascultă evenimentele (ex. modul Supraveghere: frânări / accelerări / viraje bruște, din orice sursă). */
export function onJournalEvent(l: JournalListener) {
  journalListeners.add(l)
  return () => {
    journalListeners.delete(l)
  }
}

/** Un eveniment cu ora și locul de acum. */
export function journalEvent(kind: JournalKind, text: string, sev: 0 | 1 | 2 = 0) {
  journalListeners.forEach((l) => {
    try {
      l(kind, text, sev)
    } catch (e) {
      console.warn('Jurnal: ascultător', e)
    }
  })
  if (!enabled()) return
  const s = lastSample()
  const t = Date.now()
  const e: JournalEvent = { t, kind, text, sev }
  if (s && t - s.t < 30_000) {
    e.lat = +s.lat.toFixed(6)
    e.lon = +s.lon.toFixed(6)
  }
  if (live) live.events.push(e)
  else {
    orphans.push(e)
    if (orphans.length > 50) orphans.shift()
  }
}

/** Temperatură / baterie (o probă pe minut e destul). */
export function journalTemp(tempC: number | null, status: number | null, battery: number | null, charging: boolean) {
  if (!live || !getSettings().journal.temps) return
  const last = live.temps[live.temps.length - 1]
  const t = Date.now()
  if (last && t - last[0] < 55_000) return
  live.temps.push([t, tempC, status, battery != null ? Math.round(battery * 100) : null, charging ? 1 : 0])
}

/** Un clip păstrat (salvat / impact / parcare). */
export function journalClip(path: string, label: string, reason: string, event: boolean) {
  const c: JournalClip = { t: Date.now(), path, label, reason, event }
  const offroad = /(^|\/)OffRoad_/.test(path) // i18n-ignore: prefix de fișier
  // ultimul clip Offroad se închide după ce drumul normal a reînceput: e tot al traseului
  if (live?.offroad && !offroad && aside) {
    aside.run.clips.push(c)
    return
  }
  if (live && !(offroad && !live.offroad)) {
    live.clips.push(c)
    return
  }
  // clipul post-eveniment se închide după oprire: îl lipim de drumul abia încheiat
  if (lastClosed && !!lastClosed.offroad === offroad && Date.now() - lastClosed.end < 5 * 60_000) {
    lastClosed.clips.push(c)
    writeJournal(lastClosed)
  }
}

/** Un drum offroad început la `start`, cu ce se știe acum despre înclinarea lui. */
function offroadInfo(start: number): NonNullable<Journal['offroad']> {
  const since = carTiltSince()
  return since != null ? { tiltFrom: Math.max(0, since - start) } : {}
}

/** Închide jurnalul. Drumurile sub un minut nu se păstrează (teste, porniri scurte). */
export function journalEnd(summary: TripSummary | null, reason?: string): Journal | null {
  const l = live
  live = null
  if (!l) return null
  const end = Date.now()
  if (end - l.start < 60_000) return null
  const o = getSettings().journal
  const during = spans(l.start, end, l.gaps)
  const inside = (t: number) => !l.gaps.some(([a, b]) => t > a && t < b)
  const raw = during.flatMap(([a, b]) => samplesBetween(a, b))
  const spds = measuredSpeeds(raw)
  const samples = raw.map((s, i) => ({ ...s, spd: spds[i] }))
  const route = samples.map(
    (s) =>
      [
        s.t - l.start,
        +s.lat.toFixed(6),
        +s.lon.toFixed(6),
        +s.spd.toFixed(2),
        Number.isFinite(s.alt) ? +s.alt.toFixed(1) : -9999,
        Math.round(s.hdg),
      ] as [number, number, number, number, number, number],
  )
  const halts = findHalts(samples)
  const signs = during.flatMap(([a, b]) => signsIn(a, b))
  const lastS = samples[samples.length - 1]
  const stop: JournalEvent = {
    t: end,
    kind: 'stop',
    text: l.offroad ? tr('Traseu Offroad încheiat') : tr('Oprire înregistrare{0}', { 0: reason ? `: ${reason}` : '' }),
    ...(lastS ? { lat: lastS.lat, lon: lastS.lon } : {}),
    sev: 0,
  }
  const events = allEvents([...l.events, stop], samples, halts, signs, l.clips)
  const j: Journal = {
    v: 1,
    id: String(l.start),
    start: l.start,
    end,
    summary,
    events,
    speeds: 2,
    ...(o.route ? { route } : {}),
    halts,
    signs,
    signChecks: checkSigns(samples, signs),
    gPeaks: during.flatMap(([a, b]) => gPeaks(a, b, 0.3)),
    gMax: Math.max(0, ...during.map(([a, b]) => gMax(a, b))),
    ...(getSettings().sensors.telemetry ? { tele: teleBetween(l.start, end, 1000).filter((x) => inside(l.start + x[0])) } : {}),
    ...(o.temps ? { temps: l.temps } : {}),
    clips: l.clips,
    nightMs: nightMs(samples),
    longestStintMs: longestStint(samples, halts),
    mode: l.mode,
    ...(l.offroad && { offroad: offroadInfo(l.start) }),
  }
  const obd = obdLogBetween(l.start, end)
  if (obd) j.obd = l.gaps.length ? { ...obd, rows: obd.rows.filter((r) => inside(l.start + (r[0] ?? 0))) } : obd
  writeJournal(j)
  lastClosed = j
  prune()
  void fillPlaces(j).then((n) => {
    if (n && lastClosed?.id === n.id) lastClosed = n
  })
  return j
}

const clipText = (c: JournalClip) =>
  c.label === 'Clip'
    ? tr('Clip păstrat: {reason}', { reason: tr(c.reason) })
    : tr('Clip {0} păstrat: {reason}', { 0: tr(c.label).toLowerCase(), reason: tr(c.reason) })

/** Cronologia: evenimentele adunate pe drum plus opririle, semnele și clipurile păstrate, în ordine. */
function allEvents(base: JournalEvent[], samples: S[], halts: JournalHalt[], signs: [number, string][], clips: JournalClip[]): JournalEvent[] {
  const events = [...base]
  for (const h of halts)
    events.push({ t: h.start, kind: 'halt', text: tr('Oprire {0}', { 0: durText(h.end - h.start) }), lat: h.lat, lon: h.lon, sev: 0 })
  for (const [t, label] of signs) events.push({ t, kind: 'sign', text: tr('Semn: {label}', { label: tr(label) }), ...posAt(samples, t), sev: 0 })
  for (const c of clips)
    events.push({ t: c.t, kind: 'clip', text: clipText(c), ...posAt(samples, c.t), sev: 0 })
  return events.sort((a, b) => a.t - b.t)
}

/** Ce se calculează doar din traseu și semne, pentru un drum întreg sau o bucată din el. */
export function routeFacts(samples: S[], signs: [number, string][]) {
  const halts = findHalts(samples)
  return { halts, signChecks: checkSigns(samples, signs), nightMs: nightMs(samples), longestStintMs: longestStint(samples, halts) }
}

/** Drumul neîncheiat din care face parte un moment. */
function openAt(t: number): Running | null {
  if (live && t >= live.start && !live.gaps.some(([a, b]) => t > a && t < b)) return live
  return aside && t >= aside.run.start && t < aside.since ? aside.run : null
}

/** Drumul din care face parte un interval, cât se știe acum: cel salvat sau cel în curs. */
export type JournalBase = Pick<Journal, 'events' | 'halts' | 'signChecks' | 'temps' | 'clips' | 'mode'> &
  Partial<Pick<Journal, 'start' | 'end' | 'route' | 'tele' | 'obd' | 'summary' | 'offroad'>>

export function journalAround(start: number, end: number): JournalBase | null {
  const l = openAt((start + end) / 2)
  if (l) {
    const during = spans(l.start, Date.now(), l.gaps)
    const samples = during.flatMap(([a, b]) => samplesBetween(a, b))
    const signs = during.flatMap(([a, b]) => signsIn(a, b))
    const { halts, signChecks } = routeFacts(samples, signs)
    return { events: allEvents(l.events, samples, halts, signs, l.clips), halts, signChecks, temps: l.temps, clips: l.clips, mode: l.mode, start: l.start, ...(l.offroad && { offroad: offroadInfo(l.start) }) }
  }
  const it = listJournals().find((x) => x.start < end && x.end > start)
  return it ? readJournal(it.id) : null
}

const durText = (ms: number) => {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}
export { durText as journalDuration }

function posAt(samples: { t: number; lat: number; lon: number }[], t: number) {
  let best: { lat: number; lon: number } | undefined
  for (const s of samples) {
    if (s.t > t + 2000) break
    best = s
  }
  return best ? { lat: +best.lat.toFixed(6), lon: +best.lon.toFixed(6) } : {}
}

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const r = Math.PI / 180
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)))
}

type S = { t: number; lat: number; lon: number; spd: number }

/** viteza unei probe: cea din GPS, altfel din distanța față de proba anterioară */
function speeds(samples: S[]): number[] {
  return samples.map((s, i) => {
    if (s.spd >= 0) return s.spd
    const p = samples[i - 1]
    if (!p) return 0
    const dt = (s.t - p.t) / 1000
    return dt > 0 ? hav(p.lat, p.lon, s.lat, s.lon) / dt : 0
  })
}

function findHalts(samples: S[]): JournalHalt[] {
  const v = speeds(samples)
  const out: JournalHalt[] = []
  let from = -1
  const close = (i: number) => {
    if (from < 0) return
    const a = samples[from]
    const b = samples[i]
    if (b.t - a.t >= HALT_MIN_MS) out.push({ start: a.t, end: b.t, lat: +a.lat.toFixed(6), lon: +a.lon.toFixed(6) })
    from = -1
  }
  for (let i = 0; i < samples.length; i++) {
    // o gaură mare în probe (GPS pierdut) închide oprirea
    if (from >= 0 && i > 0 && samples[i].t - samples[i - 1].t > 60_000) close(i - 1)
    if (v[i] < HALT_SPEED) {
      if (from < 0) from = i
    } else close(i - 1 >= 0 ? i - 1 : 0)
  }
  if (from >= 0) close(samples.length - 1)
  return out
}

/** Stop: trebuie să ajungi sub 5 km/h în 20 s după semn; Cedează: sub 30 km/h (estimare). */
function checkSigns(samples: S[], signs: [number, string][]): JournalSignCheck[] {
  const v = speeds(samples)
  const out: JournalSignCheck[] = []
  for (const [t, sign] of signs) {
    const limit = sign === 'Stop' ? 5 : sign === 'Cedează trecerea' ? 30 : 0
    if (!limit) continue
    let min = Infinity
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].t < t) continue
      if (samples[i].t > t + 20_000) break
      min = Math.min(min, v[i] * 3.6)
    }
    if (!Number.isFinite(min)) continue
    out.push({ t, sign, minKmh: Math.round(min), ok: min <= limit })
  }
  return out
}

function nightMs(samples: S[]): number {
  const v = speeds(samples)
  let ms = 0
  for (let i = 1; i < samples.length; i++) {
    const dt = samples[i].t - samples[i - 1].t
    if (dt > 30_000 || v[i] < HALT_SPEED) continue
    const h = new Date(samples[i].t).getHours()
    if (h >= 22 || h < 6) ms += dt
  }
  return ms
}

function longestStint(samples: S[], halts: JournalHalt[]): number {
  if (samples.length < 2) return 0
  let from = samples[0].t
  let best = 0
  for (const h of halts) {
    if (h.end - h.start >= BREAK_MS) {
      best = Math.max(best, h.start - from)
      from = h.end
    }
  }
  return Math.max(best, samples[samples.length - 1].t - from)
}

// ---- stocare ----

function writeJournal(j: Journal) {
  try {
    const d = dir()
    if (!d.exists) d.create({ intermediates: true })
    new File(d, `${j.id}.json`).write(JSON.stringify(j))
    const idx = listJournals().filter((x) => x.id !== j.id)
    idx.unshift({
      id: j.id,
      start: j.start,
      end: j.end,
      distance: j.summary?.distance ?? 0,
      events: j.events.length,
      score: scoreOf(j),
      scoreV: journalScoreVersion,
      ...indexExtra(j),
    })
    idx.sort((a, b) => b.start - a.start)
    indexFile().write(JSON.stringify(idx))
  } catch (e) {
    console.warn('Jurnalul nu a putut fi salvat', e)
  }
}

/** scorul judecă mersul pe șosea: drumurile offroad nu au */
const scoreOf = (j: Journal) => (j.offroad ? undefined : journalScoreHook?.(j))

function indexExtra(j: Journal) {
  return {
    movingMs: j.summary?.movingMs ?? 0,
    avgSpeed: j.summary?.avgSpeed ?? 0,
    maxSpeed: j.summary?.maxSpeed ?? 0,
    impacts: j.summary?.impacts ?? j.events.filter((e) => e.kind === 'impact').length,
    brakes: j.summary?.brakes ?? j.events.filter((e) => e.kind === 'brake').length,
    clips: j.clips.length,
    from: j.places?.from,
    to: j.places?.to,
    offroad: j.offroad ? true : undefined,
  }
}

/** Rescrie un jurnal (ex. după ce am aflat locurile de plecare / sosire). */
export const saveJournal = (j: Journal) => writeJournal(j)

/** Indexul completat: intrările vechi (fără viteze / locuri sau cu scorul după alte reguli) se citesc o dată din fișier și se rescriu. */
export function listJournalsFull(): JournalIndexItem[] {
  const idx = listJournals()
  let changed = false
  const out = idx.map((it) => {
    const rescore = journalScoreHook != null && it.scoreV !== journalScoreVersion
    if (it.maxSpeed != null && !rescore) return it
    const j = readJournal(it.id)
    if (!j) return it
    changed = true
    return { ...it, ...indexExtra(j), ...(rescore ? { score: scoreOf(j), scoreV: journalScoreVersion } : null) }
  })
  if (changed)
    try {
      indexFile().write(JSON.stringify(out))
    } catch {}
  return out
}

const placeName = (r: Location.LocationGeocodedAddress) =>
  [r.street ?? r.name, r.city ?? r.subregion ?? r.region].filter((x, i, a) => x && a.indexOf(x) === i).join(', ')

/** Două poziții ca adrese (geocoderul telefonului, are nevoie de internet); null = nicio adresă găsită. */
export async function placesOf(first: { lat: number; lon: number }, last: { lat: number; lon: number }): Promise<Journal['places'] | null> {
  const [a] = await Location.reverseGeocodeAsync({ latitude: first.lat, longitude: first.lon })
  const [b] = await Location.reverseGeocodeAsync({ latitude: last.lat, longitude: last.lon })
  const places = { from: a ? placeName(a) : undefined, to: b ? placeName(b) : undefined }
  return places.from || places.to ? places : null
}

/**
 * Plecarea și sosirea ca adrese (geocoderul telefonului, are nevoie de internet). Se încearcă la
 * închiderea drumului și din nou când deschizi călătoria, până reușește.
 */
export async function fillPlaces(j: Journal): Promise<Journal | null> {
  if (j.places?.from && j.places?.to) return null
  // prima poziție poate fi una veche, din alt loc
  const r = cleanRoute(j.route ?? [])
  const first = r.length ? r[0] : j.events.find((e) => e.lat != null)
  const last = r.length ? r[r.length - 1] : [...j.events].reverse().find((e) => e.lat != null)
  if (!first || !last) return null
  const ll = (p: typeof first) => (Array.isArray(p) ? { lat: p[1], lon: p[2] } : { lat: p.lat!, lon: p.lon! })
  try {
    const places = await placesOf(ll(first), ll(last))
    if (!places) return null
    // între timp jurnalul se poate fi schimbat (clip lipit după oprire): pornim de la ce e pe disc
    const cur = readJournal(j.id) ?? j
    const next = { ...cur, places }
    writeJournal(next)
    return next
  } catch {
    return null
  }
}

/** scorul calculat la salvare (îl setează score.ts, ca să nu avem import circular) */
let journalScoreHook: ((j: Journal) => number) | null = null
let journalScoreVersion = 0
export const setJournalScorer = (f: (j: Journal) => number, version: number) => {
  journalScoreHook = f
  journalScoreVersion = version
}

export function listJournals(): JournalIndexItem[] {
  try {
    const f = indexFile()
    return f.exists ? (JSON.parse(f.textSync()) as JournalIndexItem[]) : []
  } catch {
    return []
  }
}

/**
 * Textul evenimentelor se salvează gata scris. La drumurile vechi numele semnelor, al modului și
 * motivul clipului au rămas în română și cu aplicația în engleză: le refacem din datele brute.
 */
function withTranslatedEvents(j: Journal): Journal {
  const signs = new Map<number, string[]>()
  for (const [t, label] of j.signs ?? []) signs.set(t, [...(signs.get(t) ?? []), label])
  const clips = new Map((j.clips ?? []).map((c) => [c.t, c]))
  const events = j.events.map((e) => {
    if (e.kind === 'sign') {
      const label = signs.get(e.t)?.find((l) => e.text.endsWith(`: ${l}`))
      return label ? { ...e, text: tr('Semn: {label}', { label: tr(label) }) } : e
    }
    if (e.kind === 'clip') {
      const c = clips.get(e.t)
      return c ? { ...e, text: clipText(c) } : e
    }
    if (e.kind === 'start' && j.mode && e.text.endsWith(` (${j.mode})`))
      return { ...e, text: tr('Pornire înregistrare{0}', { 0: ` (${tr(j.mode)})` }) }
    return e
  })
  return { ...j, events }
}

/**
 * Un drum vechi, adus la regulile de acum: vitezele verificate și viteza maximă luată din ele (cea
 * salvată putea veni dintr-un salt de poziție), fără tensiunea de la un adaptor fără mașină.
 */
function verified(j: Journal): Journal {
  let out = j
  if (j.speeds !== 2 && j.route && j.route.length > 1) {
    const xs = cleanRoute(j.route).map((p) => ({ t: p[0], lat: p[1], lon: p[2], spd: p[3] }))
    const at = new Map(measuredSpeeds(xs).map((v, i) => [xs[i].t, v]))
    const top = topSpeed(xs)
    out = {
      ...out,
      route: j.route.map((p) => [p[0], p[1], p[2], at.get(p[0]) ?? -1, p[4], p[5]]),
      summary: j.summary && {
        ...j.summary,
        maxSpeed: top?.v ?? 0,
        maxAt: top ? { t: j.start + xs[top.i].t, lat: xs[top.i].lat, lon: xs[top.i].lon } : undefined,
      },
    }
  }
  if (j.obd && !j.obd.keys.some((k) => k !== 'adapterVoltage')) {
    out = { ...out }
    delete out.obd
  }
  return out
}

export function readJournal(id: string): Journal | null {
  try {
    const f = new File(dir(), `${id}.json`)
    if (!f.exists) return null
    const j = JSON.parse(f.textSync()) as Journal
    return j?.v === 1 ? verified(withTranslatedEvents(j)) : null
  } catch {
    return null
  }
}

/** Drumul offroad (încheiat sau în curs) din care face parte un moment. */
export const offroadAt = (t: number): boolean =>
  openAt(t)?.offroad ?? listJournals().some((x) => !!x.offroad && x.start <= t && x.end >= t)

export function deleteJournal(id: string) {
  try {
    const f = new File(dir(), `${id}.json`)
    if (f.exists) f.delete()
    indexFile().write(JSON.stringify(listJournals().filter((x) => x.id !== id)))
  } catch (e) {
    console.warn('Jurnalul nu a putut fi șters', e)
  }
}

export function deleteAllJournals() {
  try {
    const d = dir()
    if (d.exists) d.delete()
  } catch (e) {
    console.warn('Jurnalele nu au putut fi șterse', e)
  }
}

function prune() {
  const days = getSettings().journal.keepDays
  if (!days) return
  const limit = Date.now() - days * 86_400_000
  for (const j of listJournals()) if (j.start < limit) deleteJournal(j.id)
}

/** Numerele găsite în clipurile drumului (citite din traseul fiecărui clip, cât timp clipul există). */
export function journalPlates(j: Journal): { t: number; plate: string; clip: string }[] {
  if (!getSettings().journal.plates) return []
  const out: { t: number; plate: string; clip: string }[] = []
  for (const c of j.clips) {
    const tr = readTrack(c.path)
    for (const [dt, plate] of tr?.plates ?? []) out.push({ t: tr!.start + dt, plate, clip: c.path })
  }
  return out.sort((a, b) => a.t - b.t)
}
