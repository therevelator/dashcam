import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { TfliteModel } from 'react-native-fast-tflite'
import { NitroModules } from 'react-native-nitro-modules'
import { loadImage, type Image } from 'react-native-nitro-image'
import { useFrameOutput, type CameraOutput, type Frame, type PreviewView } from 'react-native-vision-camera'
import { createWorkletRuntime, scheduleOnRN, scheduleOnRuntime } from 'react-native-worklets'
import { previewPixels } from '../../modules/dashcam-storage/src'
import { IS_OLD_ANDROID, SIGNS_SUPPORTED } from '../lib/device'
import { notify } from '../lib/events'
import { journalEvent } from '../lib/journal'
import {
  BACKGROUND_CLASS,
  classifierFile,
  detectorFile,
  isLimitSign,
  isMinorSign,
  limitClassOf,
  LOCAL_SHOW_MS,
  SIGNS,
  type SignInfo,
  STOP_LIKE,
  useSignsModelStatus,
} from '../lib/signs'
import { aliasLimit, fitsMotion, isForeignSign, isUnusedLimit, LEFT_ROAD_DEG, type Motion, sameSighting, type Sighting, type SignGroup } from '../lib/signFilter'
import { type SignHit, SignTracks, singleLook, type Tracked } from '../lib/signTrack'

/**
 * react-native-fast-tflite creează obiectele native chiar la import, iar biblioteca nativă (LiteRT)
 * cere Android 8+. Un import static ar dărâma aplicația la pornire pe Android 7, așa că îl luăm
 * abia când e nevoie de model (și doar unde e suportat).
 */
function loadTensorflowModel(...args: Parameters<typeof import('react-native-fast-tflite').loadTensorflowModel>) {
  if (!SIGNS_SUPPORTED) return Promise.reject(new Error(tr('Recunoașterea semnelor cere Android 8 sau mai nou')))
  const lib = require('react-native-fast-tflite') as typeof import('react-native-fast-tflite')
  return lib.loadTensorflowModel(...args)
}
import { pushSign } from '../lib/track'
import type { SignsPace } from '../lib/signsLoad'
import { type LimitContext, LimitDecider, limitLooks, zoneOfMap, zoneOfPanel } from '../lib/limitDecider'
import { defaultLimit, type MapRoad, type RoadType } from '../lib/trafficRules'
import { t as tr } from '../i18n'

/**
 * Recunoașterea semnelor de circulație din cadrele camerei din spate.
 *
 * La fiecare ~0,33 s (1 s pe loc sau când telefonul e „moderat”): cadrul RGB (1280×720) se micșorează în pătratul detectorului (letterbox,
 * ca la antrenare), detectorul dă cutiile semnelor, iar fiecare cutie (cel mult 3) se decupează
 * la 32×32 și trece prin clasificator. Un semn e „confirmat” când îl vedem de cel puțin două ori la
 * rând și se apropie ca un indicator de pe marginea noastră (lib/signTrack.ts), nu ca un abțibild de
 * pe camion.
 * Worklet-ul raportează o dată pe secundă ce face (cadre, durată, erori), iar în modul diagnostic
 * și cutiile cu scorurile, ca să se vadă pe ecran ce vede modelul.
 * Dacă o limită citită se aplică și cât ține hotărăște lib/limitDecider.ts (semn + hartă + viteză). Fiecare indicator se anunță o singură dată (sameSighting). Celălalt semn rămâne
 * până apare alt semn (maxim 30 de minute, apoi presupunem că e alt drum).
 */

/** pauza minimă între două analize; în practică ritmul îl dă cât durează analiza (~150–400 ms) */
const INTERVAL_MS = 330
/** Android sub 10: mai rar, procesoarele vechi se încing ușor */
const OLD_INTERVAL_MS = 600
/** telefonul e „moderat” (protecția termică): o analiză pe secundă */
const SLOW_INTERVAL_MS = 1000
/**
 * Pragurile au crescut după testul din casă (haine, dulap -> „30”, „Drum cu prioritate”):
 * clasa „nu e semn” e antrenată pe fundal de drum, nu pe interioare, așa că la prag mic orice
 * pată roșie rotundă trecea drept semn.
 */
const DET_THRESHOLD = 0.35
const CLS_THRESHOLD = 0.75
/** panourile de intrare / ieșire din localitate (clasele 52, 53) */
const TOWN_IN = 52
const TOWN_OUT = 53
const TOWN_CLS = 0.5
/**
 * Un semn clar (clasificator foarte sigur + cutie bună) are nevoie de mai puține confirmări. Testul offline pe
 * clipul din trafic (2026-12-11) a dat semnele reale la clasificator 0,99–1,0 și detector 0,5–0,85.
 */
const SURE_CLS = 0.95
const SURE_DET = 0.5
/** latura minimă a unui semn în imaginea dreaptă (px, la ~1280 pe latura lungă) */
const MIN_SIGN_PX = 24
/** semnele cu centrul în stânga acestei fracții și sub OVERHEAD_Y sunt ale contrasensului */
const LEFT_LIMIT = 0.4
const OVERHEAD_Y = 0.3
const MAX_BOXES = 4
/**
 * Lățime / înălțime minimă a cutiei. Un indicator care ne privește iese cam pătrat (triunghiul
 * cedează ~1,1); cel pus pentru o stradă laterală sau pentru ieșirea din benzinărie îl vedem din
 * profil, îngust. Sub 0,75 e întors cu peste 40° de la noi.
 */
