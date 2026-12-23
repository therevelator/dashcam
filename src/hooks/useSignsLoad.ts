import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { uiFrames, uiFramesWatch } from '../../modules/dashcam-storage/src'
import { t as tr } from '../i18n'
import { IS_OLD_ANDROID } from '../lib/device'
import { notify } from '../lib/events'
import { hudAlert } from '../lib/hudAlerts'
import { journalEvent } from '../lib/journal'
import { LOAD_SAMPLE_MS, SignsLoad, type SignsPace, strainOf } from '../lib/signsLoad'

/**
 * Semnele oprite de aplicație pentru că telefonul nu ținea pasul. Nu intră în setări: la următoarea
 * pornire se încearcă din nou. Butonul Semne din Acces rapid le repornește oricând.
 */
let autoOff = false
const listeners = new Set<() => void>()

export function setSignsAutoOff(v: boolean) {
  if (autoOff === v) return
  autoOff = v
  listeners.forEach((l) => l())
}

export const useSignsAutoOff = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => autoOff,
  )

/**
 * Urmărește cât sacadează ecranul cât rulează semnele și întoarce ritmul analizei. Dacă telefonul nu
 * ține pasul din cauza lor, le oprește cu mesaj (vezi SignsLoad).
 */
export function useSignsLoad(running: boolean, analysisMs: () => number): SignsPace {
  const [pace, setPace] = useState<SignsPace>('normal')
  const read = useRef(analysisMs)
  read.current = analysisMs
  useEffect(() => {
    if (!running) return
    const load = new SignsLoad()
    uiFramesWatch(true)
    const id = setInterval(() => {
      const f = uiFrames()
      const why = load.step({ strain: f ? strainOf(f, IS_OLD_ANDROID) : null, analysisMs: read.current() }, Date.now())
      setPace(load.pace)
      if (!why) return
      const text =
        why === 'strain'
          ? tr('Semnele s-au oprit: telefonul nu ținea pasul și imaginea sacada. Le repornești din Acces rapid → Semne.')
          : tr('Semnele s-au oprit: telefonul le citea prea încet ca să le prindă din mers. Le repornești din Acces rapid → Semne.')
      journalEvent('sign', text, 1)
      hudAlert('signs', tr('Semne oprite: telefonul nu ține pasul'), { detail: text, fallback: () => notify(text, 'info') })
      setSignsAutoOff(true)
    }, LOAD_SAMPLE_MS)
    return () => {
      clearInterval(id)
      uiFramesWatch(false)
      setPace('normal')
    }
  }, [running])
  return pace
}
