import { Directory, File, Paths } from 'expo-file-system'
import { Album, Asset, getPermissionsAsync, requestPermissionsAsync } from 'expo-media-library'
import { Platform } from 'react-native'

import { getVolumes, type StorageVolume } from '../../modules/dashcam-storage/src'
import { claimClip, clipKey, dropOldProtected, isProtected, protectedClips, releaseClip, unprotectClip } from './protect'
import { getSettings } from './settings'
import { toPath, toUri } from './storage-paths'
import { whenHashed } from './integrity'
import { startFromName, trackPathFor, writeTrack } from './track'
import { t as tr } from '../i18n'

/** Clipurile din buclă stau în folderul aplicației; doar cele salvate ajung în galerie. */
export const internalLoopDir = new Directory(Paths.document, 'loop')
const ALBUM = 'IronGate Drive'

export type StorageLocation = 'internal' | 'sd'

/** Cardul SD (sau alt volum detașabil) pe care putem scrie, dacă există. */
export function sdVolume(): StorageVolume | undefined {
  // orice volum în afară de memoria principală e card SD / stick USB (unele telefoane nu-l marchează „removable”)
  return getVolumes().find((v) => !v.primary && v.writable && !!v.path)
}

/** Un card văzut de sistem, dar pe care nu se poate scrie: motivul, pentru Setări. */
export function sdProblem(): string | undefined {
  const bad = getVolumes().find((v) => !v.primary && !v.writable)
  return bad ? `${bad.label ? `${bad.label}: ` : ''}${bad.error || tr('nu se poate scrie pe card')}` : undefined
}

