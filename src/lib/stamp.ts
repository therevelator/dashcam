import { Directory, File, Paths } from 'expo-file-system'
import {
  onExportProgress,
  scanPlates,
  scanPlatesAvailable,
  stampAvailable,
  stampVideo,
} from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { overlayOptions } from './overlay'
import { getSettings, type OverlaySettings } from './settings'
import { registerStamper } from './storage'
import { toPath, toUri } from './storage-paths'
import { readTrack, updateTrack } from './track'
import { t } from '../i18n'
import { APP_NAME } from './variant'

/**
 * Overlay-ul arș în clip (dată, viteză, poziție, altitudine, pantă, semne…), din traseul salvat
 * lângă clip. VisionCamera nu poate desena peste înregistrare în timp real, așa că re-encodăm o
 * copie (Media3 pe Android, AVFoundation pe iOS). Înregistrarea în curs nu e atinsă.
 *
 * - la export: o copie în cache, originalul rămâne curat (se alege din meniul Trimite);
 * - pe Telegram: tot o copie;
 * - opțional, la salvare: originalul e înlocuit (doar dacă re-encodarea a reușit).
 */

const nameOf = (uri: string) => decodeURIComponent(uri.split('/').pop() ?? 'clip.mp4')
const labelFor = (uri: string) => (/_FATA\.(mp4|mov)$/i.test(nameOf(uri)) ? t('FAȚĂ') : APP_NAME)

export const overlayAvailable = () => stampAvailable()

/** Clipul are deja overlay-ul arș (ștampila la salvare era pornită). */
export const hasBurnedOverlay = (uri: string) => !!readTrack(uri)?.stamped

/** Re-encodează `input` cu overlay-ul în `output`. Fără traseu GPS salvat nu avem ce desena. */
export async function renderOverlay(
  input: string,
  output: string,
  label = labelFor(input),
  /** clipul de la care luăm traseul (pentru copii din cache, ex. varianta cu blur) */
  trackFrom = input,
  /** elementele alese la export (implicit cele din Setări → Overlay) */
  elements?: OverlaySettings,
): Promise<void> {
  const track = readTrack(trackFrom)
  if (!track) throw new Error(t('clipul nu are datele de traseu salvate'))
  const opts = await overlayOptions(track, label, elements)
  await stampVideo(toPath(input), toPath(output), opts)
  const out = new File(toUri(output))
  if (!out.exists || (out.size ?? 0) < 1024) throw new Error(t('fișier gol'))
}

/** O copie cu overlay în cache (pentru export / Telegram). Întoarce URI-ul copiei. */
export async function overlayCopy(uri: string, suffix = '_overlay', trackFrom = uri, elements?: OverlaySettings): Promise<string> {
  const dir = new Directory(Paths.cache, 'export')
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  const out = new File(dir, nameOf(uri).replace(/\.(mp4|mov)$/i, '') + `${suffix}.mp4`)
  if (out.exists) out.delete()
  await renderOverlay(uri, out.uri, labelFor(trackFrom), trackFrom, elements)
  return out.uri
}

/** Ștampila la salvare (opțională): înlocuiește originalul cu varianta cu overlay. */
async function stampClip(path: string, label: string): Promise<boolean> {
  if (!stampAvailable() || !readTrack(path)) return false
  const name = nameOf(path)
  const tmp = new File(Paths.cache, `stamp_${Date.now()}_${name.replace(/\.(mov)$/i, '.mp4')}`)
  try {
    await renderOverlay(path, tmp.uri, label || labelFor(path))
    const dest = new File(toUri(path))
    try {
      await tmp.move(dest, { overwrite: true })
    } catch {
      // cache-ul e pe intern, clipul poate fi pe card: copiem peste și ștergem temporarul
      await tmp.copy(dest, { overwrite: true })
      try {
        tmp.delete()
      } catch {}
    }
    updateTrack(path, { stamped: true })
    return true
  } catch (e) {
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
    notify(t('Overlay-ul nu a mers pe {name}: {message}', { name, message: (e as Error).message }), 'error')
    return false
  }
}

// după salvare (în coada din storage): overlay-ul la salvare, apoi numerele, fiecare dacă e pornit
registerStamper(async (path, label) => {
  if (getSettings().stampVideo) await stampClip(path, label)
  await autoScanPlates(path)
  return true
})

// ---- numerele de înmatriculare: căutate în clip și salvate lângă el (doar pe telefon) ----

let scanCounter = 0

/** Caută numerele în clip și le scrie în fișierul de traseu. Întoarce câte numere diferite a găsit. */
export async function findPlates(uri: string, onProgress?: (p: number) => void, jobId = `scan_${Date.now()}_${++scanCounter}`) {
  if (!scanPlatesAvailable()) throw new Error(t('Recunoașterea textului lipsește din aplicație'))
  const off = onProgress ? onExportProgress(jobId, onProgress) : () => {}
  try {
    const found = await scanPlates(toPath(uri), jobId)
    const plates = found.map((p) => [Math.round(p.ms), p.text] as [number, string])
    if (!updateTrack(uri, { plates })) {
      throw new Error(
        new File(toUri(uri)).exists ? t('numerele nu au putut fi salvate lângă clip') : t('clipul a fost șters între timp (bucla?)'),
      )
    }
    return new Set(plates.map((p) => p[1])).size
  } finally {
    off()
  }
}

/** La salvare, dacă e pornit din Setări: caută numerele automat (după overlay, în aceeași coadă). */
export async function autoScanPlates(path: string) {
  const p = getSettings().plates
  if (!p?.save || !p.autoOnSave || !scanPlatesAvailable()) return
  try {
    await findPlates(path)
  } catch (e) {
    console.warn('Căutarea numerelor a eșuat', e)
  }
}
