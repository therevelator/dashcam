import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy'
import { googleAuthAvailable, googleAuthorize } from '../../modules/dashcam-storage/src'
import { getSettings, updateSettings, type DriveSettings } from './settings'
import { toUri } from './storage-paths'
import { t } from '../i18n'
import { APP_NAME, MOTO } from './variant'

/**
 * Google Drive: conectarea contului și urcarea fișierelor (API-ul Drive prin HTTP).
 *
 * Android: „Conectează cu Google” nativ (Google Identity Services): alegi contul, accepți, gata;
 * tokenul de acces îl dă telefonul, iar aplicația e recunoscută după pachet + SHA-1 (clientul Android
 * din Google Cloud, nimic de introdus în aplicație). iOS (și rezervă): „fluxul pentru dispozitive”
 * OAuth cu clientul pus la build: un cod scurt introdus pe google.com/device.
 * Scope-ul e `drive.file`: aplicația vede DOAR fișierele create de ea (folderul IronGate Drive).
 */

const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
export const DRIVE_FOLDER = APP_NAME
/** numele folderului înainte ca aplicația să se numească IronGate Drive: îl redenumim, clipurile și linkurile rămân */
const OLD_DRIVE_FOLDER = MOTO ? null : 'DashCam'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message)
  }
  /** contul a fost deconectat din Google / tokenul revocat: trebuie reconectat */
  get authLost() {
    return this.status === 401 || /invalid_grant/.test(this.message)
  }
}

/** clientul OAuth: cel din Setări, altfel cel pus la build (secrete GitHub) */
export function driveClient(d: DriveSettings = getSettings().drive) {
  return {
    id: d.clientId.trim() || process.env.EXPO_PUBLIC_GDRIVE_CLIENT_ID || '',
    secret: d.clientSecret.trim() || process.env.EXPO_PUBLIC_GDRIVE_CLIENT_SECRET || '',
  }
}

/** Android cu Play Services: conectare nativă, fără client OAuth în aplicație */
export const nativeGoogle = () => googleAuthAvailable()
export const driveConfigured = (d: DriveSettings = getSettings().drive) => nativeGoogle() || !!driveClient(d).id
export const driveConnected = (d: DriveSettings = getSettings().drive) =>
  (nativeGoogle() && d.nativeLinked) || (!!driveClient(d).id && !!d.refreshToken)

/** „Conectează cu Google” (Android): ecranul Google de alegere a contului și acord pentru Drive */
export async function connectGoogleNative(): Promise<string> {
  let r: { accessToken: string | null; email: string | null } | null
  try {
    r = await googleAuthorize(true)
  } catch (e) {
    throw new DriveError((e as Error).message, null)
  }
  if (!r?.accessToken) throw new DriveError(t('Google nu a dat acces la Drive'), null)
  token = { value: r.accessToken, until: Date.now() + 50 * 60_000 }
  setDrive({ nativeLinked: true, refreshToken: '' })
  const account = r.email || (await driveAccount().catch(() => ''))
  setDrive({ account })
  return account
}

const setDrive = (patch: Partial<DriveSettings>) => updateSettings((s) => ({ ...s, drive: { ...s.drive, ...patch } }))

const form = (o: Record<string, string>) =>
  Object.entries(o)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')

async function oauth(url: string, body: Record<string, string>) {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(body) })
  } catch (e) {
    throw new DriveError(t('fără conexiune ({message})', { message: (e as Error).message }), null)
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { status: res.status, json }
}

// ---------------------------------------------------------------- conectarea contului

export interface DeviceCode {
  userCode: string
  url: string
  expiresAt: number
  /** se rezolvă cu contul conectat, sau aruncă (expirat / refuzat / anulat) */
  done: Promise<string>
  cancel: () => void
}

export async function startDriveLogin(): Promise<DeviceCode> {
  const c = driveClient()
  if (!c.id) throw new DriveError(t('Lipsește clientul OAuth (Setări → Google Drive → Client OAuth)'), null)
  const { status, json } = await oauth('https://oauth2.googleapis.com/device/code', { client_id: c.id, scope: SCOPE })
  if (status !== 200) throw new DriveError(t('Google a refuzat cererea: {0}', { 0: json.error_description ?? json.error ?? status }), status)
  const deviceCode = String(json.device_code)
  let interval = Math.max(5, Number(json.interval) || 5) * 1000
  const expiresAt = Date.now() + (Number(json.expires_in) || 1800) * 1000
  let cancelled = false
  const done = (async () => {
    while (!cancelled && Date.now() < expiresAt) {
      await new Promise((r) => setTimeout(r, interval))
      if (cancelled) break
      const r = await oauth('https://oauth2.googleapis.com/token', {
        client_id: c.id,
        ...(c.secret ? { client_secret: c.secret } : {}),
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }).catch(() => null)
      if (!r) continue // fără net o clipă: mai încercăm
      if (r.status === 200 && r.json.refresh_token) {
        token = { value: String(r.json.access_token), until: Date.now() + (Number(r.json.expires_in) || 3600) * 1000 - 60_000 }
        setDrive({ refreshToken: String(r.json.refresh_token) })
        const account = await driveAccount().catch(() => '')
        setDrive({ account })
        return account
      }
      const err = String(r.json.error ?? '')
      if (err === 'authorization_pending') continue
      if (err === 'slow_down') {
        interval += 5000
        continue
      }
      if (err === 'access_denied') throw new DriveError(t('Accesul a fost refuzat din contul Google'), 403)
      if (err === 'expired_token') break
      throw new DriveError(t('Google: {0}', { 0: r.json.error_description ?? err ?? r.status }), r.status)
    }
    throw new DriveError(cancelled ? t('Anulat') : t('Codul a expirat; încearcă din nou'), null)
  })()
  return {
    userCode: String(json.user_code),
    url: String(json.verification_url ?? json.verification_uri ?? 'https://www.google.com/device'),
    expiresAt,
    done,
    cancel: () => {
      cancelled = true
    },
  }
}

