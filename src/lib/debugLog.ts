import { Directory, File, Paths } from 'expo-file-system'
import { AppState, Platform } from 'react-native'

/**
 * Jurnalul de debug: ce a făcut aplicația în ultimele 7 zile, ca o problemă de pe telefon să poată fi
 * înțeleasă după ce s-a întâmplat. Un fișier pe zi, în Documente/debug. Pleacă de pe telefon doar când
 * utilizatorul apasă „Trimite logul” (vezi debugLogSend.ts).
 *
 * Nu importă nimic din aplicație, ca să poată fi chemat de oriunde (setări, notificări) fără cercuri.
 */
const KEEP_DAYS = 7
/** cât poate avea fișierul unei zile; la depășire se păstrează bucata nouă și cea dinaintea ei */
const MAX_BYTES = 1_000_000
const FLUSH_MS = 3000
const MAX_LINE = 2000
const VIN = /\b(?=[A-Z]*\d)[A-HJ-NPR-Z0-9]{17}\b/g

const dir = new Directory(Paths.document, 'debug')

export type LogLevel = 'D' | 'I' | 'W' | 'E'

/**
 * Scoate ce nu are voie să plece prin mail: tokenuri, parole, chei, adresa completă a linkurilor (cea de Live
 * deschide camera), adrese de e-mail și poziția exactă (rămân două zecimale, cam un kilometru).
 */
export function redact(s: string): string {
  return s
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]+/gi, (u) => {
      if (/^(file|content|asset|res|ph):/i.test(u)) return u
      const host = u.replace(/^[^:]+:\/\//, '').split(/[/?#]/)[0].split('@').pop() ?? ''
      return `${u.split(':')[0]}://…${host.split('.').slice(-2).join('.')}/…`
    })
    .replace(VIN, '***')
    .replace(/\b\d{6,}:[\w-]{20,}/g, '***')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '***@***')
    .replace(/((?:token|secret|password|passphrase|parola|api_?key|chat_?id|bearer|ssid)\w*["']?\s*[:=]?\s*["']?)[^\s"',}]{4,}/gi, '$1***')
    .replace(/([?&](?:k|key)=)[^\s&"']+/gi, '$1***')
    .replace(/(-?\b\d{1,3}\.\d{2})\d{2,}/g, '$1')
}

function text(v: unknown): string {
  if (typeof v === 'string') return v
  if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? `\n${v.stack}` : ''}`
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`

let pending: string[] = []
let pendingDay = ''
let timer: ReturnType<typeof setTimeout> | null = null

/** Un rând în jurnal. Nu aruncă niciodată: un jurnal care strică aplicația e mai rău decât niciunul. */
export function debugLog(level: LogLevel, tag: string, ...parts: unknown[]) {
  try {
    const now = new Date()
    const d = day(now)
    if (d !== pendingDay) {
      flushDebugLog()
      pendingDay = d
    }
    pending.push(`${clock(now)} ${level} ${tag}: ${redact(parts.map(text).join(' ').slice(0, MAX_LINE))}`)
    if (!timer) timer = setTimeout(flushDebugLog, FLUSH_MS)
  } catch {}
}

/** Scrie pe disc ce s-a adunat. */
export function flushDebugLog() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!pending.length) return
  const lines = pending
  pending = []
  try {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
    const f = new File(dir, `${pendingDay}.log`)
    if (f.exists && (f.size ?? 0) > MAX_BYTES) f.moveSync(new File(dir, `${pendingDay}.0.log`), { overwrite: true })
    // după mutare `f` arată spre fișierul vechi, deci îl luăm din nou
    const out = new File(dir, `${pendingDay}.log`)
    if (!out.exists) out.create()
    out.writeSync(lines.join('\n') + '\n', { append: true })
  } catch {}
}

/** Fișierele păstrate, de la cel mai vechi la cel mai nou. */
export function debugLogFiles(): File[] {
  try {
    if (!dir.exists) return []
    return dir
      .list()
      .filter((f): f is File => f instanceof File && /^\d{4}-\d\d-\d\d(\.0)?\.log$/.test(f.name))
      .sort((a, b) => (a.name < b.name ? -1 : 1))
  } catch {
    return []
  }
}

