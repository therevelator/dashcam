import { Accelerometer, Barometer, Magnetometer } from 'expo-sensors'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { windName } from '../i18n'
import type { GpsFix } from './useLocation'

export interface OrientationState {
  /** direcția de mers, grade față de nord; null = nu știm */
  heading: number | null
  /** de unde vine direcția: GPS (în mers) sau magnetometru (pe loc / încet) */
  headingSrc: 'gps' | 'mag' | null
  /** altitudinea: barometru legat de GPS (sau doar GPS), m */
  altitude: number | null
  /** panta drumului pe ultimii ~80 m, % (urcare +) */
  grade: number | null
  /** telefonul are barometru / magnetometru (null = încă nu știm) */
  hasBaro: boolean | null
  hasMag: boolean | null
}

const UI_MS = 1000
/** busola mare din Offroad se rotește odată cu mașina */
const FAST_MS = 200
/** peste viteza asta direcția GPS e bună și calibrează busola */
const GPS_HEADING_SPEED = 4
const GRADE_DIST_M = 80
const GRADE_MIN_SPEED = 2.5

const altFromHpa = (p: number) => 44330 * (1 - Math.pow(p / 1013.25, 1 / 5.255))
const wrap = (d: number) => ((d % 360) + 360) % 360
/** diferența unghiulară b - a în (-180, 180] */
const angDiff = (a: number, b: number) => {
  const d = wrap(b - a)
  return d > 180 ? d - 360 : d
}

export const compassText = (deg: number) =>
  `${windName(deg)} ${Math.round(wrap(deg))}°`

/** altitudinea din barometru, nerotunjită și nelegată de GPS: bună doar pentru diferențe pe distanțe scurte */
let baro: { alt: number; at: number } | null = null
export const baroAltitude = (): number | null => (baro && Date.now() - baro.at < 3000 ? baro.alt : null)

/**
 * Busolă (magnetometru + gravitație) și altitudine / pantă (barometru), fiecare doar dacă
 * telefonul are senzorul.
 * - Direcția: axa camerei din spate proiectată pe orizontală, deci merge în portret și în
 *   landscape. În mers luăm direcția GPS (mai sigură lângă metalul mașinii) și din ea calculăm
 *   corecția busolei, ca la semafor să rămână corectă.
 * - Altitudinea: barometrul simte și 1 m, GPS-ul sare cu 5–10 m. Barometrul dă forma, GPS-ul
 *   nivelul (diferența lor, netezită lent). Panta = urcarea pe ultimii ~80 m parcurși.
 */