const LIMIT_MIN_ASPECT = 0.75
const SIGN_MIN_ASPECT = 0.75
const STOP_MIN_ASPECT = 0.8
/** în Spate+Față: cât de des luăm imaginea preview-ului (~3/s, și doar dacă analiza trecută s-a terminat) */
const PREVIEW_INTERVAL_MS = 300
/** cât de des verificăm dacă e rândul următoarei analize (cea dinainte s-a terminat) */
const PREVIEW_POLL_MS = 100
const CROP = 32
/** semnele rămân pe ecran până apare altul; după atât fără niciun semn nou presupunem alt drum */
const SHOW_MS = 30 * 60_000
/** cât se vede un semn nou înainte să vină la rând următorul */
const TURN_SHOW_MS = 3_000
/** altfel trebuie văzut de două ori în intervalul ăsta */
const CONFIRM_MS = 4_000
/**
 * Telefon lent: peste atât între două analize, un indicator (lizibil ~2 s la 50 km/h) încape într-un
 * singur cadru, deci un semn clar nu mai așteaptă a doua confirmare.
 */
const SLOW_PACE_MS = 900
/** sub viteza asta semnul rămâne destul în cadru pentru confirmarea obișnuită */
const SLOW_PACE_MIN_KMH = 15
/** atâția metri între două analize: indicatorul încape într-un singur cadru, oricât de rapid e telefonul */
const FEW_LOOKS_M = 10
/** cât de des trimite worklet-ul statistici (diagnostic, indicator) */
const STATS_MS = 1_000
/** fără nicio analiză reușită din cadrele camerei atâta timp: trecem pe imaginea preview-ului */
const FALLBACK_MS = 10_000

export interface RecognizedSign extends SignInfo {
  classId: number
  /** momentul ultimei confirmări, ms */
  at: number
  /** când a apărut semnul (pentru afișarea mare din primele secunde) */
  since: number
  /** limita nu e de pe un indicator, ci cea legală pentru tipul de drum (după panoul văzut) */
  implied?: boolean
}

