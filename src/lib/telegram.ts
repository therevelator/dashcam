import { File, Paths } from 'expo-file-system'
import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy'
import { blurPlatesVideoMode, blurVideoAvailable, cancelExport, lastBlurStats, probeVideo, trimAvailable, trimVideo } from '../../modules/dashcam-storage/src'
import { TFLITE_SUPPORTED } from './device'
import { ensurePlatesModel } from './platesModel'
import { debugLog } from './debugLog'
import { notify } from './events'
import { getSettings, type TelegramEvent, type TelegramSettings } from './settings'
import { toPath, toUri } from './storage'
import { readTrack } from './track'
import { t as tr } from '../i18n'

/** Limita Bot API pentru fișiere trimise de bot (50 MB); păstrăm o margine. */
const MAX_VIDEO_BYTES = 49 * 1024 * 1024

const api = (t: TelegramSettings, method: string) => `https://api.telegram.org/bot${t.token.trim()}/${method}`

/**
 * Eroare de la Telegram sau de rețea, clasificată pentru coada de trimitere:
 * - `retryable`: fără internet, 429 (prea multe mesaje), 5xx -> mai încercăm;
 * - `fatal`: token / chat greșit, bot blocat -> nu are rost să insistăm.
 */
export class TelegramError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly retryable: boolean,
    readonly retryAfterMs = 0,
  ) {
    super(message)
  }
  get fatal() {
    return this.code === 401 || this.code === 403 || (this.code === 400 && /chat not found|bot was blocked|user is deactivated/i.test(this.message))
  }
}

/** Fără internet: fără textul brut al sistemului („fetch failed: java.net…”), care nu ajută pe nimeni. */
const noConnection = () => new TelegramError(tr('fără conexiune la internet'), null, true)

const CALL_TIMEOUT_MS = 120_000

export async function call(t: TelegramSettings, method: string, body: FormData | Record<string, unknown>) {
  const isForm = body instanceof FormData
  const ctrl = new AbortController()
  // un upload agățat (semnal slab) nu ține coada blocată la nesfârșit
  const timer = setTimeout(() => ctrl.abort(), isForm ? CALL_TIMEOUT_MS * 3 : CALL_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(api(t, method), {
      method: 'POST',
      headers: isForm ? undefined : { 'Content-Type': 'application/json' },
      body: isForm ? body : JSON.stringify(body),
      signal: ctrl.signal,
    })
  } catch {
    throw noConnection()
  } finally {
    clearTimeout(timer)
  }
  const json = (await res.json().catch(() => null)) as {
    ok: boolean
    description?: string
    error_code?: number
    parameters?: { retry_after?: number }
    result?: unknown
  } | null
  if (!json?.ok) {
    const code = json?.error_code ?? res.status
    const retryAfter = (json?.parameters?.retry_after ?? 0) * 1000
    throw new TelegramError(json?.description ?? tr('HTTP {status}', { status: res.status }), code, code === 429 || code >= 500, retryAfter)
  }
  return json.result
}

/**
 * Trimite un fișier (clip / document) la Telegram. Folosim `uploadAsync` din expo-file-system, care
 * citește fișierul direct de pe disc și construiește cererea multipart nativ. `fetch` + FormData cu
 * `{ uri, name, type }` dădea „Unsupported FormDataPart implementation” pe Expo SDK 58 (fetch-ul nou
 * nu știe forma asta de parte) — de-aceea trecem pe upload nativ. Câmpurile text merg ca `parameters`.
 */
async function uploadFile(
  t: TelegramSettings,
  method: string,
  fileUri: string,
  fieldName: string,
  mimeType: string,
  params: Record<string, string>,
) {
  let res: { status: number; body: string }
  try {
    res = await uploadAsync(api(t, method), fileUri, {
      httpMethod: 'POST',
      uploadType: FileSystemUploadType.MULTIPART,
      fieldName,
      mimeType,
      parameters: params,
    })
  } catch {
    // chiar fără internet / upload întrerupt: lăsăm coada să reîncerce
    throw new TelegramError(tr('trimiterea fișierului a eșuat, probabil fără internet'), null, true)
  }
  const json = (() => {
    try {
      return JSON.parse(res.body) as { ok: boolean; description?: string; error_code?: number; parameters?: { retry_after?: number }; result?: unknown }
    } catch {
      return null
    }
  })()
  if (!json?.ok) {
    const code = json?.error_code ?? res.status
    const retryAfter = (json?.parameters?.retry_after ?? 0) * 1000
    throw new TelegramError(json?.description ?? tr('HTTP {status}', { status: res.status }), code, code === 429 || code >= 500, retryAfter)
  }
  return json.result
}

