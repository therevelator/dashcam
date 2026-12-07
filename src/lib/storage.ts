import { Directory, File, Paths } from 'expo-file-system'
import { Album, Asset, getPermissionsAsync } from 'expo-media-library'
import { Platform } from 'react-native'

import { getVolumes, type StorageVolume } from '../../modules/dashcam-storage/src'
import { getSettings } from './settings'

/** Clipurile din buclă stau în folderul aplicației; doar cele salvate ajung în galerie. */
export const internalLoopDir = new Directory(Paths.document, 'loop')
const ALBUM = 'DashCam'

export type StorageLocation = 'internal' | 'sd'

/** Cardul SD (sau alt volum detașabil) pe care putem scrie, dacă există. */
export function sdVolume(): StorageVolume | undefined {
  return getVolumes().find((v) => v.removable && v.writable)
}

/** Folderul în care se scriu clipurile noi, după setare; fără card, cădem pe intern. */
export function currentLoopDir(): Directory {
  if (getSettings().storageLocation === 'sd') {
    const sd = sdVolume()
    if (sd) return new Directory(toUri(sd.path))
  }
  return internalLoopDir
}

/** Toate folderele de buclă (intern + card), ca să nu „dispară” clipurile când schimbi setarea. */
function allLoopDirs(): Directory[] {
  const sd = sdVolume()
  return sd ? [internalLoopDir, new Directory(toUri(sd.path))] : [internalLoopDir]
}

export const internalSavedDir = new Directory(Paths.document, 'saved')

function currentSavedDir(): Directory {
  if (getSettings().storageLocation === 'sd') {
    const sd = sdVolume()
    if (sd) return new Directory(toUri(sd.savedPath))
  }
  return internalSavedDir
}

function allSavedDirs(): Directory[] {
  const sd = sdVolume()
  return sd ? [internalSavedDir, new Directory(toUri(sd.savedPath))] : [internalSavedDir]
}

/** Spațiul liber pe volumul unde scriem acum. */
function currentFreeBytes(): number {
  if (getSettings().storageLocation === 'sd') {
    const sd = sdVolume()
    if (sd) return sd.freeBytes
  }
  return Paths.availableDiskSpace
}

export function ensureDirs() {
  if (!internalLoopDir.exists) internalLoopDir.create({ intermediates: true, idempotent: true })
  if (!internalSavedDir.exists) internalSavedDir.create({ intermediates: true, idempotent: true })
}

/** Fișierele în care se înregistrează acum: nu le atinge nici ștergerea automată, nici „Șterge tot”. */
const activeFiles = new Set<string>()
export const markActive = (path: string) => activeFiles.add(toPath(path))
export const unmarkActive = (path: string) => activeFiles.delete(toPath(path))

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
  return toPath(new File(currentLoopDir(), `LOOP_${stamp()}${tag ? `_${tag}` : ''}.${ext}`).uri)
}

export interface LoopClip {
  uri: string
  name: string
  size: number
  modified: number
}

export function listLoopClips(): LoopClip[] {
  ensureDirs()
  const out: LoopClip[] = []
  for (const dir of allLoopDirs()) {
    try {
      if (!dir.exists) continue
      for (const f of dir.list()) {
        if (!(f instanceof File) || !/\.(mp4|mov)$/i.test(f.name)) continue
        out.push({ uri: f.uri, name: f.name, size: f.size ?? 0, modified: f.modificationTime ?? 0 })
      }
    } catch (e) {
      console.warn('Nu pot citi folderul', dir.uri, e)
    }
  }
  return out.sort((a, b) => b.modified - a.modified)
}

/**
 * Șterge cele mai vechi clipuri din buclă până intrăm sub limită și
 * păstrăm măcar 1 GB liber pe volumul curent. `protect` = căi care nu se ating.
 */
