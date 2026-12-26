import { DEV_TOOLS } from '../device'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'
import { obdAvailable, obdNative } from '../../../modules/dashcam-storage/src/obd'
import { notify } from '../events'
import { journalEvent } from '../journal'
import { getSettings, type ObdCarProfile, updateSettings } from '../settings'
import { liveTrip, tripObd } from '../trip'
import {
  BG_FAST_MS,
  BG_MS,
  commandAllowed,
  demandOf,
  GATEWAY_WINDOW_MS,
  gatewayLimited,
  groupRequests,
  HOLD_AFTER_LOSS_MS,
  ObdBudget,
  type ObdQuality,
  type ObdSource,
  pidLen,
  qualityOf,
  type Tier,
  TIER_MS,
  tierOf,
  TRIP_MS,
} from './budget'
import {
  mode01Data,
  mode01Multi,
  parseDtcs,
  parseReply,
  parseVin,
  parseVoltage,
  protocolInfo,
  PROTOCOL_NAMES,
  supportedFromBitmask,
  type ElmReply,
  maskVin,
} from './elm'
import { clearLive, dtcTitle, evaluateLive, setDtcIssues, setMil } from './engineHealth'
import { clearHistory, logValues, pushHistory } from './history'
import { clearObdRows, logObdRow, monoNs, toStorage } from './obdLog'
import { decodeDtc, defsOfPid, fuelFromPid51, litersPerHour, type ObdKey, PID_BY_KEY, PID_CODES, SKIP_RAW } from './pids'
import { t as tr, t } from '../../i18n'

/**
 * Managerul OBD-II: o singură sesiune cu adaptorul, cereri una câte una (clonele ELM327 nu
 * suportă rafale), PID-uri doar dintre cele pe care mașina le declară, reconectare singură.
 *
 * Stări:
 * - `connecting` / `init`: Bluetooth + resetul adaptorului (ATZ, ATE0, ATL0, ATS0, ATH0, ATSP0);
 * - `ready`: ECU-ul răspunde, citim valori;
 * - `ecuOff`: adaptorul e legat, dar mașina nu răspunde (contact luat): citim doar tensiunea
 *   bateriei (ATRV, o măsoară adaptorul pe pinul 16) și reîncercăm din când în când;
 * - `error`: Bluetooth oprit / adaptor negăsit; reîncercăm cu pauze tot mai mari.
 */

export type ObdStatus = 'off' | 'connecting' | 'init' | 'ready' | 'ecuOff' | 'error'

export interface ObdState {
  status: ObdStatus
  message: string
  device: string
  elm: string
  protocol: string
  isCan: boolean
  /** PID-urile mod 01 declarate de mașină (hex, „0C”) */
  supported: string[]
  /** PID-urile pe care chiar le citim (fără cele care dau mereu NO DATA) */
  polling: string[]
  /** PID-uri declarate de mașină fără formulă standard: octeții bruți (hex), citiți doar pe ecranul OBD */
  raw: Record<string, string>
  values: Partial<Record<ObdKey, number>>
  /** momentul ultimei valori pentru fiecare cheie (ora de perete, ms) */
  at: Partial<Record<ObdKey, number>>
  /**
   * momentul eșantionării pe ceasul monoton (ns): mijlocul dintre cerere și răspuns, separat de
   * timpul GPS / senzori; nu sare la schimbarea orei
   */
  atMono: Partial<Record<ObdKey, number>>
  /** timpul dus-întors mediu pe cerere (ms) */
  latencyMs: number
  /** cât de rar se citesc valorile lente acum (1 = normal; 2/4/8 = adaptorul nu ține pasul) */
  stretch: number
  /** câte PID-uri pe cerere (1 = câte unul; pe CAN până la 6) */
  multiPid: number
  /** mașina răspunde doar la câteva PID-uri (gateway de securitate) */
  gateway: boolean
  /** legătura s-a rupt la momentul ăsta (0 = e în regulă): valorile se mai țin 2 s, estompate */
  linkLostAt: number
  /** deconectări în sesiunea aplicației și timpul total fără legătură (după ce a mers) */
  disconnects: number
  downMs: number
  dtcs: string[]
  pendingDtcs: string[]
  dtcReadAt: number
  car: ObdCarProfile | null
  /** ultimul răspuns valid de la ECU */
  ecuAt: number
}

const empty = (): ObdState => ({
  status: 'off',
  message: '',
  device: '',
  elm: '',
  protocol: '',
  isCan: true,
  supported: [],
  polling: [],
  raw: {},
  values: {},
  at: {},
  atMono: {},
  latencyMs: 0,
  stretch: 1,
  multiPid: 1,
  gateway: false,
  linkLostAt: 0,
  disconnects: 0,
  downMs: 0,
  dtcs: [],
  pendingDtcs: [],
  dtcReadAt: 0,
  car: null,
  ecuAt: 0,
})

let state: ObdState = empty()
const listeners = new Set<() => void>()
let emitQueued = false

/** câte ecrane OBD (cu grafice) sunt deschise: atunci se citește tot și UI-ul se reîmprospătează des */
let screenUsers = 0

function set(patch: Partial<ObdState>) {
  state = { ...state, ...patch }
  // multe valori pe secundă: cel mult un update de UI pe secundă (ecranul camerei e greu);
  // cu ecranul OBD deschis, de 4 ori pe secundă (graficele trebuie să curgă)
  if (emitQueued) return
  emitQueued = true
  setTimeout(() => {
    emitQueued = false
    listeners.forEach((l) => l())
  }, screenUsers > 0 ? 250 : 1000)
}

/**
 * Ecranul OBD e deschis: se citesc toate valorile mașinii, nu doar cele de pe ecranul principal.
 * La închidere, interogarea revine la minimul necesar (widgeturi + detecția motorului).
 */
export function useObdScreen() {
  useEffect(() => {
    screenUsers++
    wake?.()
    return () => {
      screenUsers = Math.max(0, screenUsers - 1)
    }
  }, [])
}

/** valorile cerute de ecranele deschise (Offroad, panoul cu camera oprită), pe lângă cele alese pentru cameră */
const extraKeys = new Set<{ keys: readonly ObdKey[] }>()
/** Citește des valorile date cât timp componenta e montată; null = nimic în plus. */
export function useObdKeys(keys: readonly ObdKey[] | null) {
  useEffect(() => {
    if (!keys?.length) return
    const mine = { keys }
    extraKeys.add(mine)
    wake?.()
    return () => void extraKeys.delete(mine)
  }, [keys])
}

/** câți se uită acum la pagina Live (overlay-ul de acolo arată toate valorile mașinii) */
let remoteUsers = false
/** Pagina Live e deschisă: citim tot (ca pe ecranul OBD), fără să grăbim UI-ul telefonului. */
export function obdRemoteViewers(on: boolean) {
  if (remoteUsers === on) return
  remoteUsers = on
  if (on) wake?.()
}

/** Toate valorile proaspete, pentru overlay-ul paginii Live (etichetă scurtă, text, unitate, nivel). */
export function obdLiveItems(): { k: string; s: string; v: string; u: string; l: 0 | 1 | 2 }[] | null {
  if (!showing()) return null
  const out: { k: string; s: string; v: string; u: string; l: 0 | 1 | 2 }[] = []
  for (const key of Object.keys(state.values) as ObdKey[]) {
    const def = PID_BY_KEY[key]
    const v = obdValue(key, def?.fast ? 5000 : 20_000)
    if (v == null || !def) continue
    out.push({ k: key, s: tr(def.short), v: obdFmt(key, v), u: def.unit, l: obdLevel(key, v) })
  }
  return out
}

