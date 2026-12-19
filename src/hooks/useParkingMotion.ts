import { Accelerometer } from 'expo-sensors'
import { sensorHub } from '../lib/sensorHub'
import { useEffect, useRef } from 'react'
import { t } from '../i18n'

/** sensibilitate mică / medie / mare: cât se înclină telefonul (grade) sau cât de tare se zgâlțâie (g) */
const TILT_DEG = [0, 3, 2, 1.2]
const SHAKE_G = [0, 0.12, 0.08, 0.05]
/** șoc = un singur vârf mare (cineva lovește mașina, o ușă trântită în ea); vântul nu ajunge aici */
const SHOCK_G = [0, 0.6, 0.4, 0.25]
/** zgâlțâială = atâtea citiri peste prag în ultimele 2 s (~0,3 s în total), nu un singur vârf */
const SHAKE_COUNT = 6
const SHAKE_WINDOW_MS = 2000
const WARMUP_MS = 10_000
const COOLDOWN_MS = 5000

/**
 * Parcare: mașina mișcată (cineva se sprijină de ea, deschide o ușă, o tractează, o lovește ușor)
 * se simte în telefon ca o înclinare față de poziția de repaus sau ca o zgâlțâială scurtă.
 * Poziția de repaus se reînvață încet doar când e liniște (vânt, temperatură), iar după o
 * detecție o luăm de la capăt, ca să nu pornim din nou la aceeași înclinare.
 * Doar accelerometrul, ~20 de citiri pe secundă: merge cu camera la pândă și pe Android 7.
 */
export type ParkMotionKind = 'tilt' | 'shake' | 'shock'

export function useParkingMotion(
  enabled: boolean,
  sensitivity: number,
  onMotion: (kind: ParkMotionKind, what: string) => void,
) {
  const cb = useRef(onMotion)
  cb.current = onMotion

  useEffect(() => {
    if (!enabled) return
    let sub: { remove: () => void } | null = null
    let cancelled = false
    ;(async () => {
      if (!(await Accelerometer.isAvailableAsync().catch(() => false)) || cancelled) return
      const tiltCos = Math.cos(((TILT_DEG[sensitivity] ?? 2) * Math.PI) / 180)
      const shakeG = SHAKE_G[sensitivity] ?? 0.08
      const shockG = SHOCK_G[sensitivity] ?? 0.4
      const startedAt = Date.now()
      // gravitația rapidă (netezită ~0,5 s) și cea de repaus (~2 min)
      let fx = 0
      let fy = 0
      let fz = 0
      let bx = 0
      let by = 0
      let bz = 0
      let primed = false
      let last = 0
      const hits: number[] = []
      sub = sensorHub.accelerometer.addListener(50, ({ x, y, z }) => {
        const now = Date.now()
        if (!primed) {
          fx = bx = x
          fy = by = y
          fz = bz = z
          primed = true
          return
        }
        fx += (x - fx) * 0.1
        fy += (y - fy) * 0.1
        fz += (z - fz) * 0.1
        const dyn = Math.sqrt((x - fx) ** 2 + (y - fy) ** 2 + (z - fz) ** 2)
        if (dyn >= shakeG) hits.push(now)
        while (hits.length && now - hits[0] > SHAKE_WINDOW_MS) hits.shift()
        const fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1
        const bl = Math.sqrt(bx * bx + by * by + bz * bz) || 1
        const cos = (fx * bx + fy * by + fz * bz) / (fl * bl)
        const quiet = hits.length === 0
        if (now - startedAt < WARMUP_MS) {
          // în primele secunde telefonul se așază: repausul urmărește repede
          bx = fx
          by = fy
          bz = fz
          return
        }
        if (now - last > COOLDOWN_MS) {
          let what: string | null = null
          let kind: ParkMotionKind = 'shake'
          if (dyn >= shockG) {
            kind = 'shock'
            what = t('șoc {0}g', { 0: dyn.toFixed(2) })
          } else if (cos < tiltCos) {
            kind = 'tilt'
            what = t('mașina s-a înclinat {0}°', { 0: ((Math.acos(Math.min(1, cos)) * 180) / Math.PI).toFixed(1) })
          } else if (hits.length >= SHAKE_COUNT) what = t('mașina a fost zdruncinată')
          if (what) {
            last = now
            hits.length = 0
            bx = fx
            by = fy
            bz = fz
            cb.current(kind, what)
            return
          }
        }
        if (quiet) {
          bx += (fx - bx) * 0.0004
          by += (fy - by) * 0.0004
          bz += (fz - bz) * 0.0004
        }
      })
    })()
    return () => {
      cancelled = true
      sub?.remove()
    }
  }, [enabled, sensitivity])
}
