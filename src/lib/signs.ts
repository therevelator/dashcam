import type { RoadType } from './trafficRules'
import { Directory, File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'
import { MTSD_RO } from './signsRo'

/**
 * Recunoașterea semnelor de circulație: modelul local și ce știm despre semne.
 *
 * Modelul are două părți, antrenate în CI (.github/workflows/signs-model.yml):
 * - detectorul (YOLOv8n, o clasă: „semn”) găsește semnele în cadru;
 * - clasificatorul (CNN pe GTSRB) spune ce semn e, din decupajul de 32×32.
 * Nu stă în APK: se descarcă o singură dată din release-ul `signs-model-v1` când pornești
 * funcția din Setări. După asta totul merge pe telefon, fără internet.
 */

/** versiunea modelului cerută de aplicație: un model mai vechi de pe telefon se înlocuiește singur */
export const MODEL_VERSION = 3
const releaseUrl = (v: number) => `https://github.com/therevelator/dashcam/releases/download/signs-model-v${v}`
const FILES = ['sign-detector.tflite', 'sign-classifier.tflite', 'signs-model.json'] as const

const dir = new Directory(Paths.document, 'signs-model')
export const detectorFile = () => new File(dir, 'sign-detector.tflite')
export const classifierFile = () => new File(dir, 'sign-classifier.tflite')

/** indicele clasei „nu e semn” din clasificator */
export const BACKGROUND_CLASS = 43

export interface SignInfo {
  label: string
  /** tipul semnului, pentru pictograma generică a claselor fără desen propriu (MTSD) */
  kind?: 'reg' | 'warn' | 'info' | 'comp'
  /** limita de viteză, km/h (doar pentru semnele de limită) */
  limit?: number
  /** semnul anulează limita curentă (sfârșit de limită / de restricții) */
  endsLimit?: boolean
  /** panou de tip de drum: după el se aplică limita legală a țării pentru tipul ăsta */
  road?: RoadType
  /** eticheta Mapillary (clasele 74+) */
  mtsd?: string
}

/**
 * Clasele modelului (index = clasa): 0–42 GTSRB (antrenate pe poze reale), 43 = „nu e semn”,
 * 44+ semne europene care lipsesc din GTSRB, antrenate pe semne sintetice (tools/signs-model/synth.py).
 * Pictogramele sunt în assets/signs/<clasă>.png (tools/sign-icons/make_icons.py).
 */
export const SIGNS: SignInfo[] = [
  { label: 'Limită 20', limit: 20 },
  { label: 'Limită 30', limit: 30 },
  { label: 'Limită 50', limit: 50 },
  { label: 'Limită 60', limit: 60 },
  { label: 'Limită 70', limit: 70 },
  { label: 'Limită 80', limit: 80 },
  { label: 'Sfârșit limită 80', endsLimit: true },
  { label: 'Limită 100', limit: 100 },
  { label: 'Limită 120', limit: 120 },
  { label: 'Depășire interzisă' },
  { label: 'Depășire interzisă camioane' },
  { label: 'Prioritate la intersecție' },
  { label: 'Drum cu prioritate' },
  { label: 'Cedează trecerea' },
  { label: 'Stop' },
  { label: 'Accesul interzis vehiculelor' },
  { label: 'Acces interzis camioane' },
  { label: 'Accesul interzis' },
  { label: 'Atenție, pericol' },
  { label: 'Curbă la stânga' },
  { label: 'Curbă la dreapta' },
  { label: 'Curbe succesive' },
  { label: 'Drum denivelat' },
  { label: 'Drum alunecos' },
  { label: 'Drum îngustat' },
  { label: 'Lucrări' },
  { label: 'Semafor' },
  { label: 'Trecere de pietoni' },
  { label: 'Atenție, copii' },
  { label: 'Bicicliști' },
  { label: 'Polei' },
  { label: 'Animale sălbatice' },
  { label: 'Sfârșitul restricțiilor', endsLimit: true },
  { label: 'Obligatoriu dreapta' },
  { label: 'Obligatoriu stânga' },
  { label: 'Obligatoriu înainte' },
  { label: 'Înainte sau dreapta' },
  { label: 'Înainte sau stânga' },
  { label: 'Ocolire prin dreapta' },
  { label: 'Ocolire prin stânga' },
  { label: 'Sens giratoriu' },
  { label: 'Sfârșit depășire interzisă' },
  { label: 'Sfârșit depășire interzisă camioane' },
  // 43: clasa „nu e semn” (nu se afișează niciodată)
  { label: '—' },
  { label: 'Limită 40', limit: 40 },
  { label: 'Limită 90', limit: 90 },
  { label: 'Limită 130', limit: 130 },
  { label: 'Oprire interzisă' },
  { label: 'Staționare interzisă' },
  { label: 'Sens unic' },
  { label: 'Trecere pentru pietoni' },
  { label: 'Parcare' },
  { label: 'Intrare în localitate', limit: 50, road: 'urban' },
  { label: 'Ieșire din localitate', endsLimit: true, road: 'rural' },
  { label: 'Limită 10', limit: 10 },
  { label: 'Limită 110', limit: 110 },
  { label: 'Întoarcerea interzisă' },
  { label: 'Virajul la stânga interzis' },
  { label: 'Virajul la dreapta interzis' },
  { label: 'Sfârșitul drumului cu prioritate' },
  { label: 'Prioritate față de sensul opus' },
  { label: 'Prioritate pentru sensul opus' },
  { label: 'Drum fără ieșire' },
  { label: 'Autostradă', limit: 130, road: 'motorway' },
  { label: 'Sfârșit de autostradă', endsLimit: true, road: 'rural' },
  { label: 'Interzis peste 3,5 t' },
  { label: 'Accesul interzis pietonilor' },
  { label: 'Accesul interzis bicicletelor' },
  { label: 'Pistă pentru biciclete' },
  { label: 'Stație de autobuz' },
  { label: 'Trecere la nivel cu calea ferată' },
  { label: 'Animale domestice' },
  { label: 'Pantă periculoasă' },
  { label: 'Circulație în ambele sensuri' },
]

/** semnul de limită pentru o valoare (ex. 50 -> clasa „Limită 50”), pentru pictogramă */
export function limitClassOf(kmh: number): number {
  return SIGNS.findIndex((x) => x.limit === kmh && x.label.startsWith('Limită'))
}

/** semnul e chiar o limită de viteză (nu localitate / autostradă, care doar implică o limită) */
export const isLimitSign = (info: SignInfo | undefined) => !!info?.limit && info.label.startsWith('Limită')

// ---- starea modelului (descărcat / se descarcă / eroare) ----

export type ModelStatus =
  | { state: 'missing' }
  | { state: 'downloading' }
  /** version = versiunea de pe telefon; updating = se descarcă în fundal una nouă (cea veche merge) */
  | { state: 'ready'; version: number; updating?: boolean }
  | { state: 'error'; message: string }

const present = () => {
  try {
    return detectorFile().exists && classifierFile().exists
  } catch {
    return false
  }
}

/** versiunea modelului de pe telefon (din signs-model.json; fără fișier = 1) */
export function localModelVersion(): number {
  try {
    const f = new File(dir, 'signs-model.json')
    if (!f.exists) return 1
    return Number(JSON.parse(f.textSync()).version) || 1
  } catch {
    return 1
  }
}

/**
 * Clasele 74+ vin din modelul descărcat (signs-model.json → extra, din Mapillary): le adăugăm la
 * SIGNS când se încarcă modelul. Nu au pictogramă desenată: aplicația le arată generic, după tip.
 */
export const BUILTIN_CLASSES = 74
/**
 * Ce înseamnă pentru limită o clasă Mapillary:
 * - limitele electronice (ex. „led-100”) sunt tot limite;
 * - panourile „complementary--maximum-speed-limit-*” sunt viteze RECOMANDATE (galbene, din SUA),
 *   iar 5/15/25/35/45/55/65/75 nu există în Europa: le arătăm, dar nu schimbă limita;
 * - sfârșit de localitate / drum expres / zonă rezidențială schimbă tipul drumului.
 */
const NOT_EU_LIMITS = new Set([5, 15, 25, 35, 45, 55, 65, 75])
function extraRules(mtsd: string, limit?: number): Partial<SignInfo> {
  if (mtsd.startsWith('complementary--')) return {}
  const led = mtsd.match(/speed-limit-led-(\d+)/)
  const kmh = limit ?? (led ? Number(led[1]) : undefined)
  const out: Partial<SignInfo> = kmh && !NOT_EU_LIMITS.has(kmh) ? { limit: kmh } : {}
  if (mtsd === 'information--end-of-built-up-area') return { ...out, endsLimit: true, road: 'rural' }
  if (mtsd === 'information--built-up-area') return { ...out, road: 'urban' }
  if (mtsd === 'information--limited-access-road') return { ...out, road: 'expressway' }
  if (mtsd === 'information--end-of-limited-access-road') return { ...out, endsLimit: true, road: 'rural' }
  if (mtsd === 'information--motorway') return { ...out, road: 'motorway' }
  if (mtsd === 'information--end-of-motorway') return { ...out, endsLimit: true, road: 'rural' }
  if (mtsd === 'information--living-street') return { ...out, road: 'living' }
  if (mtsd === 'information--end-of-living-street') return { ...out, endsLimit: true, road: 'urban' }
  if (/^regulatory--end-of-(maximum-speed-limit|speed-limit-zone)/.test(mtsd)) return { ...out, endsLimit: true }
  return out
}

function applyExtras() {
  SIGNS.length = BUILTIN_CLASSES
  try {
    const f = new File(dir, 'signs-model.json')
    if (!f.exists) return
    const extra = JSON.parse(f.textSync()).extra as
      | { label: string; kind?: SignInfo['kind']; limit?: number; mtsd?: string }[]
      | undefined
    const used = new Set(SIGNS.map((x) => x.label))
    for (const e of extra ?? []) {
      let label = (e.mtsd && MTSD_RO[e.mtsd]) || e.label
      if (used.has(label)) label = `${label} (${SIGNS.length})`
      used.add(label)
      SIGNS.push({ label, kind: e.kind, mtsd: e.mtsd, ...extraRules(e.mtsd ?? '', e.limit) })
    }
  } catch {}
}
applyExtras()

let status: ModelStatus = present() ? { state: 'ready', version: localModelVersion() } : { state: 'missing' }
const listeners = new Set<() => void>()
const setStatus = (s: ModelStatus) => {
  status = s
  listeners.forEach((l) => l())
}

export function useSignsModelStatus(): ModelStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => status,
  )
}

