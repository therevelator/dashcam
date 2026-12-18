import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { useFrameOutput, VisionCamera, type CameraOutput, type Frame } from 'react-native-vision-camera'
import { scheduleOnRN } from 'react-native-worklets'
import { N_ } from '../i18n'

/**
 * Detecția din modul parcare.
 * - iOS: detecție reală de persoană (corp uman) din AVFoundation, prin output-ul de obiecte al camerei.
 * - Android: CameraX nu are detecție de persoană; analizăm cadrele (luminanța pe o grilă 32×24) și
 *   căutăm mișcare locală. Schimbările de lumină pe tot cadrul (faruri, nori) se scad din calcul.
 * Două feluri de prezență:
 * - „la distanță”: orice detecție aproape continuă (goluri sub 1,5 s) FAR_SEC secunde -> pornește
 *   înregistrarea locală, fără alertă (trecătorii de pe trotuar, mașinile de pe stradă);
 * - „aproape”: ceva MARE în cadru (o persoană lângă mașină: pată de mișcare care acoperă ≥ 40% din
 *   înălțimea sau lățimea cadrului) timp de `presenceSec` secunde -> alertă.
 */
export const DETECTION_KIND = Platform.OS === 'ios' ? N_('persoană') : N_('mișcare')

/** motivul unui eveniment de parcare („Parcare: …”, tradus „Parking: …”) */
export const isParkingReason = (reason: string) => /^(Parcare|Parking)/.test(reason)

const GRID_W = 32
const GRID_H = 24
/** prag de diferență pe celulă și fracția minimă de celule schimbate, pe sensibilitate 1..3 */
const CELL_THRESHOLDS = [0, 30, 22, 15]
const AREA_THRESHOLDS = [0, 0.06, 0.03, 0.015]
const GAP_MS = 1500
/** „aproape” pâlpâie mai mult (omul stă pe loc, mișcarea scade): toleranță mai mare */
const NEAR_GAP_MS = 2500
/** mișcare la distanță: atât până pornește înregistrarea locală */
const FAR_SEC = 3
/** cea mai mare pată de mișcare (fracție din cadru) și întinderea ei, ca să fie „aproape” */
const NEAR_BLOB = [0, 0.1, 0.07, 0.05]
const NEAR_EXTENT = 0.4
/** iOS: cutia persoanei (0..1) pe latura cea mai mare */
const NEAR_BOX = 0.4

interface Options {
  enabled: boolean
  sensitivity: 1 | 2 | 3
  /** cât stă cineva APROAPE de mașină până la alertă */
  presenceSec: number
  /** prezență confirmată (o dată pe prezență, separat pentru „far” și „near”) */
  onPresence: (kind: 'far' | 'near', sec: number) => void
  /** detecție continuă (pentru a prelungi înregistrarea cât timp e cineva acolo) */
  onActivity?: () => void
}

