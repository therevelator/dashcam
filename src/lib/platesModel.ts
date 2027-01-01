import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { toPath } from './storage-paths'
import { t } from '../i18n'
import { modelCheck, newestModelVersion } from './modelUpdates'

/**
 * Detectorul de numere de înmatriculare pentru „Blur numere” (YOLOX, Apache 2.0, o clasă).
 * Antrenat în CI (.github/workflows/plates-model.yml) și publicat în release-uri `plates-model-vN`.
 * Se descarcă singur la primul blur; după asta totul merge pe telefon, fără internet.
 *
 * Folosim doar v3 și mai noi: v1 și v2 aveau o rețea cu altă licență (AGPL), nepotrivită aici. Ce a rămas
 * din ele pe telefon nu se mai folosește și se șterge când vine modelul nou.
 * Fără model (fără internet), blur-ul cade pe recunoașterea de text.
 * Versiunile publicate după v3 se găsesc la pornirea aplicației (checkPlatesModel).
 */
const MIN_VERSION = 3
const base = (v: number) => `https://github.com/therevelator/dashcam/releases/download/plates-model-v${v}`
const dir = new Directory(Paths.document, 'plates-model')

let pending: Promise<string | null> | null = null

const intFile = (v: number) => `plate-detector-v${v}-int8.tflite`

/** versiunea din numele fișierului („plate-detector.tflite”, fără număr, e v1); 0 = alt fișier */
const versionOf = (name: string) => {
  const m = /^plate-detector(?:-v(\d+)-int8)?\.tflite$/.exec(name)
  return m ? Number(m[1] ?? 1) : 0
}

/** versiunea cea mai nouă de pe telefon, chiar dacă nu o mai folosim; 0 = niciuna */
function localVersion(): number {
  try {
    if (!dir.exists) return 0
    return Math.max(0, ...dir.list().map((f) => (present(f.name) ? versionOf(f.name) : 0)))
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

/** șterge modelele mai vechi decât `v` */
function dropOlder(v: number) {
  try {
    for (const f of dir.list()) if (f instanceof File && versionOf(f.name) > 0 && versionOf(f.name) < v) f.delete()
  } catch {}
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
 * iPhone: același detector în Core ML (release plates-model-coreml-v2, făcut tot de .github/workflows/plates-model.yml).
 * Pachetul .mlpackage e un folder; în release fișierele lui sunt puse plat, cu lista în coreml-manifest.json.
 * Aici refacem folderul; nativul îl compilează o dată (lângă el, .mlmodelc).
 */
const COREML_BASE = 'https://github.com/therevelator/dashcam/releases/download/plates-model-coreml-v2'
const COREML_VERSION = 2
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
    // modelul vechi (v1) nu se mai folosește
    try {
      const old = new Directory(Paths.document, 'plates-model', 'coreml-v1')
      if (old.exists) old.delete()
    } catch {}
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
  const newest = have >= MIN_VERSION ? present(intFile(have)) : null
  if (newest) return Promise.resolve(newest)
  if (pending) return pending
  pending = (async () => {
    try {
      const got = await download(`${base(MIN_VERSION)}/plate-detector-int8.tflite`, intFile(MIN_VERSION))
      if (got) dropOlder(MIN_VERSION)
      return got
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
  const newest = await newestModelVersion(Math.max(have, MIN_VERSION - 1), (v) => `${base(v)}/plates-model.json`)
  if (newest <= have || newest < MIN_VERSION) return
  // cel dinainte rămâne pe disc: un blur în curs îl poate folosi; se șterge la următoarea actualizare
  if (!(await download(`${base(newest)}/plate-detector-int8.tflite`, intFile(newest)))) throw new Error(t('descărcare eșuată'))
  dropOlder(Math.max(have, MIN_VERSION))
})
