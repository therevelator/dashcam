import { File, Paths } from 'expo-file-system'
import { trimAvailable, trimVideo } from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { getSettings, type TelegramSettings } from './settings'
import { toPath, toUri } from './storage'
import { readTrack } from './track'

/** Limita Bot API pentru fișiere trimise de bot (50 MB); păstrăm o margine. */
const MAX_VIDEO_BYTES = 49 * 1024 * 1024

const api = (t: TelegramSettings, method: string) => `https://api.telegram.org/bot${t.token.trim()}/${method}`

async function call(t: TelegramSettings, method: string, body: FormData | Record<string, unknown>) {
  const isForm = body instanceof FormData
  const res = await fetch(api(t, method), {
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
export async function sendVideo(path: string, caption: string, t = getSettings().telegram) {
  const file = new File(toUri(path))
  const size = file.size ?? 0
  if (size > MAX_VIDEO_BYTES) {
    await sendMessage(`${caption}\n(Clipul are ${Math.round(size / 1024 ** 2)} MB, peste limita de 50 MB a Telegram; e salvat pe telefon.)`, t)
    return
  }
  const form = (field: 'video' | 'document') => {
    const f = new FormData()
    f.append('chat_id', t.chatId.trim())
    f.append('caption', caption)
    if (field === 'video') f.append('supports_streaming', 'true')
    // React Native trimite fișierul din { uri, name, type }
    f.append(field, { uri: file.uri, name: file.name, type: 'video/mp4' } as unknown as Blob)
    return f
  }
  try {
    await call(t, 'sendVideo', form('video'))
  } catch (e) {
    // Telegram refuză uneori clipul ca video (format / codec): îl trimitem ca fișier, să ajungă oricum
    console.warn('sendVideo a eșuat, trimit ca document', e)
    await call(t, 'sendDocument', form('document'))
  }
}

/**
 * Chat ID-ul îl aflăm din ultimul mesaj primit de bot: trimite-i /start din Telegram
 * de pe telefonul care trebuie să primească alertele, apoi apasă „Detectează”.
 */
export async function detectChatId(token: string): Promise<{ id: string; name: string } | null> {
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
}

/** cât din bucata tăiată e înainte de eveniment */
const LEAD_IN_MS = 5_000

/**
 * Copie scurtă a clipului pentru Telegram: `sec` secunde în jurul evenimentului, la 720p.
 * Dacă clipul e deja scurt, nu avem modulul nativ sau tăierea pică, întoarcem originalul.
 */
async function shortCopy(path: string, sec: number, eventAt?: number): Promise<{ path: string; temp: boolean }> {
  const src = toPath(path)
  const track = readTrack(src)
  const durMs = track ? track.end - track.start : 0
  const want = sec * 1000
  if (!trimAvailable() || !track || durMs <= want + 2000) return { path: src, temp: false }
  let from = eventAt ? Math.max(0, eventAt - track.start - LEAD_IN_MS) : 0
  if (from + want > durMs) from = Math.max(0, durMs - want)
  const out = toPath(new File(Paths.cache, `tg_${Date.now()}.mp4`).uri)
  try {
    await trimVideo(src, out, from, from + want)
    return { path: out, temp: true }
  } catch (e) {
    console.warn('Tăierea pentru Telegram a eșuat, trimit clipul întreg', e)
    return { path: src, temp: false }
  }
}

/** Alertă fără să blocheze nimic: erorile apar doar ca toast. */
export function alertAsync(text: string, videoPath?: string, opts: AlertClipOptions = {}) {
  const t = getSettings().telegram
  if (!telegramReady(t)) return
  const job =
    videoPath && t.sendVideo
      ? (async () => {
          const clip = opts.trimToSec ? await shortCopy(videoPath, opts.trimToSec, opts.eventAt) : { path: videoPath, temp: false }
          try {
            await sendVideo(clip.path, text, t)
          } finally {
            if (clip.temp) {
              try {
                new File(toUri(clip.path)).delete()
              } catch {}
            }
          }
        })()
      : sendMessage(text, t)
  job.catch((e) => notify(`Telegram: ${(e as Error).message}`, 'error'))
}