/** Transportul efectiv: pe iPhone doar BLE (Apple nu permite Bluetooth clasic fără MFi). */
export const obdTransport = (): 'classic' | 'ble' => (Platform.OS === 'ios' ? 'ble' : getSettings().obd.transport ?? 'classic')

export const getObd = () => state

export function useObd(): ObdState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** Adaptorul e legat și mașina răspunde. Nu re-randează la fiecare valoare citită. */
export const useObdLinked = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state.status === 'ready',
  )

/**
 * Doar rândul scurt (HUD): ecranul camerei se re-randează numai când se schimbă textul,
 * nu la fiecare valoare citită.
 */
export function useObdLine(enabled: boolean): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => (enabled ? obdSummaryLine() : null),
  )
}

/** ultimul răspuns al mașinii (nu al adaptorului) */
let ecuAt = 0
/**
 * Mașina chiar răspunde? Adaptorul se leagă și singur (rămâne alimentat cu contactul luat) și dă o
 * tensiune măsurată de el: fără mașină, nu arătăm și nu scriem nimic ca date OBD.
 */
const carAnswers = () => state.status === 'ready' && Date.now() - ecuAt < 30_000

/** valoarea, doar dacă e proaspătă (implicit sub 10 s) și mașina răspunde; după o deconectare, cel mult 2 s */
export function obdValue(key: ObdKey, maxAgeMs = 10_000): number | null {
  if (key === 'adapterVoltage' && !carAnswers()) return null
  return freshValue(key, maxAgeMs)
}

function freshValue(key: ObdKey, maxAgeMs: number): number | null {
  const v = state.values[key]
  const t = state.at[key] ?? 0
  const now = Date.now()
  if (state.linkLostAt && now - state.linkLostAt > HOLD_AFTER_LOSS_MS) return null
  return v != null && now - t < maxAgeMs ? v : null
}

/** Se arată valori: legat la mașină, sau legătura tocmai s-a rupt (ultimele 2 s, estompate). */
function showing(): boolean {
  if (carAnswers()) return true
  return !!state.linkLostAt && Date.now() - state.linkLostAt <= HOLD_AFTER_LOSS_MS
}

/**
 * Calitatea valorii: `ok` = proaspătă (sub de 2 ori perioada după care se citește), `stale` =
 * veche sau legătura s-a rupt. null = nu avem valoare.
 */
export function obdQuality(key: ObdKey): ObdQuality | null {
  const t = state.at[key]
  if (state.values[key] == null || t == null) return null
  if (state.linkLostAt) return 'stale'
  const def = PID_BY_KEY[key]
  const period = key === 'adapterVoltage' ? voltageEvery() : def ? periodOf.get(def.pid) ?? TIER_MS[tierOf(def)] : TIER_MS.C
  return qualityOf(Date.now() - t, period)
}

/**
 * De unde vine valoarea: `ecu` = citită de la mașină (PID, valoare brută decodată cu formula
 * standard), `adapter` = măsurată de adaptor (tensiunea de pe pinul 16, nu de la mașină),
 * `calc` = calculată din două valori citite de la mașină (l/100 km = debit de combustibil / viteză).
 */
export function obdSource(key: ObdKey | 'consumption'): ObdSource {
  if (key === 'adapterVoltage') return 'adapter'
  if (key === 'consumption') return 'calc'
  return 'ecu'
}

/** Consumul instantaneu, din PID 5E. */
export function obdConsumption(): { lph: number; source: ObdSource } | null {
  const lph = litersPerHour(state.values)
  if (lph == null) return null
  return { lph, source: 'ecu' }
}

/**
 * Starea OBD pentru manifestul călătoriei (docs/schema.md, `streams.obd`): transport, adaptor,
 * protocol, gateway, ritmuri, latență, cereri grupate, deconectări. null = OBD neconfigurat.
 */
export function obdManifest(): Record<string, unknown> | null {
  const o = getSettings().obd
  if (!o.enabled) return null
  const st = state.stretch
  return {
    transport: obdTransport(),
    adapter: state.elm || null,
    device: state.device || null,
    protocol: state.protocol || null,
    gateway_limited: state.gateway,
    tiers_hz: { A: 1000 / TIER_MS.A, B: 1000 / (TIER_MS.B * st), C: 1000 / (TIER_MS.C * st) },
    latency_ms: state.latencyMs || null,
    multi_pid: state.multiPid,
    disconnects: state.disconnects,
    down_s: Math.round(state.downMs / 1000),
    pids_declared: state.supported.length,
    pids_polled: state.polling.length,
  }
}

/**
 * Motorul / contactul după OBD, universal (benzină, motorină, EV):
 * - pornit: turație > 300, sau tensiunea bateriei ≥ 13,2 V (alternatorul / convertorul DC-DC al
 *   unei mașini electrice încarcă bateria de 12 V doar cu mașina pornită);
 * - oprit: ECU-ul nu mai răspunde (contact luat), sau tensiune sub 12,9 V fără turație;
 * - null: nu știm (adaptor neconectat / date vechi).
 */
export function obdEngineRunning(): boolean | null {
  if (state.status === 'ecuOff') {
    const v = obdValue('adapterVoltage', 60_000)
    return v != null && v >= 13.2 ? true : false
  }
  if (state.status !== 'ready') return null
  const rpm = obdValue('rpm')
  const volt = obdValue('adapterVoltage', 20_000) ?? obdValue('moduleVoltage', 20_000)
  if (rpm != null && rpm > 300) return true
  if (volt != null && volt >= 13.2) return true
  if (volt != null && volt < 12.9 && (rpm == null || rpm < 100)) return false
  if (rpm != null && rpm < 100 && volt == null) return false
  return null
}

/** Cifra unei valori OBD, cu zecimalele potrivite (virgulă în română). */
export function obdFmt(key: ObdKey, v: number): string {
  const def = PID_BY_KEY[key]
  if (def?.fmt) return tr(def.fmt(v))
  const d = def?.digits ?? 0
  const txt = Math.abs(v) >= 1000 && d === 0 ? String(Math.round(v)) : v.toFixed(d)
  return getSettings().language === 'ro' ? txt.replace('.', ',') : txt
}

/** Unitatea afișată lângă cifră (nimic la valorile-text, ex. treapta). */
export function obdUnit(key: ObdKey): string {
  const def = PID_BY_KEY[key]
  return def?.fmt ? '' : def?.unit ?? ''
}

/**
 * Valorile OBD pentru overlay-ul clipurilor / pozelor: „RPM 2150 · MOTOR 89 °C”, împărțite pe
 * rânduri de cel mult `maxChars` caractere, ca să nu iasă din imagine (ștampila nu se rupe singură).
 * 34 de caractere încap și pe un clip filmat în portret.
 */