export function useOrientationSensors(
  o: { compass: boolean; barometer: boolean; fast?: boolean },
  gpsRef: { current: GpsFix | null },
): OrientationState {
  const [state, setState] = useState<OrientationState>({
    heading: null,
    headingSrc: null,
    altitude: null,
    grade: null,
    hasBaro: null,
    hasMag: null,
  })
  const [has, setHas] = useState<{ baro: boolean; mag: boolean; accel: boolean } | null>(null)
  // corecția busolei (declinație + suport + metalul mașinii), învățată din GPS
  const offset = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [baro, mag, accel] = await Promise.all([
        Barometer.isAvailableAsync().catch(() => false),
        Magnetometer.isAvailableAsync().catch(() => false),
        Accelerometer.isAvailableAsync().catch(() => false),
      ])
      if (!cancelled) setHas({ baro, mag, accel })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!has) return
    const useMag = o.compass && has.mag && has.accel
    const useBaro = o.barometer && has.baro
    const sign = Platform.OS === 'ios' ? -1 : 1
    const subs: { remove: () => void }[] = []
    let ax = 0
    let ay = 0
    let az = 0
    let aOk = false
    let magDeg: number | null = null
    let pressure: number | null = null
    let altOffset: number | null = null
    let dist = 0
    let lastTick = Date.now()
    const hist: { d: number; a: number }[] = []
    const uiMs = o.fast ? FAST_MS : UI_MS
    // aceleași filtre, oricât de des le chemăm
    const k = (perSec: number) => 1 - Math.pow(1 - perSec, uiMs / 1000)

    if (useMag) {
      Accelerometer.setUpdateInterval(50)
      subs.push(
        Accelerometer.addListener((m) => {
          const k = aOk ? 0.1 : 1
          ax += (m.x * sign - ax) * k
          ay += (m.y * sign - ay) * k
          az += (m.z * sign - az) * k
          aOk = true
        }),
      )
      Magnetometer.setUpdateInterval(o.fast ? 100 : 200)
      subs.push(
        Magnetometer.addListener(({ x: ex, y: ey, z: ez }) => {
          if (!aOk) return
          const al = Math.sqrt(ax * ax + ay * ay + az * az)
          if (al < 0.5) return
          // H = E × A (est), M = A × H (nord), ca în SensorManager.getRotationMatrix
          let hx = ey * az - ez * ay
          let hy = ez * ax - ex * az
          let hz = ex * ay - ey * ax
          const hl = Math.sqrt(hx * hx + hy * hy + hz * hz)
          if (hl < 0.1) return
          hx /= hl
          hy /= hl
          hz /= hl
          const gx = ax / al
          const gy = ay / al
          const gz = az / al
          const mx = gy * hz - gz * hy
          const my = gz * hx - gx * hz
          const mz = gx * hy - gy * hx
          // axa camerei din spate (-Z); cu telefonul culcat ne luăm după partea de sus (+Y)
          const deg =
            Math.abs(gz) < 0.8
              ? (Math.atan2(-hz, -mz) * 180) / Math.PI
              : (Math.atan2(hy, my) * 180) / Math.PI
          magDeg = magDeg == null ? wrap(deg) : wrap(magDeg + angDiff(magDeg, deg) * 0.3)
        }),
      )
    }
    if (useBaro) {
      Barometer.setUpdateInterval(200)
      subs.push(
        Barometer.addListener(({ pressure: p }) => {
          if (!(p > 300 && p < 1200)) return
          pressure = pressure == null ? p : pressure + (p - pressure) * 0.1
        }),
      )
    }

    const tick = setInterval(() => {
      const now = Date.now()
      const dt = Math.min(5, (now - lastTick) / 1000)
      lastTick = now
      const g = gpsRef.current
      const v = g?.speed ?? null
      // direcția
      let heading: number | null = null
      let src: OrientationState['headingSrc'] = null
      if (g?.heading != null && v != null && v >= GPS_HEADING_SPEED) {
        heading = g.heading
        src = 'gps'
        if (magDeg != null) {
          const want = angDiff(magDeg, g.heading)
          offset.current = offset.current == null ? want : offset.current + angDiff(offset.current, want) * k(0.05)
        }
      } else if (magDeg != null) {
        heading = wrap(magDeg + (offset.current ?? 0))
        src = 'mag'
      }
      // altitudinea și panta
      let altitude: number | null = g?.altitude ?? null
      let grade: number | null = null
      if (pressure != null) {
        const ba = altFromHpa(pressure)
        baro = { alt: ba, at: now }
        if (g?.altitude != null && (g.accuracy == null || g.accuracy < 25)) {
          const want = g.altitude - ba
          altOffset = altOffset == null ? want : altOffset + (want - altOffset) * k(0.02)
        }
        altitude = altOffset != null ? ba + altOffset : null
        if (v != null && v >= GRADE_MIN_SPEED) {
          dist += v * dt
          hist.push({ d: dist, a: ba })
          while (hist.length > 2 && hist[1].d <= dist - GRADE_DIST_M) hist.shift()
          const ref = hist[0]
          const run = dist - ref.d
          if (run >= GRADE_DIST_M * 0.6) grade = Math.max(-30, Math.min(30, ((ba - ref.a) / run) * 100))
        }
      }
      // doar când se schimbă ce se vede (grade întregi, metri, procente): altfel ecranul camerei se re-randează degeaba
      const r = (v: number | null) => (v == null ? null : Math.round(v))
      setState((p) =>
        r(p.heading) === r(heading) &&
        p.headingSrc === src &&
        r(p.altitude) === r(altitude) &&
        r(p.grade) === r(grade) &&
        p.hasBaro === has.baro &&
        p.hasMag === has.mag
          ? p
          : { heading, headingSrc: src, altitude, grade, hasBaro: has.baro, hasMag: has.mag },
      )
    }, uiMs)
    return () => {
      clearInterval(tick)
      subs.forEach((s) => s.remove())
    }
  }, [has, o.compass, o.barometer, o.fast, gpsRef])

  return state
}