/** Ce se afișează pe ecranul camerei: volumul pe care se scrie acum, cu spațiul lui liber. */
export function storageStatus(): { label: string; freeBytes: number; fallback: boolean } {
  if (getSettings().storageLocation === 'sd') {
    const sd = sdVolume()
    if (sd) return { label: 'SD', freeBytes: sd.freeBytes, fallback: false }
    // ales cardul, dar lipsește: se scrie pe intern și o spunem clar
    return { label: tr('Intern (fără SD)'), freeBytes: Paths.availableDiskSpace, fallback: true }
  }
  return { label: tr('Intern'), freeBytes: Paths.availableDiskSpace, fallback: false }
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

/** Clipurile de impact, pe care nu le atinge nimic automat, și evenimentele din parcare, care au limita lor. */
export const internalImpactDir = new Directory(Paths.document, 'impact')

function currentImpactDir(): Directory {
  if (getSettings().storageLocation === 'sd') {
    const sd = sdVolume()
    if (sd?.impactPath) return new Directory(toUri(sd.impactPath))
  }
  return internalImpactDir
}

function allImpactDirs(): Directory[] {
  const sd = sdVolume()
  return sd?.impactPath ? [internalImpactDir, new Directory(toUri(sd.impactPath))] : [internalImpactDir]
}

/** Spațiul liber pe volumul unde scriem acum. */
export function currentFreeBytes(): number {
  if (getSettings().storageLocation === 'sd') {
    const sd = sdVolume()
    if (sd) return sd.freeBytes
  }
  return Paths.availableDiskSpace
}

/** sub atât nu mai încape un clip: înregistrarea se întrerupe la scriere */
const NO_SPACE_BYTES = 300 * 1024 ** 2
export const noSpace = () => currentFreeBytes() < NO_SPACE_BYTES

export function ensureDirs() {
  if (!internalLoopDir.exists) internalLoopDir.create({ intermediates: true, idempotent: true })
  if (!internalSavedDir.exists) internalSavedDir.create({ intermediates: true, idempotent: true })
  if (!internalImpactDir.exists) internalImpactDir.create({ intermediates: true, idempotent: true })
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

export { toPath, toUri }

const OFFROAD = 'OffRoad_'
/** Filmat în modul Offroad? O spune numele: așa rămâne și după salvare sau mutare pe card. */
export const isOffroadName = (name: string) => name.startsWith(OFFROAD)

const PHOTO = 'FOTO_' // i18n-ignore: prefix de fișier
const PARKING = 'PARCARE_' // i18n-ignore: prefix de fișier
/** Filmat în modul Parcare? Tot din nume. */
export const isParkingName = (name: string) => name.startsWith(PARKING)

/** unde s-a filmat clipul; fără = pe drum */
export type ClipPlace = 'offroad' | 'parking'

export function newLoopFilePath(ext: string, tag?: string, place?: ClipPlace) {
  ensureDirs()
  return toPath(new File(currentLoopDir(), `${place === 'offroad' ? OFFROAD : place === 'parking' ? PARKING : 'LOOP_'}${stamp()}${tag ? `_${tag}` : ''}.${ext}`).uri)
}

/**
 * Clipul s-a scris în altă parte decât i-am cerut (pe iOS recorderul cu segmente suprapuse scria
 * în tmp/, unde nu-l vede lista): îl aducem la calea din buclă, cu numele LOOP_… cerut.
 * Întoarce calea finală (cea veche, dacă mutarea nu merge).
 */
export function adoptRecording(actual: string, intended: string): string {
  const a = toPath(actual)
  const want = toPath(intended)
  if (!a || a === want) return want
  const src = new File(toUri(a))
  try {
    if (!src.exists) return want
    const dest = new File(toUri(want))
    try {
      src.moveSync(dest)
    } catch {
      src.copySync(dest)
      try {
        src.delete()
      } catch {}
    }
    return want
  } catch (e) {
    console.warn('Nu pot muta clipul în buclă', a, e)
    return a
  }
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

/** Clipul stă pe volumul pe care se scrie acum (telefon sau card)? Doar ștergerea lui face loc acolo. */
function onCurrentVolume(uri: string): boolean {
  const sd = sdVolume()
  const onSd = !!sd && [sd.path, sd.savedPath, sd.impactPath].some((d) => !!d && toPath(uri).startsWith(`${toPath(toUri(d)).replace(/\/$/, '')}/`))
  return onSd === (getSettings().storageLocation === 'sd' && !!sd)
}

const minFreeBytes = () => Math.max(0.5, getSettings().minFreeGb || 0) * 1024 ** 3

/**
 * Șterge din `clips` (cele mai vechi primele) până intră sub `maxBytes` și rămâne liber minimul din Setări.
 * Limita adună telefonul și cardul; spațiul liber contează doar pe volumul pe care se scrie, deci pentru el
 * se șterge numai de acolo.
 */
function trim(clips: { uri: string; name: string; size: number }[], maxBytes: number, keep: (path: string) => boolean) {
  const minFree = minFreeBytes()
  let total = clips.reduce((s, c) => s + c.size, 0)
  let free = currentFreeBytes()
  for (const c of clips) {
    if (total <= maxBytes && free >= minFree) break
    const here = onCurrentVolume(c.uri)
    if (keep(toPath(c.uri)) || (total <= maxBytes && !here)) continue
    try {
      deleteWithTrack(c.uri)
      total -= c.size
      if (here) free += c.size
    } catch (e) {
      console.warn('Ștergerea a eșuat', c.name, e)
    }
  }
}

/**
 * Șterge cele mai vechi clipuri din buclă până intrăm sub limită și
 * păstrăm măcar 1 GB liber pe volumul curent. `protect` = căi care nu se ating.
 */
export function enforceLoopLimit(maxBytes: number, protect: string[] = []) {
  const keep = new Set([...protect.map(toPath), ...activeFiles])
  // cele din parcare au limita lor
  trim(listLoopClips().filter((c) => !isParkingName(c.name)).reverse(), maxBytes, (p) => keep.has(p) || isProtected(p))
}

/**
 * Clipurile din parcare au locul lor: când nu mai încap (limita din Setări sau spațiul liber minim), se
 * șterg cele mai vechi. Rămân cel mai nou și cele puse de om în Salvate.
 */
export function enforceParkingLimit() {
  const clips = [...listLoopClips(), ...listImpactClips()]
    .filter((c) => isParkingName(c.name))
    .sort((a, b) => recordedAt(a.name, a.modified) - recordedAt(b.name, b.modified))
  const newest = clips.length ? toPath(clips[clips.length - 1].uri) : ''
  trim(clips, getSettings().parking.maxGb * 1024 ** 3, (p) => p === newest || activeFiles.has(p) || processing.has(p) || isProtected(p))
}

/** Cât ocupă ce nu se șterge singur (Salvate și Impact, fără Parcare) pe volumul pe care se scrie. */
export function keptBytes(): number {
  return [...listSavedClips(), ...listImpactClips()].filter((c) => !isParkingName(c.name) && onCurrentVolume(c.uri)).reduce((s, c) => s + c.size, 0)
}

/** Clipurile păstrate au luat mai mult de jumătate din locul de filmat: câți octeți, altfel null. */
export function keptTooMuch(): number | null {
  const kept = keptBytes()
  const loop = listLoopClips().filter((c) => onCurrentVolume(c.uri)).reduce((s, c) => s + c.size, 0)
  return kept > 1024 ** 3 && kept > loop + currentFreeBytes() ? kept : null
}

/** Șterge clipul și fișierul lui de traseu (.json), dacă există. */
function deleteWithTrack(uri: string) {
  new File(uri).delete()
  try {
    // clipurile au traseul (.json); pozele, datele din clipa pozei (tot .json)
    const t = new File(/\.(jpe?g|png|heic)$/i.test(uri) ? uri.replace(/\.(jpe?g|png|heic)$/i, '.json') : trackPathFor(uri))
    if (t.exists) t.delete()
  } catch {}
}

export function deleteLoopClip(uri: string) {
  try {
    deleteWithTrack(uri)
  } catch {}
}

/** Ștergere manuală din Salvate / Impact / Parcare (clipurile de impact de pe drum dispar doar la cererea omului). */
export function deleteKeptClip(uri: string) {
  deleteWithTrack(uri)
}

/** „Șterge tot”: golește bucla (intern + card), mai puțin clipurile care se înregistrează acum. */
export function clearLoopClips(only: (name: string) => boolean = () => true): { deleted: number; bytes: number } {
  let deleted = 0
  let bytes = 0
  for (const c of listLoopClips()) {
    if (activeFiles.has(toPath(c.uri)) || !only(c.name)) continue
    try {
      deleteWithTrack(c.uri)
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
  try {
    // iOS: albumul IronGate Drive cere acces complet la Poze, nu doar „adăugare”
    return (await getPermissionsAsync(Platform.OS === 'android')).granted
  } catch {
    return false
  }
}

/** Cere accesul la galerie (când pornești copia din Setări). */
export async function requestGalleryPermission(): Promise<boolean> {
  try {
    return (await requestPermissionsAsync(Platform.OS === 'android')).granted
  } catch {
    return false
  }
}

/** Copiază un fișier în galerie, în albumul IronGate Drive. */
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
    console.warn('Albumul nu a putut fi creat', e)
  }
  return asset
}

export interface KeptFile {
  /** calea nouă, din folderul Salvate / Impact */
  path: string
}

export interface KeepOptions {
  /** clip de impact / eveniment din parcare: merge în folderul Impact, blocat */
  impact?: boolean
  /** eticheta din ștampilă (ex. „FAȚĂ” pentru camera din habitaclu) */
  label?: string
  /** prefixul din numele fișierului pentru clipurile blocate: IMPACT_… (cele din parcare au PARCARE_… de la înregistrare) */
  prefix?: 'IMPACT'
  /** poză făcută în modul Offroad: primește numele OffRoad_… (clipurile îl au de la înregistrare) */
  offroad?: boolean
}

/** Mută un fișier într-un folder; între volume (intern <-> card) cade pe copiere + ștergere. */
async function moveInto(src: File, destDir: Directory): Promise<string> {
  try {
    await src.move(destDir)
    return toPath(src.uri)
  } catch {
    const copy = new File(destDir, src.name)
    try {
      await src.copy(destDir)
      if ((copy.size ?? 0) < (src.size ?? 0)) throw new Error(tr('copia clipului e incompletă'))
    } catch (e) {
      // o copie tăiată (card plin, scos) nu are voie să treacă drept clipul adevărat
      try {
        if (src.exists && copy.exists) copy.delete()
      } catch {}
      throw e
    }
    const path = toPath(copy.uri)
    try {
      src.delete()
    } catch {}
    return path
  }
}

/** Mută în folderul ales; dacă acolo nu încape sau cardul nu mai răspunde, în cel de pe volumul unde e deja. */
async function moveKeeping(src: File, impact: boolean): Promise<{ path: string; dir: Directory }> {
  const want = impact ? currentImpactDir() : currentSavedDir()
  try {
    return { path: await moveInto(src, want), dir: want }
  } catch (e) {
    const sd = sdVolume()
    const onSd = !!sd && toPath(src.uri).startsWith(`${toPath(toUri(sd.path)).replace(/\/$/, '')}/`)
    const home = onSd ? new Directory(toUri((impact && sd.impactPath) || sd.savedPath)) : impact ? internalImpactDir : internalSavedDir
    if (home.uri === want.uri) throw e
    return { path: await moveInto(src, home), dir: home }
  }
}

/**
 * Păstrează un clip sau o poză: îl mută în folderul „Salvate” (sau „Impact”) al aplicației,
 * pe volumul ales (intern / card), unde nu-l mai atinge ștergerea automată a buclei. Asta nu
 * cere nicio permisiune. Traseul GPS (.json) merge cu el. Ștampila și copia din galerie se fac
 * după, pe rând, în fundal (vezi postProcess).
 */
export async function keepFile(pathOrUri: string, opts: KeepOptions = {}): Promise<KeptFile> {
  ensureDirs()
  const src = new File(toUri(pathOrUri))
  const destDir = opts.impact ? currentImpactDir() : currentSavedDir()
  let path = toPath(src.uri)
  if (!path.startsWith(toPath(destDir.uri))) {
    let track = new File(toUri(trackPathFor(path)))
    if (opts.offroad && !isOffroadName(src.name)) {
      try {
        src.rename(`${OFFROAD}${stamp()}${/\.\w+$/.exec(src.name)?.[0] ?? ''}`)
      } catch (e) {
        console.warn('Redenumirea a eșuat', e)
      }
    }
    // pozele ies din cameră cu nume de fișier temporar
    else if (/^VisionCamera_.*\.jpe?g$/i.test(src.name)) {
      try {
        src.rename(`${PHOTO}${stamp()}.jpg`)
      } catch (e) {
        console.warn('Redenumirea a eșuat', e)
      }
    }
    if (opts.prefix && /^(LOOP_|OffRoad_\d)/.test(src.name)) {
      // numele spune de ce e blocat: IMPACT_20261207_…mp4, OffRoad_IMPACT_20261207_…mp4
      try {
        const base = isOffroadName(src.name) ? src.name.replace(OFFROAD, `${OFFROAD}${opts.prefix}_`) : src.name.replace(/^LOOP_/, `${opts.prefix}_`)
        const hadTrack = track.exists
        src.rename(base)
        if (hadTrack) {
          track.rename(base.replace(/\.(mp4|mov)$/i, '.json'))
        }
        track = new File(toUri(trackPathFor(toPath(src.uri))))
      } catch (e) {
        console.warn('Redenumirea a eșuat', e)
      }
    }
    const kept = await moveKeeping(src, !!opts.impact)
    path = kept.path
    if (track.exists) {
      try {
        await moveInto(track, kept.dir)
      } catch {}
    }
  }
  unprotectClip(path)
  postProcess(path, opts.label ?? '')
  return { path }
}

/** clipurile din buclă rămase fără fișierul de traseu: aplicația a murit cât se filma în ele */
export function healTracks(since: number) {
  for (const c of listLoopClips()) {
    const start = startFromName(c.name)
    if (start == null || start < since || activeFiles.has(toPath(c.uri))) continue
    try {
      if (!c.size || new File(toUri(trackPathFor(toPath(c.uri)))).exists) continue
      writeTrack(toPath(c.uri), start, Math.max(start, c.modified))
    } catch (e) {
      console.warn('Traseul nu s-a putut reface', c.name, e)
    }
  }
}

let finishing = false
/**
 * Duce la loc clipurile de păstrat rămase în buclă: după o închidere bruscă sau după o mutare care n-a mers.
 * Întoarce câte a pus la adăpost acum.
 */
export async function finishProtected(): Promise<number> {
  if (finishing || !protectedClips().length) return 0
  finishing = true
  let n = 0
  try {
    dropOldProtected()
    for (const p of [...protectedClips()]) {
      const clip = listLoopClips().find((c) => clipKey(c.name) === p.key)
      if (!clip) {
        // deja mutat; altfel cardul poate lipsi, mai căutăm
        if ([...listImpactClips(), ...listSavedClips()].some((c) => clipKey(c.name) === p.key)) unprotectClip(p.key)
        continue
      }
      if (activeFiles.has(toPath(clip.uri)) || !clip.size || !claimClip(p.key)) continue
      try {
        await whenHashed(toPath(clip.uri))
        await keepFile(clip.uri, { impact: p.impact, label: p.label, prefix: p.prefix })
        n++
      } catch (e) {
        console.warn('Clipul de păstrat nu s-a putut muta încă', clip.name, e)
      } finally {
        releaseClip(p.key)
      }
    }
  } finally {
    finishing = false
  }
  return n
}

/** Mută un clip deja salvat în Impact (sau înapoi), ca să-l blochezi manual. */
export async function moveKept(uri: string, toImpact: boolean): Promise<string> {
  ensureDirs()
  const src = new File(uri)
  const destDir = toImpact ? currentImpactDir() : currentSavedDir()
  const track = new File(toUri(trackPathFor(toPath(uri))))
  const path = await moveInto(src, destDir)
  if (track.exists) {
    try {
      await moveInto(track, destDir)
    } catch {}
  }
  return path
}

// ---- după salvare: ștampilă + galerie, pe rând (re-encodarea e grea, nu rulăm două deodată) ----

let queue: Promise<void> = Promise.resolve()
let stamper: ((path: string, label: string) => Promise<boolean>) | null = null
const processing = new Set<string>()
const procListeners = new Set<() => void>()

/** stamp.ts se înregistrează aici (evităm importul circular) */
export function registerStamper(fn: (path: string, label: string) => Promise<boolean>) {
  stamper = fn
}

/** clipurile care se procesează acum (ștampilă în curs) */
export const isProcessing = (uri: string) => processing.has(toPath(uri))
export function onProcessingChanged(l: () => void) {
  procListeners.add(l)
  return () => {
    procListeners.delete(l)
  }
}

/** Așteaptă să se termine ștampila pe clipul ăsta (dacă e în lucru). */
export function whenProcessed(pathOrUri: string): Promise<void> {
  const p = toPath(pathOrUri)
  return new Promise((resolve) => {
    let off = () => {}
    const check = () => {
      if (processing.has(p)) return
      off()
      resolve()
    }
    off = onProcessingChanged(check)
    check()
  })
}

function postProcess(path: string, label: string) {
  const isVideo = /\.(mp4|mov)$/i.test(path)
  if (isVideo) {
    processing.add(path)
    procListeners.forEach((l) => l())
  }
  queue = queue.then(async () => {
    try {
      // overlay la salvare / căutarea numerelor: stamp.ts decide după setări
      if (isVideo && stamper) await stamper(path, label)
    } catch (e) {
      console.warn('Ștampila a eșuat', e)
    } finally {
      processing.delete(path)
      procListeners.forEach((l) => l())
    }
    if (getSettings().copyToGallery && (await hasGalleryPermission())) {
      try {
        // dublura din galerie nu are voie să ia ultimul loc de filmat
        if (Paths.availableDiskSpace - (new File(toUri(path)).size ?? 0) > minFreeBytes()) await copyToGallery(path)
        else console.warn('Fără copie în galerie: spațiu puțin')
      } catch (e) {
        console.warn('Copia în galerie a eșuat', e)
      }
    }
  })
}

export interface SavedClip {
  uri: string
  name: string
  size: number
  modified: number
  isVideo: boolean
}

function listMedia(dirs: Directory[]): SavedClip[] {
  ensureDirs()
  const out: SavedClip[] = []
  for (const dir of dirs) {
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

export const listSavedClips = () => listMedia(allSavedDirs())

/** Șterge toate fișierele din listă, mai puțin cele la care se lucrează acum (ștampila). */
function clearKept(list: SavedClip[]): { deleted: number; bytes: number } {
  let deleted = 0
  let bytes = 0
  for (const c of list) {
    if (processing.has(toPath(c.uri))) continue
    try {
      deleteWithTrack(c.uri)
      deleted++
      bytes += c.size
    } catch {}
  }
  return { deleted, bytes }
}

/** „Șterge tot” din Salvate (intern + card). Clipurile de impact nu se ating. Copiile din galerie rămân. */
export const clearSavedClips = (only: (name: string) => boolean = () => true) => clearKept(listSavedClips().filter((c) => only(c.name)))
export const listImpactClips = () => listMedia(allImpactDirs())
/** „Șterge tot” din Impact: doar la cererea omului, după dublă confirmare. */
export const clearImpactClips = (only: (name: string) => boolean = () => true) => clearKept(listImpactClips().filter((c) => only(c.name)))

/** Când s-a filmat. Data modificării nu e bună la clipurile salvate: ștampila și mutarea pe card o schimbă. */
export const recordedAt = (name: string, modifiedMs: number): number => startFromName(name) ?? modifiedMs

/**
 * Durata unui clip din buclă, fără să-l deschidem: numele are ora de start,
 * iar data modificării e momentul în care s-a închis.
 */
export function clipDurationSec(name: string, modifiedMs: number): number | null {
  const start = startFromName(name)
  if (start == null || !modifiedMs) return null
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
