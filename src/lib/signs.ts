import type { RoadType } from './trafficRules'
import { STOP_CLASS, YIELD_CLASS } from './signFilter'
import { Directory, File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'
import { MTSD_RO } from './signsRo'
import { N_, t } from '../i18n'
import { notify } from './events'
import { modelCheck, newestModelVersion } from './modelUpdates'

/**
 * Recunoașterea semnelor de circulație: modelul local și ce știm despre semne.
 *
 * Modelul are două părți, antrenate în CI (.github/workflows/signs-model-europe.yml):
 * - detectorul (YOLOX Nano, Apache 2.0, o clasă: „semn”) găsește semnele în cadru;
 * - clasificatorul (CNN pe GTSRB) spune ce semn e, din decupajul de 32×32.
 * Nu stă în APK: se descarcă o singură dată din release-ul `signs-model-vN` când pornești
 * funcția din Setări. După asta totul merge pe telefon, fără internet.
 */

/** cea mai mică versiune dorită; ce e publicat după ea se găsește la pornire (checkSignsModel) */
// v6 = YOLOX, pe poze reale. Cele dinainte aveau un detector cu altă licență (AGPL): nu se mai descarcă
export const MODEL_VERSION = 6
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
  { label: N_('Limită 20'), limit: 20 },
  { label: N_('Limită 30'), limit: 30 },
  { label: N_('Limită 50'), limit: 50 },
  { label: N_('Limită 60'), limit: 60 },
  { label: N_('Limită 70'), limit: 70 },
  { label: N_('Limită 80'), limit: 80 },
  { label: N_('Sfârșit limită 80'), endsLimit: true },
  { label: N_('Limită 100'), limit: 100 },
  { label: N_('Limită 120'), limit: 120 },
  { label: N_('Depășire interzisă') },
  { label: N_('Depășire interzisă camioane') },
  { label: N_('Prioritate la intersecție') },
  { label: N_('Drum cu prioritate') },
  { label: N_('Cedează trecerea') },
  { label: N_('Stop') },
  { label: N_('Accesul interzis vehiculelor') },
  { label: N_('Acces interzis camioane') },
  { label: N_('Accesul interzis') },
  { label: N_('Atenție, pericol') },
  { label: N_('Curbă la stânga') },
  { label: N_('Curbă la dreapta') },
  { label: N_('Curbe succesive') },
  { label: N_('Drum denivelat') },
  { label: N_('Drum alunecos') },
  { label: N_('Drum îngustat') },
  { label: N_('Lucrări') },
  { label: N_('Semafor') },
  { label: N_('Trecere de pietoni') },
  { label: N_('Atenție, copii') },
  { label: N_('Bicicliști') },
  { label: N_('Polei') },
  { label: N_('Animale sălbatice') },
  { label: N_('Sfârșitul restricțiilor'), endsLimit: true },
  { label: N_('Obligatoriu dreapta') },
  { label: N_('Obligatoriu stânga') },
  { label: N_('Obligatoriu înainte') },
  { label: N_('Înainte sau dreapta') },
  { label: N_('Înainte sau stânga') },
  { label: N_('Ocolire prin dreapta') },
  { label: N_('Ocolire prin stânga') },
  { label: N_('Sens giratoriu') },
  { label: N_('Sfârșit depășire interzisă') },
  { label: N_('Sfârșit depășire interzisă camioane') },
  // 43: clasa „nu e semn” (nu se afișează niciodată)
  { label: '—' },
  { label: N_('Limită 40'), limit: 40 },
  { label: N_('Limită 90'), limit: 90 },
  { label: N_('Limită 130'), limit: 130 },
  { label: N_('Oprire interzisă') },
  { label: N_('Staționare interzisă') },
  { label: N_('Sens unic') },
  { label: N_('Trecere pentru pietoni') },
  { label: N_('Parcare') },
  { label: N_('Intrare în localitate'), limit: 50, road: 'urban' },
  { label: N_('Ieșire din localitate'), endsLimit: true, road: 'rural' },
  { label: N_('Limită 10'), limit: 10 },
  { label: N_('Limită 110'), limit: 110 },
  { label: N_('Întoarcerea interzisă') },
  { label: N_('Virajul la stânga interzis') },
  { label: N_('Virajul la dreapta interzis') },
  { label: N_('Sfârșitul drumului cu prioritate') },
  { label: N_('Prioritate față de sensul opus') },
  { label: N_('Prioritate pentru sensul opus') },
  { label: N_('Drum fără ieșire') },
  { label: N_('Autostradă'), limit: 130, road: 'motorway' },
  { label: N_('Sfârșit de autostradă'), endsLimit: true, road: 'rural' },
  { label: N_('Interzis peste 3,5 t') },
  { label: N_('Accesul interzis pietonilor') },
  { label: N_('Accesul interzis bicicletelor') },
  { label: N_('Pistă pentru biciclete') },
  { label: N_('Stație de autobuz') },
  { label: N_('Trecere la nivel cu calea ferată') },
  { label: N_('Animale domestice') },
  { label: N_('Pantă periculoasă') },
  { label: N_('Circulație în ambele sensuri') },
]

