import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { previewLuma } from '../../modules/dashcam-storage/src'
import { NitroModules } from 'react-native-nitro-modules'
import type { Image } from 'react-native-nitro-image'
import type { PreviewView } from 'react-native-vision-camera'
import { createWorkletRuntime, scheduleOnRN, scheduleOnRuntime } from 'react-native-worklets'
import { devSet } from '../lib/devMetrics'
import { evLabel } from '../lib/exposure'
import { autoRange, measureSky, SKY_IDLE, skyGuardStep, type SkyGuardState, type SkySample } from '../lib/exposureCore'
import { journalEvent } from '../lib/journal'
import { t } from '../i18n'

/** o imagine din preview la atât (la cald, mai rar) */
const INTERVAL_MS = 2000
const SLOW_INTERVAL_MS = 5000
/** lățimea la care micșorăm imaginea înainte de măsurare */
const SAMPLE_W = 160
/** fără nicio măsurătoare reușită de atâta timp: protecția nu mai contează (revine senzorul de lumină) */
const STALE_MS = 12_000

interface Boxed<T> {
  unbox(): T
}

/**
 * Expunerea Auto: la ~2 s ia imaginea preview-ului camerei din spate (Android: o copie mică făcută
 * de GPU, vezi PreviewSampler.kt; iOS: takeSnapshot), măsoară cât din cer e alb de tot și cât de
 * luminos e drumul, și mută compensarea cu 1/3–2/3 EV în plaja zilei (−2…+1, bază 0) sau a nopții
 * (−1…+2, bază +1), vezi skyGuardStep. Nu atinge sesiunea camerei (nu oprește înregistrarea).
 * La trecerea zi <-> noapte sare direct pe baza noii plaje.
 *
 * Întoarce `ev` (valoarea Auto, pe scara riglei) și `active` = are măsurători proaspete.
 */
export function useSkyGuard(
  enabled: boolean,
  previewRef: RefObject<PreviewView | null>,
  slow = false,
  night = false,
  skyGuard = true,
) {
  const [ev, setEv] = useState(() => autoRange(night).base)
  const [active, setActive] = useState(false)
  const state = useRef<SkyGuardState>(SKY_IDLE)
  const lastOk = useRef(0)
  const opts = useRef({ night, skyGuard })
  opts.current = { night, skyGuard }
  // zi <-> noapte: direct pe baza noii plaje (noaptea +1 din prima, nu în trepte)
  useEffect(() => {
    const base = autoRange(night).base
    state.current = { ...SKY_IDLE, ev: base }
    setEv(base)
  }, [night])
  const runtime = useMemo(() => (enabled ? createWorkletRuntime({ name: 'sky-guard' }) : null), [enabled])

  useEffect(() => {
    if (!enabled || !runtime) {
      state.current = { ...SKY_IDLE, ev: autoRange(opts.current.night).base }
      setEv(state.current.ev)
      setActive(false)
      return
    }
    let stop = false
    let busy = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const onSample = (m: SkySample) => {
      busy = false
      if (stop) return
      lastOk.current = Date.now()
      setActive(true)
      const prev = state.current
      const next = skyGuardStep(prev, m, autoRange(opts.current.night), opts.current.skyGuard)
      state.current = next
      devSet(t('Expunere: cer ars'), `${Math.round(m.skyClipped * 100)}%`)
      devSet(t('Expunere: drum (luma)'), Math.round(m.road))
      devSet(t('Expunere: Auto'), `${evLabel(next.ev)} EV${opts.current.night ? ` (${t('noapte')})` : ''}`)
      if (next.ev !== prev.ev) {
        setEv(next.ev)
        journalEvent(
          'mode',
          next.ev < prev.ev
            ? t('Expunere Auto: coborât la {0} EV (cer ars {1}%, drum {2})', {
                0: evLabel(next.ev),
                1: Math.round(m.skyClipped * 100),
                2: Math.round(m.road),
              })
            : t('Expunere Auto: urcat la {0} EV (drum {1})', { 0: evLabel(next.ev), 1: Math.round(m.road) }),
        )
      }
    }
    const onFail = (msg: string) => {
      busy = false
      devSet(t('Expunere: eroare'), msg.slice(0, 80))
    }

    const tick = async () => {
      if (stop) return
      if (Date.now() - lastOk.current > STALE_MS) setActive(false)
      const view = previewRef.current
      if (Platform.OS === 'android' && !busy && AppState.currentState === 'active') {
        // Android: imaginea mică direct din GPU (takeSnapshot citea tot ecranul pe firul UI și
        // scăpa cadre din înregistrare). Măsurarea e mică (~160×90), merge direct pe firul JS.
        busy = true
        try {
          const r = await previewLuma(SAMPLE_W)
          if (r) onSample(measureSky(r.luma, r.width, r.height, r.width, 1, [0, 0, 0]))
          else onFail(t('preview indisponibil'))
        } catch (e) {
          onFail(String((e as Error)?.message ?? e))
        }
      } else if (view && !busy && AppState.currentState === 'active') {
        busy = true
        try {
          const img = await view.takeSnapshot()
          const box = NitroModules.box(img) as unknown as Boxed<Image>
          scheduleOnRuntime(runtime, () => {
            'worklet'
            try {
              let im = box.unbox()
              if (im.width > SAMPLE_W) im = im.resize(SAMPLE_W, Math.max(1, Math.round((im.height * SAMPLE_W) / im.width)))
              const raw = im.toRawPixelData()
              const fmt = raw.pixelFormat as string
              const bpp = fmt.length
              const ch = [fmt.indexOf('R'), fmt.indexOf('G'), fmt.indexOf('B')]
              const m = measureSky(new Uint8Array(raw.buffer), raw.width, raw.height, raw.width * bpp, bpp, ch)
              scheduleOnRN(onSample, m)
            } catch (e) {
              scheduleOnRN(onFail, String((e as Error)?.message ?? e))
            }
          })
        } catch (e) {
          // preview-ul nu e gata (pornire, schimbare de mod): încercăm la următorul pas
          onFail(String((e as Error)?.message ?? e))
        }
      }
      timer = setTimeout(tick, slow ? SLOW_INTERVAL_MS : INTERVAL_MS)
    }
    timer = setTimeout(tick, INTERVAL_MS)
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [enabled, runtime, previewRef, slow])

  return { ev, active: enabled && active }
}
