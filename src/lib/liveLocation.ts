import { call, telegramReady, TelegramError } from './telegram'
import { getSettings } from './settings'
import { locale, t as tr } from '../i18n'

/**
 * Poziția live pe Telegram: un mesaj de locație „live” (harta din chat se mișcă singură, de oriunde,
 * fără server) + un mesaj text cu viteza, editate la câteva secunde. Telegram nu arată viteza în
 * locația live, de aceea mesajul separat. live_period 0x7FFFFFFF = fără termen (Bot API 7.6+).
 */
const FOREVER = 0x7fffffff
/**
 * cât de des edităm poziția: 2 s = 30 de cereri pe minut, sub limita Telegram de ~1 mesaj/s pe un
 * chat privat. Viteza merge pe butonul de sub hartă, în aceeași cerere (un singur apel pe pas).
 * La 429 (prea des) așteptăm cât cere Telegram (retry_after).
 */
const EVERY_MS = 2_000

export interface LivePoint {
  latitude: number
  longitude: number
  speedKmh: number | null
  heading: number | null
  accuracy: number | null
  label: string
}

let locMsg: number | null = null
let textMsg: number | null = null
let lastSent = 0
let lastText = ''
let lastTextAt = 0
let busy = false
let starting: Promise<void> | null = null

const hms = () => new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function speedText(p: LivePoint) {
  const mph = getSettings().speedUnit === 'mph'
  const v = p.speedKmh == null ? '–' : String(Math.round(mph ? p.speedKmh / 1.609 : p.speedKmh))
  return `🚗 <b>${v} ${mph ? 'mph' : 'km/h'}</b> · ${p.label}\n📍 <a href="${mapsUrl(p)}">${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}</a>\n🕒 ${tr('actualizat')} ${hms()}`
}

const mapsUrl = (p: LivePoint) => `https://maps.google.com/?q=${p.latitude.toFixed(6)},${p.longitude.toFixed(6)}`

/** butonul de sub harta live: viteza + ora, deschide Google Maps la poziția exactă */
function speedButton(p: LivePoint) {
  const mph = getSettings().speedUnit === 'mph'
  const v = p.speedKmh == null ? '–' : String(Math.round(mph ? p.speedKmh / 1.609 : p.speedKmh))
  return { inline_keyboard: [[{ text: tr('🚗 {v} {0} · {1} · Hartă', { v, 0: mph ? 'mph' : 'km/h', 1: hms() }), url: mapsUrl(p) }]] }
}

let pauseUntil = 0

async function begin(p: LivePoint) {
  const t = getSettings().telegram
  const chat = t.chatId.trim()
  const loc = (await call(t, 'sendLocation', {
    chat_id: chat,
    latitude: p.latitude,
    longitude: p.longitude,
    live_period: FOREVER,
    ...(p.heading != null && (p.speedKmh ?? 0) > 3 ? { heading: Math.max(1, Math.min(360, Math.round(p.heading) || 360)) } : {}),
    ...(p.accuracy != null ? { horizontal_accuracy: Math.min(1500, Math.max(0, p.accuracy)) } : {}),
    disable_notification: true,
    reply_markup: speedButton(p),
  })) as { message_id: number }
  locMsg = loc.message_id
  lastText = speedText(p)
  const txt = (await call(t, 'sendMessage', { chat_id: chat, text: lastText, parse_mode: 'HTML', disable_notification: true, disable_web_page_preview: true })) as {
    message_id: number
  }
  textMsg = txt.message_id
  lastSent = Date.now()
}

const notModified = (e: unknown) => e instanceof TelegramError && /not modified/i.test(e.message)
const gone = (e: unknown) => e instanceof TelegramError && e.code === 400 && /not found|can't be edited|expired/i.test(e.message)

/** Trimite / actualizează poziția live (de apelat la fiecare fix GPS; se rărește singur). */
export async function liveLocationUpdate(p: LivePoint) {
  const t = getSettings().telegram
  if (!telegramReady(t) || busy) return
  if (Date.now() < pauseUntil) return
  if (locMsg != null && Date.now() - lastSent < EVERY_MS) return
  busy = true
  try {
    if (locMsg == null) {
      starting ??= begin(p).finally(() => (starting = null))
      await starting
      return
    }
    const chat = t.chatId.trim()
    try {
      await call(t, 'editMessageLiveLocation', {
        chat_id: chat,
        message_id: locMsg,
        latitude: p.latitude,
        longitude: p.longitude,
        ...(p.heading != null && (p.speedKmh ?? 0) > 3 ? { heading: Math.max(1, Math.min(360, Math.round(p.heading) || 360)) } : {}),
        ...(p.accuracy != null ? { horizontal_accuracy: Math.min(1500, Math.max(0, p.accuracy)) } : {}),
        reply_markup: speedButton(p),
      })
    } catch (e) {
      if (gone(e)) {
        // mesajul a fost șters / oprit din Telegram: o luăm de la capăt la următorul fix
        locMsg = null
        textMsg = null
        return
      }
      if (!notModified(e)) throw e
    }
    const text = speedText(p)
    if (textMsg != null && text !== lastText && Date.now() - lastTextAt > 30_000) {
      try {
        await call(t, 'editMessageText', { chat_id: chat, message_id: textMsg, text, parse_mode: 'HTML', disable_web_page_preview: true })
        lastText = text
        lastTextAt = Date.now()
      } catch (e) {
        if (gone(e)) textMsg = null
        else if (!notModified(e)) throw e
      }
    }
    lastSent = Date.now()
  } catch (e) {
    // fără internet: încercăm la următorul fix; nu umplem coada de alerte cu poziții vechi
    console.warn('Telegram live location', (e as Error)?.message)
    lastSent = Date.now()
    if (e instanceof TelegramError && e.code === 429) pauseUntil = Date.now() + Math.max(5_000, e.retryAfterMs)
  } finally {
    busy = false
  }
}

/** Oprește poziția live (harta din chat rămâne pe ultimul punct). */
export async function liveLocationStop(reason = tr('oprită')) {
  const id = locMsg
  const tid = textMsg
  locMsg = null
  textMsg = null
  const t = getSettings().telegram
  if (!telegramReady(t) || id == null) return
  const chat = t.chatId.trim()
  try {
    await call(t, 'stopMessageLiveLocation', { chat_id: chat, message_id: id })
  } catch {}
  if (tid != null) {
    try {
      await call(t, 'editMessageText', { chat_id: chat, message_id: tid, text: tr('{lastText}\n⏹ Poziția live {reason}', { lastText, reason }), parse_mode: 'HTML' })
    } catch {}
  }
}
