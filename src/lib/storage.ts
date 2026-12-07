import { Directory, File, Paths } from 'expo-file-system'
import { Album, Asset, getPermissionsAsync, requestPermissionsAsync } from 'expo-media-library'
import { Linking, Platform } from 'react-native'

/** Clipurile din buclă stau în sandbox-ul aplicației; doar cele salvate ajung în galerie. */
export const loopDir = new Directory(Paths.document, 'loop')
const ALBUM = 'DashCam'

export function ensureDirs() {
  if (!loopDir.exists) loopDir.create({ intermediates: true, idempotent: true })
}

const pad = (n: number) => String(n).padStart(2, '0')
export function stamp(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}${pad(d.getSeconds())}`
}

/** VisionCamera vrea o cale de fișier, nu un URL file:// */
export const toPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ''))
export const toUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`)

export function newLoopFilePath(ext: string, tag?: string) {
  ensureDirs()
  return toPath(new File(loopDir, `LOOP_${stamp()}${tag ? `_${tag}` : ''}.${ext}`).uri)
}

export interface LoopClip {
  uri: string
  name: string
  size: number
  modified: number
}

export function listLoopClips(): LoopClip[] {
  ensureDirs()
  return loopDir
    .list()
    .filter((f): f is File => f instanceof File && /\.(mp4|mov)$/i.test(f.name))
    .map((f) => ({
      uri: f.uri,
      name: f.name,
      size: f.size ?? 0,
      modified: f.modificationTime ?? 0,
    }))
    .sort((a, b) => b.modified - a.modified)
}

/**
 * Șterge cele mai vechi clipuri din buclă până intrăm sub limită și
 * păstrăm măcar 1 GB liber pe telefon. `protect` = căi care nu se ating.
 */
export function enforceLoopLimit(maxBytes: number, protect: string[] = []) {
  const keep = new Set(protect.map(toPath))
  const clips = listLoopClips().reverse() // cele mai vechi primele
  let total = clips.reduce((s, c) => s + c.size, 0)
  const minFree = 1024 ** 3
  for (const c of clips) {
    const free = Paths.availableDiskSpace
    if (total <= maxBytes && free >= minFree) break
    if (keep.has(toPath(c.uri))) continue
    try {
      new File(c.uri).delete()
      total -= c.size
    } catch (e) {
      console.warn('Nu am putut șterge', c.name, e)
    }
  }
}

export function deleteLoopClip(uri: string) {
  try {
    new File(uri).delete()
  } catch {}
}

let albumPromise: Promise<Album | null> | null = null
async function getAlbum(): Promise<Album | null> {
  if (!albumPromise) albumPromise = Album.get(ALBUM).catch(() => null)
  return albumPromise
}

let writeGranted = false
/**
 * Pe Android 10 și mai vechi, scrierea în galerie cere WRITE_EXTERNAL_STORAGE la rulare.
 * Cererea de la pornire poate fi ratată (dialoguri suprapuse cu camera/microfonul) sau
 * refuzată, așa că o verificăm și o cerem din nou înainte de fiecare salvare.
 */
async function ensureWritePermission() {
  if (writeGranted || Platform.OS !== 'android') return
  let perm = await getPermissionsAsync(true)
  if (!perm.granted && perm.canAskAgain) perm = await requestPermissionsAsync(true)
  if (!perm.granted) {
    if (!perm.canAskAgain) Linking.openSettings().catch(() => {})
    throw new Error('DashCam nu are voie să scrie în galerie. Permite „Fotografii și video” / „Stocare” din setările aplicației.')
  }
  writeGranted = true
}

/** Copiază un fișier în galerie, în albumul DashCam. */
export async function saveToGallery(pathOrUri: string): Promise<Asset> {
  await ensureWritePermission()
  const uri = toUri(pathOrUri)
  const album = await getAlbum()
  if (album) return Asset.create(uri, album)
  const asset = await Asset.create(uri)
  try {
    // primul fișier salvat creează albumul (pe Android îl mută în folderul albumului)
    const created = await Album.create(ALBUM, [asset])
    albumPromise = Promise.resolve(created)
  } catch (e) {
    console.warn('Nu am putut crea albumul', e)
  }
  return asset
}

export async function listGallery(): Promise<Asset[]> {
  const album = await getAlbum()
  if (!album) return []
  const assets = await album.getAssets()
  return assets.reverse()
}

export const formatBytes = (b: number) =>
  b > 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`