/** ce știe aplicația în afară de cameră, pentru regulile de circulație */
export interface RoadContext {
  /** codul țării (ISO), din GPS */
  country: string
  /** metri parcurși de la pornire (din GPS) */
  odoM: number
  /** viteza și virajul din ultimele secunde: semnele altor străzi se taie după ele */
  motion?: Motion
  /** drumul din harta offline; null = fără hartă sau drum negăsit */
  map?: MapRoad | null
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

/** câți pixeli galbeni (din 32×32) fac un semn „galben” (temporar) */
const YELLOW_MIN_FRAC = 0.12
/** câte valori are un semn în AnalyzeResult.hits */
export const HIT_FIELDS = 8

/** pixel galben / portocaliu de semn temporar (valori 0..1); roșul inelului și albul nu intră */
function isYellow(r: number, g: number, b: number): boolean {
  'worklet'
  return r > 0.45 && g > 0.35 && r - g < 0.45 && g - r < 0.12 && b < Math.min(r, g) * 0.6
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
  /** cutii găsite de detector / semne recunoscute, în ultima secundă */
  boxes: number
  hits: number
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
  /** toate semnele recunoscute din cadru, câte HIT_FIELDS valori (vezi analyzePixels) */
  hits: number[]
  /** câte cutii a găsit detectorul (după NMS) */
  nb: number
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

  // 1) letterbox în pătratul S×S, gri 114 ca la antrenare.
  // Imaginile RGBA pleacă la model ca octeți, câte un pixel întreg odată: conversia în float o face
  // codul nativ (patch-ul react-native-fast-tflite). În JS ținea sute de ms pe telefoanele vechi.
  // Tabelele (de unde vine fiecare pixel) și tamponul de intrare se refolosesc între cadre:
  // înainte alocam ~5 MB și apelam srcIndex de 230.000 de ori pe cadru, adică CPU (și căldură) degeaba.
  const S = layout[0]
  const nchw = layout[1] === 1
  const scale = Math.min(S / W, S / H)
  const nw = Math.round(W * scale)
  const nh = Math.round(H * scale)
  const padX = Math.floor((S - nw) / 2)
  const padY = Math.floor((S - nh) / 2)
  const plane = S * S
  const cache = globalThis as unknown as {
    __lbKey?: string
    __lbSrc?: Int32Array
    __lbDst?: Int32Array
    __lbInput?: Float32Array | Uint8Array
    __lut?: Float32Array
  }
  const packed = info[3] === 4 && info[2] % 4 === 0 && buf.byteOffset % 4 === 0 && rOff === 0 && gOff === 1 && bOff === 2
  const key = `${fw}x${fh}:${info[2]}:${info[3]}:${oi}:${S}:${nchw ? 1 : 0}:${packed ? 1 : 0}`
  if (cache.__lbKey !== key || !cache.__lbSrc || !cache.__lbDst || !cache.__lbInput) {
    const src = new Int32Array(nw * nh)
    const dst = new Int32Array(nw * nh)
    const colSrc = new Int32Array(nw)
    for (let x = 0; x < nw; x++) colSrc[x] = Math.floor((x + 0.5) / scale)
    let n = 0
    for (let y = 0; y < nh; y++) {
      const sy = Math.floor((y + 0.5) / scale)
      for (let x = 0; x < nw; x++) {
        const i = srcIndex(colSrc[x], sy, info)
        src[n] = packed ? i / 4 : i
        dst[n] = (y + padY) * S + (x + padX)
        n++
      }
    }
    const inp = packed ? new Uint8Array(S * S * 4) : new Float32Array(S * S * 3)
    inp.fill(packed ? 114 : 114 / 255)
    cache.__lbSrc = src
    cache.__lbDst = dst
    cache.__lbInput = inp
    cache.__lbKey = key
  }
  if (!cache.__lut) {
    const lut = new Float32Array(256)
    for (let i = 0; i < 256; i++) lut[i] = i / 255
    cache.__lut = lut
  }
  const lut = cache.__lut
  const srcTab = cache.__lbSrc
  const dstTab = cache.__lbDst
  const input = cache.__lbInput
  const count = srcTab.length
  if (packed) {
    const from = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4))
    const to = new Uint32Array(input.buffer)
    for (let k = 0; k < count; k++) to[dstTab[k]] = from[srcTab[k]]
  } else if (nchw) {
    const p2 = 2 * plane
    for (let k = 0; k < count; k++) {
      const i = srcTab[k]
      const p = dstTab[k]
      input[p] = lut[buf[i + rOff]]
      input[plane + p] = lut[buf[i + gOff]]
      input[p2 + p] = lut[buf[i + bOff]]
    }
  } else {
    for (let k = 0; k < count; k++) {
      const i = srcTab[k]
      const p = dstTab[k] * 3
      input[p] = lut[buf[i + rOff]]
      input[p + 1] = lut[buf[i + gOff]]
      input[p + 2] = lut[buf[i + bOff]]
    }
  }

  // 2) detectorul
  const out = new Float32Array(det.runSync([input.buffer as ArrayBuffer])[0])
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
    // prea mic (departe, nelizibil) -> sărit
    if (x2 - x1 < MIN_SIGN_PX || y2 - y1 < MIN_SIGN_PX) continue
    // partea stângă, la nivelul drumului = semnele pentru contrasens / altă stradă (circulăm pe dreapta);
    // cele sus (portale, semne suspendate) rămân
    const mx = (x1 + x2) / 2 / W
    const my = (y1 + y2) / 2 / H
    if (mx < LEFT_LIMIT && my > OVERHEAD_Y) continue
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

  // 3) clasificatorul pe fiecare cutie. Întoarcem TOATE semnele recunoscute din cadru (nu doar
  // pe cel mai sigur): pe același stâlp stau des limita și trecerea de pietoni, iar înainte
  // trecerea „bătea” limita la fiecare cadru și limita nu se mai confirma niciodată.
  let best = -1
  let bestScore = 0
  let bestSure = false
  const diagFlat: number[] = []
  const hits: number[] = []
  const crop = new Float32Array(CROP * CROP * 3)
  for (const b of boxes) {
    const mx = (b[3] - b[1]) * 0.05
    const my = (b[4] - b[2]) * 0.05
    const x1 = b[1] - mx
    const y1 = b[2] - my
    const sw = (b[3] - b[1] + 2 * mx) / CROP
    const sh = (b[4] - b[2] + 2 * my) / CROP
    let yellow = 0
    for (let y = 0; y < CROP; y++) {
      const yy = Math.floor(y1 + (y + 0.5) * sh)
      for (let x = 0; x < CROP; x++) {
        const i = srcIndex(Math.floor(x1 + (x + 0.5) * sw), yy, info)
        const p = (y * CROP + x) * 3
        const r = lut[buf[i + rOff]]
        const g = lut[buf[i + gOff]]
        const bl = lut[buf[i + bOff]]
        crop[p] = r
        crop[p + 1] = g
        crop[p + 2] = bl
        if (isYellow(r, g, bl)) yellow++
      }
    }
    // copie: biblioteca refolosește același tampon de ieșire, iar a doua rulare (galben) l-ar rescrie
    let probs = new Float32Array(cls.runSync([crop.buffer])[0]).slice()
    let id = 0
    for (let c = 1; c < probs.length; c++) if (probs[c] > probs[id]) id = c
    // semnele temporare (galbene: lucrări, limite provizorii) se aplică la fel ca cele normale, dar
    // clasificatorul a fost antrenat pe fond alb. Le mai dăm o șansă cu galbenul făcut alb.
    if (yellow >= YELLOW_MIN_FRAC * CROP * CROP) {
      for (let k = 0; k < CROP * CROP * 3; k += 3) {
        if (isYellow(crop[k], crop[k + 1], crop[k + 2])) {
          crop[k] = 0.93
          crop[k + 1] = 0.93
          crop[k + 2] = 0.93
        }
      }
      const p2 = new Float32Array(cls.runSync([crop.buffer])[0])
      let id2 = 0
      for (let c = 1; c < p2.length; c++) if (p2[c] > p2[id2]) id2 = c
      const bad1 = id === BACKGROUND_CLASS
      if (id2 !== BACKGROUND_CLASS && (bad1 || p2[id2] > probs[id])) {
        probs = p2
        id = id2
      }
    }
    // panourile de localitate au fost antrenate doar pe desene (nume variate): scor mai mic, dar
    // tot nevoie de 3 confirmări la rând (onSign), deci fără alarme false
    const ok = id !== BACKGROUND_CLASS && probs[id] >= (id === TOWN_IN || id === TOWN_OUT ? TOWN_CLS : CLS_THRESHOLD)
    if (diag) diagFlat.push(b[1] / W, b[2] / H, b[3] / W, b[4] / H, b[0], id, probs[id], ok ? 1 : 0)
    if (!ok) continue
    const sure = probs[id] >= SURE_CLS && b[0] >= SURE_DET
    // [clasa, sigur, lățime/înălțime, centrul x, centrul y (0..1), latura în px, imaginea dreaptă în px]
    hits.push(
      id,
      sure ? 1 : 0,
      (b[3] - b[1]) / Math.max(1, b[4] - b[2]),
      (b[1] + b[3]) / 2 / W,
      (b[2] + b[4]) / 2 / H,
      Math.min(b[3] - b[1], b[4] - b[2]),
      W,
      H,
    )
    const sc = probs[id] * b[0]
    if (sc > bestScore) {
      bestScore = sc
      best = id
      bestSure = sure
    }
  }
  return { best, sure: bestSure, hits, nb: boxes.length, diag: diagFlat, W, H }
}

