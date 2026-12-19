import { Accelerometer } from 'expo-sensors'
import { sensorHub } from './sensorHub'

/**
 * Vibrațiile motorului, din accelerometru: cu motorul pornit (chiar la ralanti, pe loc) telefonul
 * din suport tremură puțin, cu motorul oprit stă practic nemișcat. Măsurăm abaterea standard a
 * modulului accelerației pe ferestre de 2 s și păstrăm mediana ultimelor 5 (10 s), ca o ușă
 * trântită sau o atingere să nu conteze. Valoarea e în mili-g.
 *
 * Fiecare mașină / suport vibrează altfel, așa că pragul vine din calibrare (o măsurătoare cu
 * motorul pornit, una cu el oprit), nu dintr-un număr fix. Pe mașinile electrice nu există
 * vibrații de motor: acolo calibrarea arată valori apropiate și semnalul nu se folosește.
 */

const WINDOW = 40 // 2 s la 20 Hz
const KEEP = 5

let users = 0
let sub: { remove: () => void } | null = null
let buf: number[] = []
const stds: number[] = []
let level: number | null = null
const listeners = new Set<(v: number | null) => void>()

function onSample(x: number, y: number, z: number) {
  buf.push(Math.sqrt(x * x + y * y + z * z))
  if (buf.length < WINDOW) return
  const mean = buf.reduce((a, b) => a + b, 0) / buf.length
  const sd = Math.sqrt(buf.reduce((a, b) => a + (b - mean) ** 2, 0) / buf.length)
  buf = []
  stds.push(sd * 1000)
  if (stds.length > KEEP) stds.shift()
  const sorted = [...stds].sort((a, b) => a - b)
  level = sorted[Math.floor(sorted.length / 2)]
  listeners.forEach((l) => l(level))
}

/** Pornește măsurarea (numărăm utilizatorii: ecranul camerei + calibrarea din Setări). */
export function startVibe(): () => void {
  users++
  if (users === 1) {
    void Accelerometer.isAvailableAsync()
      .then((ok) => {
        if (!ok || sub || users === 0) return
        // aceeași rată ca restul aplicației (impact, g-uri): rata e comună pentru tot accelerometrul
        sub = sensorHub.accelerometer.addListener(50, ({ x, y, z }) => onSample(x, y, z))
      })
      .catch(() => {})
  }
  return () => {
    users = Math.max(0, users - 1)
    if (users === 0) {
      sub?.remove()
      sub = null
      buf = []
      stds.length = 0
      level = null
    }
  }
}

export const vibeLevel = () => level

export function onVibe(l: (v: number | null) => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Pragul dintre „oprit” și „pornit” din calibrare; null dacă nu e calibrat sau diferența e prea mică. */
export function vibeThreshold(on: number | null, off: number | null): number | null {
  if (on == null || off == null) return null
  if (on < off * 1.6 || on - off < 0.8) return null
  return Math.sqrt(on * off)
}

/** Măsoară `ms` milisecunde și întoarce mediana nivelului (pentru calibrare). */
export function measureVibe(ms = 15_000): Promise<number | null> {
  return new Promise((resolve) => {
    const vals: number[] = []
    const stop = startVibe()
    const off = onVibe((v) => {
      if (v != null) vals.push(v)
    })
    setTimeout(() => {
      off()
      stop()
      if (!vals.length) return resolve(null)
      vals.sort((a, b) => a - b)
      resolve(vals[Math.floor(vals.length / 2)])
    }, ms)
  })
}
