import { useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'
import { keepAlive } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { debugLog } from './debugLog'

/**
 * Mersul în fundal: cu altă aplicație în față sau cu ecranul stins.
 * - Android: tot (cameră, sunet, GPS, senzori, OBD), cu o notificare permanentă (KeepAliveService.kt);
 * - iPhone: tot în afară de cameră, pe care iOS o oprește la orice aplicație din fundal (BackgroundKeeper.swift).
 */
export const CAMERA_IN_BACKGROUND = Platform.OS === 'android'

/** `wait` = filmarea s-a oprit și așteptăm plecarea (Auto-resume): doar GPS-ul, fără cameră */
export type Doing = 'drive' | 'parking' | 'offroad' | 'wait'

/** după oprire: clipul se închide, călătoria se încheie și pleacă pe Telegram */
const RELEASE_MS = 15_000

let on = false
const listeners = new Set<() => void>()
const set = (v: boolean) => {
  if (on === v) return
  on = v
  debugLog('I', 'fundal', v ? 'aplicația poate merge în fundal' : 'mersul în fundal s-a încheiat')
  listeners.forEach((l) => l())
}

/** se cere acum mersul în fundal (serviciul poate încă porni; vezi backgroundRuns) */
export const useBackgroundOn = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => on,
  )

/** chiar merge: serviciul (Android) sau urmărirea poziției (iPhone) e pornită */
export const backgroundRuns = () => on && keepAlive.running()

let release: ReturnType<typeof setTimeout> | null = null

export function keepInBackground(doing: Doing) {
  if (release) clearTimeout(release)
  release = null
  const title =
    doing === 'drive' ? t('Se înregistrează drumul') : doing === 'parking' ? t('Parcare: supraveghere activă') : doing === 'wait' ? t('Filmarea e oprită') : t('Offroad: se înregistrează traseul')
  const text = doing === 'wait' ? t('Reia singură când pleacă mașina, în cel mult 30 de minute.') : t('Merge și cu altă aplicație deschisă sau cu ecranul stins. Atinge ca să revii.')
  // traseul Offroad se încheie doar cu Încheie, din aplicație
  keepAlive.start(title, text, doing === 'offroad' ? null : t('Oprește'))
  set(true)
}

/** `busy`: mai e ceva de terminat (călătoria așteaptă să repornești), mai întrebăm */
export function releaseBackground(busy: () => boolean) {
  if (!on || release) return
  release = setTimeout(() => {
    release = null
    if (busy()) return releaseBackground(busy)
    dropBackground()
  }, RELEASE_MS)
}

export function dropBackground() {
  if (release) clearTimeout(release)
  release = null
  keepAlive.stop()
  set(false)
}

export const inBackground = () => AppState.currentState === 'background'
