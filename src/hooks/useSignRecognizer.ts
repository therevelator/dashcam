import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadTensorflowModel, type TfliteModel } from 'react-native-fast-tflite'
import { NitroModules } from 'react-native-nitro-modules'
import type { Image } from 'react-native-nitro-image'
import { useFrameOutput, type CameraOutput, type Frame, type PreviewView } from 'react-native-vision-camera'
import { createWorkletRuntime, scheduleOnRN, scheduleOnRuntime } from 'react-native-worklets'
import { notify } from '../lib/events'
import {
  BACKGROUND_CLASS,
  classifierFile,
  detectorFile,
  isLimitSign,
  limitClassOf,
  SIGNS,
  type SignInfo,
  useSignsModelStatus,
} from '../lib/signs'
import { pushSign } from '../lib/track'

/**
 * Recunoașterea semnelor de circulație din cadrele camerei din spate.
 *
 * La fiecare ~0,5 s: cadrul RGB (1280×720) se micșorează în pătratul detectorului (letterbox,
 * ca la antrenare), detectorul dă cutiile semnelor, iar fiecare cutie (cel mult 3) se decupează
 * la 32×32 și trece prin clasificator. Un semn e „confirmat” din prima dacă e foarte clar
 * (clasificator ≥ 85%), altfel când îl vedem de două ori în 3 s.
 * Worklet-ul raportează o dată pe secundă ce face (cadre, durată, erori), iar în modul diagnostic
 * și cutiile cu scorurile, ca să se vadă pe ecran ce vede modelul.
 * Limita de viteză rămâne afișată până apare alta (sau un semn de sfârșit), iar celălalt semn
 * până apare alt semn (maxim 30 de minute, apoi presupunem că e alt drum).
 */

/** pauza minimă între două analize; în practică ritmul îl dă cât durează analiza (~150–400 ms) */
const INTERVAL_MS = 200
/**
 * Pragurile au crescut după testul din casă (haine, dulap -> „30”, „Drum cu prioritate”):
 * clasa „nu e semn” e antrenată pe fundal de drum, nu pe interioare, așa că la prag mic orice
 * pată roșie rotundă trecea drept semn.
 */
const DET_THRESHOLD = 0.35
const CLS_THRESHOLD = 0.75
/** un semn clar (clasificator foarte sigur + cutie bună) se confirmă din prima */
const SURE_CLS = 0.95
const SURE_DET = 0.6
const MAX_BOXES = 4
/** în Spate+Față: cât de des luăm imaginea preview-ului (~3/s, și doar dacă analiza trecută s-a terminat) */
const PREVIEW_INTERVAL_MS = 300
const CROP = 32
/** semnele rămân pe ecran până apare altul; după atât fără niciun semn nou presupunem alt drum */
const SHOW_MS = 30 * 60_000
const LIMIT_MS = 30 * 60_000
/** altfel trebuie văzut de două ori în intervalul ăsta */
const CONFIRM_MS = 3_000
/** cât de des trimite worklet-ul statistici (diagnostic, indicator) */
const STATS_MS = 1_000