export const telegramReady = (t = getSettings().telegram) => t.enabled && !!t.token.trim() && !!t.chatId.trim()

export function mapsLink(lat: number, lon: number) {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`
}

export function wazeLink(lat: number, lon: number) {
  return `https://waze.com/ul?ll=${lat.toFixed(6)},${lon.toFixed(6)}&navigate=yes`
}

/** Textul pus într-un mesaj cu parse_mode HTML. */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface SendExtra {
  /** textul e HTML (escapat de noi) */
  html?: boolean
  /** fără sunet la destinatar */
  silent?: boolean
  /** butoane cu link sub mesaj, pe un rând */
  buttons?: { text: string; url: string }[]
}

const markup = (e?: SendExtra) =>
  e?.buttons?.length ? { inline_keyboard: [e.buttons.map((b) => ({ text: b.text, url: b.url }))] } : undefined

export async function sendMessage(text: string, t = getSettings().telegram, extra?: SendExtra) {
  return call(t, 'sendMessage', {
    chat_id: t.chatId.trim(),
    text: text.slice(0, 4096),
    disable_web_page_preview: true,
    ...(extra?.html ? { parse_mode: 'HTML' } : {}),
    ...(extra?.silent ? { disable_notification: true } : {}),
    ...(markup(extra) ? { reply_markup: markup(extra) } : {}),
  })
}

/**
 * Trimite clipul. Dacă trece de limita de 50 MB a botului, trimitem doar un mesaj
 * (clipul rămâne în Salvate pe telefon). Pentru alerte merg bine segmentele scurte la 720p–1080p.
 */
export async function sendVideo(path: string, caption: string, t = getSettings().telegram, asDocument = false, extra?: SendExtra) {
  const file = new File(toUri(path))
  if (!file.exists) {
    await sendMessage(tr('{caption}\n(clipul nu mai e pe telefon)', { caption }), t, extra)
    return
  }
  const size = file.size ?? 0
  if (size > MAX_VIDEO_BYTES) {
    await sendMessage(tr('{caption}\n(Clipul are {0} MB, peste limita de 50 MB a Telegram; e salvat pe telefon.)', { caption, 0: Math.round(size / 1024 ** 2) }), t, extra)
    return
  }
  // Bot API sendVideo: MP4, ≤50 MB; dimensiunile și durata explicite (altfel unele clienturi
  // ghicesc greșit). Miniatura o lăsăm pe seama Telegram (uploadAsync trimite un singur fișier).
  const probe = probeVideo(toPath(path))
  const track = readTrack(toPath(path))
  const params = (field: 'video' | 'document'): Record<string, string> => {
    const p: Record<string, string> = { chat_id: t.chatId.trim(), caption: caption.slice(0, 1024) }
    if (extra?.html) p.parse_mode = 'HTML'
    if (extra?.silent) p.disable_notification = 'true'
    const m = markup(extra)
    if (m) p.reply_markup = JSON.stringify(m)
    if (field === 'video') {
      p.supports_streaming = 'true'
      if (probe?.width && probe.height) {
        p.width = String(probe.width)
        p.height = String(probe.height)
      }
      if (track) p.duration = String(Math.max(1, Math.round((track.end - track.start) / 1000)))
    }
    return p
  }
  if (asDocument) {
    await uploadFile(t, 'sendDocument', file.uri, 'document', 'video/mp4', params('document'))
    return
  }
  try {
    await uploadFile(t, 'sendVideo', file.uri, 'video', 'video/mp4', params('video'))
  } catch (e) {
    // fără net: lăsăm coada să reîncerce; altfel Telegram a refuzat clipul ca video (format / codec)
    if (e instanceof TelegramError && (e.retryable || e.fatal)) throw e
    console.warn('sendVideo a eșuat, trimit ca document', e)
    notify(tr('Telegram a refuzat clipul ca video ({message}); se trimite ca fișier', { message: (e as Error).message }), 'error')
    await uploadFile(t, 'sendDocument', file.uri, 'document', 'video/mp4', params('document'))
  }
}

