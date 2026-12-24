import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { toPath } from './storage-paths'
import { t } from '../i18n'
import { modelCheck, newestModelVersion } from './modelUpdates'

/**
 * Detectorul de numere de înmatriculare pentru „Blur numere” (YOLOv8n, o clasă).
 * Antrenat în CI (.github/workflows/plates-model.yml) și publicat în release-uri `plates-model-vN`.
 * Se descarcă singur la primul blur; după asta totul merge pe telefon, fără internet.
 *
 * v2: aceeași rețea ca v1, cuantizată INT8 (~3,5 MB, de câteva ori mai rapidă pe procesor, aceleași
 * numere găsite pe clipurile de test). Dacă v2 nu se poate lua, merge v1;
 * fără niciunul (fără internet), blur-ul cade pe varianta veche cu recunoaștere de text.
 * Versiunile publicate după v2 se găsesc la pornirea aplicației (checkPlatesModel).
 */
const base = (v: number) => `https://github.com/therevelator/dashcam/releases/download/plates-model-v${v}`
const MODELS = [
  { v: 2, url: `${base(2)}/plate-detector-int8.tflite`, file: 'plate-detector-v2-int8.tflite' },
  { v: 1, url: `${base(1)}/plate-detector.tflite`, file: 'plate-detector.tflite' },
]
const dir = new Directory(Paths.document, 'plates-model')

let pending: Promise<string | null> | null = null

const intFile = (v: number) => `plate-detector-v${v}-int8.tflite`

/** versiunea INT8 cea mai nouă de pe telefon; 0 = niciuna */
function localVersion(): number {
  try {
    if (!dir.exists) return 0
    return Math.max(0, ...dir.list().map((f) => (present(f.name) ? Number(/^plate-detector-v(\d+)-int8\.tflite$/.exec(f.name)?.[1] ?? 0) : 0)))
  } catch {
    return 0
  }
}

const present = (name: string) => {
  try {
    const f = new File(dir, name)
    return f.exists && (f.size ?? 0) > 100_000 ? toPath(f.uri) : null
  } catch {
    return null
  }
}

async function download(url: string, name: string): Promise<string | null> {
  const tmp = new File(Paths.cache, `plates-${Date.now()}.tflite`)
  try {
    const got = await File.downloadFileAsync(url, tmp)
    if (!got.exists || (got.size ?? 0) < 100_000) throw new Error(t('modelul descărcat e gol'))
    if (!dir.exists) dir.create({ intermediates: true })
    const dest = new File(dir, name)
    if (dest.exists) dest.delete()
    got.moveSync(dest)
    return toPath(dest.uri)
  } catch {
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
    return null
  }
}

/**
 * iPhone: același detector în Core ML (release plates-model-coreml-v1, făcut de .github/workflows/plates-coreml.yml).
 * Pachetul .mlpackage e un folder; în release fișierele lui sunt puse plat, cu lista în coreml-manifest.json.
 * Aici refacem folderul; nativul îl compilează o dată (lângă el, .mlmodelc).
 */
const COREML_BASE = 'https://github.com/therevelator/dashcam/releases/download/plates-model-coreml-v1'
const COREML_VERSION = 1
interface CoreMlManifest {
  version: number
  package: string
  files: { path: string; asset: string; size: number }[]
}
const coremlDir = new Directory(Paths.document, 'plates-model', `coreml-v${COREML_VERSION}`)
let coremlPending: Promise<string | null> | null = null

function coremlReady(): string | null {
  try {
    const done = new File(coremlDir, 'ready.json')
    if (!done.exists) return null
    const m = JSON.parse(done.textSync()) as CoreMlManifest
    const pkg = new Directory(coremlDir, m.package)
    return pkg.exists ? toPath(pkg.uri) : null
  } catch {
    return null
  }
}

async function downloadCoreMl(): Promise<string | null> {
  const tmp = new File(Paths.cache, `coreml-manifest-${Date.now()}.json`)
  try {
    const got = await File.downloadFileAsync(`${COREML_BASE}/coreml-manifest.json`, tmp)
    const m = JSON.parse(got.textSync()) as CoreMlManifest
    try {
      got.delete()
    } catch {}
    if (!m.files?.length) throw new Error(t('modelul descărcat e gol'))
    if (coremlDir.exists) coremlDir.delete()
    coremlDir.create({ intermediates: true })
    const pkg = new Directory(coremlDir, m.package)
    for (const f of m.files) {
      const parts = f.path.split('/')
      const name = parts.pop()!
      let dir = pkg
      for (const p of parts) {
        dir = new Directory(dir, p)
      }
      if (!dir.exists) dir.create({ intermediates: true })
      const part = new File(Paths.cache, `coreml-${Date.now()}-${name}`)
      const dl = await File.downloadFileAsync(`${COREML_BASE}/${f.asset}`, part)
      if ((dl.size ?? 0) !== f.size) throw new Error(t('modelul descărcat e gol'))
      dl.moveSync(new File(dir, name))
    }
    new File(coremlDir, 'ready.json').writeSync(JSON.stringify(m))
    return toPath(pkg.uri)
  } catch (e) {
    console.warn('Modelul Core ML pentru numere nu s-a descărcat; blur-ul merge cu recunoaștere de text', e)
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
    try {
      if (coremlDir.exists) coremlDir.delete()
    } catch {}
    return null
  }
}

/**
 * Calea modelului pe telefon (îl descarcă la nevoie) sau null dacă nu se poate.
 * Android: .tflite; iPhone: folderul .mlpackage (Core ML).
 */
export function ensurePlatesModel(): Promise<string | null> {
  if (Platform.OS === 'ios') {
    const ready = coremlReady()
    if (ready) return Promise.resolve(ready)
    if (!coremlPending) coremlPending = downloadCoreMl().finally(() => (coremlPending = null))
    return coremlPending
  }
  if (Platform.OS !== 'android') return Promise.resolve(null)
  const have = localVersion()
  const newest = have ? present(intFile(have)) : null
  if (newest) return Promise.resolve(newest)
  if (pending) return pending
  pending = (async () => {
    try {
      const got = await download(MODELS[0].url, MODELS[0].file)
      if (got) {
        // v1 nu mai trebuie
        try {
          const old = new File(dir, MODELS[1].file)
          if (old.exists) old.delete()
        } catch {}
        return got
      }
      return present(MODELS[1].file) ?? (await download(MODELS[1].url, MODELS[1].file))
    } finally {
      pending = null
    }
  })()
  return pending
}

/**
 * La pornirea aplicației: ia în fundal un model de numere mai nou, dacă e publicat. Doar dacă blur-ul
 * a fost folosit deja (modelul e pe telefon); altfel se descarcă la primul blur, ca până acum.
 */
export const checkPlatesModel = modelCheck(async () => {
  if (Platform.OS !== 'android') return
  const have = localVersion()
  if (!have) return
  const newest = await newestModelVersion(have, (v) => `${base(v)}/plates-model.json`)
  if (newest <= have) return
  // cel vechi rămâne pe disc: un blur în curs îl poate folosi; se șterge la următoarea actualizare
  if (!(await download(`${base(newest)}/plate-detector-int8.tflite`, intFile(newest)))) throw new Error(t('descărcare eșuată'))
  for (const f of dir.list()) {
    const v = Number(/^plate-detector-v(\d+)-int8\.tflite$/.exec(f.name)?.[1] ?? 0)
    if (f instanceof File && v > 0 && v < have) f.delete()
  }
})