/** statisticile worklet-ului, ținute pe globalThis-ul runtime-ului lui */
function statsTick(
  t: number,
  ok: boolean,
  err: string,
  frame: string,
  onStats: (rate: number, ms: number, frame: string, errors: number, lastError: string, boxes: number, hits: number) => void,
  nb = 0,
  hit = false,
) {
  'worklet'
  const g = globalThis as unknown as {
    __signStatAt?: number
    __signN?: number
    __signMs?: number
    __signErr?: number
    __signErrMsg?: string
    __signFrame?: string
    __signBoxes?: number
    __signHits?: number
  }
  if (frame) g.__signFrame = frame
  if (ok) {
    g.__signN = (g.__signN ?? 0) + 1
    g.__signBoxes = (g.__signBoxes ?? 0) + nb
    if (hit) g.__signHits = (g.__signHits ?? 0) + 1
    g.__signMs = (g.__signMs ?? 0) + (Date.now() - t)
  } else if (err) {
    g.__signErr = (g.__signErr ?? 0) + 1
    g.__signErrMsg = err.slice(0, 400)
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
      g.__signBoxes ?? 0,
      g.__signHits ?? 0,
    )
    g.__signBoxes = 0
    g.__signHits = 0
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
  /** 'slow' = telefon cald sau încărcat, analizăm mai rar; 'hold' = nicio analiză (proba din SignsLoad) */
  pace: SignsPace = 'normal',
  /** țara și distanța parcursă: limita legală după tipul drumului și expirarea limitelor citite */
  ctxRef?: RefObject<RoadContext>,
) {
  // telefoanele sub Android 10: o analiză la ~0,6 s (la „moderat”, o dată pe secundă)
  const slow = pace !== 'normal'
  const hold = pace === 'hold'
  const holdRef = useRef(hold)
  holdRef.current = hold
  const intervalMs = hold ? Number.MAX_SAFE_INTEGER : slow ? SLOW_INTERVAL_MS : IS_OLD_ANDROID ? OLD_INTERVAL_MS : INTERVAL_MS
  const modelStatus = useSignsModelStatus()
  // al treilea output nu dă cadre analizabile pe telefonul ăsta: trecem pe imaginea preview-ului
  const [fallback, setFallback] = useState(false)
  const src: SignSource = source === 'preview' || fallback ? 'preview' : 'frames'
  const [models, setModels] = useState<{ det: TfliteModel; cls: TfliteModel } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [stats, setStats] = useState<SignStats | null>(null)
  const statsRef = useRef<SignStats | null>(null)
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
        notify(tr('Modelul de semne nu s-a încărcat: {msg}', { msg }), 'error')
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
  // limita de pe indicator (explicită) și tipul de drum dat de panouri (localitate, autostradă...)
  const [signLimit, setLimit] = useState<RecognizedSign | null>(null)
  const [road, setRoad] = useState<{ type: RoadType; sign: RecognizedSign } | null>(null)
  /** hotărăște dacă o limită citită se aplică și cât ține */
  const decider = useRef(new LimitDecider())
  const odo = () => ctxRef?.current?.odoM ?? 0
  const roadRef = useRef<RoadType | null>(null)
  roadRef.current = road?.type ?? null
  const limitCtx = (): LimitContext => {
    const c = ctxRef?.current
    return { nowMs: Date.now(), odoM: c?.odoM ?? 0, speedKmh: c?.motion?.speedKmh ?? null, country: c?.country, map: c?.map, panel: roadRef.current }
  }
  /** semnele urmărite de la un cadru la altul: câte confirmări au și dacă sunt pentru noi */
  const tracks = useRef(new SignTracks())
  /** ultima vedere a fiecărui semn confirmat: același indicator se anunță o singură dată */
  const sightings = useRef(new Map<number, Sighting>())
  /** semnele noi care își așteaptă rândul (două pe același stâlp se arată pe rând, nu alternativ) */
  const waiting = useRef<RecognizedSign[]>([])
  // aceleași valori ca în stare, citibile imediat (semnele vin mai multe într-un cadru)
  const currentRef = useRef<RecognizedSign | null>(null)
  const limitNow = useRef<RecognizedSign | null>(null)
  const putCurrent = useCallback((v: RecognizedSign | null) => {
    currentRef.current = v
    setCurrent(v)
  }, [])
  const putLimit = useCallback((v: RecognizedSign | null) => {
    limitNow.current = v
    setLimit(v)
  }, [])
  /** limita citită nu mai e valabilă (alt drum, sfârșit de limită) */
  const dropLimit = useCallback(() => {
    decider.current.drop()
    putLimit(null)
  }, [putLimit])
  /** ultimul semn respins scris în Jurnal (unul pe indicator) */
  const rejected = useRef<Record<number, Sighting>>({})

  const onSign = useCallback((h: Tracked, slowPace: boolean, gapM: number) => {
    const now = Date.now()
    const { id: classId, sure, aspect, hits } = h
    const info = SIGNS[classId]
    if (!info || isUnusedLimit(info)) return
    // semn văzut din lateral (cutie îngustă): e pentru altă stradă / ieșirea din benzinărie /
    // parcare, nu pentru noi. Un semn care ne privește e cam rotund în imagine (lățime ≈ înălțime).
    const stopLike = STOP_LIKE.has(classId)
    const minor = isMinorSign(classId, info)
    const minAspect = isLimitSign(info) ? LIMIT_MIN_ASPECT : stopLike || minor ? STOP_MIN_ASPECT : SIGN_MIN_ASPECT
    if (info.kind !== 'info' && !info.road && aspect < minAspect) return
    // în giratoriu / viraj sau la viteză mare, stop, cedează și ocolirile sunt ale altui drum
    const group: SignGroup = isLimitSign(info) ? 'limit' : stopLike ? 'stop' : minor ? 'minor' : 'other'
    const motion = ctxRef?.current?.motion
    if (motion && !fitsMotion(classId, group, motion)) return
    // de câte ori trebuie văzut:
    // - limitele: de 2 ori, de 3 dacă harta arată altceva (limitLooks);
    // - interdicțiile (cerc roșu) se confundă ușor între ele, iar autostrada / localitatea schimbă
    //   limita: de 2 ori dacă e clar, altfel de 3;
    // - stop / cedează și semnele „mărunte” (ocolire, treci pe oricare parte, panouri de pe
    //   insule și din giratorii) dădeau cele mai multe alarme false: de 3 ori;
    // - restul: niciodată dintr-un singur cadru.
    // - telefon lent, în mers: un semn clar are nevoie de o confirmare mai puțin (SLOW_PACE_MS).
    const usual = isLimitSign(info)
      ? 2
      : stopLike || minor
        ? 3
        : /interzis/i.test(info.label) || !!info.road
          ? sure
            ? 2
            : 3
          : 2
    const need =
      group === 'limit' ? limitLooks(info.limit ?? 0, ctxRef?.current?.map, slowPace, sure, gapM) : slowPace && sure ? Math.max(1, usual - 1) : usual
    if (hits < need) return
    // un 120 pe un drum județean sau un 50 de pe bretea, la 95 pe autostradă, nu devin limita noastră
    if (group === 'limit') {
      const why = decider.current.read(info.limit ?? 0, limitCtx())
      if (why !== 'ok') {
        const at = { at: now, odoM: odo() }
        const before = rejected.current[classId]
        rejected.current[classId] = at
        if (!sameSighting(before, now, at.odoM, !!motion))
          journalEvent(
            'info',
            why === 'step'
              ? tr('Semn ignorat: limită {kmh}, prea mică pentru drumul ăsta', { kmh: info.limit ?? 0 })
              : tr('Semn ignorat: limită {kmh}, nu se potrivește cu drumul', { kmh: info.limit ?? 0 }),
          )
        return
      }
    }
    const sign: RecognizedSign = { ...info, classId, at: now, since: now }
    // același indicator, văzut în continuare: doar îi reîmprospătăm ora, fără să-l anunțăm din nou
    const here = odo()
    const again = sameSighting(sightings.current.get(classId), now, here, !!motion)
    sightings.current.set(classId, { at: now, odoM: here })
    if (isLimitSign(info)) {
      const l = limitNow.current
      if (l && l.classId === classId) putLimit({ ...l, at: now })
      else putLimit(sign)
    } else {
      // panou de tip de drum (intrare / ieșire din localitate, autostradă...): limita de pe
      // indicatorul de dinainte se încheie, se aplică limita legală a noului tip de drum
      if (info.road) {
        const type = info.road
        setRoad((r) => (r && r.type === type ? { type, sign: { ...r.sign, at: now } } : { type, sign }))
        dropLimit()
      }
      if (info.endsLimit) dropLimit()
      const c = currentRef.current
      if (c && c.classId === classId) putCurrent({ ...c, at: now })
      else if (!again) {
        // semnul de dinainte abia a apărut: îl lăsăm să se vadă, apoi vine acesta
        if (c && now - c.since < TURN_SHOW_MS) {
          if (waiting.current.length < MAX_BOXES) waiting.current.push(sign)
        } else putCurrent(sign)
      }
    }
    // în ștampilă: o intrare pe semn nou (nu la fiecare cadru în care îl vedem)
    if (!again) pushSign(info.label)
  }, [ctxRef, dropLimit, putCurrent, putLimit])

  /** toate semnele dintr-un cadru (vezi AnalyzeResult.hits) */
  const onSigns = useCallback(
    (flat: number[]) => {
      const list: SignHit[] = []
      for (let i = 0; i + HIT_FIELDS <= flat.length; i += HIT_FIELDS) {
        const raw = SIGNS[flat[i]]
        if (!raw || isForeignSign(raw.mtsd)) continue
        // panoul luminos și limita temporară pe galben sunt tot limite: aceeași clasă, aceleași voturi
        const alias = aliasLimit(raw.mtsd)
        const aliasId = alias ? limitClassOf(alias) : -1
        const id = aliasId >= 0 ? aliasId : flat[i]
        const info = SIGNS[id]
        list.push({
          id,
          sure: flat[i + 1] === 1,
          aspect: flat[i + 2],
          cx: flat[i + 3],
          cy: flat[i + 4],
          size: flat[i + 5],
          W: flat[i + 6],
          H: flat[i + 7],
          limit: isLimitSign(info) || isUnusedLimit(info),
          panel: info.kind === 'info' || !!info.road,
        })
      }
      const motion = ctxRef?.current?.motion
      const kmh = motion?.speedKmh ?? null
      // între două analize (după ultimele statistici): pe telefoanele vechi poate trece peste o secundă
      const rate = statsRef.current?.rate ?? 0
      const paceMs = rate > 0 ? 1000 / rate : 0
      const slowPace = (paceMs > SLOW_PACE_MS && (kmh ?? 0) >= SLOW_PACE_MIN_KMH) || (paceMs * (kmh ?? 0)) / 3600 > FEW_LOOKS_M
      const keepMs = slowPace ? Math.max(CONFIRM_MS, paceMs * 2.5) : CONFIRM_MS
      const ours = tracks.current
        .push(Date.now(), list, kmh, motion?.turnDeg ?? 0, keepMs)
        .filter((h) => h.verdict === 'ok' || (h.verdict === 'wait' && slowPace && singleLook(h)))
        .sort((a, b) => b.size - a.size)
      // o singură limită pe cadru, cea mai apropiată; aceeași clasă de două ori: o dată
      const nearest = ours.find((h) => h.limit)
      const seen = new Set<number>()
      const gapM = (paceMs * (kmh ?? 0)) / 3600
      if (nearest) onSign(nearest, slowPace, gapM)
      for (const h of ours) {
        if (h.limit || seen.has(h.id)) continue
        seen.add(h.id)
        onSign(h, slowPace, gapM)
      }
    },
    [ctxRef, onSign],
  )

  // semnele expiră
  const showing = !!current || !!signLimit
  useEffect(() => {
    if (!showing) return
    const t = setInterval(() => {
      const now = Date.now()
      const c = currentRef.current
      if (waiting.current.length && (!c || now - c.since >= TURN_SHOW_MS)) {
        putCurrent({ ...waiting.current.shift()!, at: now, since: now })
      } else if (c && now - c.at > (STOP_LIKE.has(c.classId) || isMinorSign(c.classId, c) ? LOCAL_SHOW_MS : SHOW_MS)) {
        putCurrent(null)
      }
      // 30 după 300 m, restul după 1 km în localitate și 2 km în afara ei: rămâne harta sau limita legală
      if (limitNow.current && decider.current.tick(limitCtx())) putLimit(null)
    }, 1000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing])

  useEffect(() => {
    if (enabled) return
    putCurrent(null)
    dropLimit()
    decider.current.reset()
    setRoad(null)
    setDiagData(null)
    tracks.current.reset()
    sightings.current.clear()
    waiting.current = []
  }, [enabled, putCurrent, dropLimit])

  // ultima analiză reușită (pentru comutarea automată pe preview) și totalurile pentru Jurnal
  const lastOkAt = useRef(0)
  /** de când pică fiecare cadru (eroare la citire), fără nicio analiză reușită */
  const errSince = useRef(0)
  const totals = useRef({ n: 0, boxes: 0, hits: 0 })
  const onStats = useCallback(
    (rate: number, ms: number, frame: string, errors: number, lastError: string, boxes = 0, hits = 0) => {
      const now = Date.now()
      if (rate > 0) lastOkAt.current = now
      if (errors > 0 && rate === 0) {
        if (!errSince.current) errSince.current = now
      } else errSince.current = 0
      const tt = totals.current
      tt.n += Math.round(rate * (STATS_MS / 1000))
      tt.boxes += boxes
      tt.hits += hits
      // erorile scurte (comutarea camerei, re-legarea sesiunii) nu se arată: doar dacă țin peste 2,5 s
      const brief = errors > 0 && rate === 0 && now - errSince.current < 2500
      const st = { rate, ms, frame, errors: brief ? 0 : errors, lastError: brief ? '' : lastError, boxes, hits, at: now }
      statsRef.current = st
      setStats(st)
    },
    [],
  )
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
      // la schimbarea camerei sesiunea se re-leagă și ultimele cadre ajung deja închise: le sărim
      if (!frame.isValid || !detBox || !clsBox || !layout || t - (g.__signLast ?? 0) < intervalMs) {
        frame.dispose()
        return
      }
      g.__signLast = t
      let ok = false
      let err = ''
      let fdesc = ''
      let nb = 0
      let hit = false
      try {
        const fw = frame.width
        const fh = frame.height
        const stride = frame.bytesPerRow
        const pf = frame.pixelFormat
        const o = frame.orientation
        // descrierea cadrului înainte de citire: dacă citirea pică, eroarea spune ce fel de cadru era
        fdesc = `${fw}×${fh} ${o} ${pf} ${stride}B/rând`
        const buf = new Uint8Array(frame.getPixelBuffer())
        const bpp = pf === 'rgb-bgra-8-bit' || pf === 'rgb-rgba-8-bit' || stride >= fw * 4 ? 4 : 3
        // ordinea canalelor: BGRA are roșul pe poziția 2
        const ch = pf === 'rgb-bgra-8-bit' ? [2, 1, 0] : [0, 1, 2]
        const oi = o === 'right' ? 1 : o === 'down' ? 2 : o === 'left' ? 3 : 0
        const r = analyzePixels(buf, [fw, fh, stride, bpp, oi], ch, detBox.unbox(), clsBox.unbox(), layout, diag)
        nb = r.nb
        hit = r.best >= 0
        if (r.hits.length) scheduleOnRN(onSigns, r.hits)
        if (diag) scheduleOnRN(onDiag, r.diag, r.W / r.H)
        ok = true
      } catch (e) {
        // cadru invalid sau model nepotrivit: îl sărim, dar îl raportăm (indicator + diagnostic)
        err = `${String((e as Error)?.message ?? e)} [${fdesc}]`
      } finally {
        frame.dispose()
      }
      statsTick(t, ok, err, fdesc, onStats, nb, hit)
    },
  })

  // ---- Spate+Față: imaginea preview-ului din spate, analizată pe un runtime separat ----
  const runtime = useMemo(() => (src === 'preview' ? createWorkletRuntime({ name: 'signs-preview' }) : null), [src])
  const busy = useRef(false)
  const live = enabled && !!models && src === 'preview'
  useEffect(() => {
    if (!live || !runtime || !detBox || !clsBox || !layout) return
    let stop = false
    let timer: ReturnType<typeof setTimeout> | null = null
    // pauza se numără de la începutul analizei: una mai lungă decât pauza e urmată imediat de alta
    const gap = slow ? SLOW_INTERVAL_MS : PREVIEW_INTERVAL_MS
    let startedAt = Date.now()
    const done = () => {
      busy.current = false
    }
    const tick = async () => {
      if (stop) return
      const view = previewRef?.current
      // în fundal preview-ul stă pe ultima imagine
      if (view && AppState.currentState === 'active' && !holdRef.current && !busy.current && Date.now() - startedAt >= gap) {
        busy.current = true
        const t = Date.now()
        startedAt = t
        try {
          // Android: pixelii micșorați, direct; altfel (iPhone sau preview negăsit) poza preview-ului
          const px = await previewPixels(1280)
          const imgBox = px ? null : (NitroModules.box(await view.takeSnapshot()) as unknown as Boxed<Image>)
          const det = detBox
          const cls = clsBox
          const lay = layout
          const d = diag
          scheduleOnRuntime(runtime, () => {
            'worklet'
            let ok = false
            let err = ''
            let fdesc = ''
            let nb = 0
            let hit = false
            try {
              let raw: { buffer: Uint8Array; width: number; height: number }
              let fmt = 'RGBA'
              if (px) raw = { buffer: px.rgba, width: px.width, height: px.height }
              else {
                let im = imgBox!.unbox()
                // cel mult 1280 pe latura lungă: destul pentru semne, mai rapid de citit
                const k = Math.min(1, 1280 / Math.max(im.width, im.height))
                if (k < 1) im = im.resize(Math.round(im.width * k), Math.round(im.height * k))
                const d = im.toRawPixelData()
                fmt = d.pixelFormat as string
                raw = { buffer: new Uint8Array(d.buffer), width: d.width, height: d.height }
              }
              const bpp = fmt.length
              const ch = [fmt.indexOf('R'), fmt.indexOf('G'), fmt.indexOf('B')]
              fdesc = `preview ${raw.width}×${raw.height} ${fmt}`
              const r = analyzePixels(
                raw.buffer,
                [raw.width, raw.height, raw.width * bpp, bpp, 0],
                ch,
                det.unbox(),
                cls.unbox(),
                lay,
                d,
              )
              nb = r.nb
              hit = r.best >= 0
              if (r.hits.length) scheduleOnRN(onSigns, r.hits)
              if (d) scheduleOnRN(onDiag, r.diag, r.W / r.H)
              ok = true
            } catch (e) {
              err = String((e as Error)?.message ?? e)
            }
            statsTick(t, ok, err, fdesc, onStats, nb, hit)
            scheduleOnRN(done)
          })
        } catch (e) {
          // preview-ul nu e gata încă (pornire, schimbare de mod): încercăm din nou
          busy.current = false
          onStats(0, 0, '', 1, tr('preview: {0}', { 0: (e as Error).message ?? e }), 0, 0)
        }
      }
      timer = setTimeout(tick, PREVIEW_POLL_MS)
    }
    timer = setTimeout(tick, PREVIEW_POLL_MS)
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [live, runtime, detBox, clsBox, layout, diag, previewRef, onSigns, onDiag, onStats, slow])

  const active = enabled && !!models
  const output: CameraOutput | null = active && src === 'frames' ? frameOutput : null

  // ---- comutarea automată: 10 s cu aplicația în față și nicio analiză reușită din cadrele camerei ----
  useEffect(() => {
    if (!active || src !== 'frames') return
    let since = Date.now()
    const t = setInterval(() => {
      const now = Date.now()
      if (AppState.currentState !== 'active' || holdRef.current) {
        since = now
        return
      }
      // cadrele vin, dar nu se pot citi (eroare la fiecare): trecem după 6 s, nu după 10
      // (comutarea camerei dă erori ~1–2 s, apoi își revine singură)
      const failing = errSince.current > 0 && now - errSince.current >= 6000
      if (!failing && now - Math.max(since, lastOkAt.current) < FALLBACK_MS) return
      setFallback(true)
      journalEvent(
        'sign',
        failing
          ? tr('Semne: cadrele camerei nu se pot citi ({0}), se folosește imaginea de previzualizare', { 0: statsRef.current?.lastError ?? '?' })
          : tr('Semne: camera nu furnizează cadre pentru analiză, se folosește imaginea de previzualizare'),
        1,
      )
      notify(tr('Semne: se analizează imaginea de pe ecran (camera nu furnizează cadre separate)'), 'info')
    }, 2000)
    return () => clearInterval(t)
  }, [active, src])
  useEffect(() => {
    if (!enabled) setFallback(false)
  }, [enabled])

  // ---- Jurnal: o linie la 10 minute, ca să vedem după drum ce a văzut detectorul ----
  useEffect(() => {
    if (!active) return
    totals.current = { n: 0, boxes: 0, hits: 0 }
    const t = setInterval(() => {
      const x = totals.current
      journalEvent(
        'sign',
        tr('Semne ({0}): {n} analize, {boxes} detecții, {hits} semne recunoscute în 10 min', { 0: src === 'frames' ? tr('cadre') : 'preview', n: x.n, boxes: x.boxes, hits: x.hits }),
      )
      totals.current = { n: 0, boxes: 0, hits: 0 }
    }, 10 * 60_000)
    return () => clearInterval(t)
  }, [active, src])

  // limita afișată: cea de pe indicator, altfel cea legală pentru tipul de drum (după țară)
  const country = ctxRef?.current?.country
  const limit = useMemo<RecognizedSign | null>(() => {
    if (signLimit) return signLimit
    if (!road) return null
    const kmh = defaultLimit(country, road.type)
    const lc = kmh ? limitClassOf(kmh) : -1
    if (lc < 0) return null
    return { ...SIGNS[lc], classId: lc, at: road.sign.at, since: road.sign.since, implied: true }
  }, [signLimit, road, country])
  /** harta arată alt tip de drum (localitate, autostradă...): panoul și limita de dinainte se încheie */
  const mapChanged = useCallback(() => {
    const m = ctxRef?.current?.map
    if (!m) return
    const zone = zoneOfMap(m)
    const before = decider.current.roadZone
    const late = decider.current.road(limitCtx())
    if (before && before !== zone && roadRef.current && zoneOfPanel(roadRef.current) !== zone) setRoad(null)
    if (late) {
      // semn refuzat pe autostradă, dar harta arată acum bretelea: era al ei
      const lc = limitClassOf(late)
      const now = Date.now()
      if (lc >= 0) putLimit({ ...SIGNS[lc], classId: lc, at: now, since: now })
    } else if (!decider.current.kmh && limitNow.current) putLimit(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxRef, putLimit])

  /**
   * Harta spune că am trecut pe alt drum: dacă am și virat, limita citită a rămas pe drumul vechi
   * (se încheie la intersecție) și se arată cea din hartă. Fără viraj e același drum, împărțit în bucăți.
   */
  const leftRoad = useCallback(() => {
    if ((ctxRef?.current?.motion?.turnDeg ?? 0) < LEFT_ROAD_DEG) return
    // o limită văzută chiar acum e deja a drumului nou
    const l = limitNow.current
    if (l && Date.now() - l.at > CONFIRM_MS) dropLimit()
  }, [ctxRef, dropLimit])

  return { output, current, limit, road: road?.type ?? null, mapChanged, leftRoad, active, modelStatus, loadError, stats, diag: diagData, source: src }
}

/**
 * Autotest din Setări: modelul de pe telefon, pe un cadru din trafic inclus în aplicație (trecere de
 * pietoni, la 1 s din clipul de test), cu exact aceeași analiză ca pe cadrele camerei.
 * Dacă aici iese bine și pe drum nu, problema e la imaginea primită de la cameră, nu la model.
 */
export async function selfTestSigns(): Promise<{ ok: boolean; text: string }> {
  const t0 = Date.now()
  try {
    const [det, cls] = await Promise.all([
      loadTensorflowModel({ url: detectorFile().uri }, []),
      loadTensorflowModel({ url: classifierFile().uri }, []),
    ])
    const inShape = det.inputs[0]?.shape ?? []
    const outShape = det.outputs[0]?.shape ?? []
    const nchw = inShape[1] === 3
    const chFirst = outShape[1] < outShape[2]
    const layout = [
      nchw ? inShape[2] : inShape[1],
      nchw ? 1 : 0,
      chFirst ? 1 : 0,
      chFirst ? outShape[1] : outShape[2],
      chFirst ? outShape[2] : outShape[1],
    ]
    const img = await loadImage(require('../../assets/signs/test-frame.jpg'))
    const raw = img.toRawPixelData()
    const fmt = raw.pixelFormat as string
    const bpp = fmt.length
    const ch = [fmt.indexOf('R'), fmt.indexOf('G'), fmt.indexOf('B')]
    const t1 = Date.now()
    const r = analyzePixels(
      new Uint8Array(raw.buffer),
      [raw.width, raw.height, raw.width * bpp, bpp, 0],
      ch,
      det,
      cls,
      layout,
      true,
    )
    const ms = Date.now() - t1
    const found: string[] = []
    for (let i = 0; i + 8 <= r.diag.length; i += 8) {
      const id = r.diag[i + 5]
      if (r.diag[i + 7] === 1) found.push(`${SIGNS[id]?.label ?? `#${id}`} ${Math.round(r.diag[i + 6] * 100)}%`)
    }
    const shapes = tr('detector {0} → {1}', { 0: inShape.join('×'), 1: outShape.join('×') })
    if (r.best < 0)
      return {
        ok: false,
        text: tr('Modelul NU a găsit semnul de pe imaginea de test ({nb} detecții). {shapes}, {width}×{height} {fmt}, {ms} ms.', { nb: r.nb, shapes, width: raw.width, height: raw.height, fmt, ms }),
      }
    return {
      ok: true,
      text: tr('Modelul funcționează: {0}. O analiză durează {ms} ms (încărcare {1} ms).', { 0: found.join(', '), ms, 1: t1 - t0 }),
    }
  } catch (e) {
    return { ok: false, text: tr('Autotestul a eșuat: {0}', { 0: (e as Error).message ?? e }) }
  }
}
