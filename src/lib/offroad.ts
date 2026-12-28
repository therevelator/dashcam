import * as Haptics from 'expo-haptics'
import { batteryRefuses } from './battery'
import { Alert } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import { beepSequence, softBeep } from '../hooks/useSpeedAlert'
import type { GpsFix } from '../hooks/useLocation'
import { baroAltitude } from '../hooks/useOrientationSensors'
import { decSep, lang, N_, t as tr } from '../i18n'
import { attitudeUp, currentTilt, watchAttitude } from './attitude'
import type { Tilt } from './attitudeCore'
import { notify } from './events'
import { clearAlert, hudAlert, type AlertTone } from './hudAlerts'
import { roadAt } from './map/roadAt'
import { type Advice, driveOf, FourByFour, type Ground } from './offroad4x4'
import {
  acceptPoint,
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
  ObstacleWatch,
  RouteGuide,
  SteadyPeak,
  TiltAlarm,
  TiltGuard,
  type TiltLevel,
  TimeRing,
  trailGpx,
  TrailMeter,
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
}

// ---------------------------------------------------------------- fișiere

const dir = new Directory(Paths.document, 'offroad')
const currentFile = () => new File(dir, 'current.csv')
const trailFile = (start: number) => new File(dir, `${start}.csv`)
const indexFile = () => new File(dir, 'trails.json')
const obstacleFile = () => new File(dir, 'obstacles.json')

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

/** după o pauză mai lungă, traseul rămas deschis se închide singur */
const RESUME_MS = 6 * 3600_000
/** sub atât nu e un traseu */
const MIN_TRAIL_M = 50

interface Trail {
  pts: TrailPoint[]
  meter: TrailMeter
}
let trail: Trail | null = null
let saved: TrailInfo[] = []
let obstacles: Obstacle[] = []
let guide: RouteGuide | null = null
let guidance: Guidance | null = null
/** drumul din față e o rută spre o destinație, nu întoarcerea; ține de el src/lib/nav/nav.ts */
let task: RouteTask | null = null
/** întoarcerea a pornit din capătul drumului, iar mașina încă merge înainte; null = nu știm încă */
let leaving: boolean | null = null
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
export const savedTrails = () => saved
export const listObstacles = () => obstacles
export const currentGuide = () => (guide ? { guide, guidance } : null)
/** ultima poziție; `t` spune cât e de veche */
export const offroadFix = () => fix

export function loadOffroad() {
  if (loaded) return
  loaded = true
  saved = readJson<TrailInfo[]>(indexFile(), [])
  obstacles = readJson<Obstacle[]>(obstacleFile(), [])
  try {
    const f = currentFile()
    if (!f.exists) return
    const pts = parseRows(f.textSync())
    if (!pts.length) return
    const meter = new TrailMeter()
    pts.forEach((p) => meter.add(p))
    trail = { pts, meter }
    if (Date.now() - pts[pts.length - 1].t > RESUME_MS) stopTrail()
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
  if (trail || batteryRefuses()) return
  trail = { pts: [], meter: new TrailMeter() }
  peaks = { roll: new SteadyPeak(), pitch: new SteadyPeak(), speed: 0 }
  pending = ''
  try {
    const f = currentFile()
    if (f.exists) f.delete()
  } catch {}
  if (fix && Date.now() - fix.t < 5000) addPoint(fix)
  emit()
}

/** Închide traseul și îl trece la cele salvate. false = prea scurt, nu s-a păstrat, sau nu s-a putut salva. */
export function stopTrail(): boolean {
  const c = trail
  if (!c) return false
  const keep = c.meter.meters >= MIN_TRAIL_M
  try {
    ensureDir()
    if (keep) {
      const start = c.pts[0].t
      trailFile(start).writeSync(c.pts.map(row).join(''))
      const { meters, climb, descent } = c.meter
      const next = [{ start, end: c.pts[c.pts.length - 1].t, meters, climb, descent }, ...saved.filter((x) => x.start !== start)]
      indexFile().writeSync(JSON.stringify(next))
      saved = next
    }
    const f = currentFile()
    if (f.exists) f.delete()
  } catch (e) {
    // traseul rămâne deschis, ca să nu se piardă
    notify(tr('Traseul nu a putut fi salvat: {0}', { 0: errorText(e) }), 'error')
    return false
  }
  trail = null
  pending = ''
  emit()
  return keep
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
  if (!trail) return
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
  const enabled = s.offroad.enabled && !!trail
  if (enabled !== s.offroad.enabled || (parking && drive))
    updateSettings((x) => ({ ...x, activeModeId: parking && drive ? drive.id : x.activeModeId, offroad: { ...x.offroad, enabled } }))
}

/** Pornește / oprește modul Offroad. La oprire traseul în curs se salvează, nu rămâne agățat. */
export function setOffroad(enabled: boolean) {
  // drumul înapoi e al modului din care a fost pornit; o rută merge mai departe
  if (enabled !== getSettings().offroad.enabled && !task) stopBacktrack()
  if (!enabled) {
    stopTrail()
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
  Alert.alert(tr('Închei traseul?'), tr('Înregistrarea se oprește și vezi rezumatul complet. După aceea nu mai filmează nimic până nu pornești tu. Traseul rămâne în Trasee.'), [
    { text: tr('Nu'), style: 'cancel' },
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
  if (path.length < 2) return false
  if (task) stopBacktrack()
  guide = new RouteGuide(path)
  toldOff = false
  leaving = null
  // în celelalte moduri poziția se ține minte doar cât e pornită întoarcerea: una veche ar arăta aiurea
  guidance = fix && Date.now() - fix.t < 10_000 ? guide.update({ lat: fix.latitude, lon: fix.longitude }) : null
  emit()
  return true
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
  guide = new RouteGuide(pts)
  toldOff = false
  guidance = fix && Date.now() - fix.t < 10_000 ? guide.update({ lat: fix.latitude, lon: fix.longitude }) : null
  emit()
  return true
}
export const currentTask = () => task
/** ce scrie lângă distanță */
export const wayGoal = () => task?.goal ?? tr('până la start')
export const wayLeft = () => (guide ? (task ? task.left(guidance?.remaining ?? guide.total) : (guidance?.remaining ?? guide.total)) : 0)

/** Ce urmează pe drumul înapoi, într-un rând: încotro și peste cât, nu numele drumului. */
export function wayText(heading: number | null): string {
  if (!guide || !guidance) return tr('aștept semnalul GPS')
  if (guidance.offRoute) return tr('ești la {0} de traseu, săgeata arată spre el', { 0: fmtDist(guidance.off) })
  if (heading != null && Math.abs(angDiff(heading, guidance.bearing)) > 130) return tr('întoarce mașina')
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
  guidance = guide.update(here)
  if (task) return task.onFix(here, guidance, fix?.speed ?? null)
  // până găsești unde să întorci mergi înainte: și bucata asta face parte din drumul înapoi, nu e o abatere
  leaving = leaving !== false && guide.progress < 30 && guidance.off < (leaving == null ? 60 : 200)
  if (leaving && guidance.off > 10) {
    guide = guide.from(here)
    guidance = guide.update(here)
  }
  if (guidance.arrived) {
    guide = null
    guidance = null
    warn(tr('Ai ajuns la începutul traseului'), 'ok', softBeep)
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
  addPoint(fix)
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