export function obdOverlayLines(items: readonly (readonly [ObdKey, number])[], maxChars = 34): string[] {
  const parts = items.map(([k, v]) => {
    const def = PID_BY_KEY[k]
    const unit = obdUnit(k)
    return `${tr(def?.short ?? k)} ${obdFmt(k, v)}${unit ? (unit === '%' || unit === '°' ? unit : ` ${unit}`) : ''}`
  })
  const lines: string[] = []
  let cur = ''
  for (const p of parts) {
    const next = cur ? `${cur} · ${p}` : p
    if (cur && next.length > maxChars) {
      lines.push(cur)
      cur = p
    } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

export interface ObdHudItem {
  key: ObdKey
  value: number | null
  text: string
  unit: string
  short: string
  /** 0 = normal, 1 = avertizare, 2 = alarmă (după pragurile valorii) */
  level: 0 | 1 | 2
  /** valoare veche (citire întârziată sau legătura tocmai s-a rupt): se arată estompat */
  stale: boolean
  /** măsurată de adaptor sau calculată, nu citită de la mașină */
  source: ObdSource
}

export function obdLevel(key: ObdKey, v: number | null): 0 | 1 | 2 {
  const def = PID_BY_KEY[key]
  if (v == null || !def) return 0
  if (def.kind === 'volt') return v < 11.8 ? 2 : v < 12.2 ? 1 : v > 15 ? 1 : 0
  if (def.alarm != null && v >= def.alarm) return 2
  if (def.warn != null && v >= def.warn) return 1
  return 0
}

function hudItems(keys: readonly ObdKey[]): ObdHudItem[] {
  return keys.map((key) => {
    const def = PID_BY_KEY[key]
    const v = obdValue(key, def?.fast ? 5000 : 20_000)
    return {
      key,
      value: v,
      text: v == null ? '—' : obdFmt(key, v), // i18n-ignore: fără valoare
      unit: obdUnit(key),
      short: tr(def?.short ?? key),
      level: obdLevel(key, v),
      stale: v != null && obdQuality(key) === 'stale',
      source: obdSource(key),
    }
  })
}

/**
 * Widgeturile de pe ecranul principal: componenta se re-randează doar când se schimbă textul
 * afișat (nu la fiecare citire), iar ecranul camerei nu se re-randează deloc.
 */
export function useObdHudItems(keys: readonly ObdKey[] | null): ObdHudItem[] | null {
  const snap = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => {
      if (!keys || !showing()) return ''
      return JSON.stringify(hudItems(keys))
    },
  )
  return useMemo(() => (snap ? (JSON.parse(snap) as ObdHudItem[]) : null), [snap])
}

/** Un rând scurt pentru HUD / Telegram: doar ce avem. */
export function obdSummaryLine(): string | null {
  if (!showing()) return null
  const parts: string[] = []
  const rpm = obdValue('rpm')
  if (rpm != null) parts.push(tr('{0} rpm', { 0: Math.round(rpm) }))
  const c = obdValue('coolant', 60_000)
  if (c != null) parts.push(`${Math.round(c)} °C`)
  const v = obdValue('adapterVoltage', 60_000) ?? obdValue('moduleVoltage', 60_000)
  if (v != null) parts.push(`${v.toFixed(1)} V`)
  const hv = obdValue('hybridBattery', 120_000)
  if (hv != null) parts.push(`⚡${Math.round(hv)}%`)
  const lph = litersPerHour(state.values)
  if (lph != null && obdValue('speed') != null) {
    const spd = obdValue('speed') ?? 0
    parts.push(spd > 5 ? `${((lph / spd) * 100).toFixed(1)} l/100` : `${lph.toFixed(1)} L/h`)
  }
  if (state.dtcs.length) parts.push(`⚠️ ${state.dtcs.length} ${state.dtcs.length === 1 ? tr('eroare') : tr('erori')}`)
  if (!parts.length) return state.status === 'ecuOff' ? tr('🔧 OBD: contact oprit') : null
  return `🔧 ${parts.join(' · ')}`
}

// ---- legătura ----

let running = false
let sessionId = 0
let wake: (() => void) | null = null
const sleep = (ms: number) =>
  new Promise<void>((r) => {
    const t = setTimeout(() => {
      wake = null
      r()
    }, ms)
    wake = () => {
      clearTimeout(t)
      wake = null
      r()
    }
  })

class LinkLost extends Error {}

/** Răspunsul plus momentele cererii și răspunsului, pe ceasul monoton (ns). */
type TimedReply = ElmReply & { tReq: number; tResp: number }

async function send(cmd: string, timeoutMs = 2500): Promise<TimedReply> {
  if (!obdNative) throw new LinkLost(tr('fără modul nativ'))
  // doar citiri: nimic care scrie în mașină sau resetează module (vezi commandAllowed)
  if (!commandAllowed(cmd)) throw new Error(`OBD: command not allowed: ${cmd}`) // i18n-ignore: eroare internă
  let raw: string
  const tReq = monoNs()
  try {
    raw = await obdNative.send(cmd, timeoutMs)
  } catch (e) {
    throw new LinkLost((e as Error)?.message ?? String(e))
  }
  const tResp = monoNs()
  const r = parseReply(raw, cmd)
  if (r.kind !== 'timeout' && !cmd.startsWith('AT')) budget.sample((tResp - tReq) / 1e6)
  if ((r.kind === 'retry' || r.kind === 'unsupported') && !cmd.startsWith('AT')) budget.error(Date.now())
  return { ...r, tReq, tResp }
}

/**
 * Permisiunile Bluetooth.
 * - Android 12+: „Dispozitive din apropiere” (CONNECT; pentru căutarea BLE și SCAN);
 * - Android 11 și mai vechi: căutarea BLE cere locația (așa e făcut sistemul);
 * - iPhone: sistemul întreabă singur la prima folosire a Bluetooth-ului.
 */
export async function obdEnsurePermission(scan = false): Promise<boolean> {
  if (Platform.OS === 'ios') return true
  if (Platform.OS !== 'android') return false
  const P = PermissionsAndroid.PERMISSIONS
  const G = PermissionsAndroid.RESULTS.GRANTED
  if ((Platform.Version as number) >= 31) {
    const need = scan ? [P.BLUETOOTH_CONNECT, P.BLUETOOTH_SCAN] : [P.BLUETOOTH_CONNECT]
    const have = await Promise.all(need.map((x) => PermissionsAndroid.check(x)))
    if (have.every(Boolean)) return true
    const r = await PermissionsAndroid.requestMultiple(need)
    return need.every((x) => r[x] === G)
  }
  if (!scan) return true
  if (await PermissionsAndroid.check(P.ACCESS_FINE_LOCATION)) return true
  return (await PermissionsAndroid.request(P.ACCESS_FINE_LOCATION)) === G
}

/** Doar verifică permisiunea (fără dialog): bucla de reconectare nu are voie să deschidă dialoguri. */
async function hasObdPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true
  if ((Platform.Version as number) < 31) return true
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)
}

/**
 * Grăbește reconectarea: aplicația a revenit în prim-plan, a pornit înregistrarea (mașina
 * pornește), Bluetooth-ul a revenit. Trezește pauza dintre încercări și reîncearcă ECU-ul acum.
 */
export function obdKick() {
  const o = getSettings().obd
  if (!o.enabled || !o.address) return
  if (!running) {
    obdStart()
    return
  }
  if (state.status === 'ready') return
  ecuRetryNow = true
  wake?.()
}
let ecuRetryNow = false
let appStateSub: { remove: () => void } | null = null

