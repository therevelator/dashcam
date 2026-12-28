import * as Haptics from 'expo-haptics'
import { Alert } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import { beepSequence, softBeep } from '../hooks/useSpeedAlert'
import type { GpsFix } from '../hooks/useLocation'
import { baroAltitude } from '../hooks/useOrientationSensors'
import { decSep, lang, locale, N_, t as tr } from '../i18n'
import { attitudeUp, currentTilt, watchAttitude } from './attitude'
import type { Tilt } from './attitudeCore'
import { notify } from './events'
import { clearAlert, hudAlert, type AlertTone } from './hudAlerts'
import { roadAt } from './map/roadAt'
import { type Advice, driveOf, FourByFour, type Ground } from './offroad4x4'
import {
  acceptPoint,
  between,
  type CarTilt,
  angDiff,
  carTilt,
  carZero,
  distM,
  type Guidance,
  type NextTurn,
  type LatLon,
  MAX_POINTS,
  type Obstacle,
  type ObstacleKind,
  parseGpx,
  RestWatch,
  ObstacleWatch,
  RouteGuide,
  SteadyPeak,
  TiltAlarm,
  TiltGuard,
  type TiltLevel,
  TimeRing,
  trailGpx,
  TrailMeter,
  trailStats,
  type TrailPoint,
  withoutLoops,
  withZero,
} from './offroadCore'
import { getSettings, type OffroadSettings, offroadTilt, offroadTiltAlert, updateSettings } from './settings'
import { errorText, shareFile } from './share'
import { vehicleFrame } from './telemetry'

/**
 * Starea modului Offroad, una singură în aplicație: traseul (scris pe disc din mers, ca să nu se
 * piardă dacă aplicația e închisă), întoarcerea, obstacolele și înclinarea. Probele GPS vin din
 * CameraScreen, care e mereu montat, deci merge și când te uiți la cameră.
 */

export const OBSTACLES: { kind: ObstacleKind; label: string; icon: string; color: string }[] = [
  { kind: 'rock', label: N_('Bolovan'), icon: 'diamond', color: '#c9b79c' },
  { kind: 'ditch', label: N_('Șanț / groapă'), icon: 'chevron-collapse', color: '#f5a524' },
  { kind: 'water', label: N_('Apă / vad'), icon: 'water', color: '#4aa8ff' },
  { kind: 'mud', label: N_('Noroi'), icon: 'footsteps', color: '#a9713c' },
  { kind: 'tree', label: N_('Copac căzut'), icon: 'leaf', color: '#5fbf6a' },
  { kind: 'steep', label: N_('Pantă abruptă'), icon: 'trending-down', color: '#ff5a4f' },
  { kind: 'other', label: N_('Alt pericol'), icon: 'warning', color: '#ffd23f' },
]
export const obstacleInfo = (k: ObstacleKind) => OBSTACLES.find((o) => o.kind === k) ?? OBSTACLES[OBSTACLES.length - 1]

/** un traseu salvat, fără puncte */
export interface TrailInfo {
  start: number
  end: number
  meters: number
  climb: number
  descent: number
  /** ms de pauză (tabără) dintre început și sfârșit */
  pausedMs?: number
  /** traseu adus din alt GPX: numele lui și când a fost adus; orele din el sunt inventate */
  name?: string
  added?: number
}

/** locuri la care vrei să te întorci */
export type PlaceKind = 'tent' | 'car'
export interface MyPlace extends LatLon {
  id: string
  kind: PlaceKind
  t: number
}
export const PLACES: { kind: PlaceKind; label: string; icon: string; color: string }[] = [
  { kind: 'tent', label: N_('Cort'), icon: 'bonfire', color: '#ff9f1c' },
  { kind: 'car', label: N_('Mașină'), icon: 'car-sport', color: '#37d5ff' },
]
export const placeInfo = (k: PlaceKind) => PLACES.find((x) => x.kind === k) ?? PLACES[0]

// ---------------------------------------------------------------- fișiere

const dir = new Directory(Paths.document, 'offroad')
const currentFile = () => new File(dir, 'current.csv')
const trailFile = (start: number) => new File(dir, `${start}.csv`)
const indexFile = () => new File(dir, 'trails.json')
const obstacleFile = () => new File(dir, 'obstacles.json')
const placeFile = () => new File(dir, 'places.json')
const pauseFile = () => new File(dir, 'pause.json')
/** drumul pe care te întorci acum și cât ai mers din el, ca să țină și după o repornire */
const wayFile = () => new File(dir, 'way.json')
const wayAtFile = () => new File(dir, 'way-at.json')
const drop = (...fs: File[]) => {
  for (const f of fs)
    try {
      if (f.exists) f.delete()
    } catch {}
}

