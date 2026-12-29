import * as Haptics from 'expo-haptics'
import type { GpsFix } from '../../hooks/useLocation'
import { decSep, t as tr } from '../../i18n'
import { notify } from '../events'
import { type AlertTone, hudAlert } from '../hudAlerts'
import { getSettings } from '../settings'
import { angDiff, type Guidance, type LatLon, type NextTurn, RouteGuide } from './guideCore'

/**
 * Drumul din față, unul singur în aplicație: ruta navigației, urmărită poziție cu poziție. De aici își iau datele
 * săgețile de peste imagine, linia de pe hartă și panourile. Pozițiile GPS vin din CameraScreen, care e mereu montat,
 * deci merge pe orice ecran.
 */

export interface RouteTask {
  /** „până la …”, sub distanță */
  goal: string
  /** ce urmează, într-un rând */
  text: () => string | null
  /** virajul care urmează, pentru săgeți */
  turn: () => NextTurn | null
  /** m rămași până la destinație, cu tot cu ce urmează după bucata asta */
  left: (remaining: number) => number
  /** la fiecare poziție */
  onFix: (here: LatLon, guidance: Guidance, speed: number | null) => void
  onStop: () => void
}

/** o poziție mai veche nu mai spune unde ești */
const FRESH_MS = 10_000

let guide: RouteGuide | null = null
let guidance: Guidance | null = null
/** ce rută urmăm; o ține src/lib/nav/nav.ts */
let task: RouteTask | null = null
let fix: (GpsFix & { t: number }) | null = null

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
export function onGuide(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const currentGuide = () => (guide ? { guide, guidance } : null)
export const currentTask = () => task
/** ultima poziție de pe rută; `t` spune cât e de veche */
export const guideFix = () => fix

/** Pornește ghidarea pe o rută. false = ruta nu are drum. */
export function startRoute(pts: readonly LatLon[], next: RouteTask): boolean {
  if (pts.length < 2) return false
  const old = task
  task = next
  if (old !== next) old?.onStop()
  guide = new RouteGuide(pts)
  guidance = fix && Date.now() - fix.t < FRESH_MS ? guide.update({ lat: fix.latitude, lon: fix.longitude }) : null
  emit()
  return true
}

export function stopRoute() {
  const old = task
  task = null
  guide = null
  guidance = null
  old?.onStop()
  emit()
}

/** O probă GPS. Fără rută pornită doar ține minte locul, ca ghidarea să poată începe imediat. */
export function guideGps(g: GpsFix) {
  fix = { ...g, t: Date.now() }
  if (!guide || !task) return
  const here = { lat: g.latitude, lon: g.longitude }
  guidance = guide.update(here)
  task.onFix(here, guidance, g.speed ?? null)
  emit()
}

/** ce scrie lângă distanță */
export const wayGoal = () => task?.goal ?? ''
export const wayLeft = () => (guide && task ? task.left(guidance?.remaining ?? guide.total) : 0)

/** Ce urmează pe rută, într-un rând: încotro și peste cât. */
export function wayText(heading: number | null): string {
  if (!guide || !guidance) return tr('aștept semnalul GPS')
  if (guidance.offRoute) return tr('ești la {0} de traseu, săgeata arată spre el', { 0: fmtDist(guidance.off) })
  if (heading != null && Math.abs(angDiff(heading, guidance.bearing)) > 130) return tr('întoarce mașina')
  const told = task?.text()
  if (told) return told
  // un traseu marcat nu are indicații scrise: le citim din forma lui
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

/** Mesajul navigației pe ecran; `sound` null = fără sunet și vibrație. */
export function warn(text: string, tone: AlertTone, sound: (() => void) | null) {
  hudAlert('nav', text, { tone, fallback: (m) => notify(m, tone === 'error' ? 'error' : 'info') })
  if (!sound) return
  void Haptics.notificationAsync(tone === 'error' ? Haptics.NotificationFeedbackType.Error : Haptics.NotificationFeedbackType.Warning).catch(() => {})
  if (!getSettings().alertsMuted) sound()
}

export function fmtDist(m: number): string {
  const mph = getSettings().speedUnit === 'mph'
  if (mph) return m < 305 ? `${Math.round(m * 3.28084)} ft` : `${(m / 1609.34).toFixed(m < 16093 ? 1 : 0).replace('.', decSep())} mi`
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace('.', decSep())} km`
}
export const fmtAlt = (m: number) => (getSettings().speedUnit === 'mph' ? `${Math.round(m * 3.28084)} ft` : `${Math.round(m)} m`)