/** Caută adaptoare BLE în jur (`ms` milisecunde). Cele cu nume de OBD apar primele. */
export async function obdScanBle(ms = 8000): Promise<{ name: string; address: string; rssi: number; obd: boolean }[]> {
  if (!obdNative?.scanBle) throw new Error(tr('Căutarea BLE nu e disponibilă în această versiune'))
  if (!(await obdEnsurePermission(true))) throw new Error(tr('Lipsește permisiunea Bluetooth (Dispozitive din apropiere)'))
  // o sesiune activă ocupă adaptorul (BLE acceptă un singur client): o oprim pe durata căutării
  const list = await obdNative.scanBle(ms)
  return list
    .map((d) => ({ ...d, obd: looksLikeObd(d.name) }))
    .sort((a, b) => Number(b.obd) - Number(a.obd) || b.rssi - a.rssi)
}

export const looksLikeObd = (name: string) => /obd|elm|vlink|v-link|vgate|icar|veepeak|konnwei|kw\d|carista|obdlink|vlinker|ios-|android-vlink|ble.?obd|scan/i.test(name)

export function obdBondedDevices() {
  try {
    return obdNative?.bondedDevices() ?? []
  } catch {
    return []
  }
}

let consecutiveTimeouts = 0
/** sesiunea curentă a ajuns să se conecteze la adaptor (pentru pauzele de reconectare) */
let sessionUp = false

/** Resetul adaptorului și setările de bază. Clonele răspund „?” la ce nu știu: ignorăm. */
async function initAdapter(): Promise<void> {
  set({ status: 'init', message: tr('Inițializare adaptor…') })
  let z = await send('ATZ', 5000)
  if (z.kind === 'timeout') {
    // unele clone nu răspund la ATZ după o deconectare urâtă: încă o dată, apoi reset „cald”
    await sleep(800)
    z = await send('ATZ', 5000)
    if (z.kind === 'timeout') z = await send('ATWS', 4000)
  }
  const elm = z.lines.find((l) => /ELM|OBD|v\d/i.test(l)) ?? ''
  await sleep(400)
  for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1']) {
    const r = await send(c, 1500)
    if (r.kind === 'timeout') await send(c, 2500)
  }
  set({ elm })
  consecutiveTimeouts = 0
}

/** Pornește căutarea protocolului (prima cerere poate dura ~10 s pe K-line). true = ECU-ul răspunde. */
async function connectEcu(): Promise<boolean> {
  await send('ATSP0', 1500)
  for (let i = 0; i < 2; i++) {
    const r = await send('0100', 12_000)
    if (r.kind === 'ok') {
      const s1 = supportedFromBitmask(r.lines, 0x00)
      if (s1.length) {
        await discover(s1)
        return true
      }
    }
    if (r.kind === 'noecu' || r.kind === 'nodata') {
      // contact luat sau protocol găsit greșit: încă o dată, de la zero
      await send('ATPC', 1000)
      await sleep(1000)
      continue
    }
    await sleep(500)
  }
  return false
}

async function discover(first: number[]) {
  const all = new Set(first)
  for (let base = 0x20; base <= 0xc0; base += 0x20) {
    if (!all.has(base)) break
    const r = await send(`01${hex(base)}`, 4000)
    if (r.kind !== 'ok') break
    supportedFromBitmask(r.lines, base).forEach((p) => all.add(p))
  }
  const supported = [...all].filter((p) => p % 0x20 !== 0).map(hex)
  const pr = protocolInfo((await send('ATDPN', 1500)).lines)
  const protocol = pr.num != null ? PROTOCOL_NAMES[pr.num] ?? tr('protocol {num}', { num: pr.num }) : ''
  set({ supported, protocol, isCan: pr.isCan, raw: {} })
  // VIN (mod 09 PID 02): opțional, multe mașini mai vechi nu-l dau
  let vin: string | null = null
  const v = await send('0902', 5000)
  if (v.kind === 'ok') vin = parseVin(v.lines)
  let fuel: ObdCarProfile['fuel'] = 'unknown'
  if (supported.includes('51')) {
    const f = await send('0151', 3000)
    const d = f.kind === 'ok' ? mode01Data(f.lines, 0x51) : null
    if (d?.length) fuel = fuelFromPid51(d[0])
  }
  // fără turație dar cu baterie de tracțiune: aproape sigur electrică
  if (fuel === 'unknown' && !supported.includes('0C') && supported.includes('5B')) fuel = 'ev'
  const car = resolveCar(supported, vin, protocol, fuel)
  const polling = PID_CODES.filter((p) => supported.includes(p))
  set({ car, polling })
  journalEvent(
    'obd',
    tr('OBD conectat: {name}{0}, {1}, {length} valori disponibile', { name: car.name, 0: vin ? ` (VIN ${maskVin(vin)})` : '', 1: protocol || tr('protocol necunoscut'), length: polling.length }),
  )
}

const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0')

/** Profilul mașinii: după VIN; fără VIN, după setul de PID-uri + protocol; altfel unul nou. */
function resolveCar(pids: string[], vin: string | null, protocol: string, fuel: ObdCarProfile['fuel']): ObdCarProfile {
  const s = getSettings().obd
  const sig = (p: string[]) => [...p].sort().join(',')
  let car =
    (vin && s.cars.find((c) => c.vin === vin)) ||
    s.cars.find((c) => !c.vin && !vin && c.protocol === protocol && sig(c.pids) === sig(pids)) ||
    null
  if (!car) {
    car = {
      id: Math.random().toString(36).slice(2, 10),
      name: tr('Mașina {0}', { 0: s.cars.length + 1 }),
      vin: vin ?? undefined,
      protocol,
      pids,
      fuel,
    }
    notify(tr('OBD: mașină nouă detectată ({name}). O poți redenumi în Setări → OBD-II.', { name: car.name }), 'info')
  }
  const updated: ObdCarProfile = {
    ...car,
    pids,
    protocol,
    vin: vin ?? car.vin,
    fuel: car.fuel === 'unknown' ? fuel : car.fuel,
    lastSeen: Date.now(),
  }
  updateSettings((x) => ({
    ...x,
    obd: {
      ...x.obd,
      activeCarId: updated.id,
      cars: [...x.obd.cars.filter((c) => c.id !== updated.id), updated],
    },
  }))
  return updated
}

// ---- citiri ----

const nodataCount = new Map<string, number>()
/** momentul ultimei cereri pentru fiecare PID (programarea citirilor) */
const lastRead = new Map<string, number>()
/** perioada după care a fost programat fiecare PID data trecută (calitatea valorii) */
const periodOf = new Map<string, number>()
let lastVoltAt = 0
let lastCycleAt = 0
const budget = new ObdBudget()
/** câte PID-uri pe cerere (1 = câte unul; pe CAN până la 6) */
let multiMax = 1
/** cereri cu mai multe PID-uri la care n-a venit nimic, la rând */
let multiFails = 0
/** PID-uri care lipsesc din răspunsurile grupate: se cer separat */
const singleOnly = new Set<string>()
const multiMiss = new Map<string, number>()
/** PID-urile care au răspuns măcar o dată în sesiunea asta (detecția gateway-ului) */
const answered = new Set<string>()
let declaredAtReady = 0
let readySince = 0

const tierOfPid = (pid: string): Tier => {
  const defs = defsOfPid(pid)
  return defs.some((d) => tierOf(d) === 'A') ? 'A' : defs.some((d) => tierOf(d) === 'B') ? 'B' : 'C'
}

function rawHex(d: number[]) {
  return d.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('')
}

