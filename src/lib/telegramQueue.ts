import * as Battery from 'expo-battery'
import { File, Paths } from 'expo-file-system'
import * as Location from 'expo-location'
import { getThermal, isPlugged } from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { journalEvent } from './journal'
import { getSettings, type TelegramEvent } from './settings'
import { formatBytes, sdVolume, toUri } from './storage'
import {
  type AlertClipOptions,
  esc,
  mapsLink,
  sendLocation,
  sendDocument,
  sendMessage,
  sendPhoto,
  sendVideo,
  type SendExtra,
  telegramCopy,
  TelegramError,
  telegramReady,
  wazeLink,
} from './telegram'
import { locale, t as tr, decSep, windName } from '../i18n'

/**
 * Coada de alerte Telegram: orice alertă intră întâi aici (un JSON mic pe telefon), apoi un
 * singur „lucrător” le trimite pe rând. Fără internet (parcare subterană, zonă fără semnal)
 * alertele așteaptă și pleacă singure când revine conexiunea, cu ora reală a evenimentului.
 * Nimic de aici nu atinge înregistrarea: totul e asincron, iar erorile rămân în coadă / toast.
 */

export interface TelegramLive {
  speedKmh: number | null
  heading: number | null
  modeName: string
  recording: boolean
  parking: boolean
  /** extra de la OBD (ex. „🔧 2100 rpm · 90 °C · 14,2 V”), dacă e conectat */
  /** rândul OBD, calculat la trimitere (ca ecranul camerei să nu se re-randeze la fiecare valoare) */
  obdLine?: string | null | (() => string | null)
}

let live: TelegramLive = { speedKmh: null, heading: null, modeName: '', recording: false, parking: false }
/** Ecranul camerei ține aici starea curentă: intră în detaliile alertelor. */
export function setTelegramLive(l: Partial<TelegramLive>) {
  live = { ...live, ...l }
}

interface Job {
  /** fișier atașat ca document (raportul PDF al zilei) */
  document?: { path: string; mime: string }
  id: string
  createdAt: number
  event: TelegramEvent | 'alert'
  /** titlul (prima linie, îngroșat) și corpul, text simplu */
  title: string
  body: string
  /** rândurile de detalii calculate în momentul evenimentului (HTML deja escapat) */
  details: string[]
  location: { latitude: number; longitude: number } | null
  /** pin de locație separat după mesaj (alertele de impact / parcare) */
  pin: boolean
  silent: boolean
  /** pleacă și cu alertele oprite (accidentul probabil, testele) */
  force?: boolean
  /** buton „Vezi live” (doar linkuri https: Telegram respinge adrese locale în butoane) */
  liveUrl?: string
  video?: { path: string; trimToSec?: number; eventAt?: number }
  /** snapshot JPEG pentru alerte rapide sau fallback pe semnal slab */
  photoPath?: string
  /** copia convertită pentru Telegram, păstrată între încercări */
  converted?: { path: string; temp: boolean; error?: string }
  /** pașii deja trimiși: „main”, „pin” */
  done: string[]
  tries: number
  nextAt: number
  lastError?: string
}

const QUEUE_FILE = new File(Paths.document, 'telegram-queue.json')
const MAX_JOBS = 120
// Clipurile din coadă țin doar calea (conversia pentru Telegram se face la trimitere, una pe rând),
// deci nu ocupă spațiu cât așteaptă. Limita e mare: doar ca să nu trimitem zeci de clipuri vechi
// deodată când revine internetul după ore întregi.
const MAX_VIDEO_JOBS = 60
/** după atât, o alertă neplecată nu mai are rost (rămâne în Jurnal) */
const MAX_AGE_MS = 36 * 3600_000
/** spațiere între mesaje (Telegram: ~1 mesaj/s pe chat) */
const GAP_MS = 1100
/** peste atât de la eveniment, mesajul spune că e întârziat */
const LATE_MS = 3 * 60_000

let jobs: Job[] = load()
let running = false
let timer: ReturnType<typeof setTimeout> | null = null
let lastError: string | null = null
let errorToastAt = 0
const listeners = new Set<() => void>()

