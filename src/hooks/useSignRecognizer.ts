import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadTensorflowModel, type TfliteModel } from 'react-native-fast-tflite'
import { NitroModules } from 'react-native-nitro-modules'
import { useFrameOutput, type CameraOutput, type Frame } from 'react-native-vision-camera'
import { scheduleOnRN } from 'react-native-worklets'
import { notify } from '../lib/events'
import { BACKGROUND_CLASS, classifierFile, detectorFile, SIGNS, type SignInfo, useSignsModelStatus } from '../lib/signs'
import { pushSign } from '../lib/track'

/**
 * Recunoașterea semnelor de circulație din cadrele camerei din spate.
 *
 * La fiecare ~0,5 s: cadrul RGB (1280×720) se micșorează în pătratul detectorului (letterbox,
 * ca la antrenare), detectorul dă cutiile semnelor, iar fiecare cutie (cel mult 3) se decupează
 * la 32×32 și trece prin clasificator. Un semn e „confirmat” când îl vedem de două ori la rând
 * în 1,5 s, ca să nu sară afișajul de la o detecție greșită.
 * Limita de viteză rămâne afișată până apare alta (sau un semn de sfârșit), iar celălalt semn
 * până apare alt semn (maxim 30 de minute, apoi presupunem că e alt drum).
 */

const INTERVAL_MS = 450
const DET_THRESHOLD = 0.35
const CLS_THRESHOLD = 0.6
const MAX_BOXES = 3
const CROP = 32
/** semnele rămân pe ecran până apare altul; după atât fără niciun semn nou presupunem alt drum */
const SHOW_MS = 30 * 60_000
const LIMIT_MS = 30 * 60_000
const CONFIRM_MS = 1_500

export interface RecognizedSign extends SignInfo {
  classId: number
  /** momentul ultimei confirmări, ms */
  at: number
}

interface Boxed<T> {
  unbox(): T
}

/**
 * Citește pixelul (x, y) din imaginea „dreaptă” (după orientarea cadrului) și întoarce
 * indicele lui în buffer-ul brut. `info` = [w, h, stride, bpp, orientare 0..3]
 */
function srcIndex(x: number, y: number, info: number[]): number {
  'worklet'
  const w = info[0]
  const h = info[1]
  let sx = x
  let sy = y
  const o = info[4]
  if (o === 1) {
    // datele sunt rotite +90° (în sensul acelor de ceas) față de imaginea dreaptă
    sx = w - 1 - y
    sy = x
  } else if (o === 2) {
    sx = w - 1 - x
    sy = h - 1 - y
  } else if (o === 3) {
    sx = y
    sy = h - 1 - x
  }
  if (sx < 0) sx = 0
  else if (sx >= w) sx = w - 1
  if (sy < 0) sy = 0
  else if (sy >= h) sy = h - 1
  return sy * info[2] + sx * info[3]
}

