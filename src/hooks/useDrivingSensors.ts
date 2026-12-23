import { Accelerometer, Gyroscope } from 'expo-sensors'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'

import { ImpactDetector } from '../lib/impactDetector'

/** accelerare bruscă: ~0,3 g pe orizontală, ținută, cu viteza GPS crescând */
const ACCEL_G = 0.3
const ACCEL_SUSTAIN_MS = 600
const ACCEL_CONFIRM_MS = 3000
const ACCEL_MIN_GAIN = 2.5 // m/s în fereastră (~9 km/h)
/** viraj strâns: accelerație laterală = viteza de rotire (giroscop, pe verticală) × viteză */
const TURN_MS2 = 4
const TURN_SUSTAIN_MS = 600
const TURN_MIN_SPEED = 5
const EVENT_COOLDOWN_MS = 5000
/** gropi: vârful vertical, peste viteza asta */
export const POTHOLE_THRESHOLDS = [0, 0.9, 0.6, 0.4]
const POTHOLE_MIN_SPEED = 15 / 3.6
const POTHOLE_WINDOW_MS = 250
const POTHOLE_COOLDOWN_MS = 1000
/** accident: șoc mare la viteză, apoi mașina stă */
const ACCIDENT_G = 2.5
const ACCIDENT_H = 2
const ACCIDENT_MIN_SPEED = 25 / 3.6
const ACCIDENT_STOP_SPEED = 5 / 3.6
const ACCIDENT_STOP_HOLD_MS = 10_000
const ACCIDENT_WINDOW_MS = 30_000
const WARMUP_MS = 5000

export interface DrivingSensorCallbacks {
  onAccel: (fromKmh: number, toKmh: number) => void
  onTurn: (lateralMs2: number, kmh: number) => void
  onPothole: (g: number, kmh: number) => void
  onAccident: (g: number, kmhBefore: number) => void
}

export interface DrivingSensorOptions {
  enabled: boolean
  motionEvents: boolean
  potholes: boolean
  potholeSensitivity: number
  accident: boolean
  /** viteza GPS, m/s; null = necunoscută */
  speedRef: { current: number | null }
}

/**
 * Accelerometru + giroscop la condus, într-un singur loc (20 Hz, aritmetică simplă, merge și pe
 * Android 7):
 * - gravitația din filtru trece-jos; ce rămâne e accelerația mașinii, despărțită în verticală
 *   (gropi) și orizontală (accelerări);
 * - giroscopul proiectat pe verticală = cât de repede se rotește mașina; × viteza = forța laterală
 *   (viraje), indiferent cum stă telefonul în suport;
 * - accident: lovitură din față, spate sau lateral (aceeași formă ca la impact), peste 2,5 g, la peste 25 km/h, apoi mașina oprită 10 s în următoarele 30 s.
 * Fără giroscop virajele rămân pe GPS (vezi trip.ts); fără accelerometru nu face nimic.
 * Întoarce ce senzori are telefonul (null = încă nu știm).
 */
