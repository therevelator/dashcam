import { File } from 'expo-file-system'
import { notify } from './events'
import { getSettings, type TelegramSettings } from './settings'
import { toUri } from './storage'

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
  const form = new FormData()
  form.append('chat_id', t.chatId.trim())
  form.append('caption', caption)
  form.append('supports_streaming', 'true')
  // React Native trimite fișierul din { uri, name, type }
  form.append('video', { uri: file.uri, name: file.name, type: 'video/mp4' } as unknown as Blob)
  await call(t, 'sendVideo', form)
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

/** Alertă fără să blocheze nimic: erorile apar doar ca toast. */
export function alertAsync(text: string, videoPath?: string) {
  const t = getSettings().telegram
  if (!telegramReady(t)) return
  const job = videoPath && t.sendVideo ? sendVideo(videoPath, text, t) : sendMessage(text, t)
  job.catch((e) => notify(`Telegram: ${(e as Error).message}`, 'error'))
}