export function disconnectDrive() {
  // revocăm accesul (tokenul de reîmprospătare sau, la conectarea nativă, cel de acces curent)
  const rt = getSettings().drive.refreshToken || token?.value
  token = null
  setDrive({ refreshToken: '', nativeLinked: false, account: '' })
  if (rt) void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(rt)}`, { method: 'POST' }).catch(() => {})
}

// ---------------------------------------------------------------- tokenul de acces

let token: { value: string; until: number } | null = null

async function accessToken(): Promise<string> {
  if (token && Date.now() < token.until) return token.value
  const d = getSettings().drive
  if (nativeGoogle() && d.nativeLinked) {
    // tokenul nou îl cere telefonul, fără ecran, cât timp accesul nu a fost revocat
    const r = await googleAuthorize(false).catch((e: Error) => {
      throw new DriveError(t('Google: {message}', { message: e.message }), null)
    })
    if (!r?.accessToken) {
      setDrive({ nativeLinked: false })
      throw new DriveError(t('Accesul la Google Drive a fost retras: apasă din nou „Conectează cu Google”'), 401)
    }
    token = { value: r.accessToken, until: Date.now() + 50 * 60_000 }
    return token.value
  }
  const c = driveClient(d)
  if (!c.id || !d.refreshToken) throw new DriveError(t('Google Drive nu e conectat'), 401)
  const { status, json } = await oauth('https://oauth2.googleapis.com/token', {
    client_id: c.id,
    ...(c.secret ? { client_secret: c.secret } : {}),
    refresh_token: d.refreshToken,
    grant_type: 'refresh_token',
  })
  if (status !== 200) {
    const e = new DriveError(t('reconectarea la Google a eșuat: {0}', { 0: json.error_description ?? json.error ?? status }), status === 400 && json.error === 'invalid_grant' ? 401 : status)
    // tokenul revocat (sau expirat după 7 zile, la un client OAuth în modul „Testing”): reconectare
    if (e.authLost) setDrive({ refreshToken: '' })
    throw e
  }
  token = { value: String(json.access_token), until: Date.now() + (Number(json.expires_in) || 3600) * 1000 - 60_000 }
  return token.value
}

async function api<T = Record<string, unknown>>(method: string, url: string, body?: unknown): Promise<T> {
  const at = await accessToken()
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${at}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch (e) {
    throw new DriveError(t('fără conexiune ({message})', { message: (e as Error).message }), null)
  }
  if (res.status === 204) return {} as T
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!res.ok) {
    if (res.status === 401) token = null
    throw new DriveError(json.error?.message ?? `HTTP ${res.status}`, res.status)
  }
  return json as T
}

// ---------------------------------------------------------------- fișiere

export async function driveAccount(): Promise<string> {
  const r = await api<{ user?: { emailAddress?: string; displayName?: string } }>('GET', `${API}/about?fields=user(emailAddress,displayName)`)
  return r.user?.emailAddress ?? r.user?.displayName ?? ''
}

/** spațiul liber din contul Google (bytes), null = nelimitat / necunoscut */
export async function driveFreeBytes(): Promise<number | null> {
  const r = await api<{ storageQuota?: { limit?: string; usage?: string } }>('GET', `${API}/about?fields=storageQuota`)
  const q = r.storageQuota
  if (!q?.limit) return null
  return Number(q.limit) - Number(q.usage ?? 0)
}

/** folderul IronGate Drive din rădăcina Drive (îl facem dacă lipsește sau a fost șters) */
export async function ensureFolder(known?: string): Promise<string> {
  type Folder = { id: string; name?: string; trashed?: boolean }
  const use = async (f: Folder) => {
    // doar numele pus de noi: unul ales de om în Drive rămâne; dacă nu merge, folderul e bun și așa
    if (OLD_DRIVE_FOLDER && f.name === OLD_DRIVE_FOLDER) await api('PATCH', `${API}/files/${f.id}?fields=id`, { name: DRIVE_FOLDER }).catch(() => {})
    return f.id
  }
  if (known) {
    try {
      const f = await api<Folder>('GET', `${API}/files/${known}?fields=id,name,trashed`)
      if (!f.trashed) return await use(f)
    } catch (e) {
      if (!(e instanceof DriveError) || e.status !== 404) throw e
    }
  }
  for (const name of [DRIVE_FOLDER, OLD_DRIVE_FOLDER]) {
    if (!name) continue
    const q = encodeURIComponent(`name='${name}' and mimeType='${FOLDER_MIME}' and trashed=false`)
    const found = await api<{ files?: Folder[] }>('GET', `${API}/files?q=${q}&fields=files(id,name)&spaces=drive`)
    if (found.files?.[0]) return use(found.files[0])
  }
  const made = await api<{ id: string }>('POST', `${API}/files?fields=id`, { name: DRIVE_FOLDER, mimeType: FOLDER_MIME })
  return made.id
}

export const driveLink = (id: string) => `https://drive.google.com/file/d/${id}/view`

