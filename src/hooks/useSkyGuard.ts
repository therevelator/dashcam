import { useEffect, useRef, useState } from 'react'
import { AppState, useWindowDimensions } from 'react-native'
import { previewLuma } from '../../modules/dashcam-storage/src'
import { IS_OLD_ANDROID } from '../lib/device'
import { devSet } from '../lib/devMetrics'
import { evLabel } from '../lib/exposure'
import {
  autoRange,
  GLARE_IDLE,
  type GlareState,
  glareStep,
  measureSky,
  SKY_IDLE,
  skyGuardStep,
  type SkyGuardState,
  type SkySample,
  withGlare,
} from '../lib/exposureCore'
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

/**
 * Expunerea Auto: de câteva ori pe secundă ia o imagine mică a camerei din spate (Android: din
 * preview, făcută de GPU, vezi PreviewSampler.kt; iOS: din cadrele pentru înregistrare, vezi
 * LumaSampler.swift), măsoară cât din cer e alb și cât de luminos e drumul, și mută compensarea cu
 * 1/3–2/3 EV în plaja zilei (−2…+1, bază 0) sau a nopții (−1…+2, bază +1), vezi skyGuardStep.
 * Noaptea, farurile unei mașini din față coboară expunerea dintr-odată (glareStep).
 * Nu atinge sesiunea camerei (nu oprește înregistrarea). La trecerea zi <-> noapte sare pe baza noii plaje.
 *
 * `applyNow` trimite valoarea direct la cameră, fără să aștepte randarea ecranului.
 * Întoarce `ev` (valoarea Auto, pe scara riglei) și `active` = are măsurători proaspete.
 */
export function useSkyGuard(
  enabled: boolean,
  slow = false,
  night = false,
  skyGuard = true,
  applyNow?: { current: ((ev: number) => void) | null },
) {
  const [ev, setEv] = useState(() => autoRange(night).base)
  const [active, setActive] = useState(false)
  const state = useRef<SkyGuardState>(SKY_IDLE)
  const glare = useRef<GlareState>(GLARE_IDLE)
  const lastOk = useRef(0)
  const { width, height } = useWindowDimensions()
  const opts = useRef({ night, skyGuard, sampleW: SAMPLE_W })
  opts.current = { night, skyGuard, sampleW: height > width ? SAMPLE_W_PORTRAIT : SAMPLE_W }
  // zi <-> noapte: direct pe baza noii plaje (noaptea +1 din prima, nu în trepte)
  useEffect(() => {
    const base = autoRange(night).base
    state.current = { ...SKY_IDLE, ev: base }
    glare.current = GLARE_IDLE
    setEv(base)
  }, [night])

  useEffect(() => {
    if (!enabled) {
      state.current = { ...SKY_IDLE, ev: autoRange(opts.current.night).base }
      glare.current = GLARE_IDLE
      setEv(state.current.ev)
      setActive(false)
      return
    }
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let settleUntil = 0
    let journalAt = 0
    let sent = withGlare(state.current.ev, glare.current.cut)

    const onSample = (m: SkySample) => {
      const now = Date.now()
      lastOk.current = now
      setActive(true)
      const isNight = opts.current.night
      const cut = glare.current.cut
      glare.current = isNight ? glareStep(glare.current, m.glare, now) : GLARE_IDLE
      if (glare.current.cut !== cut) settleUntil = now + SETTLE_MS
      const prev = state.current
      // cât ține tăierea pentru faruri, restul stă pe loc: imaginea întunecată nu spune nimic despre drum
      if (glare.current.cut === 0 && now >= settleUntil) {
        state.current = skyGuardStep(prev, m, autoRange(isNight), opts.current.skyGuard)
        if (state.current.ev !== prev.ev) settleUntil = now + SETTLE_MS
      }
      const next = withGlare(state.current.ev, glare.current.cut)
      devSet(t('Expunere: cer ars'), `${Math.round(m.skyClipped * 100)}%`)
      devSet(t('Expunere: drum (luma)'), Math.round(m.road))
      devSet(t('Expunere: faruri'), `${(m.glare * 100).toFixed(2)}%${glare.current.cut ? ` · −${glare.current.cut.toFixed(1)} EV` : ''}`)
      devSet(t('Expunere: Auto'), `${evLabel(next)} EV${isNight ? ` (${t('noapte')})` : ''}`)
      if (next === sent) return
      sent = next
      applyNow?.current?.(next)
      setEv(next)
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
    const onFail = (msg: string) => devSet(t('Expunere: eroare'), msg.slice(0, 80))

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
