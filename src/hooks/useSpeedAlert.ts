import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { useEffect, useRef } from 'react'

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
/** Histerezis: după un bip, viteza trebuie să scadă cu 3 km/h sub limită ca alerta să se rearmeze. */
const HYSTERESIS_KMH = 3

/**
 * Bip (nu voce) când viteza trece de `limitKmh`. Se repetă la 8 s cât timp rămâi peste limită.
 * Întoarce true cât timp ești peste limită (pentru afișaj).
 */
export function useSpeedAlert(speedMps: number | null, limitKmh: number): boolean {
  const over = useRef(false)
  const lastBeep = useRef(0)
  const kmh = speedMps != null ? speedMps * 3.6 : null
  const isOver = limitKmh > 0 && kmh != null && kmh > limitKmh

  useEffect(() => {
    if (limitKmh <= 0 || kmh == null) {
      over.current = false
      return
    }
    if (kmh > limitKmh) {
      const now = Date.now()
      if (!over.current || now - lastBeep.current > REPEAT_MS) {
        over.current = true
        lastBeep.current = now
        void beep()
      }
    } else if (kmh < limitKmh - HYSTERESIS_KMH) {
      over.current = false
    }
  }, [kmh, limitKmh])

  return isOver
}

export const testBeep = () => void beep()