function load(): Job[] {
  try {
    return QUEUE_FILE.exists ? (JSON.parse(QUEUE_FILE.textSync()) as Job[]) : []
  } catch {
    return []
  }
}

function save() {
  try {
    QUEUE_FILE.writeSync(JSON.stringify(jobs))
  } catch (e) {
    console.warn('Coada Telegram nu s-a salvat', e)
  }
  listeners.forEach((l) => l())
}

export function telegramQueueStatus() {
  const next = jobs.length ? Math.min(...jobs.map((j) => j.nextAt)) : null
  return { pending: jobs.length, videos: jobs.filter((j) => j.video).length, lastError, nextAt: next }
}

export function onTelegramQueue(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function clearTelegramQueue() {
  jobs.forEach(dropTemp)
  jobs = []
  lastError = null
  save()
}

/** Reîncearcă acum tot ce așteaptă (buton din Setări / revenirea în aplicație). */
export function flushTelegramQueue() {
  const now = Date.now()
  jobs.forEach((j) => (j.nextAt = Math.min(j.nextAt, now)))
  kick()
}

function dropTemp(j: Job) {
  if (j.converted?.temp) {
    try {
      new File(toUri(j.converted.path)).delete()
    } catch {}
  }
}

const hms = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dayHms = (ms: number) =>
  new Date(ms).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })


/** Detaliile din momentul evenimentului: viteză, mod, baterie, temperatură, spațiu. */
async function snapshotDetails(): Promise<string[]> {
  const out: string[] = []
  const s = getSettings()
  const mph = s.speedUnit === 'mph'
  const drive: string[] = []
  if (live.speedKmh != null) drive.push(`${Math.round(mph ? live.speedKmh / 1.609 : live.speedKmh)} ${mph ? 'mph' : 'km/h'}`)
  if (live.heading != null && (live.speedKmh ?? 0) > 3) drive.push(windName(live.heading))
  if (live.modeName) drive.push(tr('mod {0}', { 0: esc(live.modeName) }))
  drive.push(live.recording ? tr('⏺ REC') : tr('⏸ fără REC'))
  out.push(`🚗 ${drive.join(' · ')}`)
  {
    const ol = typeof live.obdLine === 'function' ? live.obdLine() : live.obdLine
    if (ol) out.push(esc(ol))
  }
  const dev: string[] = []
  try {
    const [lvl, st] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
    const powered = st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL || isPlugged() === true
    if (lvl >= 0) dev.push(`🔋 ${Math.round(lvl * 100)}%${powered ? tr(' în priză') : tr(' pe baterie')}`)
  } catch {}
  try {
    const th = getThermal()
    if (th.batteryTempC != null) dev.push(`🌡️ ${th.batteryTempC.toFixed(1).replace('.', decSep())} °C`)
  } catch {}
  try {
    const sd = s.storageLocation === 'sd' ? sdVolume() : undefined
    dev.push(tr('💾 {0} liber', { 0: formatBytes(sd ? sd.freeBytes : Paths.availableDiskSpace) }))
  } catch {}
  if (dev.length) out.push(dev.join(' · '))
  return out
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]).catch(() => null)
}

