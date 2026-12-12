import { File, Paths } from 'expo-file-system'
import { probeVideo, trimAvailable, trimVideo, videoThumbnail } from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { getSettings, type TelegramSettings } from './settings'
import { toPath, toUri } from './storage'
import { readTrack } from './track'

/** Limita Bot API pentru fișiere trimise de bot (50 MB); păstrăm o margine. */
const MAX_VIDEO_BYTES = 49 * 1024 * 1024

const api = (t: TelegramSettings, method: string) => `https://api.telegram.org/bot${t.token.trim()}/${method}`

export async function call(t: TelegramSettings, method: string, body: FormData | Record<string, unknown>, signal?: AbortSignal) {
  const isForm = body instanceof FormData
  const res = await fetch(api(t, method), {
    signal,
    method: 'POST',
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  })
  const json = (await res.json().catch(() => null)) as { ok: boolean; description?: string; result?: unknown } | null
  if (!json?.ok) throw new Error(json?.description ?? `HTTP ${res.status}`)
  return json.result
}

export const telegramReady = (t = getSettings().telegram) => t.enabled && !!t.token.trim() && !!t.chatId.trim()

export function mapsLink(lat: number, lon: number) {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`
}

export async function sendMessage(text: string, t = getSettings().telegram) {
  return call(t, 'sendMessage', { chat_id: t.chatId.trim(), text, disable_web_page_preview: true })
}

/**
 * Trimite clipul. Dacă trece de limita de 50 MB a botului, trimitem doar un mesaj
 * (clipul rămâne în Salvate pe telefon). Pentru alerte merg bine segmentele scurte la 720p–1080p.
 */
export async function sendVideo(path: string, caption: string, t = getSettings().telegram, asDocument = false) {
  const file = new File(toUri(path))
  const size = file.size ?? 0
  if (size > MAX_VIDEO_BYTES) {
    await sendMessage(`${caption}\n(Clipul are ${Math.round(size / 1024 ** 2)} MB, peste limita de 50 MB a Telegram; e salvat pe telefon.)`, t)
    return
  }
  // Bot API sendVideo: MP4, ≤50 MB; dimensiunile și durata explicite (altfel unele clienturi
  // ghicesc greșit), plus miniatură JPEG ≤320 px / <200 kB trimisă prin attach://
  const probe = probeVideo(toPath(path))
  const track = readTrack(toPath(path))
  const thumb = new File(Paths.cache, `tg_thumb_${Date.now()}.jpg`)
  const hasThumb = !asDocument && videoThumbnail(toPath(path), toPath(thumb.uri), 1000)
  const form = (field: 'video' | 'document') => {
    const f = new FormData()
    f.append('chat_id', t.chatId.trim())
    f.append('caption', caption)
    if (field === 'video') {
      f.append('supports_streaming', 'true')
      if (probe?.width && probe.height) {
        f.append('width', String(probe.width))
        f.append('height', String(probe.height))
      }
      if (track) f.append('duration', String(Math.max(1, Math.round((track.end - track.start) / 1000))))
      if (hasThumb) {
        f.append('thumbnail', 'attach://thumb')
        f.append('thumb', { uri: thumb.uri, name: 'thumb.jpg', type: 'image/jpeg' } as unknown as Blob)
      }
    }
    // React Native trimite fișierul din { uri, name, type }
    f.append(field, { uri: file.uri, name: file.name, type: 'video/mp4' } as unknown as Blob)
    return f
  }
  try {
    if (asDocument) {
      await call(t, 'sendDocument', form('document'))
      return
    }
    try {
      await call(t, 'sendVideo', form('video'))
    } catch (e) {
      // Telegram refuză uneori clipul ca video (format / codec): îl trimitem ca fișier, să ajungă oricum
      console.warn('sendVideo a eșuat, trimit ca document', e)
      notify(`Telegram a refuzat clipul ca video (${(e as Error).message}); îl trimit ca fișier`, 'error')
      await call(t, 'sendDocument', form('document'))
    }
  } finally {
    if (hasThumb) {
      try {
        thumb.delete()
      } catch {}
    }
  }
}

/**
 * Chat ID-ul îl aflăm din ultimul mesaj primit de bot: trimite-i /start din Telegram
 * de pe telefonul care trebuie să primească alertele, apoi apasă „Detectează”.
 */
export async function detectChatId(token: string): Promise<{ id: string; name: string } | null> {
  // ascultarea comenzilor (acces de la distanță) citește tot getUpdates: o oprim cât detectăm
  const resume = pauseHook?.()
  try {
    return await detectChatIdInner(token)
  } finally {
    resume?.()
  }
}

let pauseHook: (() => () => void) | null = null
/** remote.ts se înregistrează aici (fără import circular) */
export const setTelegramPauseHook = (h: () => () => void) => {
  pauseHook = h
}

async function detectChatIdInner(token: string): Promise<{ id: string; name: string } | null> {
  const res = await fetch(`https://api.telegram.org/bot${token.trim()}/getUpdates`)
  const json = (await res.json()) as {
    ok: boolean
    description?: string
    result?: { message?: { chat: { id: number; first_name?: string; title?: string; username?: string } } }[]
  }
  if (!json.ok) throw new Error(json.description ?? 'Token invalid')
  const last = [...(json.result ?? [])].reverse().find((u) => u.message?.chat)
  if (!last?.message) return null
  const c = last.message.chat
  return { id: String(c.id), name: c.title ?? c.first_name ?? c.username ?? String(c.id) }
}

