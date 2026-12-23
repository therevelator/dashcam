import { File, Paths } from 'expo-file-system'
import * as Network from 'expo-network'
import { journalEvent } from './journal'
import {
  deleteFile,
  driveConnected,
  driveFreeBytes,
  DriveError,
  driveLink,
  ensureFolder,
  fileExists,
  makePublic,
  mimeOf,
  reserveFile,
  uploadContent,
} from './gdrive'
import { getSettings } from './settings'
import { isProcessing, listImpactClips, listSavedClips, type SavedClip } from './storage'
import { toPath } from './storage-paths'
import { t } from '../i18n'

/**
 * Backup-ul pe Google Drive: clipurile blocate (Salvate) și cele de eveniment (Impact) urcă în
 * folderul IronGate Drive, unul câte unul, DOAR pe Wi-Fi și doar cu aplicația deschisă. Bucla nu urcă.
 * Ce s-a urcat se ține într-un JSON mic pe telefon (numele clipului -> fișierul de pe Drive), ca
 * raportul zilei să pună codul QR spre clip, iar limita de spațiu să știe ce poate șterge.
 */

export interface DriveEntry {
  id: string
  /** mărimea locală la urcare (bytes) */
  size: number
  /** 0 = doar rezervat (linkul există, conținutul urcă la primul Wi-Fi) */
  uploadedAt: number
  /** de ce clip e vorba: impact / salvat (pentru ordinea la urcare) */
  impact?: boolean
  /** clipul local a fost șters după urcare (setarea „Șterge de pe telefon”) */
  localDeleted?: boolean
  /** ora clipului (pentru limita de spațiu: pleacă întâi cele mai vechi) */
  t: number
  /** șters de pe Drive de limita de spațiu: nu-l mai urcăm din nou */
  evicted?: boolean
}

interface State {
  folderId?: string
  files: Record<string, DriveEntry>
  lastRun?: number
  lastError?: string
  lastOkAt?: number
}

const STATE_FILE = new File(Paths.document, 'drive-backup.json')
let state: State = load()
const listeners = new Set<() => void>()

