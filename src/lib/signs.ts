import { Directory, File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'

/**
 * Recunoașterea semnelor de circulație: modelul local și ce știm despre semne.
 *
 * Modelul are două părți, antrenate în CI (.github/workflows/signs-model.yml):
 * - detectorul (YOLOv8n, o clasă: „semn”) găsește semnele în cadru;
 * - clasificatorul (CNN pe GTSRB) spune ce semn e, din decupajul de 32×32.
 * Nu stă în APK: se descarcă o singură dată din release-ul `signs-model-v1` când pornești
 * funcția din Setări. După asta totul merge pe telefon, fără internet.
 */

const RELEASE_URL = 'https://github.com/therevelator/dashcam/releases/download/signs-model-v1'
const FILES = ['sign-detector.tflite', 'sign-classifier.tflite', 'signs-model.json'] as const

const dir = new Directory(Paths.document, 'signs-model')
export const detectorFile = () => new File(dir, 'sign-detector.tflite')
export const classifierFile = () => new File(dir, 'sign-classifier.tflite')

/** indicele clasei „nu e semn” din clasificator */
export const BACKGROUND_CLASS = 43

export interface SignInfo {
  label: string
  /** limita de viteză, km/h (doar pentru semnele de limită) */
  limit?: number
  /** semnul anulează limita curentă (sfârșit de limită / de restricții) */
  endsLimit?: boolean
}

/** Cele 43 de clase GTSRB (semne europene, aceleași ca în România), cu nume pe scurt. */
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
]

// ---- starea modelului (descărcat / se descarcă / eroare) ----

export type ModelStatus =
  | { state: 'missing' }
  | { state: 'downloading' }
  | { state: 'ready' }
  | { state: 'error'; message: string }

const present = () => {
  try {
    return detectorFile().exists && classifierFile().exists
  } catch {
    return false
  }
}

let status: ModelStatus = present() ? { state: 'ready' } : { state: 'missing' }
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

/** Descarcă modelul (o singură dată). Fișierele vechi se înlocuiesc doar dacă au venit toate. */
export async function downloadSignsModel(): Promise<boolean> {
  if (status.state === 'downloading') return false
  setStatus({ state: 'downloading' })
  const tmp = new Directory(Paths.cache, `signs-model-${Date.now()}`)
  try {
    tmp.create({ intermediates: true })
    for (const name of FILES) {
      const f = await File.downloadFileAsync(`${RELEASE_URL}/${name}`, new File(tmp, name))
      if (!f.exists || (f.size ?? 0) < 64) throw new Error(`${name} e gol`)
    }
    if (!dir.exists) dir.create({ intermediates: true })
    for (const name of FILES) {
      const dest = new File(dir, name)
      if (dest.exists) dest.delete()
      new File(tmp, name).move(dest)
    }
    setStatus({ state: 'ready' })
    return true
  } catch (e) {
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
  setStatus({ state: 'missing' })
}

export function signsModelSize(): number {
  try {
    return (detectorFile().size ?? 0) + (classifierFile().size ?? 0)
  } catch {
    return 0
  }
}
