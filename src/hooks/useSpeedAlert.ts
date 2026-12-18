import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { useEffect, useRef } from 'react'
import { playNativeAlarm } from '../../modules/dashcam-storage/src'

let player: AudioPlayer | null = null
async function beep() {
  try {
    if (!player) {
      // mixWithOthers + allowsRecording: bipul nu întrerupe sunetul înregistrat de cameră
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true, interruptionMode: 'mixWithOthers' })
      player = createAudioPlayer(require('../../assets/beep.wav'))
    }
    await player.seekTo(0)
    player.play()
  } catch (e) {
    console.warn('Bip', e)
  }
}

const REPEAT_MS = 8000
/** cel mult atâtea bipuri pe o depășire; apoi liniște până revii sub limită sau se schimbă limita */
const MAX_BEEPS = 5
/** Histerezis: după un bip, viteza trebuie să scadă cu 3 km/h sub limită ca alerta să se rearmeze. */
const HYSTERESIS_KMH = 3

/**
 * Bip (nu voce) când viteza trece de `limitKmh`. Se repetă la 8 s cât timp rămâi peste limită,
 * de cel mult 5 ori pe depășire. Întoarce true cât timp ești peste limită (pentru afișaj).
 */
export function useSpeedAlert(speedMps: number | null, limitKmh: number, muted = false): boolean {
  const over = useRef(false)
  const lastBeep = useRef(0)
  const beeps = useRef(0)
  const lastLimit = useRef(limitKmh)
  const kmh = speedMps != null ? speedMps * 3.6 : null
  const isOver = limitKmh > 0 && kmh != null && kmh > limitKmh

  useEffect(() => {
    // limită nouă: depășire nouă, bipurile se numără de la zero
    if (limitKmh !== lastLimit.current) {
      lastLimit.current = limitKmh
      over.current = false
      beeps.current = 0
    }
    if (limitKmh <= 0 || kmh == null) {
      over.current = false
      return
    }
    if (kmh > limitKmh) {
      const now = Date.now()
      if ((!over.current || now - lastBeep.current > REPEAT_MS) && beeps.current < MAX_BEEPS) {
        over.current = true
        lastBeep.current = now
        beeps.current++
        // „Alerte oprite”: depășirea se vede pe ecran, dar fără bip
        if (!muted) void beep()
      }
    } else if (kmh < limitKmh - HYSTERESIS_KMH) {
      over.current = false
      beeps.current = 0
    }
  }, [kmh, limitKmh, muted])

  return isOver
}

export const testBeep = () => void beep()
/** un singur bip (alerta de oboseală) */
export const softBeep = () => void beep()

/** alarma gravă de motor: 5 tonuri de 0,4 s, lipite (0,1 s între ele), cât se poate de tari */
const ALARM_TONE_MS = 400
const ALARM_GAP_MS = 100
let alarmPlayer: AudioPlayer | null = null

/**
 * `n` bipuri lipite, tari (alerta gravă de motor: 5). Android: generate nativ pe fluxul de alarmă,
 * cu volumul alarmei la maxim cât țin (se aud și cu media pe zero), muzica e coborâtă.
 * iOS / modul nativ vechi: fișierul assets/alarm.wav (aceleași 5 tonuri) la volum maxim.
 * O secvență nouă o înlocuiește pe cea în curs.
 */
export function beepSequence(n = 5) {
  if (playNativeAlarm(n, ALARM_TONE_MS, ALARM_GAP_MS, true)) return
  void (async () => {
    try {
      if (!alarmPlayer) {
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true, interruptionMode: 'mixWithOthers' })
        alarmPlayer = createAudioPlayer(require('../../assets/alarm.wav'))
      }
      alarmPlayer.volume = 1
      await alarmPlayer.seekTo(0)
      alarmPlayer.play()
    } catch (e) {
      console.warn('Alarmă', e)
    }
  })()
}