const ensureDir = () => {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
}
const readJson = <T>(f: File, or: T): T => {
  try {
    return f.exists ? (JSON.parse(f.textSync()) as T) : or
  } catch {
    return or
  }
}
const row = (p: TrailPoint) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)},${p.alt == null ? '' : p.alt.toFixed(1)},${p.t}\n`
const parseRows = (s: string): TrailPoint[] => {
  const out: TrailPoint[] = []
  for (const l of s.split('\n')) {
    const c = l.split(',')
    const [lat, lon, t] = [Number(c[0]), Number(c[1]), Number(c[3])]
    // ultimul rând poate fi tăiat, dacă aplicația a fost oprită în timp ce scria
    if (c.length !== 4 || !(t > 1e12) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue
    out.push({ lat, lon, alt: c[2] ? Number(c[2]) : null, t })
  }
  return out
}

// ---------------------------------------------------------------- starea

/** aplicația închisă mai mult de atât: traseul rămas deschis așteaptă în pauză, nu continuă singur */
const RESUME_MS = 6 * 3600_000
/** și mai mult: a fost uitat, se salvează cum e */
const FORGOTTEN_MS = 72 * 3600_000
/** o întoarcere mai veche nu se reia la pornire */
const WAY_MS = 24 * 3600_000
/** sub atât nu e un traseu */
const MIN_TRAIL_M = 50
/** nici atât nu e drum înapoi */
const MIN_BACK_M = 80

interface Trail {
  pts: TrailPoint[]
  meter: TrailMeter
}
let trail: Trail | null = null
/** `since` = traseul e în pauză de atunci; `total` = pauzele încheiate; `auto` = aplicația a fost închisă, nu ai apăsat tu */
interface Pause {
  since: number | null
  total: number
  auto?: boolean
}
let pause: Pause = { since: null, total: 0 }
let places: MyPlace[] = []
const rest = new RestWatch()
let saved: TrailInfo[] = []
let obstacles: Obstacle[] = []
let guide: RouteGuide | null = null
let guidance: Guidance | null = null
/** drumul din față e o rută spre o destinație, nu întoarcerea; ține de el src/lib/nav/nav.ts */
let task: RouteTask | null = null
/** întoarcerea a pornit din capătul drumului, iar mașina încă merge înainte; null = nu știm încă */
let leaving: boolean | null = null
/** unde duce drumul din față; `line` = fără drum, în linie dreaptă până acolo */
type Goal = 'start' | 'end' | PlaceKind
let way: { goal: Goal; line?: LatLon } | null = null
/** la prima poziție prindem drumul de aici: câți metri erau deja făcuți; null = prins */
let joinAt: number | null = null
let wayFlush = 0
let inGap = false
let fix: (GpsFix & { t: number }) | null = null
let loaded = false
let pending = ''
let lastFlush = 0
let toldOff = false
const watch = new ObstacleWatch()

let rev = 0
const listeners = new Set<() => void>()
const emit = () => {
  rev++
  listeners.forEach((l) => l())
}
export const offroadRev = () => rev
export function onOffroad(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

// graficele ecranului: 20 de minute, doar în memorie
const HISTORY_S = 20 * 60
export const history = {
  /** înclinarea de 5 ori pe secundă, restul la fiecare probă GPS */
  roll: new TimeRing(HISTORY_S * 5, 190),
  pitch: new TimeRing(HISTORY_S * 5, 190),
  altitude: new TimeRing(HISTORY_S, 900),
  speed: new TimeRing(HISTORY_S, 900),
}
/** maximele de când a început traseul (sau de la deschiderea aplicației, fără traseu) */
export let peaks = { roll: new SteadyPeak(), pitch: new SteadyPeak(), speed: 0 }

export const currentTrail = () => trail
/** traseul e în pauza de tabără; null = nu */
export const trailPaused = () => (trail && pause.since != null ? { since: pause.since, auto: !!pause.auto } : null)
/** cât a stat traseul de acum în pauză, ms */
export const trailPausedMs = () => pause.total
/** de când stă mașina, cu poziții proaspete; null = merge sau nu știm */
export const restingSince = () => (fix && Date.now() - fix.t < 10_000 ? rest.since : null)
export const savedTrails = () => saved
export const listPlaces = () => places
export const listObstacles = () => obstacles
export const currentGuide = () => (guide ? { guide, guidance } : null)
/** ultima poziție; `t` spune cât e de veche */
export const offroadFix = () => fix

export function loadOffroad() {
  if (loaded) return
  loaded = true
  saved = readJson<TrailInfo[]>(indexFile(), [])
  obstacles = readJson<Obstacle[]>(obstacleFile(), [])
  places = readJson<MyPlace[]>(placeFile(), [])
  try {
    const f = currentFile()
    if (!f.exists) return
    const pts = parseRows(f.textSync())
    if (!pts.length) return
    const meter = new TrailMeter()
    pts.forEach((p) => meter.add(p))
    trail = { pts, meter }
    const p = readJson<Partial<Pause>>(pauseFile(), {})
    pause = { since: p.since ?? null, total: p.total ?? 0, auto: p.auto }
    const last = pts[pts.length - 1].t
    if (pause.since != null || Date.now() - last <= RESUME_MS) return
    if (Date.now() - last <= FORGOTTEN_MS) return setPause({ since: last, total: pause.total, auto: true })
    if (stopTrail())
      // la pornire încă nu e niciun ecran care să arate mesajul
      setTimeout(() => notify(tr('Traseul Offroad rămas deschis din {0} s-a încheiat singur. Îl găsești în Trasee.', { 0: new Date(last).toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) })), 4000)
  } catch (e) {
    console.warn('Traseul offroad nu a putut fi citit', e)
  }
}

function flush() {
  if (!pending) return
  try {
    ensureDir()
    const f = currentFile()
    if (!f.exists) f.create()
    f.writeSync(pending, { append: true })
    pending = ''
    lastFlush = Date.now()
  } catch (e) {
    console.warn('Traseul offroad nu a putut fi scris', e)
  }
}

export function startTrail() {
  loadOffroad()
  if (trail) return
  trail = { pts: [], meter: new TrailMeter() }
  peaks = { roll: new SteadyPeak(), pitch: new SteadyPeak(), speed: 0 }
  pending = ''
  pause = { since: null, total: 0 }
  rest.reset()
  drop(currentFile(), pauseFile())
  if (fix && Date.now() - fix.t < 5000) addPoint(fix)
  emit()
}

function setPause(p: Pause) {
  pause = p
  try {
    ensureDir()
    pauseFile().writeSync(JSON.stringify(p))
  } catch (e) {
    console.warn('Pauza traseului nu a putut fi scrisă', e)
  }
}

/** Tabără: traseul rămâne deschis oricât, dar nu mai adună nimic; aplicația se poate închide. */
export function pauseTrail() {
  if (!trail || pause.since != null) return
  flush()
  setPause({ since: Date.now(), total: pause.total })
  rest.reset()
  notify(tr('Traseul e în pauză. Poți închide aplicația: când revii, îl continui sau te întorci pe el.'))
  emit()
}

export function resumeTrail() {
  if (!trail || pause.since == null) return
  const last = trail.pts[trail.pts.length - 1]?.t ?? pause.since
  setPause({ since: null, total: pause.total + Math.max(0, Date.now() - Math.max(last, pause.since)) })
  rest.reset()
  if (fix && Date.now() - fix.t < 5000) addPoint(fix)
  emit()
}

/** Închide traseul și îl trece la cele salvate. false = prea scurt, nu s-a păstrat, sau nu s-a putut salva. */
export function stopTrail(): boolean {
  const c = trail
  if (!c) return false
  const keep = c.meter.meters >= MIN_TRAIL_M
  try {
    if (keep) saveTrail(c, pause.total ? { pausedMs: pause.total } : {})
    drop(currentFile(), pauseFile())
  } catch (e) {
    // traseul rămâne deschis, ca să nu se piardă
    notify(tr('Traseul nu a putut fi salvat: {0}', { 0: errorText(e) }), 'error')
    return false
  }
  trail = null
  pending = ''
  pause = { since: null, total: 0 }
  rest.reset()
  emit()
  return keep
}

function saveTrail(c: Trail, more: Partial<TrailInfo>): TrailInfo {
  ensureDir()
  const start = c.pts[0].t
  trailFile(start).writeSync(c.pts.map(row).join(''))
  const { meters, climb, descent } = c.meter
  const info: TrailInfo = { start, end: c.pts[c.pts.length - 1].t, meters, climb, descent, ...more }
  const next = [info, ...saved.filter((x) => x.start !== start)]
  indexFile().writeSync(JSON.stringify(next))
  saved = next
  return info
}

/** orele inventate ale unui traseu adus: mult în urmă, ca să nu se lipească de drumurile tale din aceeași zi */
const IMPORT_BACK_MS = 20 * 365 * 86_400_000

/** Alege un fișier GPX și îl pune la Trasee. false = ai renunțat sau nu s-a putut. */
export async function importTrail(): Promise<boolean> {
  loadOffroad()
  try {
    const picked = await File.pickFileAsync({})
    if (picked.canceled) return false
    const { name, segs } = parseGpx(await picked.result.text())
    let t = Date.now() - IMPORT_BACK_MS
    let pts: TrailPoint[] = segs.flatMap((seg) => {
      // între bucăți separate drumul nu se știe: pauza lungă îl marchează ca gol
      t += 600_000
      return seg.map((p) => ({ ...p, t: (t += 1000) }))
    })
    if (pts.length < 2) {
      notify(tr('Fișierul nu are niciun traseu GPX'), 'error')
      return false
    }
    while (pts.length > MAX_POINTS) pts = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1)
    const meter = new TrailMeter()
    pts.forEach((p) => meter.add(p))
    const info = saveTrail({ pts, meter }, { name: name ?? picked.result.name.replace(/\.gpx$/i, ''), added: Date.now() })
    notify(tr('Traseu adus: {0}, {1}', { 0: info.name ?? '', 1: fmtDist(info.meters) }))
    emit()
    return true
  } catch (e) {
    notify(tr('Fișierul GPX nu a putut fi citit: {0}', { 0: errorText(e) }), 'error')
    return false
  }
}

/** Traseele salvate după cât de aproape trec de tine; citește fișierele pe rând, ca ecranul să nu stea. */
export async function trailsNear(pos: LatLon | null, max = 40): Promise<{ info: TrailInfo; d: number | null }[]> {
  loadOffroad()
  const out: { info: TrailInfo; d: number | null }[] = []
  for (const info of saved.slice(0, max)) {
    let d: number | null = null
    if (pos) {
      d = Infinity
      for (const p of readTrail(info.start)) d = Math.min(d, distM(pos, p))
      if (!Number.isFinite(d)) continue
      await new Promise((ok) => setTimeout(ok, 0))
    }
    out.push({ info, d })
  }
  return pos ? out.sort((a, b) => a.d! - b.d!) : out
}

export function readTrail(start: number): TrailPoint[] {
  try {
    const f = trailFile(start)
    return f.exists ? parseRows(f.textSync()) : []
  } catch {
    return []
  }
}

export function deleteTrail(start: number) {
  try {
    const next = saved.filter((x) => x.start !== start)
    indexFile().writeSync(JSON.stringify(next))
    saved = next
    const f = trailFile(start)
    if (f.exists) f.delete()
  } catch (e) {
    notify(errorText(e), 'error')
  }
  emit()
}

function addPoint(g: GpsFix) {
  if (!trail || pause.since != null) return
  const p: TrailPoint = { lat: g.latitude, lon: g.longitude, alt: g.altitude, t: Date.now() }
  if (!acceptPoint(trail.pts[trail.pts.length - 1], p, g.accuracy, g.speed)) return
  trail.pts.push(p)
  trail.meter.add(p)
  pending += row(p)
  if (trail.pts.length > MAX_POINTS) {
    trail.pts = trail.pts.filter((_, i) => i % 2 === 0 || i === trail!.pts.length - 1)
    try {
      ensureDir()
      currentFile().writeSync(trail.pts.map(row).join(''))
      pending = ''
    } catch {}
  }
}

/**
 * La deschiderea aplicației nu pornește singur nici condusul, nici Parcarea, nici Offroad. Rămâne doar
 * un traseu Offroad neîncheiat (aplicația s-a închis pe drum): el se termină la Finish.
 */
export function resetAtLaunch() {
  const s = getSettings()
  const parking = s.modes.find((m) => m.id === s.activeModeId)?.isParking
  const drive = s.modes.find((m) => !m.isParking)
  if (s.offroad.enabled) loadOffroad()
  restoreWay()
  const enabled = s.offroad.enabled && !!trail
  if (enabled !== s.offroad.enabled || (parking && drive))
    updateSettings((x) => ({ ...x, activeModeId: parking && drive ? drive.id : x.activeModeId, offroad: { ...x.offroad, enabled } }))
}

/** Pornește / oprește modul Offroad. La oprire traseul în curs se salvează, nu rămâne agățat. */
export function setOffroad(enabled: boolean) {
  // la ieșire drumul înapoi se oprește; o rută merge mai departe
  if (!enabled && getSettings().offroad.enabled && !task) stopBacktrack()
  if (!enabled) {
    // în pauza de tabără poți ieși din Offroad: traseul te așteaptă deschis
    if (!trailPaused()) stopTrail()
    clearAlert('offroad')
  }
  alarm.reset()
  guard.reset()
  four.reset()
  updateSettings((x) => ({ ...x, offroad: { ...x.offroad, enabled } }))
}

/** traseul abia încheiat, cu rezumatul de arătat */
let finished: TrailInfo | null = null
export const finishedTrail = () => finished
export const closeFinished = () => {
  finished = null
  emit()
}

/**
 * Finish: încheie traseul, oprește Offroad și deschide rezumatul complet. Doar de aici se iese din
 * Offroad; oprirea filmării nu încheie nimic.
 */
export function askFinish() {
  if (!trail) return setOffroad(false)
  const paused = trailPaused()
  Alert.alert(tr('Închei traseul?'), paused ? tr('Traseul e în pauză. Poți ieși din Offroad și îl găsești tot în pauză când revii.') : tr('Dacă îl închei, totul se oprește și vezi rezumatul; te poți întoarce pe el și după aceea, din Trasee. Pentru o noapte la cort alege Pauză: traseul rămâne deschis.'), [
    { text: tr('Nu'), style: 'cancel' },
    paused ? { text: tr('Ieși, rămâne în pauză'), onPress: () => setOffroad(false) } : { text: tr('Pauză'), onPress: pauseTrail },
    {
      text: tr('Încheie'),
      onPress: () => {
        const keep = stopTrail()
        // nu s-a putut scrie: mesajul a apărut, iar traseul rămâne deschis
        if (trail) return
        setOffroad(false)
        if (keep) finished = saved[0]
        else notify(tr('Traseu sub 50 m: nu s-a păstrat'))
        emit()
      },
    },
  ])
}

// ---------------------------------------------------------------- întoarcerea

/** Înapoi pe drumul pe care ai venit: traseul curent sau unul salvat. false = nu ai de unde să te întorci. */
export function startBacktrack(pts: readonly TrailPoint[] = trail?.pts ?? []): boolean {
  const path = withoutLoops(pts).reverse()
  // un traseu care se termină de unde a pornit: fără buclă nu rămâne nimic din el
  if (path.length < 2 || (trailStats([...path].reverse()).meters < MIN_BACK_M && trailStats(pts).meters > 4 * MIN_BACK_M)) return false
  return startWay(path, { goal: 'start' })
}

/** Urmează un traseu în sensul în care a fost făcut, cu buclele lui. */
export const startFollow = (pts: readonly TrailPoint[]): boolean => startWay(pts, { goal: 'end' })

function startWay(path: readonly (LatLon & { t?: number })[], next: NonNullable<typeof way>): boolean {
  if (path.length < 2) return false
  if (task) stopBacktrack()
  way = next
  guide = new RouteGuide(path)
  toldOff = false
  inGap = false
  // „încă merge înainte” are sens doar la întoarcere
  leaving = next.goal === 'start' ? null : false
  joinAt = 0
  guidance = null
  try {
    ensureDir()
    wayFile().writeSync(JSON.stringify({ way, pts: guide.pts.map((p) => [+p.lat.toFixed(6), +p.lon.toFixed(6), p.t ?? 0]) }))
    saveWayAt()
  } catch (e) {
    console.warn('Drumul înapoi nu a putut fi scris', e)
  }
  // în celelalte moduri poziția se ține minte doar cât e pornită întoarcerea: una veche ar arăta aiurea
  if (fix && Date.now() - fix.t < 10_000) followWay({ lat: fix.latitude, lon: fix.longitude })
  if (guide?.gaps.length) notify(tr('Traseul are {0} fără înregistrare: acolo săgeata arată doar direcția, nu drumul.', { 0: fmtDist(guide.gaps.reduce((a, g) => a + g.to - g.from, 0)) }))
  emit()
  return true
}

function saveWayAt() {
  if (!guide || !way) return
  wayFlush = Date.now()
  try {
    wayAtFile().writeSync(JSON.stringify({ at: Math.round(joinAt ?? guide.progress), t: wayFlush }))
  } catch {}
}

/** La pornire: întoarcerea întreruptă de închiderea aplicației continuă de unde a rămas. */
function restoreWay() {
  const at = readJson<{ at?: number; t?: number }>(wayAtFile(), {})
  const w = Date.now() - (at.t ?? 0) < WAY_MS ? readJson<{ way: NonNullable<typeof way>; pts: [number, number, number][] } | null>(wayFile(), null) : null
  if (!w?.way || !(w.pts?.length > 1)) return drop(wayFile(), wayAtFile())
  way = w.way
  guide = new RouteGuide(w.pts.map(([lat, lon, t]) => ({ lat, lon, ...(t > 0 && { t }) })))
  joinAt = at.at ?? 0
  leaving = false
}

const savePlaces = (next: MyPlace[]): boolean => {
  try {
    ensureDir()
    placeFile().writeSync(JSON.stringify(next))
    places = next
    emit()
    return true
  } catch (e) {
    notify(tr('Locul nu a putut fi salvat: {0}', { 0: errorText(e) }), 'error')
    return false
  }
}

/** Ține minte unde e cortul sau mașina: locul de acum al telefonului. */
export function markPlace(kind: PlaceKind) {
  loadOffroad()
  if (!fix || Date.now() - fix.t > 10_000) return notify(tr('Fără semnal GPS: nu știu unde ești acum'), 'error')
  const t = Date.now()
  if (savePlaces([{ id: String(t), kind, t, lat: +fix.latitude.toFixed(6), lon: +fix.longitude.toFixed(6) }, ...places])) notify(tr('Loc salvat: {0}', { 0: tr(placeInfo(kind).label) }))
}
export const deletePlace = (id: string) => savePlaces(places.filter((x) => x.id !== id))

/** cât de departe de drumul tău pot fi mașina de acum și locul, ca să mergem pe el */
const FROM_M = 150
const TO_M = 100

/** Te duce la cort sau la mașină pe un drum pe care l-ai mai făcut. false = niciunul nu trece pe lângă amândouă. */
export function goToPlace(p: MyPlace): boolean {
  if (!fix || Date.now() - fix.t > 10_000) return false
  const here = { lat: fix.latitude, lon: fix.longitude }
  const tracks = [() => trail?.pts ?? [], ...saved.slice(0, 40).map((x) => () => readTrail(x.start))]
  for (const read of tracks) {
    const path = between(read(), here, p, FROM_M, TO_M)
    if (path) return startWay([...path, { lat: p.lat, lon: p.lon }], { goal: p.kind })
  }
  return false
}

/** Fără drum știut: doar direcția și distanța până la loc. */
export function pointToPlace(p: MyPlace): boolean {
  if (!fix || Date.now() - fix.t > 10_000) return false
  const line = { lat: p.lat, lon: p.lon }
  return startWay([{ lat: fix.latitude, lon: fix.longitude }, line], { goal: p.kind, line })
}

export interface RouteTask {
  /** „până la …”, sub distanță */
  goal: string
  /** ce urmează, într-un rând */
  text: () => string | null
  /** virajul care urmează, pentru săgeți; null = din forma drumului */
  turn: () => NextTurn | null
  /** m rămași până la destinație, cu tot cu ce urmează după bucata asta */
  left: (remaining: number) => number
  /** la fiecare poziție */
  onFix: (here: LatLon, guidance: Guidance, speed: number | null) => void
  onStop: () => void
}

/** Pornește ghidarea pe o rută: aceleași săgeți, aceeași linie pe hartă și aceleași panouri ca la întoarcere. */
export function startRoute(pts: readonly LatLon[], next: RouteTask): boolean {
  if (pts.length < 2) return false
  const old = task
  task = null
  if (old !== next) old?.onStop()
  task = next
  way = null
  joinAt = null
  drop(wayFile(), wayAtFile())
  guide = new RouteGuide(pts)
  toldOff = false
  guidance = fix && Date.now() - fix.t < 10_000 ? guide.update({ lat: fix.latitude, lon: fix.longitude }) : null
  emit()
  return true
}
export const currentTask = () => task
/** ce scrie lângă distanță */
export const wayGoal = () => task?.goal ?? (way?.goal === 'end' ? tr('până la capătul traseului') : way?.goal === 'tent' ? tr('până la cort') : way?.goal === 'car' ? tr('până la mașină') : tr('până la start'))
/** ce faci acum pe drumul din față, pentru pictogramă: te întorci sau mergi înainte */
export const wayBackwards = () => !task && way?.goal === 'start'
export const wayLeft = () => (guide ? (task ? task.left(guidance?.remaining ?? guide.total) : (guidance?.remaining ?? guide.total)) : 0)

/** Ce urmează pe drumul înapoi, într-un rând: încotro și peste cât, nu numele drumului. */
export function wayText(heading: number | null): string {
  if (!guide || !guidance) return tr('aștept semnalul GPS')
  if (guidance.offRoute) return tr('ești la {0} de traseu, săgeata arată spre el', { 0: fmtDist(guidance.off) })
  if (guidance.gap != null) return tr('încă {0} fără înregistrare: săgeata arată doar direcția', { 0: fmtDist(guidance.gap) })
  if (heading != null && Math.abs(angDiff(heading, guidance.bearing)) > 130) return tr('întoarce mașina')
  if (way?.line) return tr('în linie dreaptă: nu știu un drum până acolo')
  const told = task?.text()
  if (told) return told
  const turn = guide.nextTurn()
  const aside = heading == null ? null : angDiff(heading, guidance.bearing)
  if (aside != null && Math.abs(aside) > 22) return aside > 0 ? tr('ia-o spre dreapta') : tr('ia-o spre stânga')
  if (!turn) return aside == null ? tr('urmează săgețile albastre') : tr('mergi înainte')
  const now = turn.m < 15
  const at = { 0: fmtDist(Math.round(turn.m / 10) * 10) }
  if (Math.abs(turn.deg) > 130) return now ? tr('acum întoarce') : tr('în {0} întoarce', at)
  if (turn.deg > 0) return now ? tr('acum la dreapta') : tr('în {0} la dreapta', at)
  return now ? tr('acum la stânga') : tr('în {0} la stânga', at)
}

export function stopBacktrack() {
  const old = task
  task = null
  guide = null
  guidance = null
  way = null
  joinAt = null
  drop(wayFile(), wayAtFile())
  old?.onStop()
  emit()
}

// ---------------------------------------------------------------- obstacolele

const saveObstacles = (next: Obstacle[]): boolean => {
  try {
    ensureDir()
    obstacleFile().writeSync(JSON.stringify(next))
    obstacles = next
    emit()
    return true
  } catch (e) {
    notify(tr('Obstacolul nu a putut fi salvat: {0}', { 0: errorText(e) }), 'error')
    return false
  }
}

/** Marchează un obstacol în locul în care e mașina acum. */
export function markObstacle(kind: ObstacleKind) {
  if (!fix || Date.now() - fix.t > 10_000) {
    notify(tr('Fără semnal GPS: obstacolul nu are loc pe hartă'), 'error')
    return
  }
  const t = Date.now()
  const o: Obstacle = { id: String(t), kind, t, lat: +fix.latitude.toFixed(6), lon: +fix.longitude.toFixed(6), alt: fix.altitude }
  watch.skip(o.id)
  if (!saveObstacles([...obstacles, o])) return
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
  notify(tr('Obstacol marcat: {0}', { 0: tr(obstacleInfo(kind).label) }))
}
export const deleteObstacle = (id: string) => saveObstacles(obstacles.filter((o) => o.id !== id))

// ---------------------------------------------------------------- avertizări

/** `sound` null = doar mesajul, fără sunet și vibrație */
export function warn(text: string, tone: AlertTone, sound: (() => void) | null) {
  hudAlert('offroad', text, { tone, fallback: (m) => notify(m, tone === 'error' ? 'error' : 'info') })
  if (!sound) return
  void Haptics.notificationAsync(tone === 'error' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Warning).catch(() => {})
  if (!getSettings().alertsMuted) sound()
}

function followWay(here: LatLon) {
  if (!guide) return
  const joined = joinAt != null
  if (joinAt != null) {
    guide.join(here, joinAt)
    joinAt = null
    if (guide.progress > 30) leaving = false
  }
  guidance = guide.update(here)
  if (task) return task.onFix(here, guidance, fix?.speed ?? null)
  // până găsești unde să întorci mergi înainte: și bucata asta face parte din drumul înapoi, nu e o abatere
  leaving = leaving !== false && guide.progress < 30 && guidance.off < (leaving == null ? 60 : 200)
  if (leaving && guidance.off > 10) {
    guide = guide.from(here)
    guidance = guide.update(here)
  }
  if (way?.line && guidance.off > 15 && !guidance.arrived) {
    guide = new RouteGuide([here, way.line])
    guidance = guide.update(here)
  }
  if (Date.now() - wayFlush > 10_000) saveWayAt()
  // ai pornit de lângă traseu: textul spune deja cât mai e până la el, nu „ai ieșit de pe traseu”
  if (joined && guidance.offRoute) toldOff = true
  const gap = guidance.gap != null
  if (gap && !inGap) warn(tr('De aici lipsesc {0} din înregistrare: urmează drumul, săgeata arată doar direcția', { 0: fmtDist(guidance.gap!) }), 'warn', softBeep)
  inGap = gap
  if (guidance.arrived) {
    const goal = way?.goal
    stopBacktrack()
    warn(goal === 'end' ? tr('Ai ajuns la capătul traseului') : goal === 'tent' ? tr('Ai ajuns la cort') : goal === 'car' ? tr('Ai ajuns la mașină') : tr('Ai ajuns la începutul traseului'), 'ok', softBeep)
  } else if (guidance.offRoute && !toldOff) {
    toldOff = true
    warn(tr('Ai ieșit de pe traseu: săgeata arată spre el'), 'warn', softBeep)
  } else if (!guidance.offRoute) toldOff = false
}

/** O probă GPS în celelalte moduri de condus: doar drumul înapoi, fără traseu, obstacole și grafice. */
export function wayGps(g: GpsFix) {
  if (!guide) return
  fix = { ...g, t: Date.now() }
  followWay({ lat: g.latitude, lon: g.longitude })
  emit()
}

/** O probă GPS, cât modul Offroad e pornit. `altitude` = cea din barometru, dacă telefonul are. */
export function offroadGps(g: GpsFix, altitude: number | null) {
  loadOffroad()
  const s = getSettings().offroad
  fix = { ...g, altitude: altitude ?? g.altitude, t: Date.now() }
  const here: LatLon = { lat: g.latitude, lon: g.longitude }
  guard.gps(g.speed, g.accuracy, fix.t)
  // pe loc GPS-ul se plimbă: traseul nu crește din asta
  if (!rest.feed(here, fix.t, g.accuracy, g.speed)) addPoint(fix)
  history.altitude.push(fix.altitude, fix.t)
  history.speed.push(g.speed, fix.t)
  if (g.speed != null && g.speed > peaks.speed && (g.accuracy ?? 99) <= 30) peaks.speed = g.speed
  if (Date.now() - lastFlush > 10_000) flush()
  followWay(here)
  slopeAdvice(g, s)
  if (s.obstacleAlerts && obstacles.length) {
    // la pas GPS-ul nu știe încotro mergi: anunțăm din orice direcție
    const hdg = g.speed != null && g.speed > 1.5 ? g.heading : null
    const hit = watch.update(here, hdg, obstacles, s.obstacleM)
    if (hit) warn(tr('{0} la {1}', { 0: tr(obstacleInfo(hit.o.kind).label), 1: fmtDist(hit.d) }), 'warn', softBeep)
  }
  emit()
}

// ---------------------------------------------------------------- 4x4 recomandat

const four = new FourByFour()
/** avertizarea de acum, cât ține panta */
export const currentFour = () => four.now

const GROUND_NAME: Record<Exclude<Ground, 'unknown'>, string> = {
  paved: N_('drum tare'),
  gravel: N_('drum pietruit'),
  mixed: N_('drum neasfaltat, amestecat'),
  earth: N_('drum de pământ'),
  soft: N_('drum de pământ moale'),
}
export function fourText(a: Advice): string {
  const at = { 0: Math.round(Math.abs(a.percent)), 1: Math.round((Math.atan(Math.abs(a.percent) / 100) * 180) / Math.PI) }
  const what = a.percent > 0 ? tr('4x4 recomandat: urcare de {0}% ({1}°)', at) : tr('4x4 recomandat la întoarcere: coborâre de {0}% ({1}°)', at)
  return a.ground === 'unknown' ? what : `${what}, ${tr(GROUND_NAME[a.ground])}`
}

function slopeAdvice(g: GpsFix, s: OffroadSettings) {
  const drive = driveOf(s)
  // mașina e deja 4x4: n-ai ce face cu sfatul
  if (!s.fourByFour || drive === '4x4') return four.reset()
  const sure = tiltState && !tiltState.moved && guard.armed
  const ok = (g.accuracy ?? 99) <= 20
  const a = four.feed(
    { speed: ok ? g.speed : null, alt: baroAltitude(), pitch: sure ? tiltState!.pitch : null },
    () => roadAt(g.latitude, g.longitude, (g.speed ?? 0) > 1.5 ? g.heading : null),
    Date.now(),
    drive,
  )
  if (a) warn(fourText(a), 'warn', softBeep)
}

// ---------------------------------------------------------------- înclinarea

export interface TiltState extends CarTilt {
  level: TiltLevel
  /** telefonul stă altfel decât la orice punere la zero: scos sau rotit din suport, unghiurile nu spun nimic */
  moved: boolean
}
let tiltState: TiltState | null = null
const alarm = new TiltAlarm()
const guard = new TiltGuard()
const savedZeros = (s: OffroadSettings) => (s.zeros.length || !s.zero ? s.zeros : [s.zero])
let tiltUsers = 0
let stopTilt: (() => void) | null = null
export const currentCarTilt = () => tiltState

/** de când se măsoară față de zero-ul de acum: 0 = dinainte de deschiderea aplicației */
let zeroAt = 0
/** De când are telemetria înclinarea mașinii, nu a telefonului; null = nu o are. */
export const carTiltSince = () => {
  const s = getSettings().offroad
  return s.phoneIn === 'mount' && s.zero ? zeroAt : null
}
/** Unghiurile care intră în telemetrie: în Offroad ale mașinii, când se pot măsura. */
export function teleTilt(): Pick<Tilt, 'pitch' | 'roll'> | null {
  const s = getSettings().offroad
  if (!s.enabled) return currentTilt()
  // un telefon din buzunar nu spune nimic despre mașină
  if (s.phoneIn !== 'mount') return null
  if (!s.zero) return currentTilt()
  const up = attitudeUp()
  const zero = up && guard.pick(up, savedZeros(s))
  return zero && carTilt(up, zero)
}

function tiltTick() {
  const up = attitudeUp()
  const s = getSettings().offroad
  if (!up || !s.zero || !offroadTilt(s)) {
    tiltState = null
    alarm.reset()
    peaks.roll.pause()
    peaks.pitch.pause()
    return
  }
  guard.watch(up, Date.now())
  const zero = guard.pick(up, savedZeros(s))
  if (!zero) {
    alarm.reset()
    peaks.roll.pause()
    peaks.pitch.pause()
    tiltState = { roll: 0, pitch: 0, level: 0, moved: true }
    return
  }
  const t = carTilt(up, zero)
  const at = Date.now()
  history.roll.push(t.roll, at)
  history.pitch.push(t.pitch, at)
  peaks.roll.feed(t.roll)
  peaks.pitch.feed(t.pitch)
  if (!guard.armed) alarm.reset()
  const before = alarm.level
  const say = guard.armed ? alarm.feed(t, s.rollLimit, s.pitchLimit, at) : 0
  tiltState = { ...t, moved: false, level: alarm.level }
  // de la 70% doar culorile; mesajul, ecranul roșu și sunetul vin la unghiul ales. Fără sunet, mesajul nu se repetă
  if (say !== 2 || !s.enabled || !offroadTiltAlert(s) || (!s.tiltSound && before === 2)) return
  const side = Math.abs(t.roll) / s.rollLimit >= Math.abs(t.pitch) / s.pitchLimit
  const deg = Math.round(Math.abs(side ? t.roll : t.pitch))
  const what = side
    ? t.roll > 0
      ? tr('înclinat {0}° spre dreapta', { 0: deg })
      : tr('înclinat {0}° spre stânga', { 0: deg })
    : t.pitch > 0
      ? tr('urcare de {0}°', { 0: deg })
      : tr('coborâre de {0}°', { 0: deg })
  warn(tr('PERICOL DE RĂSTURNARE: {0}', { 0: what }), 'error', s.tiltSound ? () => beepSequence(3) : null)
}

/** Pornește urmărirea înclinării; funcția întoarsă o oprește. */
export function watchTilt(): () => void {
  if (!tiltUsers++) {
    const unwatch = watchAttitude()
    const id = setInterval(tiltTick, 100)
    stopTilt = () => {
      unwatch()
      clearInterval(id)
      tiltState = null
      alarm.reset()
    }
  }
  let done = false
  return () => {
    if (done) return
    done = true
    if (!--tiltUsers) {
      stopTilt?.()
      stopTilt = null
    }
  }
}

/** Mașina pe loc drept, telefonul în suport: de aici se măsoară înclinarea. */
export function saveZero(): boolean {
  const up = attitudeUp()
  if (!up) return false
  const zero = carZero(up, vehicleFrame.forward)
  zeroAt = Date.now()
  alarm.reset()
  guard.set(zero)
  // unghiurile de dinainte erau față de altă poziție
  history.roll.clear()
  history.pitch.clear()
  peaks.roll = new SteadyPeak()
  peaks.pitch = new SteadyPeak()
  updateSettings((x) => ({ ...x, offroad: { ...x.offroad, zero, zeros: withZero(savedZeros(x.offroad), zero) } }))
  return true
}

// ---------------------------------------------------------------- afișare și export

export function fmtDist(m: number): string {
  const mph = getSettings().speedUnit === 'mph'
  if (mph) return m < 305 ? `${Math.round(m * 3.28084)} ft` : `${(m / 1609.34).toFixed(m < 16093 ? 1 : 0).replace('.', decSep())} mi`
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace('.', decSep())} km`
}
export const fmtAlt = (m: number) => (getSettings().speedUnit === 'mph' ? `${Math.round(m * 3.28084)} ft` : `${Math.round(m)} m`)

/** Obstacolele de pe traseu (cel mult 60 m de el). */
export const obstaclesOn = (pts: readonly TrailPoint[]) => (loadOffroad(), obstacles).filter((o) => pts.some((p) => Math.abs(p.lat - o.lat) < 0.001 && distM(p, o) < 60))

export async function shareTrail(pts: readonly TrailPoint[]) {
  if (pts.length < 2) return notify(tr('Traseul e încă gol'), 'error')
  try {
    const d = new Date(pts[0].t)
    const p2 = (n: number) => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}`
    const f = new File(Paths.cache, `offroad_${stamp}.gpx`)
    f.writeSync(trailGpx(`Offroad ${d.toLocaleString(lang() === 'ro' ? 'ro-RO' : 'en-GB')}`, pts, obstaclesOn(pts).map((o) => ({ ...o, name: tr(obstacleInfo(o.kind).label) }))))
    await shareFile(f.uri, { mimeType: 'application/gpx+xml', UTI: 'com.topografix.gpx', dialogTitle: tr('Trimite traseul') })
  } catch (e) {
    notify(tr('Exportul GPX a eșuat: {0}', { 0: errorText(e) }), 'error')
  }
}
