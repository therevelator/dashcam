import { Accelerometer, Gyroscope } from 'expo-sensors'
import { Platform } from 'react-native'
import { AttitudeFilter, type Tilt, tilt } from './attitudeCore'

/**
 * Tangajul și ruliul telefonului: o singură sursă pentru ecran, nivelă, pagina Live și istoricul
 * călătoriei. Senzorii merg doar cât are cineva nevoie de ei.
 */
const filter = new AttitudeFilter()
let users = 0
let stop: (() => void) | null = null
let base: number | undefined
let lastAt = 0

function start() {
  // iOS raportează accelerația cu semn opus față de Android; giroscopul are același semn
  const sign = Platform.OS === 'ios' ? -1 : 1
  Accelerometer.setUpdateInterval(50)
  Gyroscope.setUpdateInterval(50)
  const subs = [
    Accelerometer.addListener(({ x, y, z, timestamp }) => {
      lastAt = Date.now()
      const now = lastAt / 1000
      filter.accel([x * sign, y * sign, z * sign], timestamp || now, now)
    }),
  ]
  let live = true
  Gyroscope.isAvailableAsync()
    .then((ok) => {
      if (!ok || !live) return
      subs.push(
        Gyroscope.addListener(({ x, y, z, timestamp }) => {
          const now = Date.now() / 1000
          filter.gyro([x, y, z], timestamp || now, now)
        }),
      )
    })
    .catch(() => {})
  return () => {
    live = false
    subs.forEach((s) => s.remove())
  }
}

/** Pornește senzorii (dacă nu merg deja); funcția întoarsă îi eliberează. */
export function watchAttitude(): () => void {
  if (!users++) stop = start()
  let done = false
  return () => {
    if (done) return
    done = true
    if (!--users) {
      stop?.()
      stop = null
    }
  }
}

/** Verticala în coordonatele telefonului, sau null dacă nu vin date proaspete. */
export const attitudeUp = () => (stop && Date.now() - lastAt < 2000 ? filter.up : null)

/** Tangajul și ruliul de acum, sau null dacă nu vin date de la senzori. */
export function currentTilt(): Tilt | null {
  const up = attitudeUp()
  if (!up) return null
  const t = tilt(up, base)
  base = t.base
  return t
}

export const attitudeGps = (speed: number | null) => filter.gps(speed, Date.now() / 1000)
