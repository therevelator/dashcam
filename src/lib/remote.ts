import * as Battery from 'expo-battery'
import { File } from 'expo-file-system'
import { getThermal, onRemoteCommand, setServerStatus } from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { journalEvent } from './journal'
import { getSettings, type TelegramSettings } from './settings'
import { currentFreeBytes, listImpactClips, listSavedClips, toPath, toUri } from './storage'
import { call, mapsLink, sendLocation, sendMessage, sendVideo, setTelegramPauseHook, telegramCopy, telegramReady } from './telegram'

/**
 * Acces de la distanță: comenzile vin din botul de Telegram (prin internet, fără port deschis pe
 * telefon) sau din pagina transferului local (același Wi‑Fi / hotspot). Ecranul camerei se
 * înregistrează aici cu ce știe face (bliț, poză, salvare, stare).
 */

export interface RemoteStatus {
  recording: boolean
  mode: string
  parking: boolean
  lat?: number
  lon?: number
  speedKmh?: number | null
}

export interface RemoteHandler {
  status(): RemoteStatus
  flash(sec: number): void
  flashStop(): void
  photo(): Promise<string | null>
  save(reason: string): void
  /** cât durează până se închide clipul salvat (s) */
  postEventSec(): number
}

let handler: RemoteHandler | null = null

export function registerRemoteHandler(h: RemoteHandler | null) {
  handler = h
}

/** butonul „Testează blițul” din Setări: false dacă ecranul camerei nu e montat */
export function registerTestFlash(): boolean {
  if (!handler) return false
  handler.flash(5)
  return true
}

// ---------------- starea ----------------

export interface FullStatus extends RemoteStatus {
  battery: number | null
  charging: boolean
  tempC: number | null
  freeGb: number
  at: number
}

export async function fullStatus(): Promise<FullStatus> {
  const s = handler?.status() ?? { recording: false, mode: '', parking: false }
  let battery: number | null = null
  let charging = false
  try {
    const lvl = await Battery.getBatteryLevelAsync()
    battery = lvl >= 0 ? Math.round(lvl * 100) : null
    const st = await Battery.getBatteryStateAsync()
    charging = st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL
  } catch {}
  const th = getThermal()
  return {
    ...s,
    battery,
    charging,
    tempC: th.batteryTempC != null ? Math.round(th.batteryTempC * 10) / 10 : null,
    freeGb: Math.round((currentFreeBytes() / 1024 ** 3) * 10) / 10,
    at: Date.now(),
  }
}

function statusText(s: FullStatus): string {
  const lines = [
    `${s.recording ? '🔴 Înregistrează' : '⚪ Oprit'} · mod ${s.mode}${s.parking ? ' (parcare)' : ''}`,
    s.battery != null ? `🔋 ${s.battery}%${s.charging ? ' · se încarcă' : ' · pe baterie'}` : '',
    s.tempC != null ? `🌡️ ${s.tempC} °C` : '',
    `💾 ${s.freeGb} GB liberi`,
    s.speedKmh != null && s.speedKmh > 2 ? `🚗 ${Math.round(s.speedKmh)} km/h` : '',
    s.lat != null && s.lon != null ? `📍 ${mapsLink(s.lat, s.lon)}` : '📍 fără poziție GPS',
    `🕒 ${new Date(s.at).toLocaleString('ro-RO')}`,
  ]
  return lines.filter(Boolean).join('\n')
}

/** pagina locală își ia starea de aici (o dată la câteva secunde, cât merge serverul) */
let statusTimer: ReturnType<typeof setInterval> | null = null
export function pushServerStatus(on: boolean) {
  if (statusTimer) clearInterval(statusTimer)
  statusTimer = null
  if (!on) return
  const push = () => void fullStatus().then((s) => setServerStatus(s)).catch(() => {})
  push()
  statusTimer = setInterval(push, 4000)
}

// ---------------- comenzile ----------------

const clampSec = (v: string | number | undefined, def: number) => {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) && n > 0 ? Math.min(300, Math.max(3, n)) : def
}

function newestClip(): string | null {
  const all = [...listImpactClips(), ...listSavedClips()].filter((c) => c.isVideo).sort((a, b) => b.modified - a.modified)
  return all[0]?.uri ?? null
}

/** comenzile din pagina locală (LAN) */
let lanSub: (() => void) | null = null
export function listenLan(on: boolean) {
  lanSub?.()
  lanSub = null
  if (!on) return
  lanSub = onRemoteCommand((cmd, arg) => {
    if (!handler) return
    journalEvent('info', `Comandă din transferul local: ${cmd}${arg ? ` ${arg}` : ''}`)
    if (cmd === 'flash') handler.flash(clampSec(arg, getSettings().remote.flashSec))
    else if (cmd === 'flashstop') handler.flashStop()
    else if (cmd === 'save') handler.save('Comandă din rețeaua locală')
    else if (cmd === 'photo') void handler.photo()
  })
}

// ---------------- botul de Telegram ----------------