/** Un fișier oarecare (raportul PDF), ca document, cu legenda dată (≤1024 caractere). */
export async function sendDocument(path: string, mime: string, caption: string, t = getSettings().telegram, extra?: SendExtra) {
  const file = new File(toUri(path))
  if (!file.exists) {
    await sendMessage(tr('{caption}\n(fișierul nu mai e pe telefon)', { caption }), t, extra)
    return
  }
  if ((file.size ?? 0) > MAX_VIDEO_BYTES) {
    await sendMessage(tr('{caption}\n(fișierul trece de limita de 50 MB a Telegram)', { caption }), t, extra)
    return
  }
  const p: Record<string, string> = { chat_id: t.chatId.trim(), caption: caption.slice(0, 1024) }
  if (extra?.html) p.parse_mode = 'HTML'
  if (extra?.silent) p.disable_notification = 'true'
  const m = markup(extra)
  if (m) p.reply_markup = JSON.stringify(m)
  await uploadFile(t, 'sendDocument', file.uri, 'document', mime, p)
}

/** Trimite o fotografie JPEG (ex. snapshot la alertă / fallback pe semnal slab). */
export async function sendPhoto(path: string, caption: string, t = getSettings().telegram, extra?: SendExtra) {
  const file = new File(toUri(path))
  if (!file.exists) {
    await sendMessage(caption, t, extra)
    return
  }
  const p: Record<string, string> = { chat_id: t.chatId.trim(), caption: caption.slice(0, 1024) }
  if (extra?.html) p.parse_mode = 'HTML'
  if (extra?.silent) p.disable_notification = 'true'
  const m = markup(extra)
  if (m) p.reply_markup = JSON.stringify(m)
  await uploadFile(t, 'sendPhoto', file.uri, 'photo', 'image/jpeg', p)
}

/** Verifică token-ul cu `getMe` fără a-l loga. */
export async function verifyBotToken(token: string): Promise<{ username: string; firstName: string }> {
  const clean = token.trim()
  if (!clean) throw new Error(tr('Token lipsă'))
  const res = await fetch(`https://api.telegram.org/bot${clean}/getMe`).catch(() => {
    throw noConnection()
  })
  const json = (await res.json().catch(() => null)) as {
    ok: boolean
    description?: string
    result?: { username?: string; first_name?: string }
  } | null
  if (!json?.ok || !json.result?.username) {
    throw new Error(json?.description ?? tr('Token invalid'))
  }
  return { username: `@${json.result.username}`, firstName: json.result.first_name ?? json.result.username }
}

/**
 * Chat ID-ul îl aflăm din ultimul mesaj primit de bot: trimite-i /start din Telegram
 * de pe telefonul care trebuie să primească alertele, cât „Conectează” așteaptă.
 */
export async function detectChatId(token: string): Promise<{ id: string; name: string } | null> {
  const res = await fetch(`https://api.telegram.org/bot${token.trim()}/getUpdates`).catch(() => {
    throw noConnection()
  })
  const json = (await res.json()) as {
    ok: boolean
    description?: string
    result?: { message?: { chat: { id: number; first_name?: string; title?: string; username?: string } } }[]
  }
  if (!json.ok) throw new Error(json.description ?? tr('Token invalid'))
  const last = [...(json.result ?? [])].reverse().find((u) => u.message?.chat)
  if (!last?.message) return null
  const c = last.message.chat
  return { id: String(c.id), name: c.title ?? c.first_name ?? c.username ?? String(c.id) }
}

export interface AlertClipOptions {
  /** ce fel de eveniment e (preferințele din Setări → Telegram); fără = alertă de impact / salvare */
  event?: TelegramEvent
  /** forțează fără sunet / cu sunet; implicit informările merg fără sunet dacă e bifat în Setări */
  silent?: boolean
  /** fără detaliile automate (adresă, baterie, spațiu…), ex. rezumatele care au deja tot */
  plain?: boolean
  /** taie clipul la atâtea secunde înainte de trimitere (copie separată, 720p) */
  trimToSec?: number
  /** momentul evenimentului (ms): bucata tăiată începe cu câteva secunde înainte de el */
  eventAt?: number
  /** locația evenimentului: pleacă și ca pin după mesaj */
  location?: { latitude: number; longitude: number } | null
  /** pinul separat de după mesaj (implicit: alertele de impact / parcare); adresa și butoanele rămân oricum */
  pin?: boolean
  /** linkul Live (https): buton „Vezi live” sub mesaj; video-ul pornește doar cât e deschisă pagina */
  liveUrl?: string | null
  /** trece și la condus / cu alertele oprite (butoanele de test din Setări) */
  force?: boolean
  /** un fișier atașat (ex. raportul PDF al zilei), trimis ca document cu textul ca legendă */
  document?: { path: string; mime: string }
  /** snapshot JPEG opțional (folosit la alertă sau ca fallback când semnalul e prea slab pentru video) */
  photoPath?: string
}

/** cât din bucata tăiată e înainte de eveniment */
const LEAD_IN_MS = 5_000