/** Valorile unui PID din octeții primiți: în starea live, în istoric și în jurnalul brut. */
function applyPid(pid: string, d: number[], tReq: number, tResp: number, values: ObdState['values'], at: ObdState['at'], atMono: ObdState['atMono']) {
  const now = Date.now()
  const sampleMono = Math.round((tReq + tResp) / 2)
  nodataCount.set(pid, 0)
  answered.add(pid)
  ecuAt = now
  for (const def of defsOfPid(pid)) {
    if (d.length < def.bytes) continue
    const value = def.decode(d)
    // NaN = senzorul nu există / valoarea nu e folosită de mașina asta
    if (!Number.isFinite(value)) continue
    pushHistory(def.key, value, now)
    values[def.key] = value
    at[def.key] = now
    atMono[def.key] = sampleMono
    const [sv, su] = toStorage(def.key, value, def.unit)
    logObdRow({ tReq, tResp, wall: now, mode: '01', pid, raw: rawHex(d), key: def.key, value: sv, unit: su, q: '' })
  }
}

function noData(pid: string) {
  const n = (nodataCount.get(pid) ?? 0) + 1
  nodataCount.set(pid, n)
  // declarat dar nu răspunde niciodată (se întâmplă; cu gateway, aproape toate): nu-l mai cerem în sesiunea asta
  if (n >= (state.gateway ? 2 : 5)) set({ polling: state.polling.filter((p) => p !== pid) })
}

/** O cerere: un PID sau mai multe (CAN). 'noecu' = mașina nu mai răspunde deloc. */
async function readGroup(pids: string[]): Promise<'ok' | 'nodata' | 'noecu' | 'other'> {
  const now0 = Date.now()
  for (const p of pids) lastRead.set(p, now0)
  const r = await send(`01${pids.join('')}`, pids.length > 1 ? 3000 : 2500)
  if (r.kind === 'timeout') {
    consecutiveTimeouts++
    for (const p of pids) logObdRow({ tReq: r.tReq, tResp: 0, wall: Date.now(), mode: '01', pid: p, raw: '', key: '', value: null, unit: '', q: 'invalid' })
    return 'other'
  }
  consecutiveTimeouts = 0
  if (r.kind === 'noecu') return 'noecu'
  if (r.kind === 'nodata') {
    if (pids.length > 1) multiFailed(pids)
    else noData(pids[0])
    return 'nodata'
  }
  if (r.kind !== 'ok') {
    budget.error(Date.now())
    return 'other'
  }
  const values = { ...state.values }
  const at = { ...state.at }
  const atMono = { ...state.atMono }
  let got = 0
  if (pids.length === 1) {
    const d = mode01Data(r.lines, parseInt(pids[0], 16))
    if (d) {
      applyPid(pids[0], d, r.tReq, r.tResp, values, at, atMono)
      got = 1
    } else budget.error(Date.now())
  } else {
    const map = mode01Multi(
      r.lines,
      pids.map((p) => parseInt(p, 16)),
      (n) => pidLen(hex(n)),
    )
    for (const p of pids) {
      const d = map.get(parseInt(p, 16))
      if (d) {
        applyPid(p, d, r.tReq, r.tResp, values, at, atMono)
        multiMiss.set(p, 0)
        got++
      } else {
        // lipsă din răspunsul grupat: îl cerem separat data viitoare; de 3 ori la rând = doar separat
        lastRead.delete(p)
        const n = (multiMiss.get(p) ?? 0) + 1
        multiMiss.set(p, n)
        if (n >= 3) singleOnly.add(p)
      }
    }
    if (!got) multiFailed(pids)
    else multiFails = 0
  }
  if (!got) return 'other'
  set({ values, at, atMono, ecuAt: Date.now() })
  return 'ok'
}

/**
 * Cererea grupată n-a adus nimic: unele clone / ECU-uri nu știu cereri cu mai multe PID-uri.
 * De 3 ori la rând: grupuri mai mici (6 → 3), apoi câte unul (ținut minte pentru mașina asta).
 */
function multiFailed(pids: string[]) {
  for (const p of pids) lastRead.delete(p)
  multiFails++
  if (multiFails < 3) return
  multiFails = 0
  multiMax = multiMax > 3 ? 3 : 1
  set({ multiPid: multiMax })
  if (multiMax === 1 && state.car) {
    const id = state.car.id
    updateSettings((x) => ({ ...x, obd: { ...x.obd, cars: x.obd.cars.map((c) => (c.id === id ? { ...c, noMultiPid: true } : c)) } }))
    journalEvent('obd', tr('OBD: adaptorul nu acceptă mai multe valori pe cerere, le citesc pe rând'))
  }
}

/** PID-urile declarate de mașină pentru care nu avem formulă: le arătăm brute pe ecranul OBD. */
const rawDead = new Set<string>()
function rawPids(): string[] {
  return state.supported.filter((p) => !PID_CODES.includes(p) && !SKIP_RAW.has(p) && !rawDead.has(p))
}

