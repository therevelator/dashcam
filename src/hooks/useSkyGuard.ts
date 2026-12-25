import { useEffect, useRef, useState } from 'react'
import { AppState, useWindowDimensions } from 'react-native'
import { previewLuma } from '../../modules/dashcam-storage/src'
import { IS_OLD_ANDROID } from '../lib/device'
import { devSet } from '../lib/devMetrics'
import { evLabel } from '../lib/exposure'
import {
  type AutoState,
  autoIdle,
  autoRange,
  autoStep,
  GLARE_IDLE,
  type GlareState,
  glareStep,
  measureSky,
  type SkySample,
  withGlare,
} from '../lib/exposureCore'
import { debugLog } from '../lib/debugLog'
import { journalEvent } from '../lib/journal'
import { t } from '../i18n'

/** o imagine mică la atât; pe Android vechi și la cald, mai rar */
const INTERVAL_MS = 200
const OLD_INTERVAL_MS = 350
const SLOW_INTERVAL_MS = 1000
/** după o schimbare, camera are nevoie de atât până se vede efectul; altfel am corecta de două ori */
const SETTLE_MS = 500
/** lățimea imaginii măsurate; în portret imaginea e înaltă, deci mai îngustă */
const SAMPLE_W = 160
const SAMPLE_W_PORTRAIT = 90
/** fără nicio măsurătoare reușită de atâta timp: protecția nu mai contează (revine senzorul de lumină) */
const STALE_MS = 12_000
/** în Jurnal cel mult o schimbare la atât: expunerea se mișcă acum de mai multe ori pe minut */
const JOURNAL_MS = 60_000

/** jurnalul de debug: fiecare schimbare, dar cel mult una la atât; și câte un rând de stare pe minut */
const LOG_MS = 2000
const LOG_STATE_MS = 60_000
/** drumul mai întunecat de atât: farurile din față se tratează ca noaptea, și în modul Zi */
const DUSK_ROAD = 70

export interface AutoExposureOptions {
  enabled: boolean
  /** telefon încins: măsurăm mai rar */
  slow?: boolean
  night?: boolean
  /** protecția cerului */
  skyGuard?: boolean
  /** cât mai luminos (+) sau mai întunecat (−) vrea utilizatorul imaginea; Auto merge mai departe */
  pref?: number
  /** ce poate camera, EV */
  min?: number
  max?: number
  /** trimite valoarea direct la cameră, fără să aștepte randarea ecranului */
  applyNow?: { current: ((ev: number) => void) | null }
}

/**
 * Expunerea Auto: de câteva ori pe secundă ia o imagine mică a camerei din spate (Android: din
 * preview, făcută de GPU, vezi PreviewSampler.kt; iOS: din cadrele pentru înregistrare, vezi
 * LumaSampler.swift), măsoară drumul, cerul și luminile din față și mută expunerea (vezi autoStep).
 * Noaptea, farurile unei mașini din față o coboară de la prima imagine (glareStep).
 * Nu atinge sesiunea camerei (nu oprește înregistrarea).
 *
 * Întoarce `ev` (EV-ul de trimis camerei, cu tot cu preferința) și `active` = are măsurători proaspete.
 */