/** ținta de mărime pentru copia de Telegram (sub limita de 50 MB a botului) */
const TG_TARGET_BYTES = 44 * 1024 * 1024

/**
 * Copia de Telegram a clipului: mereu re-encodată H.264 + AAC, SDR, 720p, ca să se redea în
 * orice client (originalul poate fi HEVC / HDR / 4K, pe care Telegram îl arăta „unsupported
 * format”). Cu `sec`, doar `sec` secunde în jurul evenimentului (parcare); altfel tot clipul, cu
 * bitrate-ul ales să încapă sub 50 MB. Dacă n-avem modulul nativ sau re-encodarea pică, întoarcem
 * originalul cu eroarea reală: pleacă atunci ca fișier (document), nu ca video, ca să nu mai apară
 * „unsupported format” în chat.
 */
export async function telegramCopy(
  path: string,
  sec?: number,
  eventAt?: number,
): Promise<{ path: string; temp: boolean; error?: string }> {
  const src = toPath(path)
  if (!trimAvailable()) {
    const p = probeVideo(src)
    return { path: src, temp: false, error: p && !p.shareable ? tr('conversia nu e disponibilă pe telefon') : undefined }
  }
  const track = readTrack(src)
  const durMs = track ? track.end - track.start : 0
  let from = 0
  let to = 0 // 0 = până la final
  if (sec && durMs > sec * 1000 + 2000) {
    const want = sec * 1000
    from = eventAt && track ? Math.max(0, eventAt - track.start - LEAD_IN_MS) : 0
    if (from + want > durMs) from = Math.max(0, durMs - want)
    to = from + want
  }
  const lenSec = Math.max(5, ((to || durMs || 180_000) - from) / 1000)
  const bitrate = Math.round(Math.min(3_500_000, Math.max(800_000, (TG_TARGET_BYTES * 8) / lenSec - 128_000)))
  const out = toPath(new File(Paths.cache, `tg_${Date.now()}.mp4`).uri)
  try {
    await trimVideo(src, out, from, to, 720, bitrate)
    const blurred = await blurForTelegram(out, bitrate)
    return { path: blurred, temp: true }
  } catch (e) {
    const error = (e as Error)?.message ?? String(e)
    console.warn('Copia pentru Telegram a eșuat, trimit originalul ca fișier', e)
    try {
      new File(toUri(out)).delete()
    } catch {}
    return { path: src, temp: false, error }
  }
}

/**
 * Numerele altor mașini pixelate în copia de Telegram (setarea „Blur pe numere în Live și Telegram”).
 * Modul rapid: detectorul la fiecare al 3-lea cadru pe copia de 720p, același bitrate (sub 50 MB).
 * Dacă blur-ul pică, pleacă copia fără blur (alerta e mai importantă decât blur-ul), cu un avertisment în jurnal.
 */
const BLUR_MAX_MS = 4 * 60_000
async function blurForTelegram(path: string, bitrate: number): Promise<string> {
  if (getSettings().plates.blurOutgoing === false || !blurVideoAvailable()) return path
  const out = toPath(new File(Paths.cache, `tg_blur_${Date.now()}.mp4`).uri)
  try {
    const model = TFLITE_SUPPORTED ? await ensurePlatesModel() : null
    const id = `tg_${Date.now()}`
    let timer: ReturnType<typeof setTimeout> | undefined
    // o alertă nu așteaptă la nesfârșit un codec blocat
    const late = new Promise<never>((_, no) => {
      timer = setTimeout(() => (cancelExport(id), no(new Error('timeout'))), BLUR_MAX_MS)
    })
    const n = await Promise.race([blurPlatesVideoMode(path, out, id, model, true, bitrate), late]).finally(() => clearTimeout(timer))
    debugLog('I', 'telegram', `blur pe copie: ${n} numere`, lastBlurStats())
    const f = new File(toUri(out))
    if (!f.exists || (f.size ?? 0) < 1024) throw new Error('empty')
    try {
      new File(toUri(path)).delete()
    } catch {}
    return out
  } catch (e) {
    console.warn('Blur pe copia de Telegram a eșuat, trimit copia fără blur', e)
    debugLog('W', 'telegram', 'copia a plecat fără blur', e)
    try {
      new File(toUri(out)).delete()
    } catch {}
    return path
  }
}

/** Trimite și un pin de locație (se deschide direct în hartă în Telegram). */
export async function sendLocation(lat: number, lon: number, t = getSettings().telegram, silent = false) {
  return call(t, 'sendLocation', {
    chat_id: t.chatId.trim(),
    latitude: lat,
    longitude: lon,
    ...(silent ? { disable_notification: true } : {}),
  })
}