export interface RecognizedSign extends SignInfo {
  classId: number
  /** momentul ultimei confirmări, ms */
  at: number
  /** când a apărut semnul (pentru afișarea mare din primele secunde) */
  since: number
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

/** o cutie din modul diagnostic: coordonate 0..1 în imaginea dreaptă */
export interface DiagBox {
  x1: number
  y1: number
  x2: number
  y2: number
  det: number
  classId: number
  prob: number
  /** a trecut de praguri */
  ok: boolean
}

export interface SignStats {
  /** analize pe secundă */
  rate: number
  /** durata medie a unei analize, ms */
  ms: number
  /** cadrul primit: lățime×înălțime și orientarea */
  frame: string
  /** câte cadre au dat eroare în ultima secundă și ultimul mesaj */
  errors: number
  lastError: string
  /** momentul ultimului raport (dacă nu vin rapoarte, worklet-ul nu primește cadre) */
  at: number
}

export interface SignDiag {
  boxes: DiagBox[]
  /** proporția imaginii drepte (lățime / înălțime) */
  aspect: number
  at: number
}

interface AnalyzeResult {
  best: number
  sure: boolean
  diag: number[]
  /** dimensiunea imaginii drepte */
  W: number
  H: number
}

/**
 * Analiza unei imagini: letterbox în pătratul detectorului, detector, NMS, clasificator pe cutii.
 * `info` = [w, h, stride, bpp, orientare 0..3]; `ch` = pozițiile R, G, B în pixel.
 * Merge și pe cadrele camerei (worklet-ul frame output-ului) și pe imaginea preview-ului
 * (în Spate+Față, pe un runtime separat).
 */
function analyzePixels(
  buf: Uint8Array,
  info: number[],
  ch: number[],
  det: TfliteModel,
  cls: TfliteModel,
  layout: number[],
  diag: boolean,
): AnalyzeResult {
  'worklet'
  const fw = info[0]
  const fh = info[1]
  const oi = info[4]
  const rOff = ch[0]
  const gOff = ch[1]
  const bOff = ch[2]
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
  const colSrc = new Int32Array(nw)
  for (let x = 0; x < nw; x++) colSrc[x] = Math.floor((x + 0.5) / scale)
  for (let y = 0; y < nh; y++) {
    const sy = Math.floor((y + 0.5) / scale)
    for (let x = 0; x < nw; x++) {
      const i = srcIndex(colSrc[x], sy, info)
      const r = buf[i + rOff] / 255
      const gg = buf[i + gOff] / 255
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
  const out = new Float32Array(det.runSync([input.buffer])[0])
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
  let bestSure = false
  const diagFlat: number[] = []
  const crop = new Float32Array(CROP * CROP * 3)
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
        crop[p + 1] = buf[i + gOff] / 255
        crop[p + 2] = buf[i + bOff] / 255
      }
    }
    const probs = new Float32Array(cls.runSync([crop.buffer])[0])
    let id = 0
    for (let c = 1; c < probs.length; c++) if (probs[c] > probs[id]) id = c
    const ok = id !== BACKGROUND_CLASS && probs[id] >= CLS_THRESHOLD
    if (diag) diagFlat.push(b[1] / W, b[2] / H, b[3] / W, b[4] / H, b[0], id, probs[id], ok ? 1 : 0)
    if (!ok) continue
    const sc = probs[id] * b[0]
    if (sc > bestScore) {
      bestScore = sc
      best = id
      bestSure = probs[id] >= SURE_CLS && b[0] >= SURE_DET
    }
  }
  return { best, sure: bestSure, diag: diagFlat, W, H }
}

/** statisticile worklet-ului, ținute pe globalThis-ul runtime-ului lui */
function statsTick(
  t: number,
  ok: boolean,
  err: string,
  frame: string,
  onStats: (rate: number, ms: number, frame: string, errors: number, lastError: string) => void,
) {
  'worklet'
  const g = globalThis as unknown as {
    __signStatAt?: number
    __signN?: number
    __signMs?: number
    __signErr?: number
    __signErrMsg?: string
    __signFrame?: string
  }
  if (frame) g.__signFrame = frame
  if (ok) {
    g.__signN = (g.__signN ?? 0) + 1
    g.__signMs = (g.__signMs ?? 0) + (Date.now() - t)
  } else if (err) {
    g.__signErr = (g.__signErr ?? 0) + 1
    g.__signErrMsg = err.slice(0, 160)
  }
  const since = t - (g.__signStatAt ?? 0)
  if (since >= STATS_MS) {
    const n = g.__signN ?? 0
    scheduleOnRN(
      onStats,
      g.__signStatAt ? (n * 1000) / since : 0,
      n ? (g.__signMs ?? 0) / n : 0,
      g.__signFrame ?? '',
      g.__signErr ?? 0,
      g.__signErrMsg ?? '',
    )
    g.__signStatAt = t
    g.__signN = 0
    g.__signMs = 0
    g.__signErr = 0
  }
}

export type SignSource = 'frames' | 'preview'

/**
 * `source`: 'frames' = al treilea output al camerei (o singură cameră); 'preview' = imaginea din
 * preview-ul camerei din spate, ~3 pe secundă (Spate+Față, unde spatele nu poate avea al treilea
 * output fără să-și strice orientarea). Camera din față nu e analizată niciodată.
 */
