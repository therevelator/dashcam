import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { toPath } from './storage-paths'

/**
 * Detectorul de numere de înmatriculare pentru „Blur numere” (YOLOv8n, o clasă, ~6 MB).
 * Antrenat în CI (.github/workflows/plates-model.yml) și publicat în release-ul `plates-model-v1`.
 * Se descarcă singur la primul blur; după asta totul merge pe telefon, fără internet.
 * Dacă nu se poate descărca, blur-ul cade pe varianta veche cu recunoaștere de text.
 */
const URL = 'https://github.com/therevelator/dashcam/releases/download/plates-model-v1/plate-detector.tflite'
const dir = new Directory(Paths.document, 'plates-model')
const modelFile = () => new File(dir, 'plate-detector.tflite')

let pending: Promise<string | null> | null = null

/** Calea modelului pe telefon (îl descarcă la nevoie) sau null dacă nu se poate. Doar Android. */
export function ensurePlatesModel(): Promise<string | null> {
  if (Platform.OS !== 'android') return Promise.resolve(null)
  try {
    const f = modelFile()
    if (f.exists && (f.size ?? 0) > 100_000) return Promise.resolve(toPath(f.uri))
  } catch {}
  if (pending) return pending
  pending = (async () => {
    const tmp = new File(Paths.cache, `plate-detector-${Date.now()}.tflite`)
    try {
      const got = await File.downloadFileAsync(URL, tmp)
      if (!got.exists || (got.size ?? 0) < 100_000) throw new Error('modelul descărcat e gol')
      if (!dir.exists) dir.create({ intermediates: true })
      const dest = modelFile()
      if (dest.exists) dest.delete()
      got.move(dest)
      return toPath(dest.uri)
    } catch {
      try {
        if (tmp.exists) tmp.delete()
      } catch {}
      return null
    } finally {
      pending = null
    }
  })()
  return pending
}
