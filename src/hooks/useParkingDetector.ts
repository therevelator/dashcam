import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { useFrameOutput, VisionCamera, type CameraOutput, type Frame } from 'react-native-vision-camera'
import { scheduleOnRN } from 'react-native-worklets'

/**
 * Detecția din modul parcare.
 * - iOS: detecție reală de persoană (corp uman) din AVFoundation, prin output-ul de obiecte al camerei.
 * - Android: CameraX nu are detecție de persoană; analizăm cadrele (luminanța pe o grilă 32×24) și
 *   căutăm mișcare locală. Schimbările de lumină pe tot cadrul (faruri, nori) se scad din calcul.
 * „Prezență” = detecție aproape continuă (goluri sub 1,5 s) timp de cel puțin `presenceSec` secunde.
 */
export const DETECTION_KIND = Platform.OS === 'ios' ? 'persoană' : 'mișcare'

const GRID_W = 32
const GRID_H = 24
/** prag de diferență pe celulă și fracția minimă de celule schimbate, pe sensibilitate 1..3 */
const CELL_THRESHOLDS = [0, 30, 22, 15]
const AREA_THRESHOLDS = [0, 0.06, 0.03, 0.015]
const GAP_MS = 1500

interface Options {
  enabled: boolean
  sensitivity: 1 | 2 | 3
  presenceSec: number
  /** cineva a stat în cadru cel puțin presenceSec secunde (se apelează o dată pe „prezență”) */
  onPresence: () => void
  /** detecție continuă (pentru a prelungi înregistrarea cât timp e cineva acolo) */
  onActivity?: () => void
}

export function useParkingDetector(opts: Options) {
  const optsRef = useRef(opts)
  optsRef.current = opts
  const firstSeen = useRef(0)
  const lastSeen = useRef(0)
  const fired = useRef(false)
  const [presentFor, setPresentFor] = useState(0)

  /** o detecție (persoană / mișcare) chiar acum */
  const hit = useCallback(() => {
    const o = optsRef.current
    if (!o.enabled) return
    const now = Date.now()
    if (now - lastSeen.current > GAP_MS) {
      firstSeen.current = now
      fired.current = false
    }
    lastSeen.current = now
    o.onActivity?.()
    if (!fired.current && now - firstSeen.current >= o.presenceSec * 1000) {
      fired.current = true
      o.onPresence()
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
    (area: number) => {
      if (area >= AREA_THRESHOLDS[sensitivity] && area < 0.7) hit()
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
          let changed = 0
          for (let k = 0; k < grid.length; k++) {
            if (Math.abs(grid[k] - prev[k] - mean) > cellThreshold) changed++
          }
          scheduleOnRN(onMotion, changed / grid.length)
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
      if (objects.some((o) => o.type === 'human-body' || o.type === 'human-full-body')) hit()
    })
    return () => objectOutput.setOnObjectsScannedCallback(undefined)
  }, [objectOutput, hit])

  const output: CameraOutput = objectOutput ?? frameOutput
  return { output, presentFor }
}