export function useSkyGuard({ enabled, slow = false, night = false, skyGuard = true, pref = 0, min = -8, max = 8, applyNow }: AutoExposureOptions) {
  const range = autoRange(night, pref, min, max)
  const [ev, setEv] = useState(range.start)
  const [active, setActive] = useState(false)
  const state = useRef<AutoState>(autoIdle(range))
  const glare = useRef<GlareState>(GLARE_IDLE)
  const lastOk = useRef(0)
  const { width, height } = useWindowDimensions()
  const opts = useRef({ night, skyGuard, range, sampleW: SAMPLE_W })
  opts.current = { night, skyGuard, range, sampleW: height > width ? SAMPLE_W_PORTRAIT : SAMPLE_W }
  const sent = useRef(range.start)
  // zi <-> noapte, altă preferință sau altă cameră: direct pe valoarea de pornire
  const { start, lo, hi } = range
  useEffect(() => {
    state.current = { ev: start, down: 0, up: 0, drift: 0 }
    glare.current = GLARE_IDLE
    sent.current = start
    setEv(start)
  }, [night, start, lo, hi])

  useEffect(() => {
    if (!enabled) {
      state.current = autoIdle(opts.current.range)
      glare.current = GLARE_IDLE
      sent.current = state.current.ev
      setEv(state.current.ev)
      setActive(false)
      return
    }
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let settleUntil = 0
    let journalAt = 0
    let logAt = 0
    let stateLogAt = 0
    let failed = ''

    const onSample = (m: SkySample) => {
      const now = Date.now()
      lastOk.current = now
      setActive(true)
      const { night: isNight, range: r } = opts.current
      const cut = glare.current.cut
      glare.current = isNight || cut > 0 || m.road < DUSK_ROAD ? glareStep(glare.current, m.glare, now) : GLARE_IDLE
      if (glare.current.cut !== cut) settleUntil = now + SETTLE_MS
      const prev = state.current
      // cât ține tăierea pentru faruri, restul stă pe loc: imaginea întunecată nu spune nimic despre drum
      if (glare.current.cut === 0 && now >= settleUntil) {
        state.current = autoStep(prev, m, r, opts.current.skyGuard)
        if (state.current.ev !== prev.ev) settleUntil = now + SETTLE_MS
      }
      const next = withGlare(state.current.ev, glare.current.cut, r.lo)
      const seen = `cer alb ${Math.round(m.skyClipped * 100)}%, față ${(m.glare * 100).toFixed(1)}%, drum ${Math.round(m.road)}` // i18n-ignore: jurnal
      devSet(t('Expunere: cer ars'), `${Math.round(m.skyClipped * 100)}%`)
      devSet(t('Expunere: drum (luma)'), Math.round(m.road))
      devSet(t('Expunere: faruri'), `${(m.glare * 100).toFixed(2)}%${glare.current.cut ? ` · −${glare.current.cut.toFixed(1)} EV` : ''}`)
      devSet(t('Expunere: Auto'), `${evLabel(next)} EV${isNight ? ` (${t('noapte')})` : ''}`)
      if (failed || now - stateLogAt >= LOG_STATE_MS) {
        failed = ''
        stateLogAt = now
        debugLog('D', 'expunere', `${evLabel(next)} EV; ${seen}; ${isNight ? 'noapte' : 'zi'}`)
      }
      if (next === sent.current) return
      const before = sent.current
      sent.current = next
      applyNow?.current?.(next)
      setEv(next)
      if (now - logAt >= LOG_MS) {
        logAt = now
        debugLog('I', 'expunere', `${evLabel(before)} -> ${evLabel(next)} EV; ${seen}${glare.current.cut ? '; faruri' : ''}`)
      }
      if (state.current.ev === prev.ev || now - journalAt < JOURNAL_MS) return
      journalAt = now
      journalEvent(
        'mode',
        next < prev.ev
          ? t('Expunere Auto: coborât la {0} EV (cer ars {1}%, drum {2})', {
              0: evLabel(next),
              1: Math.round(m.skyClipped * 100),
              2: Math.round(m.road),
            })
          : t('Expunere Auto: urcat la {0} EV (drum {1})', { 0: evLabel(next), 1: Math.round(m.road) }),
      )
    }
    const onFail = (msg: string) => {
      devSet(t('Expunere: eroare'), msg.slice(0, 80))
      // o dată la fiecare motiv nou: din jurnal se vede dacă Auto nu are ce măsura
      if (msg !== failed && Date.now() - lastOk.current > 3000) {
        failed = msg
        debugLog('W', 'expunere', `fără măsurătoare: ${msg.slice(0, 160)}`)
      }
    }

    const tick = async () => {
      if (stop) return
      const t0 = Date.now()
      if (t0 - lastOk.current > STALE_MS) setActive(false)
      if (AppState.currentState === 'active') {
        try {
          const r = await previewLuma(opts.current.sampleW)
          if (stop) return
          if (r) onSample(measureSky(r.luma, r.width, r.height, r.width, 1, [0, 0, 0]))
          else onFail(t('preview indisponibil'))
        } catch (e) {
          if (stop) return
          onFail(String((e as Error)?.message ?? e))
        }
      }
      const every = slow ? SLOW_INTERVAL_MS : IS_OLD_ANDROID ? OLD_INTERVAL_MS : INTERVAL_MS
      // telefon lent: măsurarea nu ocupă niciodată mai mult de un sfert din timp
      const took = Date.now() - t0
      timer = setTimeout(tick, Math.max(every - took, took * 3))
    }
    timer = setTimeout(tick, 1000)
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [enabled, slow, applyNow])

  return { ev, active: enabled && active }
}
