import { Directory, File, Paths } from 'expo-file-system'
import { Platform } from 'react-native'
import { toPath } from './storage-paths'

/**
 * Modelul pentru comenzile vocale („hey dashcam”, „capture photo”, „capture video”): sherpa-onnx
 * KWS zipformer GigaSpeech 3,3 M (engleză, INT8, ~4 MB în total) + keywords.txt cu frazele deja
 * împărțite în token-uri. Pregătit de .github/workflows/voice-model.yml în release-ul
 * `voice-model-v1`. Se descarcă o singură dată; apoi totul merge fără internet.
 */
const VERSION = 1
const BASE = `https://github.com/therevelator/dashcam/releases/download/voice-model-v${VERSION}`
const FILES: { name: string; min: number }[] = [
  { name: 'encoder.onnx', min: 500_000 },
  { name: 'decoder.onnx', min: 50_000 },
  { name: 'joiner.onnx', min: 50_000 },
  { name: 'tokens.txt', min: 100 },
  { name: 'keywords.txt', min: 10 },
]
const dir = new Directory(Paths.document, `voice-model-v${VERSION}`)

let pending: Promise<string> | null = null

const ok = (name: string, min: number) => {
  try {
    const f = new File(dir, name)
    return f.exists && (f.size ?? 0) >= min
  } catch {
    return false
  }
}

export const voiceModelPresent = () => FILES.every((f) => ok(f.name, f.min))

/** Folderul modelului pe telefon (îl descarcă la nevoie). Aruncă eroarea dacă nu se poate. */
export function ensureVoiceModel(): Promise<string> {
  if (Platform.OS !== 'android') return Promise.reject(new Error('Comenzile vocale sunt disponibile doar pe Android'))
  const path = toPath(dir.uri)
  if (voiceModelPresent()) return Promise.resolve(path)
  if (pending) return pending
  pending = (async () => {
    try {
      if (!dir.exists) dir.create({ intermediates: true })
      for (const f of FILES) {
        if (ok(f.name, f.min)) continue
        const tmp = new File(Paths.cache, `voice-${Date.now()}-${f.name}`)
        try {
          const got = await File.downloadFileAsync(`${BASE}/${f.name}`, tmp)
          if (!got.exists || (got.size ?? 0) < f.min) throw new Error(`${f.name} descărcat incomplet`)
          const dest = new File(dir, f.name)
          if (dest.exists) dest.delete()
          got.move(dest)
        } catch (e) {
          try {
            if (tmp.exists) tmp.delete()
          } catch {}
          throw new Error(`Modelul vocal nu s-a putut descărca (${(e as Error).message})`)
        }
      }
      return path
    } finally {
      pending = null
    }
  })()
  return pending
}