export function enforceLoopLimit(maxBytes: number, protect: string[] = []) {
  const keep = new Set([...protect.map(toPath), ...activeFiles])
  const clips = listLoopClips().reverse() // cele mai vechi primele
  let total = clips.reduce((s, c) => s + c.size, 0)
  let freed = 0
  const minFree = 1024 ** 3
  for (const c of clips) {
    if (total <= maxBytes && currentFreeBytes() + freed >= minFree) break
    if (keep.has(toPath(c.uri))) continue
    try {
      new File(c.uri).delete()
      total -= c.size
      freed += c.size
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

/** „Șterge tot”: golește bucla (intern + card), mai puțin clipurile care se înregistrează acum. */
export function clearLoopClips(): { deleted: number; bytes: number } {
  let deleted = 0
  let bytes = 0
  for (const c of listLoopClips()) {
    if (activeFiles.has(toPath(c.uri))) continue
    try {
      new File(c.uri).delete()
      deleted++
      bytes += c.size
    } catch {}
  }
  return { deleted, bytes }
}

let albumPromise: Promise<Album | null> | null = null
async function getAlbum(): Promise<Album | null> {
  if (!albumPromise) albumPromise = Album.get(ALBUM).catch(() => null)
  return albumPromise
}

/** Galeria telefonului e doar o copie opțională: fără permisiune o sărim în tăcere. */
async function hasGalleryPermission() {
  if (Platform.OS !== 'android') return true
  try {
    return (await getPermissionsAsync(true)).granted
  } catch {
    return false
  }
}

/** Copiază un fișier în galerie, în albumul DashCam. */
async function copyToGallery(pathOrUri: string): Promise<Asset> {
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

export interface KeptFile {
  /** calea nouă, din folderul Salvate */
  path: string
  /** s-a copiat și în galeria telefonului */
  inGallery: boolean
}

/**
 * Păstrează un clip sau o poză: îl mută în folderul „Salvate” al aplicației, pe volumul
 * ales (intern / card), unde nu-l mai atinge ștergerea automată a buclei. Asta nu cere
 * nicio permisiune. Dacă e activată opțiunea și avem acces, face și o copie în galerie.
 */
export async function keepFile(pathOrUri: string): Promise<KeptFile> {
  ensureDirs()
  const src = new File(toUri(pathOrUri))
  const destDir = currentSavedDir()
  let path = toPath(src.uri)
  if (!path.startsWith(toPath(destDir.uri))) {
    try {
      await src.move(destDir)
      path = toPath(src.uri)
    } catch {
      // mutarea între volume (ex. din cache pe card) poate pica: copiem și ștergem sursa
      await src.copy(destDir)
      path = toPath(new File(destDir, src.name).uri)
      try {
        src.delete()
      } catch {}
    }
  }
  let inGallery = false
  if (getSettings().copyToGallery && (await hasGalleryPermission())) {
    try {
      await copyToGallery(path)
      inGallery = true
    } catch (e) {
      console.warn('Copia în galerie a eșuat', e)
    }
  }
  return { path, inGallery }
}

export interface SavedClip {
  uri: string
  name: string
  size: number
  modified: number
  isVideo: boolean
}

export function listSavedClips(): SavedClip[] {
  ensureDirs()
  const out: SavedClip[] = []
  for (const dir of allSavedDirs()) {
    try {
      if (!dir.exists) continue
      for (const f of dir.list()) {
        if (!(f instanceof File)) continue
        const isVideo = /\.(mp4|mov)$/i.test(f.name)
        if (!isVideo && !/\.(jpe?g|heic|png)$/i.test(f.name)) continue
        out.push({ uri: f.uri, name: f.name, size: f.size ?? 0, modified: f.modificationTime ?? 0, isVideo })
      }
    } catch (e) {
      console.warn('Nu pot citi folderul', dir.uri, e)
    }
  }
  return out.sort((a, b) => b.modified - a.modified)
}

/**
 * Durata unui clip din buclă, fără să-l deschidem: numele are ora de start
 * (LOOP_AAAALLZZ_HHMMSS), iar data modificării e momentul în care s-a închis.
 */
export function clipDurationSec(name: string, modifiedMs: number): number | null {
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(name)
  if (!m || !modifiedMs) return null
  const start = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
  const sec = Math.round((modifiedMs - start) / 1000)
  return sec > 0 && sec < 3 * 3600 ? sec : null
}

export const formatDuration = (sec: number) => {
  const h = Math.floor(sec / 3600)
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, '0')
  const ss = String(sec % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export const formatBytes = (b: number) =>
  b > 1024 ** 3
    ? `${(b / 1024 ** 3).toFixed(1)} GB`
    : b > 10 * 1024 ** 2
      ? `${Math.round(b / 1024 ** 2)} MB`
      : `${(b / 1024 ** 2).toFixed(1)} MB`
