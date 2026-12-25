import { useEffect, useRef, useState } from 'react'
import { AppState, Platform, useWindowDimensions } from 'react-native'
import { previewLuma } from '../../modules/dashcam-storage/src'
import { showAutoEv } from '../lib/autoExposureState'
import { debugLog } from '../lib/debugLog'
import { IS_OLD_ANDROID } from '../lib/device'
import { devSet } from '../lib/devMetrics'
import { evLabel } from '../lib/exposure'
import { AutoExposure, autoRange, measureSky, type SkySample } from '../lib/exposureCore'
import { journalEvent } from '../lib/journal'
import { t } from '../i18n'

/** o imagine mică la atât; pe Android vechi și la cald, mai rar */
const INTERVAL_MS = 100
const OLD_INTERVAL_MS = 250
const SLOW_INTERVAL_MS = 400
/** lățimea imaginii măsurate; în portret imaginea e înaltă, deci mai îngustă */
const SAMPLE_W = 128
const SAMPLE_W_PORTRAIT = 72
/** fără nicio măsurătoare reușită de atâta timp: rămâne senzorul de lumină */
const STALE_MS = 12_000
/** o mișcare mai mică de atât nu se mai trimite: nu se vede, iar multe camere au oricum pași de 0,1 EV */
const SEND_EV = 0.04
const SHOW_MS = 200
/** în Jurnal cel mult un rând la atât și doar pentru o schimbare care se vede */
const JOURNAL_MS = 60_000
const JOURNAL_EV = 0.5
/** jurnalul de debug: schimbările de cel puțin LOG_EV, cel mult una la LOG_MS; și un rând de stare pe minut */
const LOG_MS = 2000
const LOG_EV = 0.3
const LOG_STATE_MS = 60_000
/** drumul mai întunecat de atât: farurile din față se tratează ca noaptea, și în modul Zi */
const DUSK_ROAD = 70

/** o imagine care nu mai vine nu are voie să oprească bucla */
const MEASURE_TIMEOUT_MS = 1500
function withTimeout<T>(p: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS)
  })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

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
  /** trimite valoarea direct la cameră, fără să treacă prin starea ecranului */
  applyNow?: { current: ((ev: number) => void) | null }
}

/**
 * Expunerea Auto: de vreo 10 ori pe secundă ia o imagine mică a camerei din spate (Android: din preview,
 * făcută de GPU, vezi PreviewSampler.kt; iOS: din cadrele pentru înregistrare, vezi LumaSampler.swift),
 * măsoară drumul, cerul și luminile din față și mută expunerea lin, câte puțin (vezi AutoExposure).
 * Nu atinge sesiunea camerei (nu oprește înregistrarea) și nu redesenează ecranul.
 *
 * `active` = are măsurători proaspete; `live` = valoarea de acum (EV-ul camerei, cu tot cu preferința).
 */
export function useSkyGuard({ enabled, slow = false, night = false, skyGuard = true, pref = 0, min = -8, max = 8, applyNow }: AutoExposureOptions) {
  const range = autoRange(night, pref, min, max)
  const [active, setActive] = useState(false)
  const auto = useRef<AutoExposure | null>(null)
  auto.current ??= new AutoExposure(range.start)
  const live = useRef(range.start)
  const lastOk = useRef(0)
  const { width, height } = useWindowDimensions()
  const opts = useRef({ night, skyGuard, range, sampleW: SAMPLE_W })
  opts.current = { night, skyGuard, range, sampleW: height > width ? SAMPLE_W_PORTRAIT : SAMPLE_W }
  // zi <-> noapte, altă preferință sau altă cameră: pornim din nou de la valoarea ei
  const { start, lo, hi } = range
  useEffect(() => {
    auto.current?.reset(start)
    live.current = start
    applyNow?.current?.(start)
    showAutoEv(start)
  }, [enabled, night, start, lo, hi, applyNow])

  useEffect(() => {
    if (!enabled) {
      setActive(false)
      return
    }
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let showAt = 0
    let journalAt = 0
    let journalEv = live.current
    let logAt = 0
    let logEv = live.current
    let stateLogAt = 0
    let failed = ''

    const onSample = (m: SkySample) => {
      const now = Date.now()
      lastOk.current = now
      setActive(true)
      const { night: isNight, range: r } = opts.current
      const a = auto.current!
      const next = a.step(m, r, now, isNight || m.road < DUSK_ROAD, opts.current.skyGuard)
      if (Math.abs(next - live.current) >= SEND_EV) live.current = next
      // la fiecare imagine: camera primește doar ce s-a schimbat sau ce nu a luat (vezi setExposureNow)
      applyNow?.current?.(live.current)
      if (now - showAt >= SHOW_MS) {
        showAt = now
        showAutoEv(next)
        devSet(t('Expunere: cer ars'), `${Math.round(m.skyClipped * 100)}%`)
        devSet(t('Expunere: drum (luma)'), Math.round(m.road))
        devSet(t('Expunere: faruri'), `${(m.glare * 100).toFixed(2)}%${a.cut ? ` · −${a.cut.toFixed(1)} EV` : ''}`)
        devSet(t('Expunere: Auto'), `${evLabel(next)} EV${isNight ? ` (${t('noapte')})` : ''}`)
      }
      const moved = Math.abs(next - logEv) >= LOG_EV && now - logAt >= LOG_MS
      if (failed || moved || now - stateLogAt >= LOG_STATE_MS) {
        const seen = `cer alb ${Math.round(m.skyClipped * 100)}%, față ${(m.glare * 100).toFixed(1)}%, drum ${Math.round(m.road)}` // i18n-ignore: jurnal
        debugLog('I', 'expunere', `${evLabel(logEv)} -> ${evLabel(next)} EV; ${seen}; ${isNight ? 'noapte' : 'zi'}${a.cut ? '; faruri' : ''}`)
        failed = ''
        logAt = stateLogAt = now
        logEv = next
      }
      if (a.cut || Math.abs(next - journalEv) < JOURNAL_EV || now - journalAt < JOURNAL_MS) return
      journalAt = now
      journalEvent(
        'mode',
        next < journalEv
          ? t('Expunere Auto: coborât la {0} EV (cer ars {1}%, drum {2})', {
              0: evLabel(next),
              1: Math.round(m.skyClipped * 100),
              2: Math.round(m.road),
            })
          : t('Expunere Auto: urcat la {0} EV (drum {1})', { 0: evLabel(next), 1: Math.round(m.road) }),
      )
      journalEv = next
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
          const r = await withTimeout(previewLuma(opts.current.sampleW))
          if (stop) return
          if (r) onSample(measureSky(r.luma, r.width, r.height, r.width, 1, [0, 0, 0]))
          else onFail(t('preview indisponibil'))
        } catch (e) {
          if (stop) return
          onFail(String((e as Error)?.message ?? e))
        }
      }
      const every = slow ? SLOW_INTERVAL_MS : IS_OLD_ANDROID ? OLD_INTERVAL_MS : INTERVAL_MS
      const took = Date.now() - t0
      // Android citește preview-ul pe firul ecranului: cel mult un sfert din timp, oricât de lent e telefonul
      timer = setTimeout(tick, Math.max(every - took, Platform.OS === 'android' ? Math.min(took, 500) * 3 : 0))
    }
    timer = setTimeout(tick, 300)
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [enabled, slow, applyNow])

  return { live, active: enabled && active }
}