function load(): State {
  try {
    if (!STATE_FILE.exists) return { files: {} }
    const st = JSON.parse(STATE_FILE.textSync()) as State
    return { ...st, files: st.files ?? {} }
  } catch {
    return { files: {} }
  }
}
function save() {
  try {
    STATE_FILE.writeSync(JSON.stringify(state))
  } catch {}
  listeners.forEach((l) => l())
}
export function onDriveBackup(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** linkul de pe Drive al unui clip (după nume), chiar dacă e doar rezervat */
export function driveEntry(name: string): DriveEntry | undefined {
  return state.files[name]
}
export const driveLinkFor = (name: string) => {
  const e = state.files[name]
  return e && !e.evicted ? driveLink(e.id) : null
}

const needsUpload = (name: string) => {
  const e = state.files[name]
  return !e || (!e.uploadedAt && !e.evicted)
}

/** clipurile care merită backup: Impact întâi, apoi Salvate; cele mai noi primele (limita șterge vechile) */
function candidates(): (SavedClip & { impact: boolean })[] {
  const imp = listImpactClips().map((c) => ({ ...c, impact: true }))
  const sav = listSavedClips().map((c) => ({ ...c, impact: false }))
  const now = Date.now()
  return [...imp, ...sav]
    .filter((c) => now - c.modified > 30_000 && !isProcessing(c.uri))
    .sort((a, b) => Number(b.impact) - Number(a.impact) || b.modified - a.modified)
}

export function driveBackupStatus() {
  const all = Object.values(state.files)
  const up = all.filter((e) => e.uploadedAt)
  const pending = driveConnected() ? candidates().filter((c) => needsUpload(c.name)).length : 0
  return {
    uploaded: up.length,
    bytes: up.reduce((a, e) => a + e.size, 0),
    pending,
    lastError: state.lastError,
    lastOkAt: state.lastOkAt,
    running,
    current,
  }
}

export async function onWifi(): Promise<boolean> {
  try {
    const n = await Network.getNetworkStateAsync()
    return n.type === Network.NetworkStateType.WIFI && n.isInternetReachable !== false
  } catch {
    return false
  }
}

let running = false
let current: string | null = null

async function folder(): Promise<string> {
  const id = await ensureFolder(state.folderId)
  if (id !== state.folderId) {
    state.folderId = id
    save()
  }
  return id
}

/**
 * Rezervă pe Drive clipurile date (doar numele -> linkul există), fără Wi-Fi: folosit de raportul
 * zilei ca să aibă codul QR. Ce nu reușește (fără net, Drive neconectat) rămâne fără link.
 */
export async function reserveClips(clips: { name: string; impact: boolean; t: number }[]): Promise<void> {
  if (!driveConnected() || !clips.some((c) => !state.files[c.name])) return
  try {
    const f = await folder()
    for (const c of clips) {
      if (state.files[c.name]) continue
      const id = await reserveFile(f, c.name, mimeOf(c.name), c.impact ? t('Clip de eveniment (IronGate Drive)') : t('Clip salvat (IronGate Drive)'))
      state.files[c.name] = { id, size: 0, uploadedAt: 0, impact: c.impact, t: c.t }
      save()
    }
  } catch (e) {
    console.warn('Drive: rezervarea a eșuat', e)
  }
}

/** urcă tot ce lipsește, unul câte unul; se oprește singur dacă nu mai e Wi-Fi sau `stop()` zice da */
export async function runDriveBackup(opts: { force?: boolean; stop?: () => boolean } = {}): Promise<number> {
  const d = getSettings().drive
  if (running || !driveConnected(d) || (!d.autoBackup && !opts.force)) return 0
  if (!(await onWifi())) {
    if (opts.force) {
      state.lastError = t('Telefonul nu e pe Wi-Fi')
      save()
    }
    return 0
  }
  running = true
  let done = 0
  try {
    const todo = candidates().filter((c) => needsUpload(c.name))
    if (!todo.length) {
      await enforceLimit()
      return 0
    }
    const f = await folder()
    const free = await driveFreeBytes().catch(() => null)
    let room = free == null ? Infinity : free
    for (const c of todo) {
      if (opts.stop?.() || !driveConnected()) break
      if (!(await onWifi())) break
      if (c.size > room) {
        state.lastError = t('Spațiu insuficient în contul Google')
        break
      }
      current = c.name
      save()
      let e: DriveEntry | undefined = state.files[c.name]
      // rezervat dar șters între timp din Drive: îl facem din nou
      if (e && !(await fileExists(e.id))) e = undefined
      if (!e) {
        const id = await reserveFile(f, c.name, mimeOf(c.name), c.impact ? t('Clip de eveniment (IronGate Drive)') : t('Clip salvat (IronGate Drive)'))
        e = { id, size: 0, uploadedAt: 0, impact: c.impact, t: c.modified }
      } else if (d.publicLinks) await makePublic(e.id).catch(() => {})
      const size = await uploadContent(e.id, toPath(c.uri), mimeOf(c.name))
      if (size >= 0 && c.size && size !== c.size) throw new DriveError(t('mărime diferită pe Drive ({size} vs {size2})', { size, size2: c.size }), null)
      state.files[c.name] = { ...e, size: c.size, uploadedAt: Date.now(), impact: c.impact, t: e.t || c.modified }
      room -= c.size
      done++
      state.lastError = undefined
      state.lastOkAt = Date.now()
      save()
      // ștergerea locală doar după ce Drive a confirmat aceeași mărime; traseul (.json) rămâne
      if (getSettings().drive.deleteLocal) {
        try {
          new File(c.uri).delete()
          state.files[c.name].localDeleted = true
          save()
        } catch {}
      }
    }
    if (done) journalEvent('info', t('Google Drive: {done} {0}', { done, 0: done === 1 ? t('clip urcat') : t('clipuri urcate') }))
    await enforceLimit()
  } catch (e) {
    state.lastError = (e as Error).message
    console.warn('Backup Drive', e)
  } finally {
    running = false
    current = null
    state.lastRun = Date.now()
    save()
  }
  return done
}

/** peste limita aleasă, ștergem de pe Drive cele mai vechi copii (doar ce a urcat aplicația) */
async function enforceLimit() {
  const max = getSettings().drive.maxGb
  if (!max) return
  const limit = max * 1024 ** 3
  const up = Object.entries(state.files)
    .filter(([, e]) => e.uploadedAt)
    .sort((a, b) => a[1].t - b[1].t)
  let total = up.reduce((a, [, e]) => a + e.size, 0)
  for (const [name, e] of up) {
    if (total <= limit) break
    // un clip deja șters de pe telefon rămâne doar pe Drive: nu-l ștergem și de acolo
    if (e.localDeleted) continue
    await deleteFile(e.id)
    state.files[name] = { ...e, uploadedAt: 0, evicted: true }
    total -= e.size
  }
  save()
}

/**
 * Retenția pe Drive (Setări → Confidențialitate): copiile urcate înainte de `before` se șterg.
 * Ca la limita de spațiu: un clip care nu mai e pe telefon rămâne pe Drive (e singura copie).
 */
export async function enforceDriveRetention(before: number): Promise<number> {
  if (running || !driveConnected()) return 0
  let n = 0
  for (const [name, e] of Object.entries(state.files)) {
    if (!e.uploadedAt || e.localDeleted || (e.t || e.uploadedAt) >= before) continue
    try {
      await deleteFile(e.id)
      state.files[name] = { ...e, uploadedAt: 0, evicted: true }
      n++
    } catch (err) {
      console.warn('Retenție Drive', name, err)
    }
  }
  if (n) save()
  return n
}

/** după deconectare: uităm legăturile (fișierele rămân în Drive) */
export function forgetDriveBackup() {
  state = { files: {} }
  save()
}
