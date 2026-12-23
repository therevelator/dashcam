import { File, Paths } from 'expo-file-system'
import type { Tilt } from './attitudeCore'
import { type FrameState, type VehicleG, VehicleFrame } from './vehicleFrame'

/**
 * Telemetria: forța g despărțită pe axele mașinii (față/spate, stânga/dreapta, sus/jos), 5 probe
 * pe secundă cât înregistrăm, într-un buffer circular de 10 h (tablouri tipizate, ~6 MB).
 * Din ea ies graficele de forță g ale călătoriei, fișierul CSV sincron cu clipul și widgetul de pe ecran.
 */
const CAP = 5 * 10 * 3600
const tArr = new Float64Array(CAP)
const lonArr = new Float32Array(CAP)
const latArr = new Float32Array(CAP)
const vertArr = new Float32Array(CAP)
const horArr = new Float32Array(CAP)
// tangajul și ruliul telefonului, grade (NaN = nu avem)
const pitchArr = new Float32Array(CAP)
const rollArr = new Float32Array(CAP)
let head = 0
let size = 0

export function pushTele(t: number, g: VehicleG, a: Pick<Tilt, 'pitch' | 'roll'> | null = null) {
  tArr[head] = t
  lonArr[head] = g.lon
  latArr[head] = g.lat
  vertArr[head] = g.vert
  horArr[head] = g.horiz
  pitchArr[head] = a?.pitch ?? NaN
  rollArr[head] = a?.roll ?? NaN
  head = (head + 1) % CAP
  if (size < CAP) size++
}

/**
 * [ms de la start, față/spate g, stânga/dreapta g, sus/jos g, orizontal total g,
 * tangaj °, ruliu °]. Ultimele două lipsesc la înregistrările vechi; null = fără date în pasul ăla.
 * Cât timp axa „înainte” nu e învățată, față/spate și stânga/dreapta sunt 0 și contează doar totalul.
 */
export type TeleTuple = [number, number, number, number, number, (number | null)?, (number | null)?]

/**
 * Probele dintre start și end; cu stepMs > 200 se rărește păstrând în fiecare pas valorile cu
 * semn cele mai mari în modul (o frână de 0,6 g nu dispare din grafic). Tangajul și ruliul sunt media pasului.
 */
export function teleBetween(start: number, end: number, stepMs = 200): TeleTuple[] {
  const out: TeleTuple[] = []
  let cur: TeleTuple | null = null
  const mean = () => ({ p: 0, pn: 0, r: 0, rn: 0 })
  let m = mean()
  const close = () => {
    if (!cur) return
    if (m.pn) {
      cur[5] = Math.round((m.p / m.pn) * 10) / 10
      cur[6] = m.rn ? Math.round((m.r / m.rn) * 10) / 10 : null
    }
    m = mean()
    out.push(cur)
  }
  const r2 = (v: number) => Math.round(v * 100) / 100
  for (let k = 0; k < size; k++) {
    const i = (head - size + k + CAP) % CAP
    const t = tArr[i]
    if (t < start) continue
    if (t > end) break
    const slot = Math.floor((t - start) / stepMs) * stepMs
    if (!cur || cur[0] !== slot) {
      close()
      cur = [slot, r2(lonArr[i]), r2(latArr[i]), r2(vertArr[i]), r2(horArr[i])]
    } else {
      if (Math.abs(lonArr[i]) > Math.abs(cur[1])) cur[1] = r2(lonArr[i])
      if (Math.abs(latArr[i]) > Math.abs(cur[2])) cur[2] = r2(latArr[i])
      if (Math.abs(vertArr[i]) > Math.abs(cur[3])) cur[3] = r2(vertArr[i])
      if (horArr[i] > cur[4]) cur[4] = r2(horArr[i])
    }
    if (!Number.isNaN(pitchArr[i])) {
      m.p += pitchArr[i]
      m.pn++
    }
    if (!Number.isNaN(rollArr[i])) {
      m.r += rollArr[i]
      m.rn++
    }
  }
  close()
  return out
}

// ---- axele mașinii: una singură în toată aplicația, salvată pe disc ----

const calibFile = () => new File(Paths.document, 'vehicle-frame.json')

function loadFrame(): FrameState | null {
  try {
    const f = calibFile()
    return f.exists ? (JSON.parse(f.textSync()) as FrameState) : null
  } catch {
    return null
  }
}

export const vehicleFrame = new VehicleFrame(loadFrame())
vehicleFrame.onChange = (s) => {
  try {
    calibFile().writeSync(JSON.stringify(s))
  } catch {}
  emitStatus()
}

export interface FrameStatus {
  /** nivelul salvat manual */
  leveled: boolean
  /** axa „înainte” învățată */
  learned: boolean
  /** 0..1 */
  progress: number
}
export const frameStatus = (): FrameStatus => ({
  leveled: !!vehicleFrame.s.level,
  learned: !!vehicleFrame.forward || vehicleFrame.s.fwdN >= 12,
  progress: vehicleFrame.progress,
})

// ---- valori live pentru widgetul de pe ecran (fără re-randarea ecranului camerei) ----

export interface LiveTele extends VehicleG {
  learned: boolean
}
type L<T> = (v: T) => void
const liveListeners = new Set<L<LiveTele>>()
const statusListeners = new Set<L<FrameStatus>>()
let lastLive: LiveTele | null = null

export function emitLive(v: LiveTele) {
  lastLive = v
  liveListeners.forEach((l) => l(v))
}
export const getLive = () => lastLive
export function onLive(l: L<LiveTele>) {
  liveListeners.add(l)
  return () => {
    liveListeners.delete(l)
  }
}
function emitStatus() {
  const s = frameStatus()
  statusListeners.forEach((l) => l(s))
}
export function onFrameStatus(l: L<FrameStatus>) {
  statusListeners.add(l)
  return () => {
    statusListeners.delete(l)
  }
}

// ---- cererea de nivelă din Setări (camera o arată când revii pe ea) ----
let horizonWanted = false
export const requestHorizon = () => {
  horizonWanted = true
}
export function takeHorizonRequest() {
  const w = horizonWanted
  horizonWanted = false
  return w
}
