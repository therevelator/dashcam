import * as Speech from 'expo-speech'
import { lang, t as tr } from '../../i18n'
import { softBeep } from '../../hooks/useSpeedAlert'
import { debugLog } from '../debugLog'
import type { LatLon } from '../map/geo'
import { currentGuide, fmtDist, offroadFix, startRoute, stopBacktrack, type RouteTask, warn } from '../offroad'
import type { Guidance } from '../offroadCore'
import { getSettings } from '../settings'
import { type Leg, NEAR_M, type Plan, Prompter, turnDeg } from './core'
import { reroute } from './engine'

/**
 * Navigația pornită: pe ce bucată ești (mașină, apoi pe jos), ce urmează, vocea și recalcularea. Săgețile, linia
 * de pe hartă și panourile sunt cele de la întoarcere: src/lib/offroad.ts, startRoute().
 */
interface Active {
  name: string
  legs: Leg[]
  i: number
  prompter: Prompter
  /** poziții la rând în afara rutei */
  off: number
  /** când s-a cerut ultima recalculare */
  asked: number
  busy: boolean
  gap: number
}
let on: Active | null = null

export const navigating = () => on

/** la atâtea poziții la rând în afara rutei se face alta */
const OFF_FIXES = 4
const RETRY_MS = 15_000
const ARRIVE_M = 30

function speak(text: string) {
  const s = getSettings()
  if (!s.nav.voice || s.alertsMuted) return
  void Speech.stop().catch(() => {})
  // sesiunea audio a aplicației e a filmării: vocea nu o schimbă
  Speech.speak(text, { language: lang() === 'ro' ? 'ro-RO' : 'en-GB', useApplicationAudioSession: true })
}

/** „în 400 de metri”, cum se rostește */
function spoken(m: number): string {
  if (getSettings().speedUnit === 'mph') return m < 300 ? tr('în {0} de picioare', { 0: Math.round((m * 3.28084) / 50) * 50 }) : tr('în {0} mile', { 0: (m / 1609.34).toFixed(1).replace('.', lang() === 'ro' ? ',' : '.') })
  if (m < 1000) return tr('în {0} de metri', { 0: m })
  const km = m / 1000
  return km < 1.05 ? tr('într-un kilometru') : tr('în {0} kilometri', { 0: km.toFixed(1).replace('.', lang() === 'ro' ? ',' : '.') })
}

const task: RouteTask = {
  get goal() {
    return on ? tr('până la {0}', { 0: on.name }) : ''
  },
  text() {
    const g = currentGuide()
    if (!on || !g) return null
    if (on.busy) return tr('caut alt drum')
    const n = on.prompter.next(g.guide.progress)
    if (!n) return null
    return n.m < 15 ? n.x.text : `${fmtDist(n.m < 1000 ? Math.round(n.m / 10) * 10 : n.m)}: ${n.x.text}`
  },
  turn() {
    const g = currentGuide()
    const n = on && g ? on.prompter.next(g.guide.progress) : null
    const deg = n ? turnDeg(n.x.type) : null
    return n && deg != null ? { m: n.m, deg } : null
  },
  left: (remaining) => remaining + (on ? on.legs.slice(on.i + 1).reduce((s, l) => s + l.m, 0) : 0),
  onFix,
  onStop() {
    on = null
    void Speech.stop().catch(() => {})
  },
}

function begin(first: string | null) {
  if (!on) return
  const leg = on.legs[on.i]
  if (!startRoute(leg.pts, task)) return stopBacktrack()
  const g = currentGuide()!.guide
  // sosirea o spune onFix: la capătul drumului de mașină motorul ar zice „ai ajuns”, deși mai e poteca
  const list = leg.maneuvers.filter((x) => x.type < 4 || x.type > 6)
  on.prompter = new Prompter(list, list.map((x) => g.dist(x.i)), leg.mode)
  on.off = 0
  if (first) speak(first)
}

export function startNav(name: string, plan: Plan) {
  // o rută nouă peste cea dinainte: întâi se încheie cea veche
  if (on) stopBacktrack()
  on = { name, legs: [...plan.legs], i: 0, prompter: new Prompter([], [], 'auto'), off: 0, asked: 0, busy: false, gap: plan.gap }
  debugLog('I', 'navigație', 'pornită', plan.kind, plan.legs.map((l) => `${l.mode} ${Math.round(l.m)} m`).join(', '))
  begin(plan.legs[0].maneuvers[0]?.say ?? null)
}
export const stopNav = stopBacktrack

function onFix(here: LatLon, g: Guidance, speed: number | null) {
  if (!on) return
  const leg = on.legs[on.i]
  if (g.arrived || (g.remaining < ARRIVE_M && g.off < ARRIVE_M)) {
    if (on.i < on.legs.length - 1) {
      on.i++
      const text = tr('Aici se termină drumul de pe hartă. De aici mergi pe jos, {0}.', { 0: fmtDist(on.legs[on.i].m) })
      warn(text, 'ok', softBeep)
      return begin(text)
    }
    const text = on.gap > NEAR_M ? tr('Aici se termină drumul de pe hartă. {0} e la {1}.', { 0: on.name, 1: fmtDist(on.gap) }) : tr('Ai ajuns: {0}', { 0: on.name })
    debugLog('I', 'navigație', 'sosire', `${Math.round(on.gap)} m rămași în afara hărții`)
    speak(text)
    warn(text, 'ok', softBeep)
    // vocea se aude până la capăt: oprirea navigației ar tăia-o
    on = null
    return stopBacktrack()
  }
  if (g.offRoute) {
    on.off++
    if (!leg.fixed && on.off >= OFF_FIXES && !on.busy && Date.now() - on.asked > RETRY_MS) void again(here, leg)
    return
  }
  on.off = 0
  const p = on.prompter.say(currentGuide()?.guide.progress ?? 0, speed)
  if (p) speak(p.within == null ? p.text : `${spoken(p.within)}, ${p.text}`)
}

/** Ai ieșit de pe rută: alt drum până la capătul aceleiași bucăți. Dacă nu există, rămâne cea veche și săgeata spre ea. */
async function again(here: LatLon, leg: Leg) {
  const mine = on!
  mine.busy = true
  mine.asked = Date.now()
  try {
    const f = offroadFix()
    const heading = f && (f.speed ?? 0) > 2 ? f.heading : null
    const next = await reroute(here, leg.pts[leg.pts.length - 1], leg.mode, getSettings().offroad.enabled, heading)
    if (on !== mine || !next) return
    debugLog('I', 'navigație', 'alt drum', `${Math.round(next.m)} m`)
    mine.legs[mine.i] = next
    mine.busy = false
    begin(next.maneuvers[0]?.say ?? null)
  } catch (e) {
    debugLog('W', 'navigație', 'fără alt drum', e)
    if (on === mine) warn(tr('Ai ieșit de pe traseu: săgeata arată spre el'), 'warn', softBeep)
  } finally {
    mine.busy = false
  }
}