const MENU = {
  inline_keyboard: [
    [
      { text: '📊 Stare', callback_data: 'stare' },
      { text: '📍 Locație', callback_data: 'locatie' },
    ],
    [
      { text: '⚡ Clipește', callback_data: 'flash' },
      { text: '⏹ Oprește blițul', callback_data: 'stop' },
    ],
    [
      { text: '📷 Poză acum', callback_data: 'foto' },
      { text: '💾 Salvează + trimite', callback_data: 'salveaza' },
    ],
    [{ text: '🎬 Ultimul clip salvat', callback_data: 'clip' }],
  ],
}

const HELP =
  'DashCam · comenzi\n' +
  '/stare – înregistrare, baterie, temperatură, spațiu, poziție\n' +
  '/locatie – pin pe hartă\n' +
  '/flash [secunde] – blițul clipește (implicit din Setări)\n' +
  '/stop – oprește blițul\n' +
  '/foto – poză acum\n' +
  '/salveaza – salvează clipul curent și ți-l trimite\n' +
  '/clip – ultimul clip salvat\n' +
  '/meniu – butoanele'

async function reply(t: TelegramSettings, text: string, menu = false) {
  return call(t, 'sendMessage', {
    chat_id: t.chatId.trim(),
    text,
    disable_web_page_preview: true,
    ...(menu ? { reply_markup: MENU } : {}),
  })
}

async function sendPhotoFile(t: TelegramSettings, uri: string, caption: string) {
  const f = new File(toUri(uri))
  const form = new FormData()
  form.append('chat_id', t.chatId.trim())
  form.append('caption', caption)
  // sendPhoto: ≤10 MB; pozele de 50–200 MP pleacă ca fișier
  const asDoc = (f.size ?? 0) > 9.5 * 1024 * 1024
  form.append(asDoc ? 'document' : 'photo', { uri: f.uri, name: f.name, type: 'image/jpeg' } as unknown as Blob)
  await call(t, asDoc ? 'sendDocument' : 'sendPhoto', form)
}

async function sendClipFile(t: TelegramSettings, uri: string, caption: string) {
  const copy = await telegramCopy(toPath(uri))
  try {
    await sendVideo(copy.path, copy.error ? `${caption}\n(original, ca fișier: ${copy.error})` : caption, t, !!copy.error)
  } finally {
    if (copy.temp) {
      try {
        new File(toUri(copy.path)).delete()
      } catch {}
    }
  }
}

const SENSITIVE = new Set(['locatie', 'foto', 'clip', 'salveaza'])