export function useSignRecognizer(
  enabled: boolean,
  diag = false,
  source: SignSource = 'frames',
  previewRef?: RefObject<PreviewView | null>,
  /** false = mașina stă (GPS sub 5 km/h): nu luăm semne noi, ca să nu „vedem” semne prin casă */
  movingRef?: RefObject<boolean>,
) {
  const modelStatus = useSignsModelStatus()
  const [models, setModels] = useState<{ det: TfliteModel; cls: TfliteModel } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [stats, setStats] = useState<SignStats | null>(null)
  const [diagData, setDiagData] = useState<SignDiag | null>(null)

  // ---- încărcarea modelului (doar când funcția e pornită și fișierele există) ----
  useEffect(() => {
    if (!enabled || modelStatus.state !== 'ready') {
      setModels(null)
      setStats(null)
      return
    }
    let cancelled = false
    setLoadError(null)
    Promise.all([
      loadTensorflowModel({ url: detectorFile().uri }, []),
      loadTensorflowModel({ url: classifierFile().uri }, []),
    ])
      .then(([det, cls]) => {
        if (!cancelled) setModels({ det, cls })
      })
      .catch((e) => {
        if (cancelled) return
        const msg = (e as Error).message ?? String(e)
        setLoadError(msg)
        notify(`Modelul de semne nu s-a încărcat: ${msg}`, 'error')
      })
    return () => {
      cancelled = true
    }
  }, [enabled, modelStatus.state, modelStatus.state === 'ready' ? modelStatus.version : 0])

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
  const pending = useRef<{ classId: number; at: number; hits: number } | null>(null)
  const lastPushed = useRef<{ classId: number; at: number } | null>(null)

  const onSign = useCallback((classId: number, sure: boolean) => {
    if (movingRef && movingRef.current === false) return
    const now = Date.now()
    // confirmare pe mai multe cadre: același semn de 2 ori (scor foarte mare) sau de 3 ori, în 3 s
    const p = pending.current
    const hits = p && p.classId === classId && now - p.at <= CONFIRM_MS ? p.hits + 1 : 1
    pending.current = { classId, at: hits === 1 ? now : p!.at, hits }
    if (hits < (sure ? 2 : 3)) return
    const info = SIGNS[classId]
    if (!info) return
    const sign: RecognizedSign = { ...info, classId, at: now, since: now }
    // același semn văzut din nou: păstrăm obiectul (fără animație nouă), doar reîmprospătăm ora
    if (isLimitSign(info)) setLimit((l) => (l && l.classId === classId ? { ...l, at: now } : sign))
    else {
      if (info.endsLimit) setLimit(null)
      // localitate / autostradă: aduc și limita implicită (50 / 130), afișată ca semn de limită
      if (info.limit) {
        const lc = limitClassOf(info.limit)
        const li = SIGNS[lc]
        if (li) setLimit((l) => (l && l.classId === lc ? { ...l, at: now } : { ...li, classId: lc, at: now, since: now }))
      }
      setCurrent((c) => (c && c.classId === classId ? { ...c, at: now } : sign))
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
    setDiagData(null)
    pending.current = null
  }, [enabled])

  const onStats = useCallback((rate: number, ms: number, frame: string, errors: number, lastError: string) => {
    setStats({ rate, ms, frame, errors, lastError, at: Date.now() })
  }, [])
  const onDiag = useCallback((flat: number[], aspect: number) => {
    const boxes: DiagBox[] = []
    for (let i = 0; i + 8 <= flat.length; i += 8) {
      boxes.push({
        x1: flat[i],
        y1: flat[i + 1],
        x2: flat[i + 2],
        y2: flat[i + 3],
        det: flat[i + 4],
        classId: flat[i + 5],
        prob: flat[i + 6],
        ok: flat[i + 7] === 1,
      })
    }
    setDiagData({ boxes, aspect, at: Date.now() })
  }, [])
  useEffect(() => {
    if (!diag) setDiagData(null)
  }, [diag])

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
      let ok = false
      let err = ''
      let fdesc = ''
      try {
        const buf = new Uint8Array(frame.getPixelBuffer())
        const fw = frame.width
        const fh = frame.height
        const stride = frame.bytesPerRow
        const pf = frame.pixelFormat
        const bpp = pf === 'rgb-bgra-8-bit' || pf === 'rgb-rgba-8-bit' || stride >= fw * 4 ? 4 : 3
        // ordinea canalelor: BGRA are roșul pe poziția 2
        const ch = pf === 'rgb-bgra-8-bit' ? [2, 1, 0] : [0, 1, 2]
        const o = frame.orientation
        const oi = o === 'right' ? 1 : o === 'down' ? 2 : o === 'left' ? 3 : 0
        fdesc = `${fw}×${fh} ${o} ${pf}`
        const r = analyzePixels(buf, [fw, fh, stride, bpp, oi], ch, detBox.unbox(), clsBox.unbox(), layout, diag)
        if (r.best >= 0) scheduleOnRN(onSign, r.best, r.sure)
        if (diag) scheduleOnRN(onDiag, r.diag, r.W / r.H)
        ok = true
      } catch (e) {
        // cadru invalid sau model nepotrivit: îl sărim, dar îl raportăm (indicator + diagnostic)
        err = String((e as Error)?.message ?? e)
      } finally {
        frame.dispose()
      }
      statsTick(t, ok, err, fdesc, onStats)
    },
  })

  // ---- Spate+Față: imaginea preview-ului din spate, analizată pe un runtime separat ----
  const runtime = useMemo(() => (source === 'preview' ? createWorkletRuntime({ name: 'signs-preview' }) : null), [source])
  const busy = useRef(false)
  const live = enabled && !!models && source === 'preview'
  useEffect(() => {
    if (!live || !runtime || !detBox || !clsBox || !layout) return
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const done = () => {
      busy.current = false
    }
    const tick = async () => {
      if (stop) return
      const view = previewRef?.current
      if (view && !busy.current) {
        busy.current = true
        const t = Date.now()
        try {
          const img = await view.takeSnapshot()
          const imgBox = NitroModules.box(img) as unknown as Boxed<Image>
          const det = detBox
          const cls = clsBox
          const lay = layout
          const d = diag
          scheduleOnRuntime(runtime, () => {
            'worklet'
            let ok = false
            let err = ''
            let fdesc = ''
            try {
              let im = imgBox.unbox()
              // cel mult 1280 pe latura lungă: destul pentru semne, mai rapid de citit
              const k = Math.min(1, 1280 / Math.max(im.width, im.height))
              if (k < 1) im = im.resize(Math.round(im.width * k), Math.round(im.height * k))
              const raw = im.toRawPixelData()
              const fmt = raw.pixelFormat as string
              const bpp = fmt.length
              const ch = [fmt.indexOf('R'), fmt.indexOf('G'), fmt.indexOf('B')]
              fdesc = `preview ${raw.width}×${raw.height} ${fmt}`
              const r = analyzePixels(
                new Uint8Array(raw.buffer),
                [raw.width, raw.height, raw.width * bpp, bpp, 0],
                ch,
                det.unbox(),
                cls.unbox(),
                lay,
                d,
              )
              if (r.best >= 0) scheduleOnRN(onSign, r.best, r.sure)
              if (d) scheduleOnRN(onDiag, r.diag, r.W / r.H)
              ok = true
            } catch (e) {
              err = String((e as Error)?.message ?? e)
            }
            statsTick(t, ok, err, fdesc, onStats)
            scheduleOnRN(done)
          })
        } catch (e) {
          // preview-ul nu e gata încă (pornire, schimbare de mod): încercăm din nou
          busy.current = false
          onStats(0, 0, '', 1, `preview: ${(e as Error).message ?? e}`)
        }
      }
      timer = setTimeout(tick, PREVIEW_INTERVAL_MS)
    }
    timer = setTimeout(tick, PREVIEW_INTERVAL_MS)
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [live, runtime, detBox, clsBox, layout, diag, previewRef, onSign, onDiag, onStats])

  const active = enabled && !!models
  const output: CameraOutput | null = active && source === 'frames' ? frameOutput : null
  return { output, current, limit, active, modelStatus, loadError, stats, diag: diagData }
}
