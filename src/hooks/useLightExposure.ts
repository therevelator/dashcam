import { LightSensor } from 'expo-sensors'
import { sensorHub } from '../lib/sensorHub'
import { useEffect, useState } from 'react'
import { Platform } from 'react-native'

/** soare direct pe parbriz: cerul și mașinile albe se ard ușor -> puțin mai întunecat */
const BRIGHT_LUX = 25_000
const BRIGHT_BACK_LUX = 12_000
/** amurg / înnorat greu, încă pe modul Zi: puțin mai luminos */
const DUSK_LUX = 60
const DUSK_BACK_LUX = 150
const HOLD_MS = 20_000
export const LIGHT_EV = 0.3

/**
 * Corecție mică de expunere după senzorul de lumină (Android): −0,3 EV în soare puternic,
 * +0,3 EV la amurg. Se adună la expunerea modului; schimbarea trebuie să țină 20 s (umbre,
 * poduri, tuneluri). Expunerea se schimbă fără să repornească sesiunea camerei.
 * Fără senzor (iOS, unele Android-uri) întoarce mereu 0.
 */
export function useLightExposure(enabled: boolean): number {
  const [ev, setEv] = useState(0)

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') {
      setEv(0)
      return
    }
    let sub: { remove: () => void } | null = null
    let cancelled = false
    ;(async () => {
      if (!(await LightSensor.isAvailableAsync().catch(() => false)) || cancelled) return
      let cur = 0
      let want = 0
      let since = 0
      sub = sensorHub.light.addListener(1000, ({ illuminance: lux }) => {
        const now = Date.now()
        // histerezis: ieșim dintr-o treaptă doar după ce trecem clar de pragul de revenire
        let w = cur
        if (cur === 0) w = lux >= BRIGHT_LUX ? -LIGHT_EV : lux <= DUSK_LUX ? LIGHT_EV : 0
        else if (cur < 0 && lux < BRIGHT_BACK_LUX) w = lux <= DUSK_LUX ? LIGHT_EV : 0
        else if (cur > 0 && lux > DUSK_BACK_LUX) w = lux >= BRIGHT_LUX ? -LIGHT_EV : 0
        if (w !== want) {
          want = w
          since = now
        }
        if (want !== cur && now - since >= HOLD_MS) {
          cur = want
          setEv(cur)
        }
      })
    })()
    return () => {
      cancelled = true
      sub?.remove()
    }
  }, [enabled])

  return ev
}