export function useSignRecognizer(enabled: boolean) {
  const modelStatus = useSignsModelStatus()
  const [models, setModels] = useState<{ det: TfliteModel; cls: TfliteModel } | null>(null)

  // ---- încărcarea modelului (doar când funcția e pornită și fișierele există) ----
  useEffect(() => {
    if (!enabled || modelStatus.state !== 'ready') {
      setModels(null)
      return
    }
    let cancelled = false
    Promise.all([
      loadTensorflowModel({ url: detectorFile().uri }, []),
      loadTensorflowModel({ url: classifierFile().uri }, []),
    ])
      .then(([det, cls]) => {
        if (!cancelled) setModels({ det, cls })
      })
      .catch((e) => {
        if (!cancelled) notify(`Modelul de semne nu s-a încărcat: ${(e as Error).message}`, 'error')
      })
    return () => {
      cancelled = true
    }
  }, [enabled, modelStatus.state])

  // forma tensorilor: [mărimea pătratului, NCHW?, ieșire canal-întâi?, nr. canale ieșire, nr. cutii]
  const layout = useMemo(() => {
    if (!models) return null
    const inShape = models.det.inputs[0]?.shape ?? []
    const outShape = models.det.outputs[0]?.shape ?? []
    const nchw = inShape[1] === 3
    const size = nchw ? inShape[2] : inShape[1]
    // ieșirea YOLOv8: [1, 4 + clase, N] (canal-întâi) sau [1, N, 4 + clase]
    const chFirst = outShape[1] < outShape[2]
    const ch = chFirst ? outShape[1] : outShape[2]
    const n = chFirst ? outShape[2] : outShape[1]
    return [size, nchw ? 1 : 0, chFirst ? 1 : 0, ch, n]
  }, [models])

  const boxed = useMemo(
    () => (models ? { det: NitroModules.box(models.det), cls: NitroModules.box(models.cls) } : null),
    [models],
  )
  const detBox = boxed?.det as Boxed<TfliteModel> | undefined
  const clsBox = boxed?.cls as Boxed<TfliteModel> | undefined

  // ---- rezultatul pe firul de UI: confirmare, ce afișăm, ce intră în ștampilă ----
  const [current, setCurrent] = useState<RecognizedSign | null>(null)
  const [limit, setLimit] = useState<RecognizedSign | null>(null)
  const pending = useRef<{ classId: number; at: number } | null>(null)
  const lastPushed = useRef<{ classId: number; at: number } | null>(null)

  const onSign = useCallback((classId: number) => {
    const now = Date.now()
    const p = pending.current
    pending.current = { classId, at: now }
    if (!p || p.classId !== classId || now - p.at > CONFIRM_MS) return
    const info = SIGNS[classId]
    if (!info) return
    const sign: RecognizedSign = { ...info, classId, at: now }
    if (info.limit) setLimit(sign)
    else {
      if (info.endsLimit) setLimit(null)
      setCurrent(sign)
    }
    // în ștampilă: o intrare pe semn nou (nu la fiecare cadru în care îl vedem)
    const lp = lastPushed.current
    if (!lp || lp.classId !== classId || now - lp.at > 15_000) pushSign(info.label)
    lastPushed.current = { classId, at: now }
  }, [])

  // semnele expiră
  useEffect(() => {
    if (!current && !limit) return
    const t = setInterval(() => {
      const now = Date.now()
      setCurrent((c) => (c && now - c.at > SHOW_MS ? null : c))
      setLimit((l) => (l && now - l.at > LIMIT_MS ? null : l))
    }, 1000)
    return () => clearInterval(t)
  }, [current, limit])

  useEffect(() => {
    if (enabled) return
    setCurrent(null)
    setLimit(null)
    pending.current = null
  }, [enabled])

  const frameOutput = useFrameOutput({
    targetResolution: { width: 1280, height: 720 },
    pixelFormat: 'rgb',
    dropFramesWhileBusy: true,
    onFrame(frame: Frame) {
      'worklet'
      const g = globalThis as unknown as { __signLast?: number }
      const t = Date.now()
      if (!detBox || !clsBox || !layout || t - (g.__signLast ?? 0) < INTERVAL_MS) {
        frame.dispose()
        return
      }
      g.__signLast = t
      try {
        const buf = new Uint8Array(frame.getPixelBuffer())
        const fw = frame.width
        const fh = frame.height
        const stride = frame.bytesPerRow
        const pf = frame.pixelFormat
        const bpp = pf === 'rgb-bgra-8-bit' || pf === 'rgb-rgba-8-bit' || stride >= fw * 4 ? 4 : 3
        // ordinea canalelor: BGRA are roșul pe poziția 2
        const rOff = pf === 'rgb-bgra-8-bit' ? 2 : 0
        const bOff = pf === 'rgb-bgra-8-bit' ? 0 : 2
        const o = frame.orientation
        const oi = o === 'right' ? 1 : o === 'down' ? 2 : o === 'left' ? 3 : 0
        const info = [fw, fh, stride, bpp, oi]
        // dimensiunea imaginii drepte
        const W = oi === 1 || oi === 3 ? fh : fw
        const H = oi === 1 || oi === 3 ? fw : fh

        // 1) letterbox în pătratul S×S, gri 114 ca la antrenare
        const S = layout[0]
        const nchw = layout[1] === 1
        const scale = Math.min(S / W, S / H)
        const nw = Math.round(W * scale)
        const nh = Math.round(H * scale)
        const padX = Math.floor((S - nw) / 2)
        const padY = Math.floor((S - nh) / 2)
        const input = new Float32Array(S * S * 3)
        input.fill(114 / 255)
        const plane = S * S
        for (let y = 0; y < nh; y++) {
          const sy = Math.floor((y + 0.5) / scale)
          for (let x = 0; x < nw; x++) {
            const i = srcIndex(Math.floor((x + 0.5) / scale), sy, info)
            const r = buf[i + rOff] / 255
            const gg = buf[i + 1] / 255
            const b = buf[i + bOff] / 255
            const p = (y + padY) * S + (x + padX)
            if (nchw) {
              input[p] = r
              input[plane + p] = gg
              input[2 * plane + p] = b
            } else {
              input[p * 3] = r
              input[p * 3 + 1] = gg
              input[p * 3 + 2] = b
            }
          }
        }

        // 2) detectorul
        const out = new Float32Array(detBox.unbox().runSync([input.buffer])[0])
        const chFirst = layout[2] === 1
        const C = layout[3]
        const N = layout[4]
        const at = (c: number, k: number) => (chFirst ? out[c * N + k] : out[k * C + c])
        const cand: number[][] = []
        for (let k = 0; k < N; k++) {
          let score = 0
          for (let c = 4; c < C; c++) score = Math.max(score, at(c, k))
          if (score < DET_THRESHOLD) continue
          let cx = at(0, k)
          let cy = at(1, k)
          let bw = at(2, k)
          let bh = at(3, k)
          // exporturile noi dau coordonate normalizate 0..1; cele vechi, în pixeli ai pătratului
          if (cx <= 2 && cy <= 2 && bw <= 2 && bh <= 2) {
            cx *= S
            cy *= S
            bw *= S
            bh *= S
          }
          // înapoi în pixelii imaginii drepte
          const x1 = (cx - bw / 2 - padX) / scale
          const y1 = (cy - bh / 2 - padY) / scale
          const x2 = (cx + bw / 2 - padX) / scale
          const y2 = (cy + bh / 2 - padY) / scale
          if (x2 - x1 < 8 || y2 - y1 < 8) continue
          cand.push([score, x1, y1, x2, y2])
        }
        cand.sort((a, b) => b[0] - a[0])
        // NMS simplu
        const boxes: number[][] = []
        for (const c of cand) {
          let overlap = false
          for (const b of boxes) {
            const ix = Math.max(0, Math.min(c[3], b[3]) - Math.max(c[1], b[1]))
            const iy = Math.max(0, Math.min(c[4], b[4]) - Math.max(c[2], b[2]))
            const inter = ix * iy
            const uni = (c[3] - c[1]) * (c[4] - c[2]) + (b[3] - b[1]) * (b[4] - b[2]) - inter
            if (uni > 0 && inter / uni > 0.45) {
              overlap = true
              break
            }
          }
          if (!overlap) boxes.push(c)
          if (boxes.length >= MAX_BOXES) break
        }

        // 3) clasificatorul pe fiecare cutie; păstrăm cel mai sigur semn
        let best = -1
        let bestScore = 0
        const crop = new Float32Array(CROP * CROP * 3)
        const cls = clsBox.unbox()
        for (const b of boxes) {
          const mx = (b[3] - b[1]) * 0.05
          const my = (b[4] - b[2]) * 0.05
          const x1 = b[1] - mx
          const y1 = b[2] - my
          const sw = (b[3] - b[1] + 2 * mx) / CROP
          const sh = (b[4] - b[2] + 2 * my) / CROP
          for (let y = 0; y < CROP; y++) {
            const yy = Math.floor(y1 + (y + 0.5) * sh)
            for (let x = 0; x < CROP; x++) {
              const i = srcIndex(Math.floor(x1 + (x + 0.5) * sw), yy, info)
              const p = (y * CROP + x) * 3
              crop[p] = buf[i + rOff] / 255
              crop[p + 1] = buf[i + 1] / 255
              crop[p + 2] = buf[i + bOff] / 255
            }
          }
          const probs = new Float32Array(cls.runSync([crop.buffer])[0])
          let id = 0
          for (let c = 1; c < probs.length; c++) if (probs[c] > probs[id]) id = c
          if (id === BACKGROUND_CLASS || probs[id] < CLS_THRESHOLD) continue
          const s = probs[id] * b[0]
          if (s > bestScore) {
            bestScore = s
            best = id
          }
        }
        if (best >= 0) scheduleOnRN(onSign, best)
      } catch {
        // cadru invalid sau model nepotrivit: îl sărim
      } finally {
        frame.dispose()
      }
    },
  })

  const active = enabled && !!models
  const output: CameraOutput | null = active ? frameOutput : null
  return { output, current, limit, active, modelStatus }
}