/**
 * Rezervă fișierul pe Drive (doar numele, fără conținut): linkul există de acum și intră în codul QR
 * din raport chiar dacă clipul urcă abia când telefonul prinde Wi-Fi. Costă câțiva KB de date.
 */
export async function reserveFile(folderId: string, name: string, mime: string, description?: string): Promise<string> {
  const r = await api<{ id: string }>('POST', `${API}/files?fields=id`, { name, parents: [folderId], mimeType: mime, description })
  if (getSettings().drive.publicLinks) await makePublic(r.id).catch(() => {})
  return r.id
}

export async function makePublic(id: string) {
  await api('POST', `${API}/files/${id}/permissions`, { role: 'reader', type: 'anyone' })
}

export async function deleteFile(id: string) {
  try {
    await api('DELETE', `${API}/files/${id}`)
  } catch (e) {
    if (!(e instanceof DriveError) || e.status !== 404) throw e
  }
}

/** există încă pe Drive (n-a fost șters de mână)? */
export async function fileExists(id: string): Promise<boolean> {
  try {
    const f = await api<{ trashed?: boolean }>('GET', `${API}/files/${id}?fields=id,trashed`)
    return !f.trashed
  } catch (e) {
    if (e instanceof DriveError && e.status === 404) return false
    throw e
  }
}

/**
 * Urcă conținutul unui fișier deja rezervat (sesiune „resumable”, fișierul trimis dintr-o bucată de
 * pe disc, fără să-l încărcăm în memorie). Întoarce mărimea confirmată de Drive.
 */
export async function uploadContent(id: string, path: string, mime: string): Promise<number> {
  const at = await accessToken()
  let init: Response
  try {
    init = await fetch(`${UPLOAD}/files/${id}?uploadType=resumable&fields=id,size`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${at}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime },
      body: '{}',
    })
  } catch (e) {
    throw new DriveError(t('fără conexiune ({message})', { message: (e as Error).message }), null)
  }
  const session = init.headers.get('location') ?? init.headers.get('Location')
  if (!init.ok || !session) {
    const j = (await init.json().catch(() => ({}))) as { error?: { message?: string } }
    if (init.status === 401) token = null
    throw new DriveError(j.error?.message ?? t('pornirea urcării a eșuat (HTTP {status})', { status: init.status }), init.status)
  }
  let res: { status: number; body: string }
  try {
    res = await uploadAsync(session, toUri(path), {
      httpMethod: 'PUT',
      uploadType: FileSystemUploadType.BINARY_CONTENT,
      headers: { 'Content-Type': mime },
    })
  } catch (e) {
    throw new DriveError(t('urcarea s-a întrerupt ({message})', { message: (e as Error).message }), null)
  }
  if (res.status !== 200 && res.status !== 201) throw new DriveError(t('Drive a respins fișierul (HTTP {status})', { status: res.status }), res.status)
  try {
    return Number((JSON.parse(res.body) as { size?: string }).size ?? -1)
  } catch {
    return -1
  }
}

export const mimeOf = (name: string) =>
  /\.mov$/i.test(name)
    ? 'video/quicktime'
    : /\.mp4$/i.test(name)
      ? 'video/mp4'
      : /\.png$/i.test(name)
        ? 'image/png'
        : /\.heic$/i.test(name)
          ? 'image/heic'
          : /\.pdf$/i.test(name)
            ? 'application/pdf'
            : /\.zip$/i.test(name)
              ? 'application/zip'
              : 'image/jpeg'

/** fișier mic, scris și urcat dintr-o bucată (ex. raportul PDF), fără rezervare separată */
export async function uploadNew(folderId: string, path: string, name: string): Promise<string> {
  const mime = mimeOf(name)
  const id = await reserveFile(folderId, name, mime)
  await uploadContent(id, path, mime)
  return id
}

