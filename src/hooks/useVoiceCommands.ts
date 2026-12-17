import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { onVoice, startVoice, stopVoice, voiceAvailable } from '../../modules/dashcam-storage/src'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import { ensureVoiceModel } from '../lib/voiceModel'
import { testBeep } from './useSpeedAlert'

/** cât timp după „hey dashcam” e acceptată comanda */
const WAKE_WINDOW_MS = 6000

export type VoiceState = 'off' | 'loading' | 'listening' | 'error'
let status: { state: VoiceState; detail: string } = { state: 'off', detail: '' }
const subs = new Set<() => void>()
const setStatus = (state: VoiceState, detail = '') => {
  if (status.state === state && status.detail === detail) return
  status = { state, detail }
  subs.forEach((l) => l())
}

/** starea comenzilor vocale, pentru Setări */
export function useVoiceStatus() {
  return useSyncExternalStore(
    (l) => {
      subs.add(l)
      return () => subs.delete(l)
    },
    () => status,
  )
}

export function voiceHint(v: { state: VoiceState; detail: string }) {
  const base = 'Spune „hey dashcam”, apoi „capture photo” (poză) sau „capture video” (clip de 30 s: 15 s înainte + 15 s după). Recunoașterea se face pe telefon, fără internet; nimic din ce se vorbește nu este înregistrat sau trimis.'
  if (v.state === 'listening') return `${base}\nStare: activ.`
  if (v.state === 'loading') return `${base}\nStare: se pregătește modelul vocal…`
  if (v.state === 'error') return `${base}\nStare: oprit (${v.detail}).`
  return base
}

/**
 * Ascultă „hey dashcam” cât timp `active` (aplicația în prim-plan, pe ecranul camerei, nu în
 * Parcare). După cuvântul de activare: bip + mesaj, apoi comanda în cel mult 6 s.
 */
export function useVoiceCommands(active: boolean, onPhoto: () => void, onVideo: () => void) {
  const handlers = useRef({ onPhoto, onVideo })
  handlers.current = { onPhoto, onVideo }

  useEffect(() => {
    if (!active || Platform.OS !== 'android' || !voiceAvailable()) {
      setStatus('off')
      return
    }
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | null = null
    const off = onVoice((e) => {
      if (cancelled) return
      switch (e.type) {
        case 'ready':
          setStatus('listening')
          break
        case 'wake':
          testBeep()
          notify('Comandă vocală: „capture photo” sau „capture video”')
          break
        case 'photo':
          journalEvent('save', 'Comandă vocală: poză')
          handlers.current.onPhoto()
          break
        case 'video':
          journalEvent('save', 'Comandă vocală: clip 30 s')
          handlers.current.onVideo()
          break
        case 'error':
          setStatus('error', e.detail)
          // ex. microfonul luat de un apel: mai încercăm o dată peste 30 s
          retry = setTimeout(() => void run(), 30_000)
          break
      }
    })
    const run = async () => {
      setStatus('loading')
      try {
        const dir = await ensureVoiceModel()
        if (cancelled) return
        await startVoice(dir, WAKE_WINDOW_MS)
      } catch (e) {
        if (cancelled) return
        const msg = (e as Error).message
        setStatus('error', msg)
        console.warn('Comenzi vocale', e)
        // fără internet la prima descărcare / microfon ocupat: încă o încercare peste un minut
        retry = setTimeout(() => void run(), 60_000)
      }
    }
    void run()
    return () => {
      cancelled = true
      if (retry) clearTimeout(retry)
      off()
      // stop-ul merge oricum: start-ul poate fi încă în curs pe firul nativ
      stopVoice()
      setStatus('off')
    }
  }, [active])
}