async function runTelegram(t: TelegramSettings, raw: string) {
  const [head, ...rest] = raw.trim().split(/\s+/)
  const cmd = head.replace(/^\//, '').replace(/@.*$/, '').toLowerCase()
  const arg = rest[0]
  const r = getSettings().remote
  if (SENSITIVE.has(cmd) && !r.allowSensitive) {
    await reply(t, 'Comanda e oprită din Setări → Acces de la distanță (locație / poze / clipuri).')
    return
  }
  if (cmd !== 'start' && cmd !== 'help' && cmd !== 'meniu' && cmd !== 'menu') {
    journalEvent('info', `Comandă Telegram: /${cmd}${arg ? ` ${arg}` : ''}`)
  }
  if (!handler && !['start', 'help', 'meniu', 'menu', 'stare'].includes(cmd)) {
    await reply(t, 'Ecranul camerei nu e deschis acum; încearcă peste puțin.')
    return
  }
  switch (cmd) {
    case 'start':
    case 'help':
    case 'meniu':
    case 'menu':
      await reply(t, HELP, true)
      return
    case 'stare':
      await reply(t, statusText(await fullStatus()), true)
      return
    case 'locatie': {
      const s = handler!.status()
      if (s.lat == null || s.lon == null) await reply(t, 'Nu am poziție GPS acum.')
      else await sendLocation(s.lat, s.lon, t)
      return
    }
    case 'flash':
    case 'clipeste': {
      const sec = clampSec(arg, r.flashSec)
      handler!.flash(sec)
      await reply(t, `⚡ Blițul clipește ${sec} s${r.screenStrobe ? ' (și ecranul)' : ''}. /stop îl oprește.`)
      return
    }
    case 'stop':
      handler!.flashStop()
      await reply(t, '⏹ Blițul e oprit.')
      return
    case 'foto': {
      const uri = await handler!.photo()
      if (!uri) await reply(t, 'Poza nu a mers acum (camera e ocupată: parcare cu detecție / semne). Încearcă /salveaza.')
      else await sendPhotoFile(t, uri, `📷 ${new Date().toLocaleString('ro-RO')}`)
      return
    }
    case 'salveaza': {
      const s = await fullStatus()
      if (!s.recording) {
        await reply(t, 'Nu înregistrează acum, n-am ce salva. Îți trimit ultimul clip salvat.')
        return runTelegram(t, '/clip')
      }
      handler!.save('Comandă Telegram')
      const wait = handler!.postEventSec() + 25
      await reply(t, `💾 Salvez clipul curent; ți-l trimit în ~${wait} s.`)
      setTimeout(() => {
        const uri = newestClip()
        if (uri) void sendClipFile(t, uri, '🎬 Clipul cerut').catch((e) => notify(`Telegram: ${(e as Error).message}`, 'error'))
      }, wait * 1000)
      return
    }
    case 'clip': {
      const uri = newestClip()
      if (!uri) await reply(t, 'Nu e niciun clip salvat.')
      else {
        await reply(t, '🎬 Trimit ultimul clip salvat (conversie la 720p)…')
        await sendClipFile(t, uri, `🎬 ${uri.split('/').pop()}`)
      }
      return
    }
    default:
      await reply(t, `Nu știu /${cmd}.\n\n${HELP}`, true)
  }
}

interface Update {
  update_id: number
  message?: { date: number; text?: string; chat: { id: number; type: string }; from?: { id: number } }
  callback_query?: { id: string; data?: string; from: { id: number }; message?: { chat: { id: number; type: string } } }
}

/** doar chatul privat salvat (nu grupuri: acolo oricine din grup ar putea comanda) */
function authorized(t: TelegramSettings, chat?: { id: number; type: string }, fromId?: number) {
  return !!chat && chat.type === 'private' && String(chat.id) === t.chatId.trim() && String(fromId) === t.chatId.trim()
}

let polling = false
let pollAbort: AbortController | null = null
let generation = 0

/** Pornește / oprește ascultarea comenzilor. Se poate chema de câte ori; reia doar când e nevoie. */
export function setTelegramRemote(on: boolean) {
  const t = getSettings().telegram
  const want = on && getSettings().remote.telegram && telegramReady(t)
  if (want === polling) return
  generation++
  polling = want
  pollAbort?.abort()
  pollAbort = null
  if (want) void pollLoop(generation)
}

/** detectarea Chat ID-ului citește și ea getUpdates: oprim ascultarea cât timp merge */
export function pauseTelegramRemote(): () => void {
  const was = polling
  setTelegramRemote(false)
  return () => {
    if (was) setTelegramRemote(true)
  }
}

setTelegramPauseHook(pauseTelegramRemote)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function pollLoop(gen: number) {
  let offset = 0
  let first = true
  let backoff = 2000
  const startedAt = Date.now() / 1000
  // meniul de comenzi din Telegram (lista de sub „/”)
  const t0 = getSettings().telegram
  call(t0, 'setMyCommands', {
    commands: [
      { command: 'stare', description: 'Stare: înregistrare, baterie, poziție' },
      { command: 'locatie', description: 'Pin pe hartă' },
      { command: 'flash', description: 'Blițul clipește (secunde)' },
      { command: 'stop', description: 'Oprește blițul' },
      { command: 'foto', description: 'Poză acum' },
      { command: 'salveaza', description: 'Salvează clipul curent și trimite-l' },
      { command: 'clip', description: 'Ultimul clip salvat' },
      { command: 'meniu', description: 'Butoane' },
    ],
  }).catch(() => {})
  while (polling && gen === generation) {
    const t = getSettings().telegram
    const ctrl = new AbortController()
    pollAbort = ctrl
    try {
      const updates = (await call(
        t,
        'getUpdates',
        { offset, timeout: first ? 0 : 25, allowed_updates: ['message', 'callback_query'] },
        ctrl.signal,
      )) as Update[]
      backoff = 2000
      for (const u of updates) {
        offset = u.update_id + 1
        // comenzile vechi (trimise cât app-ul era oprit) nu se mai execută: un bliț de acum o oră nu ajută
        if (u.message) {
          if (!authorized(t, u.message.chat, u.message.from?.id)) continue
          if (u.message.date < startedAt - 120) continue
          if (u.message.text?.startsWith('/')) {
            await runTelegram(t, u.message.text).catch((e) => reply(t, `Eroare: ${(e as Error).message}`).catch(() => {}))
          }
        } else if (u.callback_query) {
          const q = u.callback_query
          if (!authorized(t, q.message?.chat, q.from.id)) continue
          await call(t, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => {})
          await runTelegram(t, `/${q.data ?? 'meniu'}`).catch((e) => reply(t, `Eroare: ${(e as Error).message}`).catch(() => {}))
        }
      }
      first = false
    } catch (e) {
      if (!polling || gen !== generation) break
      const msg = (e as Error).message ?? ''
      // 409 = altcineva citește același bot (alt telefon / webhook): așteptăm mai mult
      await sleep(/conflict/i.test(msg) ? 30_000 : backoff)
      backoff = Math.min(60_000, backoff * 2)
    } finally {
      if (pollAbort === ctrl) pollAbort = null
    }
  }
}

/** trimite starea o dată (butonul „Trimite starea acum” din Setări) */
export async function sendStatusNow() {
  const t = getSettings().telegram
  await sendMessage(statusText(await fullStatus()), t)
}