/**
 * Descarcă modelul (o singură dată). Fișierele vechi se înlocuiesc doar dacă au venit toate.
 * `quiet`: actualizare în fundal; modelul vechi rămâne folosit, iar la eșec nu se schimbă nimic.
 */
export async function downloadSignsModel(quiet = false): Promise<boolean> {
  if (status.state === 'downloading' || (status.state === 'ready' && status.updating)) return false
  const before = status
  if (quiet && before.state === 'ready') setStatus({ ...before, updating: true })
  else setStatus({ state: 'downloading' })
  const tmp = new Directory(Paths.cache, `signs-model-${Date.now()}`)
  try {
    tmp.create({ intermediates: true })
    // versiunea nouă; dacă nu e publicată încă și n-avem niciun model, luăm v1 ca să meargă ceva
    // în fundal: doar versiuni mai noi decât cea de pe telefon
    const have = before.state === 'ready' ? before.version : 0
    const versions: number[] = []
    for (let v = MODEL_VERSION; v >= 1; v--) if (!quiet || v > have) versions.push(v)
    let lastErr: unknown = null
    for (const v of versions) {
      try {
        for (const name of FILES) {
          const dest = new File(tmp, name)
          if (dest.exists) dest.delete()
          const f = await File.downloadFileAsync(`${releaseUrl(v)}/${name}`, dest)
          if (!f.exists || (f.size ?? 0) < 64) throw new Error(`${name} e gol`)
        }
        lastErr = null
        break
      } catch (e) {
        lastErr = e
      }
    }
    if (lastErr) throw lastErr
    if (!dir.exists) dir.create({ intermediates: true })
    for (const name of FILES) {
      const dest = new File(dir, name)
      if (dest.exists) dest.delete()
      new File(tmp, name).move(dest)
    }
    applyExtras()
    setStatus({ state: 'ready', version: localModelVersion() })
    return true
  } catch (e) {
    if (quiet && before.state === 'ready') {
      setStatus({ ...before, updating: false })
      return false
    }
    const msg = (e as Error).message ?? String(e)
    setStatus({
      state: 'error',
      message: /404|not found/i.test(msg) ? 'Modelul nu e publicat încă (rulează workflow-ul „Model semne”).' : msg,
    })
    return false
  } finally {
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
  }
}

export function deleteSignsModel() {
  try {
    if (dir.exists) dir.delete()
  } catch {}
  applyExtras()
  setStatus({ state: 'missing' })
}

export function signsModelSize(): number {
  try {
    return (detectorFile().size ?? 0) + (classifierFile().size ?? 0)
  } catch {
    return 0
  }
}

let updateTried = false
/** Model vechi pe telefon: încearcă o dată pe pornire să-l înlocuiască în fundal cu versiunea nouă. */
export function updateSignsModelIfOld() {
  if (updateTried || status.state !== 'ready' || status.version >= MODEL_VERSION) return
  updateTried = true
  void downloadSignsModel(true)
}