export interface AlertClipOptions {
  /** taie clipul la atâtea secunde înainte de trimitere (copie separată, 720p) */
  trimToSec?: number
  /** momentul evenimentului (ms): bucata tăiată începe cu câteva secunde înainte de el */
  eventAt?: number
  /** locația evenimentului: pleacă și ca pin după mesaj */
  location?: { latitude: number; longitude: number } | null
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
    return { path: src, temp: false, error: p && !p.shareable ? 'conversia nu e disponibilă pe telefon' : undefined }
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
    return { path: out, temp: true }
  } catch (e) {
    const error = (e as Error)?.message ?? String(e)
    console.warn('Copia pentru Telegram a eșuat, trimit originalul ca fișier', e)
    try {
      new File(toUri(out)).delete()
    } catch {}
    return { path: src, temp: false, error }
  }
}

/** Trimite și un pin de locație (se deschide direct în hartă în Telegram). */
export async function sendLocation(lat: number, lon: number, t = getSettings().telegram) {
  return call(t, 'sendLocation', { chat_id: t.chatId.trim(), latitude: lat, longitude: lon })
}

/** Alertă fără să blocheze nimic: erorile apar doar ca toast. */
export function alertAsync(text: string, videoPath?: string, opts: AlertClipOptions = {}) {
  const t = getSettings().telegram
  if (!telegramReady(t)) return
  const job =
    videoPath && t.sendVideo
      ? (async () => {
          const clip = await telegramCopy(videoPath, opts.trimToSec, opts.eventAt)
          if (clip.error) notify(`Telegram: n-am putut converti clipul (${clip.error}); îl trimit ca fișier`, 'error')
          try {
            await sendVideo(clip.path, clip.error ? `${text}\n(clipul original, ca fișier: ${clip.error})`.slice(0, 1000) : text, t, !!clip.error)
            if (opts.location) await sendLocation(opts.location.latitude, opts.location.longitude, t)
          } finally {
            if (clip.temp) {
              try {
                new File(toUri(clip.path)).delete()
              } catch {}
            }
          }
        })()
      : sendMessage(text, t).then(async () => {
          if (opts.location) await sendLocation(opts.location.latitude, opts.location.longitude, t)
        })
  job.catch((e) => notify(`Telegram: ${(e as Error).message}`, 'error'))
}