/** semnul de limită pentru o valoare (ex. 50 -> clasa „Limită 50”), pentru pictogramă */
export function limitClassOf(kmh: number): number {
  return SIGNS.findIndex((x) => x.limit === kmh && x.label.startsWith('Limită'))
}

/** semnul e chiar o limită de viteză (nu localitate / autostradă, care doar implică o limită) */
export const isLimitSign = (info: SignInfo | undefined) => !!info?.limit && info.label.startsWith('Limită')

/** cedează trecerea, stop */
export const STOP_LIKE = new Set([YIELD_CLASS, STOP_CLASS])
/**
 * ocolire prin dreapta / stânga (GTSRB) și „circulație în ambele sensuri” (73): apar pe insulele
 * din giratorii și la intersecții, unde nu ne privesc, și ieșeau des din nimic
 */
const MINOR_BUILTIN = new Set([38, 39, 73])
/** semne mărunte: ocolire, treci pe oricare parte, panouri complementare (insule, giratorii) */
export function isMinorSign(id: number, info: SignInfo): boolean {
  if (MINOR_BUILTIN.has(id)) return true
  const m = info.mtsd ?? ''
  return /pass-|keep-(left|right)|either-side|^complementary--/.test(m)
}
/** stop, cedează și semnele mărunte țin doar de locul lor: după atât nu mai au ce căuta pe ecran, nici în overlay */
export const LOCAL_SHOW_MS = 12_000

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
 *   iar 5/15/25/35/45/55/65/75 nu sunt limite de drum la noi: nu schimbă limita și nu se anunță
 *   (vezi isUnusedLimit), altfel apăreau ca a doua limită lângă cea reală;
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
 * `newest`: versiunea găsită de checkSignsModel (altfel o căutăm aici).
 */
export async function downloadSignsModel(quiet = false, newest = 0): Promise<boolean> {
  if (status.state === 'downloading' || (status.state === 'ready' && status.updating)) return false
  const before = status
  if (quiet && before.state === 'ready') setStatus({ ...before, updating: true })
  else setStatus({ state: 'downloading' })
  const tmp = new Directory(Paths.cache, `signs-model-${Date.now()}`)
  try {
    tmp.create({ intermediates: true })
    // de la cea mai nouă în jos, până la MODEL_VERSION
    // în fundal: doar versiuni mai noi decât cea de pe telefon
    const have = before.state === 'ready' ? before.version : 0
    const versions: number[] = []
    // fără răspuns la căutare rămâne versiunea știută de aplicație
    const top =
      newest ||
      (await newestModelVersion(MODEL_VERSION, (v) => `${releaseUrl(v)}/signs-model.json`).catch(() => MODEL_VERSION))
    for (let v = top; v >= MODEL_VERSION; v--) if (!quiet || v > have) versions.push(v)
    let lastErr: unknown = null
    for (const v of versions) {
      try {
        for (const name of FILES) {
          const dest = new File(tmp, name)
          if (dest.exists) dest.delete()
          const f = await File.downloadFileAsync(`${releaseUrl(v)}/${name}`, dest)
          if (!f.exists || (f.size ?? 0) < 64) throw new Error(t('{name} e gol', { name }))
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
      new File(tmp, name).moveSync(dest)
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
      message: /404|not found/i.test(msg) ? t('Modelul nu e publicat încă (rulează workflow-ul „Model semne”).') : msg,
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

/**
 * La pornirea aplicației: dacă e publicat un model mai nou decât cel de pe telefon, îl ia în fundal.
 * Cel vechi merge până vine tot cel nou. Fără model pe telefon (prima descărcare a picat, de obicei
 * fără internet) îl ia de la capăt. Se cheamă doar cu semnele pornite.
 */
export const checkSignsModel = modelCheck(async () => {
  // o descărcare e deja pe drum: ne uităm din nou peste câteva minute dacă a ieșit
  // i18n-ignore: nu ajunge pe ecran
  if (status.state === 'downloading') throw new Error('se descarcă')
  if (status.state !== 'ready') {
    if (!(await downloadSignsModel())) throw new Error(t('descărcare eșuată'))
    return
  }
  if (status.updating) return
  const have = status.version
  const newest = await newestModelVersion(Math.max(have, MODEL_VERSION - 1), (v) => `${releaseUrl(v)}/signs-model.json`)
  if (newest <= have || newest < MODEL_VERSION) return
  if (!(await downloadSignsModel(true, newest))) throw new Error(t('descărcare eșuată'))
  notify(t('Model nou de semne: v{version}', { version: localModelVersion() }))
})