export function useParkingDetector(opts: Options) {
  const optsRef = useRef(opts)
  optsRef.current = opts
  const firstSeen = useRef(0)
  const lastSeen = useRef(0)
  const fired = useRef(false)
  const nearFirst = useRef(0)
  const nearLast = useRef(0)
  const nearFired = useRef(false)
  const [presentFor, setPresentFor] = useState(0)

  /** o detecție (persoană / mișcare) chiar acum; `near` = mare în cadru, lângă mașină */
  const hit = useCallback((near: boolean) => {
    const o = optsRef.current
    if (!o.enabled) return
    const now = Date.now()
    if (now - lastSeen.current > GAP_MS) {
      firstSeen.current = now
      fired.current = false
    }
    lastSeen.current = now
    o.onActivity?.()
    if (!fired.current && now - firstSeen.current >= FAR_SEC * 1000) {
      fired.current = true
      o.onPresence('far', FAR_SEC)
    }
    if (!near) return
    if (now - nearLast.current > NEAR_GAP_MS) {
      nearFirst.current = now
      nearFired.current = false
    }
    nearLast.current = now
    if (!nearFired.current && now - nearFirst.current >= o.presenceSec * 1000) {
      nearFired.current = true
      o.onPresence('near', Math.round((now - nearFirst.current) / 1000))
    }
  }, [])

  // afișaj: de câte secunde e cineva în cadru
  useEffect(() => {
    if (!opts.enabled) {
      setPresentFor(0)
      return
    }
    const t = setInterval(() => {
      const now = Date.now()
      setPresentFor(now - lastSeen.current < GAP_MS ? Math.floor((now - firstSeen.current) / 1000) : 0)
    }, 500)
    return () => clearInterval(t)
  }, [opts.enabled])

  // ---- Android: mișcare din cadre ----
  const sensitivity = opts.sensitivity
  const onMotion = useCallback(
    (area: number, blob: number, extent: number) => {
      const min = AREA_THRESHOLDS[sensitivity] ?? 0.03
      // peste 70% din cadru = lumină / cameră mișcată, nu cineva
      if (area < min || area >= 0.7) return
      hit(blob >= Math.max(NEAR_BLOB[sensitivity] ?? 0.07, min * 2) && extent >= NEAR_EXTENT)
    },
    [hit, sensitivity],
  )
  const cellThreshold = CELL_THRESHOLDS[sensitivity] ?? 22
  const frameOutput = useFrameOutput({
    targetResolution: { width: 640, height: 480 },
    pixelFormat: 'yuv',
    dropFramesWhileBusy: true,
    onFrame(frame: Frame) {
      'worklet'
      const g = globalThis as unknown as { __dcLast?: number; __dcPrev?: number[] }
      const t = Date.now()
      if (t - (g.__dcLast ?? 0) < 400) {
        frame.dispose()
        return
      }
      g.__dcLast = t
      try {
        let buf: Uint8Array
        let width: number
        let height: number
        let stride: number
        if (frame.isPlanar) {
          const y = frame.getPlanes()[0]
          buf = new Uint8Array(y.getPixelBuffer())
          width = y.width
          height = y.height
          stride = y.bytesPerRow
        } else {
          buf = new Uint8Array(frame.getPixelBuffer())
          width = frame.width
          height = frame.height
          stride = frame.bytesPerRow
        }
        const grid: number[] = new Array(GRID_W * GRID_H)
        for (let r = 0; r < GRID_H; r++) {
          const y0 = Math.floor(((r + 0.3) * height) / GRID_H)
          const y1 = Math.floor(((r + 0.7) * height) / GRID_H)
          for (let c = 0; c < GRID_W; c++) {
            const x0 = Math.floor(((c + 0.3) * width) / GRID_W)
            const x1 = Math.floor(((c + 0.7) * width) / GRID_W)
            grid[r * GRID_W + c] =
              (buf[y0 * stride + x0] + buf[y0 * stride + x1] + buf[y1 * stride + x0] + buf[y1 * stride + x1]) / 4
          }
        }
        const prev = g.__dcPrev
        g.__dcPrev = grid
        if (prev && prev.length === grid.length) {
          let mean = 0
          for (let k = 0; k < grid.length; k++) mean += grid[k] - prev[k]
          mean /= grid.length
          const n = grid.length
          const mask = new Uint8Array(n)
          let changed = 0
          for (let k = 0; k < n; k++) {
            if (Math.abs(grid[k] - prev[k] - mean) > cellThreshold) {
              mask[k] = 1
              changed++
            }
          }
          // cea mai mare pată de celule schimbate, legate între ele (vecini sus/jos/stânga/dreapta):
          // un om aproape = o pată mare și înaltă; frunzele, ploaia, zgomotul = celule răzlețe
          let best = 0
          let bestExt = 0
          if (changed > 0) {
            const stack = new Int16Array(n)
            for (let k0 = 0; k0 < n; k0++) {
              if (mask[k0] !== 1) continue
              let sp = 0
              stack[sp++] = k0
              mask[k0] = 2
              let size = 0
              let r0 = GRID_H
              let r1 = 0
              let c0 = GRID_W
              let c1 = 0
              while (sp > 0) {
                const k = stack[--sp]
                size++
                const r = (k / GRID_W) | 0
                const c = k - r * GRID_W
                if (r < r0) r0 = r
                if (r > r1) r1 = r
                if (c < c0) c0 = c
                if (c > c1) c1 = c
                if (c > 0 && mask[k - 1] === 1) {
                  mask[k - 1] = 2
                  stack[sp++] = k - 1
                }
                if (c < GRID_W - 1 && mask[k + 1] === 1) {
                  mask[k + 1] = 2
                  stack[sp++] = k + 1
                }
                if (r > 0 && mask[k - GRID_W] === 1) {
                  mask[k - GRID_W] = 2
                  stack[sp++] = k - GRID_W
                }
                if (r < GRID_H - 1 && mask[k + GRID_W] === 1) {
                  mask[k + GRID_W] = 2
                  stack[sp++] = k + GRID_W
                }
              }
              if (size > best) {
                best = size
                bestExt = Math.max((r1 - r0 + 1) / GRID_H, (c1 - c0 + 1) / GRID_W)
              }
            }
          }
          scheduleOnRN(onMotion, changed / n, best / n, bestExt)
        }
      } catch {
        // cadru invalid: îl sărim
      } finally {
        frame.dispose()
      }
    },
  })

  // ---- iOS: persoană (corp uman) ----
  const objectOutput = useMemo(
    () =>
      Platform.OS === 'ios'
        ? VisionCamera.createObjectOutput({ enabledObjectTypes: ['human-body', 'human-full-body'] })
        : null,
    [],
  )
  useEffect(() => {
    if (!objectOutput) return
    objectOutput.setOnObjectsScannedCallback((objects) => {
      const people = objects.filter((o) => o.type === 'human-body' || o.type === 'human-full-body')
      if (!people.length) return
      hit(people.some((o) => Math.max(o.boundingBox.width, o.boundingBox.height) >= NEAR_BOX))
    })
    return () => objectOutput.setOnObjectsScannedCallback(undefined)
  }, [objectOutput, hit])

  const output: CameraOutput = objectOutput ?? frameOutput
  return { output, presentFor }
}
