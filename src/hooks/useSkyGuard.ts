import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import { previewLuma } from '../../modules/dashcam-storage/src'
import { NitroModules } from 'react-native-nitro-modules'
import type { Image } from 'react-native-nitro-image'
import type { PreviewView } from 'react-native-vision-camera'
import { createWorkletRuntime, scheduleOnRN, scheduleOnRuntime } from 'react-native-worklets'
import { devSet } from '../lib/devMetrics'
import { evLabel, measureSky, SKY_IDLE, skyGuardStep, type SkyGuardState, type SkySample } from '../lib/exposure'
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
 * Protecția cerului: la ~2 s ia imaginea preview-ului camerei din spate (Android: o copie mică făcută
 * de GPU, vezi PreviewSampler.kt; iOS: takeSnapshot), măsoară cât din cer e alb
 * de tot și cât de luminos e drumul, și coboară expunerea cu 1/3 EV (cel mult −1 EV) cât timp cerul
 * e ars, dar drumul încă se vede bine. Nu atinge sesiunea camerei (nu oprește înregistrarea).
 *
 * Întoarce `ev` (≤ 0) și `active` = are măsurători proaspete (altfel se folosește senzorul de lumină).
 */
export function useSkyGuard(enabled: boolean, previewRef: RefObject<PreviewView | null>, slow = false) {
  const [ev, setEv] = useState(0)
  const [active, setActive] = useState(false)
  const state = useRef<SkyGuardState>(SKY_IDLE)
  const lastOk = useRef(0)
  const runtime = useMemo(() => (enabled ? createWorkletRuntime({ name: 'sky-guard' }) : null), [enabled])

  useEffect(() => {
    if (!enabled || !runtime) {
      state.current = SKY_IDLE
      setEv(0)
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
      const next = skyGuardStep(prev, m)
      state.current = next
      devSet(t('Expunere: cer ars'), `${Math.round(m.skyClipped * 100)}%`)
      devSet(t('Expunere: drum (luma)'), Math.round(m.road))
      devSet(t('Expunere: protecție cer'), `${evLabel(next.ev)} EV`)
      if (next.ev !== prev.ev) {
        setEv(next.ev)
        journalEvent(
          'mode',
          next.ev < prev.ev
            ? t('Expunere: cer ars ({0}%), coborât la {1} EV', { 0: Math.round(m.skyClipped * 100), 1: evLabel(next.ev) })
            : t('Expunere: revenire la {0} EV', { 0: evLabel(next.ev) }),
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

  return { ev: enabled ? ev : 0, active: enabled && active }
}
