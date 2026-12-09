import { Accelerometer } from 'expo-sensors'
import { useEffect, useRef } from 'react'

/** Praguri de decelerare orizontală, în g, pentru sensibilitate mică / medie / mare (0 = oprit). */
export const BRAKE_THRESHOLDS = [0, 0.75, 0.6, 0.45]
/** cât trebuie să țină decelerarea ca să nu fie o groapă / o lovitură scurtă */
const SUSTAIN_MS = 400
const COOLDOWN_MS = 15_000
const WARMUP_MS = 5_000
/** sub viteza asta (din GPS) nu are sens o frânare bruscă: suntem pe loc / în parcare */
const MIN_SPEED_MS = 20 / 3.6
/** cât de mult trebuie să scadă viteza GPS în fereastra frânării ca să confirmăm (km/h) */
const MIN_DROP_MS = 8 / 3.6
const CONFIRM_WINDOW_MS = 3_500

/**
 * Frânare bruscă din accelerometru. Telefonul poate sta oricum în suport, așa că:
 * - gravitația o estimăm cu un filtru trece-jos (se mișcă greu, ~2 s);
 * - din restul păstrăm doar partea orizontală (scoatem componenta pe direcția gravitației),
 *   deci gropile și denivelările (verticale) nu contează;
 * - decelerarea trebuie să țină SUSTAIN_MS, nu un vârf ca la impact.
 * Ca să nu confundăm cu un viraj strâns, când avem GPS cerem ca viteza să fi scăzut
 * cu cel puțin 8 km/h în fereastra frânării. Fără GPS ne bazăm doar pe accelerometru.
 * Totul e aritmetică simplă la 20 Hz, merge și pe telefoane vechi.
 */
export function useHardBrake(
  sensitivity: number,
  enabled: boolean,
  /** viteza curentă din GPS, m/s; null = necunoscută */
  speedRef: { current: number | null },
  onBrake: (g: number) => void,
) {
  const cb = useRef(onBrake)
  cb.current = onBrake

  useEffect(() => {
    const threshold = BRAKE_THRESHOLDS[sensitivity] ?? 0
    if (!enabled || threshold <= 0) return
    const startedAt = Date.now()
    let gx = 0
    let gy = 0
    let gz = 0
    let primed = false
    let aboveSince = 0
    let peak = 0
    let last = 0
    /** candidat așteptând confirmarea din GPS */
    let pending: { at: number; g: number; speedBefore: number } | null = null
    /** viteza de acum ~2 s, ca reper pentru scădere */
    const speeds: { t: number; v: number }[] = []

    Accelerometer.setUpdateInterval(50)
    const sub = Accelerometer.addListener(({ x, y, z }) => {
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
      // accelerația dinamică, fără componenta pe verticală
      const dx = x - gx
      const dy = y - gy
      const dz = z - gz
      const vert = (dx * gx + dy * gy + dz * gz) / gl
      const hx = dx - (vert * gx) / gl
      const hy = dy - (vert * gy) / gl
      const hz = dz - (vert * gz) / gl
      const h = Math.sqrt(hx * hx + hy * hy + hz * hz)

      const v = speedRef.current
      if (v != null && v >= 0) {
        if (!speeds.length || now - speeds[speeds.length - 1].t > 500) speeds.push({ t: now, v })
        while (speeds.length && now - speeds[0].t > 6000) speeds.shift()
      }

      if (pending) {
        if (v != null && pending.speedBefore - v >= MIN_DROP_MS) {
          last = now
          const g = pending.g
          pending = null
          cb.current(g)
        } else if (now - pending.at > CONFIRM_WINDOW_MS) pending = null
        return
      }

      if (now - startedAt < WARMUP_MS || now - last < COOLDOWN_MS) return
      if (h < threshold) {
        aboveSince = 0
        peak = 0
        return
      }
      if (!aboveSince) aboveSince = now
      peak = Math.max(peak, h)
      if (now - aboveSince < SUSTAIN_MS) return
      aboveSince = 0
      const g = peak
      peak = 0
      if (v == null) {
        // fără GPS: doar accelerometrul
        last = now
        cb.current(g)
        return
      }
      const before = speeds.find((s) => now - s.t < 3000)?.v ?? v
      if (Math.max(before, v) < MIN_SPEED_MS) return
      pending = { at: now, g, speedBefore: Math.max(before, v) }
    })
    return () => sub.remove()
  }, [sensitivity, enabled, speedRef])
}