function dropOld() {
  const limit = day(new Date(Date.now() - (KEEP_DAYS - 1) * 86_400_000))
  for (const f of debugLogFiles())
    if (f.name.slice(0, 10) < limit)
      try {
        f.delete()
      } catch {}
}

/** Ce s-a schimbat în setări: valorile doar la comutatoare și numere, restul doar pe nume. */
export function logSettingsChange(prev: object, next: object, path = '', depth = 0) {
  const a = prev as Record<string, unknown>
  const b = next as Record<string, unknown>
  for (const k of Object.keys(b)) {
    const x = a[k]
    const y = b[k]
    if (x === y) continue
    const name = path + k
    if (typeof y === 'boolean' || typeof y === 'number') debugLog('D', 'setări', `${name} = ${y}`)
    else if (y && x && typeof y === 'object' && typeof x === 'object' && depth < 3) logSettingsChange(x, y, `${name}.`, depth + 1)
    else debugLog('D', 'setări', `${name} schimbat`)
  }
}

// marcaj cât aplicația e pe ecran: rămas la pornire înseamnă că s-a închis brusc
const mark = new File(dir, 'on-screen')
let unclean = false
/** ultima închidere a fost bruscă (crash, oprită de sistem sau scoasă din aplicațiile recente cât era pe ecran) */
export const closedUncleanly = () => unclean

function onScreen(on: boolean) {
  try {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
    if (on && !mark.exists) mark.create()
    else if (!on && mark.exists) mark.delete()
  } catch {}
}

let started = false
/** Pornește jurnalul: consola, erorile neprinse și trecerile în fundal. Se cheamă o dată, din index.ts. */
export function startDebugLog(version: string) {
  if (started) return
  started = true
  try {
    unclean = mark.exists
  } catch {}
  dropOld()
  setInterval(dropOld, 6 * 3_600_000)
  const c = Platform.constants as { Brand?: string; Model?: string; Release?: string; systemName?: string }
  debugLog('I', 'aplicație', `===== pornire, versiunea ${version}, ${[c.Brand, c.Model].filter(Boolean).join(' ')} ${Platform.OS} ${c.Release ?? Platform.Version}`)
  if (unclean) debugLog('W', 'aplicație', 'data trecută s-a închis brusc, cât era pe ecran')

  const levels = { debug: 'D', log: 'D', info: 'I', warn: 'W', error: 'E' } as const
  for (const k of Object.keys(levels) as (keyof typeof levels)[]) {
    const orig = console[k].bind(console)
    console[k] = (...a: unknown[]) => {
      debugLog(levels[k], 'consolă', ...a)
      orig(...a)
    }
  }

  const g = globalThis as {
    ErrorUtils?: { getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(h: (e: unknown, fatal?: boolean) => void): void }
    HermesInternal?: { enablePromiseRejectionTracker?(o: { allRejections: boolean; onUnhandled(id: number, e: unknown): void }): void }
  }
  const before = g.ErrorUtils?.getGlobalHandler()
  g.ErrorUtils?.setGlobalHandler((e, fatal) => {
    debugLog('E', fatal ? 'CRASH' : 'eroare neprinsă', e)
    flushDebugLog()
    before?.(e, fatal)
  })
  // în dezvoltare React Native are deja urmăritorul lui, care arată eroarea pe ecran
  if (!__DEV__)
    try {
      g.HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_, e) => debugLog('E', 'promisiune respinsă', e) })
    } catch {}

  onScreen(AppState.currentState !== 'background')
  AppState.addEventListener('change', (s) => {
    debugLog('D', 'aplicație', `stare: ${s}`)
    if (s === 'active') onScreen(true)
    else {
      if (s === 'background') onScreen(false)
      flushDebugLog()
    }
  })
  AppState.addEventListener('memoryWarning', () => debugLog('W', 'aplicație', 'sistemul cere memorie'))
}