async function readRaw(pid: string) {
  lastRead.set(`raw${pid}`, Date.now())
  const r = await send(`01${pid}`, 2500)
  if (r.kind === 'timeout') {
    consecutiveTimeouts++
    return
  }
  consecutiveTimeouts = 0
  const d = r.kind === 'ok' ? mode01Data(r.lines, parseInt(pid, 16)) : null
  if (!d) {
    const n = (nodataCount.get(`raw${pid}`) ?? 0) + 1
    nodataCount.set(`raw${pid}`, n)
    if (n >= 3) rawDead.add(pid)
    return
  }
  nodataCount.set(`raw${pid}`, 0)
  answered.add(pid)
  logObdRow({ tReq: r.tReq, tResp: r.tResp, wall: Date.now(), mode: '01', pid, raw: rawHex(d), key: '', value: null, unit: '', q: '' })
  set({ raw: { ...state.raw, [pid]: d.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ') } })
}

async function readVoltage() {
  const r = await send('ATRV', 1500)
  const v = r.kind === 'ok' ? parseVoltage(r.lines) : null
  lastVoltAt = Date.now()
  const ok = v != null && v > 5 && v < 20
  logObdRow({ tReq: r.tReq, tResp: r.kind === 'timeout' ? 0 : r.tResp, wall: lastVoltAt, mode: 'AT', pid: 'RV', raw: '', key: 'adapterVoltage', value: ok ? v : null, unit: 'V', q: ok ? '' : 'invalid' })
  if (ok) {
    if (carAnswers()) pushHistory('adapterVoltage', v)
    set({
      values: { ...state.values, adapterVoltage: v },
      at: { ...state.at, adapterVoltage: lastVoltAt },
      atMono: { ...state.atMono, adapterVoltage: Math.round((r.tReq + r.tResp) / 2) },
    })
  }
}

/**
 * Ce trebuie citit acum, pe niveluri (budget.ts): A ~3/s, B la 2 s, C la 10 s, cât timp valoarea
 * se vede (widget, ecranul OBD, pagina Live). Ce nu se vede:
 * - în fundal: turația și viteza la 1 s (detecția motorului), temperatura, consumul, bateria EV la 5 s;
 * - în călătorie, restul la 20 s (raportul călătoriei).
 * Când adaptorul nu ține pasul, B, C, fundalul și călătoria se rar-esc (×2, ×4, ×8); A rămâne.
 */
const BACKGROUND: ObdKey[] = ['rpm', 'coolant', 'oilTemp', 'fuelRate', 'maf', 'speed', 'hybridBattery']
const BACKGROUND_FAST: ObdKey[] = ['rpm', 'speed']

function shownKeys(): Set<ObdKey> | 'all' {
  if (screenUsers > 0 || remoteUsers) return 'all'
  const o = getSettings().obd
  return new Set([...(o.showInHud ? o.hudKeys ?? [] : []), ...[...extraKeys].flatMap((x) => x.keys)])
}

/** Perioada de bază (factorul 1) a unui PID acum, și dacă se rar-ește când adaptorul e lent; null = nu se citește. */
function periodFor(pid: string, shown: Set<ObdKey> | 'all', tripOn: boolean): { ms: number; stretchable: boolean } | null {
  const defs = defsOfPid(pid)
  if (!defs.length) return null
  const vis = defs.filter((d) => shown === 'all' || shown.has(d.key))
  if (vis.length) {
    const tier = vis.some((d) => tierOf(d) === 'A') ? 'A' : vis.some((d) => tierOf(d) === 'B') ? 'B' : 'C'
    return { ms: TIER_MS[tier], stretchable: tier !== 'A' }
  }
  if (defs.some((d) => BACKGROUND_FAST.includes(d.key))) return { ms: BG_FAST_MS, stretchable: false }
  if (defs.some((d) => BACKGROUND.includes(d.key))) return { ms: BG_MS, stretchable: true }
  return tripOn ? { ms: TRIP_MS, stretchable: true } : null
}

function duePids(now: number): { due: string[]; periods: { ms: number; stretchable: boolean }[] } {
  const shown = shownKeys()
  const tripOn = !!liveTrip()
  const out: string[] = []
  const periods: { ms: number; stretchable: boolean }[] = []
  for (const pid of state.polling) {
    const p = periodFor(pid, shown, tripOn)
    if (!p) continue
    periods.push(p)
    const every = p.stretchable ? p.ms * budget.stretch : p.ms
    periodOf.set(pid, every)
    if (now - (lastRead.get(pid) ?? 0) >= every) out.push(pid)
  }
  return { due: out, periods }
}

function voltageEvery(): number {
  const shown = shownKeys()
  return shown === 'all' || shown.has('adapterVoltage') ? 2000 : 5000
}

/** Câte cereri s-au trimis în ultimul ciclu (0 = nimic de citit încă, bucla poate dormi) */
let lastCycleReads = 0

async function cycle(): Promise<'ok' | 'noecu'> {
  const now0 = Date.now()
  const { due, periods } = duePids(now0)
  const multi = state.isCan && multiMax > 1
  const groups = groupRequests(
    due.filter((p) => !multi || !singleOnly.has(p)),
    multi ? multiMax : 1,
    tierOfPid,
  )
  if (multi) for (const p of due) if (singleOnly.has(p)) groups.push([p])
  let noecu = 0
  for (const g of groups) if ((await readGroup(g)) === 'noecu') noecu++
  lastCycleReads = groups.length
  // ecranul OBD deschis: și PID-urile fără formulă standard, brute, câte unul pe ciclu, la 5 s
  if (screenUsers > 0) {
    const now1 = Date.now()
    const rawPid = rawPids().find((p) => now1 - (lastRead.get(`raw${p}`) ?? 0) >= 5000)
    if (rawPid) {
      await readRaw(rawPid)
      lastCycleReads++
    }
  }
  if (Date.now() - lastVoltAt > voltageEvery()) {
    await readVoltage()
    lastCycleReads++
  }
  if (groups.length && noecu >= groups.length) return 'noecu'
  const now = Date.now()
  // bugetul adaptorului: rărim B/C când nu ține pasul, revenim când e liniște
  // grupate: în medie ~3 PID-uri pe cerere (A împreună, restul cum se nimeresc)
  const perReq = multi ? Math.min(multiMax, 3) : 1
  const st = budget.update((f) => demandOf(periods, f, perReq), now)
  if (st != null) {
    set({ stretch: st, latencyMs: Math.round(budget.rttMs) })
    journalEvent(
      'obd',
      st > 1
        ? tr('OBD: adaptorul e lent ({ms} ms pe cerere), valorile lente se citesc de {n} ori mai rar', { ms: Math.round(budget.rttMs), n: st })
        : tr('OBD: adaptorul ține pasul din nou, citiri la ritm normal'),
    )
  } else if (budget.samples % 20 === 0) set({ latencyMs: Math.round(budget.rttMs) })
  checkGateway(now)
  if (carAnswers()) logValues(state.values, state.at)
  // pragurile live ale motorului (supraîncălzire, ulei, încărcare); tensiunea doar cu turație citită
  const rpmNow = obdValue('rpm', 8000)
  evaluateLive(
    {
      running: obdEngineRunning() === true,
      coolant: obdValue('coolant', 20_000),
      oilTemp: obdValue('oilTemp', 30_000),
      volt: rpmNow != null && rpmNow > 400 ? obdValue('adapterVoltage', 15_000) ?? obdValue('moduleVoltage', 15_000) : null,
    },
    state.car,
  )
  // consum / maxime pentru călătorie
  const dt = lastCycleAt ? (now - lastCycleAt) / 3600_000 : 0
  lastCycleAt = now
  const lph = litersPerHour(state.values)
  if (carAnswers()) tripObd({
    litersDelta: lph != null && dt > 0 && dt < 0.01 ? lph * dt : undefined,
    rpm: obdValue('rpm') ?? undefined,
    coolant: obdValue('coolant', 60_000) ?? undefined,
    volt: obdValue('adapterVoltage', 20_000) ?? undefined,
    hv: obdValue('hybridBattery', 120_000) ?? undefined,
    car: state.car?.name,
  })
  return 'ok'
}

/** După 30 s de citit: răspund prea puține PID-uri din cele declarate? = gateway de securitate. */
function checkGateway(now: number) {
  if (state.gateway || !readySince || now - readySince < GATEWAY_WINDOW_MS) return
  if (!gatewayLimited(declaredAtReady, answered.size)) {
    readySince = 0 // verificat, e în regulă
    return
  }
  readySince = 0
  set({ gateway: true })
  const car = state.car
  const msg = tr('OBD: mașina are gateway de securitate, răspund doar {n} din {total} valori. Le citesc doar pe acelea.', { n: answered.size, total: declaredAtReady })
  journalEvent('obd', msg, 1)
  if (car && !car.gateway) {
    notify(msg, 'info')
    const id = car.id
    updateSettings((x) => ({ ...x, obd: { ...x.obd, cars: x.obd.cars.map((c) => (c.id === id ? { ...c, gateway: true } : c)) } }))
    set({ car: { ...car, gateway: true } })
  }
}

/** Codurile de eroare memorate (03) și în așteptare (07). Anunță doar ce e nou față de data trecută. */
export async function obdReadDtc(announce = true): Promise<string[] | null> {
  if (state.status !== 'ready') return null
  const r3 = await send('03', 5000)
  const r7 = await send('07', 5000)
  const dtcs = r3.kind === 'ok' ? parseDtcs(r3.lines, 0x43, state.isCan, decodeDtc) : r3.kind === 'nodata' ? [] : null
  const pending = r7.kind === 'ok' ? parseDtcs(r7.lines, 0x47, state.isCan, decodeDtc) : []
  if (dtcs == null) return null
  set({ dtcs, pendingDtcs: pending, dtcReadAt: Date.now() })
  const car = state.car
  setDtcIssues(dtcs, pending, car)
  if (announce && car) {
    const known = new Set(lastDtcs.get(car.id) ?? [])
    const fresh = [...dtcs, ...pending].filter((c) => !known.has(c))
    if (fresh.length) {
      const text = fresh
        .map((c) => {
          const d = dtcTitle(c)
          return `${c}${d ? `: ${tr(d)}` : ''}`
        })
        .join('\n')
      journalEvent('obd', tr('Erori motor noi ({name}): {0}', { name: car.name, 0: fresh.join(', ') }), 2)
      notify(tr('OBD: {length} {0} la motor ({1})', { length: fresh.length, 0: fresh.length === 1 ? tr('eroare nouă') : tr('erori noi'), 1: fresh.join(', ') }), 'error')
      onObdAlert?.(tr('⚠️ Check Engine: {name}\n{text}', { name: car.name, text }), 'dtc')
    }
  }
  if (car) lastDtcs.set(car.id, [...dtcs, ...pending])
  return [...dtcs, ...pending]
}
const lastDtcs = new Map<string, string[]>()

/**
 * Martorul Check Engine și numărul de coduri confirmate (mod 01 PID 01, octetul A: bitul 7 = MIL,
 * biții 0–6 = câte coduri). Ieftin (o cerere), deci îl citim des; dacă se schimbă ceva, citim
 * codurile imediat, fără să așteptăm verificarea periodică.
 */
let milCount: number | null = null
let milOn: boolean | null = null
async function readMil(): Promise<boolean> {
  if (!state.supported.includes('01')) return false
  const r = await send('0101', 2500)
  const d = r.kind === 'ok' ? mode01Data(r.lines, 0x01) : null
  if (!d?.length) return false
  const on = (d[0] & 0x80) !== 0
  const count = d[0] & 0x7f
  const changed = milCount != null && (count !== milCount || on !== milOn)
  const first = milCount == null
  milCount = count
  milOn = on
  setMil(on, count)
  return changed || (first && (on || count > 0))
}

/** Șterge codurile de eroare (mod 04). Stinge martorul; codurile revin dacă defectul e real. */
export async function obdClearDtc(): Promise<boolean> {
  if (state.status !== 'ready') return false
  const r = await send('04', 5000)
  if (r.kind !== 'ok') return false
  journalEvent('obd', tr('Coduri de eroare șterse ({0})', { 0: state.car?.name ?? tr('mașină') }), 1)
  await obdReadDtc(false)
  await readMil().catch(() => false)
  return true
}

/** Alerta de la OBD (erori noi, baterie descărcată): ecranul camerei o trimite pe Telegram. */
let onObdAlert: ((text: string, kind: 'dtc' | 'voltage') => void) | null = null
export function setObdAlertHandler(fn: typeof onObdAlert) {
  onObdAlert = fn
}

// ---- tensiunea bateriei 12 V în parcare ----
let lowSince = 0
let lowAlertAt = 0
function watchVoltage() {
  const lim = getSettings().obd.lowVoltage
  // alerta de baterie descărcată e tocmai pentru mașina parcată, cu contactul luat
  const v = freshValue('adapterVoltage', 60_000)
  const rpm = obdValue('rpm')
  if (!lim || v == null || (rpm != null && rpm > 300) || v >= 13) {
    lowSince = 0
    return
  }
  if (v >= lim) {
    lowSince = 0
    return
  }
  if (!lowSince) lowSince = Date.now()
  if (Date.now() - lowSince > 120_000 && Date.now() - lowAlertAt > 6 * 3600_000) {
    lowAlertAt = Date.now()
    const text = tr('Bateria mașinii are {0} V (sub {lim} V) de peste 2 minute.', { 0: v.toFixed(1), lim })
    journalEvent('obd', text, 2)
    notify(`OBD: ${text}`, 'error')
    onObdAlert?.(
      tr('🔋 Baterie mașină descărcată: {0} V\n{1}{2}sub {lim} V de peste 2 minute. Adaptorul OBD și modulul de parcare trag și ele din ea; scoate adaptorul dacă mașina stă mult.', { 0: v.toFixed(1), 1: state.car?.name ?? '', 2: state.car ? ': ' : '', lim }),
      'voltage',
    )
  }
}

/**
 * ECU-ul răspunde: starea `ready`, cereri grupate dacă protocolul e CAN și adaptorul le-a
 * acceptat data trecută, numărătoarea pentru detecția gateway-ului de la zero.
 */
function becameReady() {
  const car = state.car
  multiMax = state.isCan && !car?.noMultiPid ? 6 : 1
  answered.clear()
  declaredAtReady = state.polling.length
  readySince = Date.now()
  ecuAt = Date.now()
  set({ status: 'ready', message: '', multiPid: multiMax, gateway: !!car?.gateway })
}

/** Adaptorul e legat din nou: cât a lipsit legătura (în jurnal și în manifest). */
function linkBack() {
  if (!state.linkLostAt) return
  const down = Date.now() - state.linkLostAt
  set({ linkLostAt: 0, downMs: state.downMs + down })
  journalEvent('obd', tr('OBD: legătura a revenit după {s} s', { s: Math.round(down / 1000) }))
}

/** Legătura Bluetooth s-a rupt după ce a mers: valorile se mai țin 2 s (estompate), apoi dispar. */
function linkLost(reason: string) {
  if (state.linkLostAt) return
  const now = Date.now()
  const spd = state.values.speed
  const moving = (spd != null && now - (state.at.speed ?? 0) < 5000 && spd > 5) || !!liveTrip()
  set({ linkLostAt: now, disconnects: state.disconnects + 1 })
  journalEvent('obd', moving ? tr('OBD: legătura s-a rupt în mers ({reason})', { reason }) : tr('OBD: legătura s-a rupt ({reason})', { reason }), moving ? 1 : 0)
  logObdRow({ tReq: monoNs(), tResp: 0, wall: now, mode: 'BT', pid: '', raw: '', key: 'disconnect', value: null, unit: '', q: 'invalid' })
  setTimeout(() => {
    // tot n-a revenit: valorile dispar (nu rămân înghețate pe ecran)
    if (state.linkLostAt === now) set({ values: {}, at: {}, atMono: {} })
  }, HOLD_AFTER_LOSS_MS + 50)
}

async function session(address: string, id: number) {
  if (!obdNative) throw new Error(tr('Modulul OBD lipsește din această versiune a aplicației'))
  set({ status: 'connecting', message: tr('Conectare la adaptor…') })
  const ble = obdTransport() === 'ble'
  const name = ble && obdNative.connectBle ? await obdNative.connectBle(address) : await obdNative.connect(address)
  lastRead.clear()
  budget.reset()
  multiFails = 0
  singleOnly.clear()
  multiMiss.clear()
  set({ device: name, stretch: 1 })
  linkBack()
  sessionUp = true
  await initAdapter()
  let ecuOk = await connectEcu()
  let lastEcuTry = Date.now()
  let lastDtcTry = 0
  let lastMilTry = 0
  milCount = null
  milOn = null
  if (!ecuOk) set({ status: 'ecuOff', message: tr('Adaptor conectat, mașina nu răspunde (contact oprit?)') })
  else becameReady()
  while (running && id === sessionId) {
    if (!ecuOk) {
      await readVoltage()
      watchVoltage()
      logValues(state.values, state.at)
      // tensiune de alternator = motorul a pornit: încercăm ECU-ul imediat
      const v = obdValue('adapterVoltage', 20_000)
      if (v == null || v < 13.2) await sleep(5_000)
      if (!running || id !== sessionId) break
      // cu gateway, mașina nu răspunde aproape la nimic oricum: nu batem la ușă des (bateria, module trezite)
      const retryEvery = state.car?.gateway ? 60_000 : 10_000
      if (ecuRetryNow || (v != null && v >= 13.2) || Date.now() - lastEcuTry > retryEvery) {
        ecuRetryNow = false
        lastEcuTry = Date.now()
        ecuOk = await connectEcu()
        if (ecuOk) {
          becameReady()
          journalEvent('obd', tr('Mașina răspunde din nou (contact pus)'))
        }
      }
      continue
    }
    const dtcOn = getSettings().obd.checkDtc || getSettings().obd.engineAlerts !== false
    let milChanged = false
    if (dtcOn && Date.now() - lastMilTry > 30_000) {
      lastMilTry = Date.now()
      milChanged = await readMil()
    }
    if (dtcOn && (milChanged || Date.now() - lastDtcTry > 5 * 60_000)) {
      lastDtcTry = Date.now()
      await obdReadDtc(getSettings().obd.checkDtc)
    }
    const r = await cycle()
    watchVoltage()
    if (r === 'noecu') {
      ecuOk = false
      lastEcuTry = Date.now()
      clearLive()
      set({ status: 'ecuOff', message: tr('Mașina nu mai răspunde (contact oprit?)') })
      journalEvent('obd', tr('Mașina nu mai răspunde la OBD (contact oprit)'))
      continue
    }
    if (consecutiveTimeouts >= 4) {
      // clona s-a blocat: reset și o luăm de la capăt, fără să rupem Bluetooth-ul
      journalEvent('obd', tr('Adaptorul nu mai răspunde: se resetează'), 1)
      await initAdapter()
      ecuOk = await connectEcu()
      if (ecuOk) becameReady()
      else set({ status: 'ecuOff', message: tr('Mașina nu răspunde după reset') })
    } else if (budget.errorsPerMin(Date.now()) > 10) {
      // clona răspunde cu gunoi („?”, cadre rupte, BUFFER FULL): reset cald (ATWS) și de la capăt
      journalEvent('obd', tr('Adaptorul răspunde cu erori: se resetează'), 1)
      budget.reset()
      await initAdapter()
      ecuOk = await connectEcu()
      if (ecuOk) becameReady()
      else set({ status: 'ecuOff', message: tr('Mașina nu răspunde după reset') })
    }
    // cu gateway, puținele PID-uri care răspund nu merită cerute în buclă strânsă
    const idle = state.gateway ? 300 : 40
    await sleep(state.status !== 'ready' ? 1000 : lastCycleReads ? idle : 150)
  }
}

/** adresa mașinii simulate; se scrie doar de testele pe emulator, nu se poate alege din aplicație */
const FAKE_CAR = 'e2e'
let fakeTimer: ReturnType<typeof setInterval> | null = null
/** Doar în build-ul de test: o mașină care merge, ca ecranele OBD să se vadă pe emulator. `e2e-60`: legătura cade după 60 s. */
function fakeCar(address: string) {
  if (fakeTimer) return
  const from = Date.now()
  const lost = Number(address.split('-')[1]) * 1000 || Infinity
  const pids = (['rpm', 'speed', 'coolant', 'fuelLevel', 'load'] as ObdKey[]).map((k) => PID_BY_KEY[k]!.pid)
  fakeTimer = setInterval(() => {
    const now = Date.now()
    if (now - from > lost || !getSettings().obd.enabled) {
      if (fakeTimer) clearInterval(fakeTimer)
      linkLost('test')
      return set({ status: 'error', message: 'test' })
    }
    ecuAt = now
    const values = { rpm: 2150 + Math.round(300 * Math.sin(now / 3000)), speed: 62, coolant: 91, fuelLevel: 47, load: 38 }
    const at = Object.fromEntries(Object.keys(values).map((k) => [k, now]))
    set({ status: 'ready', supported: pids, polling: pids, values, at, linkLostAt: 0 })
  }, 500)
}

/** Pornește OBD-ul (și reconectarea automată) după setări. Se poate chema de mai multe ori. */
export function obdStart() {
  const s = getSettings().obd
  if (DEV_TOOLS && s.enabled && s.address.startsWith(FAKE_CAR)) return fakeCar(s.address)
  if (!s.enabled || !s.address || !obdAvailable()) return
  if (running) return
  running = true
  const id = ++sessionId
  // la revenirea în prim-plan (telefonul a stat blocat, aplicația a fost în fundal) reîncercăm imediat
  appStateSub ??= AppState.addEventListener('change', (st) => {
    if (st === 'active') obdKick()
  })
  void (async () => {
    let fails = 0
    const sub = obdNative?.addListener('onObdDisconnected', ({ reason }) => {
      if (state.status === 'ready' || state.status === 'ecuOff') linkLost(reason)
      set({ message: tr('Legătura s-a pierdut: {reason}', { reason }) })
      wake?.()
    })
    try {
      while (running && id === sessionId) {
        try {
          if (!(await hasObdPermission())) {
            // fără dialog de aici: permisiunea se dă din Setări → OBD-II; reverificăm periodic
            set({ status: 'error', message: tr('Lipsește permisiunea Bluetooth (Dispozitive din apropiere)') })
            await sleep(30_000)
            continue
          }
          if (!obdNative?.isEnabled()) {
            set({ status: 'error', message: tr('Bluetooth-ul telefonului e oprit') })
            await sleep(30_000)
            continue
          }
          sessionUp = false
          await session(getSettings().obd.address, id)
          fails = 0
        } catch (e) {
          const msg = (e as Error)?.message ?? String(e)
          // legătura a mers și s-a rupt (contact luat, adaptor scos): o luăm de la început, repede
          if (sessionUp) fails = 0
          fails++
          const wasUp = state.status === 'ready' || state.status === 'ecuOff'
          if (wasUp) linkLost(msg)
          // ultimele valori se mai țin 2 s după o legătură care mergea; altfel nimic
          set(wasUp || state.linkLostAt ? { status: 'error', message: msg } : { status: 'error', message: msg, values: {}, at: {}, atMono: {} })
          clearLive()
          if (fails === 1) journalEvent('obd', `OBD: ${msg}`, 1)
          try {
            await obdNative?.disconnect()
          } catch {}
        }
        if (!running || id !== sessionId) break
        if (!getSettings().obd.autoConnect) break
        // adaptorul scos / mașina departe: pauze tot mai mari, dar cel mult 30 s în primul sfert de oră
        // (adaptorul revine când se pune contactul), apoi 60 s; obdKick() le scurtează
        await sleep(fails > 40 ? 60_000 : [3, 5, 8, 12, 20, 30][Math.min(fails - 1, 5)] * 1000)
      }
    } finally {
      sub?.remove()
      if (id === sessionId) {
        running = false
        if (state.status !== 'error') set({ status: 'off', message: '' })
      }
    }
  })()
}

export async function obdStop() {
  running = false
  sessionId++
  wake?.()
  try {
    await obdNative?.disconnect()
  } catch {}
  nodataCount.clear()
  rawDead.clear()
  lastRead.clear()
  periodOf.clear()
  singleOnly.clear()
  multiMiss.clear()
  answered.clear()
  readySince = 0
  budget.reset()
  clearHistory()
  clearObdRows()
  clearLive(true)
  state = { ...empty(), car: state.car }
  listeners.forEach((l) => l())
}

export async function obdRestart() {
  await obdStop()
  obdStart()
}