export function useDrivingSensors(o: DrivingSensorOptions, cbs: DrivingSensorCallbacks) {
  const cb = useRef(cbs)
  cb.current = cbs
  const [has, setHas] = useState<{ accel: boolean; gyro: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [accel, gyro] = await Promise.all([
        Accelerometer.isAvailableAsync().catch(() => false),
        Gyroscope.isAvailableAsync().catch(() => false),
      ])
      if (!cancelled) setHas({ accel, gyro })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const { enabled, motionEvents, potholes, potholeSensitivity, accident, speedRef } = o
  useEffect(() => {
    if (!enabled || !has?.accel || (!motionEvents && !potholes && !accident)) return
    // iOS raportează accelerația cu semn opus față de Android (în repaus z = -1 cu ecranul în sus)
    const sign = Platform.OS === 'ios' ? -1 : 1
    const startedAt = Date.now()
    let gx = 0
    let gy = 0
    let gz = 0
    let primed = false
    let yaw = 0
    let gyroAt = 0
    // accelerare
    let accelSince = 0
    let accelPending: { at: number; v0: number } | null = null
    let lastAccel = 0
    // viraj
    let turnSince = 0
    let turnPeak = 0
    let lastTurn = 0
    // gropi
    let holeAt = 0
    let holePeak = 0
    let holeHoriz = 0
    let lastHole = 0
    // accident
    let crash: { at: number; g: number; v: number } | null = null
    let stillSince = 0
    // fără verificarea poziției: la un accident telefonul poate cădea din suport
    const crashShape = new ImpactDetector(ACCIDENT_H, false)
    // viteza din ultimele secunde (reper pentru accelerare / accident)
    const speeds: { t: number; v: number }[] = []
    const potholeThr = POTHOLE_THRESHOLDS[potholeSensitivity] ?? 0.6

    const subs: { remove: () => void }[] = []
    if (has.gyro && motionEvents) {
      Gyroscope.setUpdateInterval(50)
      subs.push(
        Gyroscope.addListener(({ x, y, z }) => {
          if (!primed) return
          const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1
          // rotirea în jurul verticalei (semnul nu contează, ne trebuie doar mărimea)
          const w = (x * gx + y * gy + z * gz) / gl
          yaw = yaw * 0.6 + w * 0.4
          gyroAt = Date.now()
        }),
      )
    }

    Accelerometer.setUpdateInterval(50)
    subs.push(
      Accelerometer.addListener((m) => {
        const x = m.x * sign
        const y = m.y * sign
        const z = m.z * sign
        const now = Date.now()
        if (!primed) {
          gx = x
          gy = y
          gz = z
          primed = true
          return
        }
        gx += (x - gx) * 0.025
        gy += (y - gy) * 0.025
        gz += (z - gz) * 0.025
        const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1
        const dx = x - gx
        const dy = y - gy
        const dz = z - gz
        const vert = (dx * gx + dy * gy + dz * gz) / gl
        const hx = dx - (vert * gx) / gl
        const hy = dy - (vert * gy) / gl
        const hz = dz - (vert * gz) / gl
        const h = Math.sqrt(hx * hx + hy * hy + hz * hz)
        const total = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1)

        const v = speedRef.current
        if (v != null && v >= 0) {
          if (!speeds.length || now - speeds[speeds.length - 1].t > 500) speeds.push({ t: now, v })
          while (speeds.length && now - speeds[0].t > 8000) speeds.shift()
        }
        const vMaxRecent = speeds.reduce((a, s) => Math.max(a, s.v), v ?? 0)
        if (now - startedAt < WARMUP_MS) return

        // ---- accident ----
        if (accident) {
          // doar lovituri orizontale: o groapă tare urmată de o oprire la semafor nu e accident
          const hit = crashShape.push(now, x, y, z)
          if (!crash && hit != null && hit >= ACCIDENT_G && vMaxRecent >= ACCIDENT_MIN_SPEED) {
            crash = { at: now, g: hit, v: vMaxRecent }
            stillSince = 0
          }
          if (crash) {
            crash.g = Math.max(crash.g, total)
            // „stă”: viteza GPS mică sau, fără GPS, telefonul liniștit
            const still = v != null ? v <= ACCIDENT_STOP_SPEED : h < 0.05 && Math.abs(vert) < 0.05
            if (now - crash.at > 1500 && still) {
              if (!stillSince) stillSince = now
              if (now - stillSince >= ACCIDENT_STOP_HOLD_MS) {
                const c = crash
                crash = null
                cb.current.onAccident(c.g, c.v * 3.6)
              }
            } else if (!still) stillSince = 0
            if (crash && now - crash.at > ACCIDENT_WINDOW_MS) crash = null
          }
        }

        // ---- gropi: vârf vertical scurt la mers ----
        if (potholes && v != null && v >= POTHOLE_MIN_SPEED) {
          const av = Math.abs(vert)
          if (holeAt) {
            holePeak = Math.max(holePeak, av)
            holeHoriz = Math.max(holeHoriz, h)
            if (now - holeAt >= POTHOLE_WINDOW_MS) {
              const g = holePeak
              holeAt = 0
              holePeak = 0
              // un șoc mare e groapă doar dacă e mai mult vertical; altfel e impact
              if (g < ACCIDENT_G || g > holeHoriz) {
                lastHole = now
                cb.current.onPothole(g, v * 3.6)
              }
            }
          } else if (av >= potholeThr && now - lastHole > POTHOLE_COOLDOWN_MS) {
            holeAt = now
            holePeak = av
            holeHoriz = h
          }
        }

        if (!motionEvents || v == null) return
        const turning = has.gyro && now - gyroAt < 500 ? Math.abs(yaw) * v : 0

        // ---- viraj strâns ----
        if (has.gyro && v >= TURN_MIN_SPEED && turning >= TURN_MS2) {
          if (!turnSince) turnSince = now
          turnPeak = Math.max(turnPeak, turning)
          if (now - turnSince >= TURN_SUSTAIN_MS && now - lastTurn > EVENT_COOLDOWN_MS) {
            lastTurn = now
            cb.current.onTurn(turnPeak, v * 3.6)
          }
        } else {
          turnSince = 0
          turnPeak = 0
        }

        // ---- accelerare bruscă: forță orizontală ținută, nu în viraj, confirmată de GPS ----
        if (accelPending) {
          if (v - accelPending.v0 >= ACCEL_MIN_GAIN) {
            const p = accelPending
            accelPending = null
            lastAccel = now
            cb.current.onAccel(p.v0 * 3.6, v * 3.6)
          } else if (now - accelPending.at > ACCEL_CONFIRM_MS || v < accelPending.v0 - 1) accelPending = null
          return
        }
        if (h >= ACCEL_G && turning < 2 && now - lastAccel > EVENT_COOLDOWN_MS) {
          if (!accelSince) accelSince = now
          if (now - accelSince >= ACCEL_SUSTAIN_MS) {
            accelSince = 0
            const before = speeds.find((s) => now - s.t < 2500)?.v ?? v
            accelPending = { at: now, v0: Math.min(before, v) }
          }
        } else accelSince = 0
      }),
    )
    return () => subs.forEach((s) => s.remove())
  }, [enabled, has, motionEvents, potholes, potholeSensitivity, accident, speedRef])

  return has
}
