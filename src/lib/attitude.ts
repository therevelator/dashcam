import { Accelerometer, Gyroscope } from 'expo-sensors'
import { Platform } from 'react-native'
import { AttitudeFilter, type Tilt, tilt } from './attitudeCore'
import { horizontal, type Vec } from './vehicleFrame'

/**
 * Tangajul și ruliul telefonului: o singură sursă pentru ecran, nivelă, pagina Live și istoricul
 * călătoriei. Senzorii merg doar cât are cineva nevoie de ei.
 */
const filter = new AttitudeFilter()
let users = 0
let stop: (() => void) | null = null
let base: number | undefined
let lastAt = 0
/**
 * Android: nativul (patches/expo-sensors) dă media a 100 de probe pe secundă, deci ajung 20 de evenimente.
 * iOS dă proba din clipa aceea: cerem 100 pe secundă, altfel vibrația suportului se adună ca înclinare.
 * Intervalul e global în expo-sensors: oricine ascultă giroscopul îl cere pe ăsta.
 */
export const GYRO_MS = Platform.OS === 'ios' ? 10 : 50

function start() {
  // iOS raportează accelerația cu semn opus față de Android; giroscopul are același semn
  const sign = Platform.OS === 'ios' ? -1 : 1
  Accelerometer.setUpdateInterval(50)
  Gyroscope.setUpdateInterval(GYRO_MS)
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

/** Forța g orizontală dintr-o probă a accelerometrului (în g, așa cum vine din expo-sensors), sau null fără verticală. */
export function horizontalG(m: { x: number; y: number; z: number }): Vec | null {
  const up = attitudeUp()
  const sign = Platform.OS === 'ios' ? -1 : 1
  return up && horizontal([m.x * sign, m.y * sign, m.z * sign], up)
}

/** Tangajul și ruliul de acum, sau null dacă nu vin date de la senzori. */
export function currentTilt(): Tilt | null {
  const up = attitudeUp()
  if (!up) return null
  const t = tilt(up, base)
  base = t.base
  return t
}

export const attitudeGps = (speed: number | null) => filter.gps(speed, Date.now() / 1000)