/** Adresa (stradă, număr, localitate) din coordonate; cere internet, deci se face la trimitere. */
async function address(g: { latitude: number; longitude: number }): Promise<string | null> {
  const r = await withTimeout(Location.reverseGeocodeAsync(g), 4000)
  const a = r?.[0]
  if (!a) return null
  const street = [a.street, a.streetNumber].filter(Boolean).join(' ')
  const parts = [street || a.name, a.city ?? a.subregion ?? a.region].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

/** rezumatele nu sunt alerte: pleacă și după un drum (fără Parcare) și cu alertele oprite */
const REPORTS: ReadonlySet<string> = new Set(['trip', 'daily'])

/**
 * La condus nu pleacă nicio alertă pe Telegram (doar în Parcare); butonul „Alerte oprite”
 * de pe ecranul principal le oprește și în Parcare. Evenimentele rămân în Jurnal.
 */
export function telegramAllowed(event: TelegramEvent | 'alert', force = false) {
  if (force || REPORTS.has(event)) return true
  const s = getSettings()
  // Mod Supraveghere (mașina dată altcuiva): singura excepție de la „nimic la condus”. Butonul
  // „Alerte oprite” de pe ecran nu oprește Telegramul aici (doar bipurile), altfel modul n-ar avea rost.
  if (s.surveillance?.enabled) return true
  if (s.alertsMuted) return false
  return live.parking
}

/** Alertele Telegram sunt pornite, dar lipsește token-ul: merită spus, dar nu cu alertele oprite. */
export function telegramTokenMissing() {
  const s = getSettings()
  return s.telegram.enabled && !s.alertsMuted && !s.telegram.token.trim()
}

/** Alertă pusă în coadă înainte să oprești alertele: nu mai pleacă (evenimentul e în Jurnal). */
function mutedNow(j: Job) {
  const s = getSettings()
  return !!s.alertsMuted && !s.surveillance?.enabled && !j.force && !REPORTS.has(j.event)
}

const IMPORTANT: ReadonlySet<string> = new Set(['alert', 'parking', 'power', 'battery', 'recStopped', 'thermal', 'obd'])

/** Vrea utilizatorul evenimentul ăsta pe Telegram? (alertele de impact / salvare au filtrul lor) */
export function telegramWants(event: TelegramEvent) {
  const t = getSettings().telegram
  return telegramReady(t) && t.events[event] !== false && telegramAllowed(event)
}

/**
 * Pune alerta în coadă. `text`: prima linie = titlul (îngroșat), restul = corp. Clipul (opțional)
 * se convertește la trimitere (H.264 720p), iar locația pleacă și ca pin + butoane Maps / Waze.
 */
export function alertAsync(text: string, videoPath?: string, opts: AlertClipOptions = {}) {
  const t = getSettings().telegram
  if (!telegramReady(t)) return Promise.resolve()
  if (opts.event && t.events[opts.event] === false) return Promise.resolve()
  const event = opts.event ?? 'alert'
  if (!telegramAllowed(event, opts.force)) return Promise.resolve()
  const createdAt = Date.now()
  const [title, ...rest] = text.split('\n')
  return (async () => {
    const details = opts.plain || !t.richDetails ? [] : await snapshotDetails().catch(() => [])
    const job: Job = {
      id: `${createdAt.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      createdAt,
      event,
      title,
      body: rest.join('\n'),
      details,
      location: opts.location ?? null,
      pin: !!opts.location && (opts.pin ?? (event === 'alert' || event === 'parking')),
      silent: opts.silent ?? (t.silentInfo && !IMPORTANT.has(event)),
      force: opts.force || undefined,
      liveUrl: opts.liveUrl && /^https:\/\//.test(opts.liveUrl) ? opts.liveUrl : undefined,
      video: videoPath && t.sendVideo ? { path: videoPath, trimToSec: opts.trimToSec, eventAt: opts.eventAt } : undefined,
      photoPath: opts.photoPath,
      document: opts.document,
      done: [],
      tries: 0,
      nextAt: createdAt,
    }
    enqueue(job)
  })().catch((e) => console.warn('Telegram: alerta nu a putut fi pusă în coadă', e))
}

function enqueue(job: Job) {
  jobs.push(job)
  // Clipul e DEJA salvat pe telefon (în Buclă / Impact) înainte să ajungă aici — coada asta e doar
  // pentru Telegram și nu atinge niciodată salvarea locală. Dacă s-au strâns prea multe clipuri de
  // trimis (ore fără semnal), renunțăm doar la COPIA de Telegram a celor mai vechi, întâi la cele
  // neimportante; clipul rămâne pe telefon.
  const vids = jobs.filter((j) => j.video && !j.done.includes('main'))
  if (vids.length > MAX_VIDEO_JOBS) {
    const drop = vids
      .map((j, i) => ({ j, i, imp: IMPORTANT.has(j.event) }))
      .sort((a, b) => Number(a.imp) - Number(b.imp) || a.i - b.i) // întâi neimportante, apoi cele mai vechi
      .slice(0, vids.length - MAX_VIDEO_JOBS)
    for (const { j } of drop) {
      dropTemp(j)
      j.video = undefined
      j.converted = undefined
      j.body = tr('{body}{0}(copia de pe Telegram omisă: prea multe clipuri de trimis deodată — clipul e salvat pe telefon, în Impact/Buclă)', { body: j.body, 0: j.body ? '\n' : '' })
    }
  }
  while (jobs.length > MAX_JOBS) dropTemp(jobs.shift()!)
  save()
  kick()
}

function html(j: Job, addr: string | null) {
  const lines = [`<b>${esc(j.title)}</b>`]
  if (j.body) lines.push(esc(j.body))
  const late = Date.now() - j.createdAt > LATE_MS
  lines.push(`🕒 ${late ? dayHms(j.createdAt) : hms(j.createdAt)}${late ? tr(' · ⏳ trimis cu întârziere') : ''}`)
  if (addr) lines.push(`📍 ${esc(addr)}`)
  else if (j.location) lines.push(`📍 ${j.location.latitude.toFixed(5)}, ${j.location.longitude.toFixed(5)}`)
  lines.push(...j.details)
  return lines.join('\n')
}

async function sendJob(j: Job) {
  const t = getSettings().telegram
  const addr = j.location && t.richDetails && !j.done.includes('main') ? await address(j.location) : null
  const extra: SendExtra = {
    html: true,
    silent: j.silent,
    buttons: [
      ...(j.liveUrl ? [{ text: tr('📺 Vezi live'), url: j.liveUrl }] : []),
      ...(j.location
        ? [
            { text: tr('🗺️ Maps'), url: mapsLink(j.location.latitude, j.location.longitude) },
            { text: tr('🚙 Waze'), url: wazeLink(j.location.latitude, j.location.longitude) },
          ]
        : []),
    ],
  }
  if (!j.done.includes('main')) {
    const text = html(j, addr)
    if (j.document) {
      if (text.length > 1000) {
        await sendMessage(text, t, extra)
        await sendDocument(j.document.path, j.document.mime, `<b>${esc(j.title)}</b>`, t, { ...extra, buttons: undefined, silent: true })
      } else await sendDocument(j.document.path, j.document.mime, text, t, extra)
    } else if (j.video) {
      // Pe semnal slab (după 2 încercări eșuate cu video), cădem automat pe snapshot + text
      // ca alerta să ajungă rapid; clipul complet rămâne salvat pe telefon.
      if (j.tries >= 2) {
        const fallbackCaption = tr('{text}\n(semnal slab: clipul rămâne pe telefon)', { text }).slice(0, 1024)
        if (j.photoPath) await sendPhoto(j.photoPath, fallbackCaption, t, extra)
        else await sendMessage(fallbackCaption, t, extra)
      } else {
        if (!j.converted) {
          j.converted = await telegramCopy(j.video.path, j.video.trimToSec, j.video.eventAt)
          save()
          if (j.converted.error) notify(tr('Telegram: clipul nu a putut fi convertit ({error}); se trimite ca fișier', { error: j.converted.error }), 'error')
        }
        const c = j.converted
        // legenda unui clip are maxim 1024 de caractere: textul lung pleacă separat, înainte
        if (text.length > 1000) {
          await sendMessage(text, t, extra)
          await sendVideo(c.path, `<b>${esc(j.title)}</b>`, t, !!c.error, { ...extra, buttons: undefined, silent: true })
        } else await sendVideo(c.path, c.error ? tr('{text}\n(original, ca fișier: {0})', { text, 0: esc(c.error) }).slice(0, 1024) : text, t, !!c.error, extra)
      }
    } else if (j.photoPath) {
      if (text.length > 1000) {
        await sendMessage(text, t, extra)
        await sendPhoto(j.photoPath, `<b>${esc(j.title)}</b>`, t, { ...extra, buttons: undefined, silent: true })
      } else await sendPhoto(j.photoPath, text, t, extra)
    } else await sendMessage(text, t, extra)
    j.done.push('main')
    dropTemp(j)
    j.converted = undefined
    save()
  }
  if (j.pin && j.location && !j.done.includes('pin')) {
    await sendLocation(j.location.latitude, j.location.longitude, t, true)
    j.done.push('pin')
  }
}

const backoff = (tries: number) => Math.min(30 * 60_000, 15_000 * 2 ** Math.min(tries, 7))

function schedule() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!jobs.length) return
  const wait = Math.max(GAP_MS, Math.min(...jobs.map((j) => j.nextAt)) - Date.now())
  timer = setTimeout(kick, Math.min(wait, 5 * 60_000))
}

export function kick() {
  if (running) return
  running = true
  void (async () => {
    try {
      while (true) {
        if (!telegramReady()) break
        const now = Date.now()
        // alertele foarte vechi nu mai pleacă (au rămas în Jurnal)
        const expired = jobs.filter((j) => now - j.createdAt > MAX_AGE_MS)
        if (expired.length) {
          expired.forEach(dropTemp)
          jobs = jobs.filter((j) => now - j.createdAt <= MAX_AGE_MS)
          journalEvent('telegram', tr('{length} alerte Telegram expirate (fără internet peste 36 h)', { length: expired.length }), 1)
          save()
        }
        const muted = jobs.filter(mutedNow)
        if (muted.length) {
          muted.forEach(dropTemp)
          jobs = jobs.filter((j) => !muted.includes(j))
          journalEvent('telegram', tr('{length} alerte Telegram netrimise: alertele sunt oprite', { length: muted.length }))
          save()
        }
        const j = jobs.find((x) => x.nextAt <= now)
        if (!j) break
        try {
          await sendJob(j)
          jobs = jobs.filter((x) => x !== j)
          if (lastError) journalEvent('telegram', tr('Telegram a revenit; {length} alerte rămase în coadă', { length: jobs.length }))
          lastError = null
          save()
          await new Promise((r) => setTimeout(r, GAP_MS))
        } catch (e) {
          const err = e instanceof TelegramError ? e : new TelegramError((e as Error)?.message ?? String(e), null, true)
          j.tries++
          j.lastError = err.message
          lastError = err.message
          if (err.fatal || (!err.retryable && j.tries >= 4)) {
            // token / chat greșit sau un mesaj pe care Telegram nu-l acceptă: nu blocăm restul cozii
            dropTemp(j)
            jobs = jobs.filter((x) => x !== j)
            notify(tr('Telegram: {message}{0}', { message: err.message, 0: err.fatal ? tr(' (verifică token-ul și Chat ID în Setări)') : '' }), 'error')
            journalEvent('telegram', tr('Alertă Telegram abandonată: {message}', { message: err.message }), 1)
          } else {
            // fără net (cod null) încercăm des, cel mult la 1 min: o cerere eșuată costă aproape nimic,
            // iar alerta din parcare trebuie să plece cât mai repede după ce revine semnalul
            const wait = err.code == null ? Math.min(60_000, backoff(j.tries)) : backoff(j.tries)
            j.nextAt = Date.now() + Math.max(err.retryAfterMs, wait)
            // fără internet (sau upload întrerupt) nu arătăm nimic pe ecran: alerta așteaptă și pleacă singură;
            // starea cozii se vede în Setări → Telegram. Restul problemelor (429, 5xx) se anunță.
            const offline = e instanceof TelegramError && e.code == null
            if (!offline && Date.now() - errorToastAt > 10 * 60_000) {
              errorToastAt = Date.now()
              notify(tr('Telegram: {message}. Alertele așteaptă și pleacă singure ({length} în coadă)', { message: err.message, length: jobs.length }), 'info')
            }
            if (err.retryable && err.code == null) {
              // fără net: nu are rost să încercăm restul cozii acum
              jobs.forEach((x) => (x.nextAt = Math.max(x.nextAt, j.nextAt)))
            }
          }
          save()
        }
      }
    } finally {
      running = false
      schedule()
    }
  })()
}

/** Pornește lucrătorul (la deschiderea aplicației): trimite ce a rămas de data trecută. */
export function startTelegramQueue() {
  if (jobs.length) {
    const now = Date.now()
    jobs.forEach((j) => (j.nextAt = Math.min(j.nextAt, now)))
  }
  kick()
  const id = setInterval(() => {
    if (!running && jobs.some((j) => j.nextAt <= Date.now())) kick()
  }, 30_000)
  return () => clearInterval(id)
}
