import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'
import { obdAvailable, obdNative } from '../../../modules/dashcam-storage/src/obd'
import { notify } from '../events'
import { journalEvent } from '../journal'
import { getSettings, type ObdCarProfile, updateSettings } from '../settings'
import { liveTrip, tripObd } from '../trip'
import {
  mode01Data,
  parseDtcs,
  parseReply,
  parseVin,
  parseVoltage,
  protocolInfo,
  PROTOCOL_NAMES,
  supportedFromBitmask,
  type ElmReply,
} from './elm'
import { clearLive, dtcTitle, evaluateLive, setDtcIssues, setMil } from './engineHealth'
import { clearHistory, logValues, pushHistory } from './history'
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
  /** momentul ultimei valori pentru fiecare cheie */
  at: Partial<Record<ObdKey, number>>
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
  if (state.status !== 'ready' && state.status !== 'ecuOff') return null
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

/** valoarea, doar dacă e proaspătă (implicit sub 10 s) */
export function obdValue(key: ObdKey, maxAgeMs = 10_000): number | null {
  const v = state.values[key]
  const t = state.at[key] ?? 0
  return v != null && Date.now() - t < maxAgeMs ? v : null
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
      text: v == null ? '--' : obdFmt(key, v),
      unit: obdUnit(key),
      short: tr(def?.short ?? key),
      level: obdLevel(key, v),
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
      if (!keys || (state.status !== 'ready' && state.status !== 'ecuOff')) return ''
      return JSON.stringify(hudItems(keys))
    },
  )
  return useMemo(() => (snap ? (JSON.parse(snap) as ObdHudItem[]) : null), [snap])
}

/** Un rând scurt pentru HUD / Telegram: doar ce avem. */
export function obdSummaryLine(): string | null {
  if (state.status !== 'ready' && state.status !== 'ecuOff') return null
  const parts: string[] = []
  const rpm = obdValue('rpm')
  if (rpm != null) parts.push(tr('{0} rpm', { 0: Math.round(rpm) }))
  const c = obdValue('coolant', 60_000)
  if (c != null) parts.push(`${Math.round(c)} °C`)
  const v = obdValue('adapterVoltage', 60_000) ?? obdValue('moduleVoltage', 60_000)
  if (v != null) parts.push(`${v.toFixed(1)} V`)
  const hv = obdValue('hybridBattery', 120_000)
  if (hv != null) parts.push(`⚡${Math.round(hv)}%`)
  const lph = litersPerHour(state.values, state.car?.fuel ?? 'unknown')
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

async function send(cmd: string, timeoutMs = 2500): Promise<ElmReply> {
  if (!obdNative) throw new LinkLost(tr('fără modul nativ'))
  let raw: string
  try {
    raw = await obdNative.send(cmd, timeoutMs)
  } catch (e) {
    throw new LinkLost((e as Error)?.message ?? String(e))
  }
  return parseReply(raw, cmd)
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
    tr('OBD conectat: {name}{0}, {1}, {length} valori disponibile', { name: car.name, 0: vin ? ` (VIN ${vin})` : '', 1: protocol || tr('protocol necunoscut'), length: polling.length }),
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
let lastVoltAt = 0
let lastCycleAt = 0

async function readPid(pid: string): Promise<'ok' | 'nodata' | 'noecu' | 'other'> {
  const defs = defsOfPid(pid)
  if (!defs.length) return 'other'
  lastRead.set(pid, Date.now())
  const r = await send(`01${pid}`, 2500)
  if (r.kind === 'timeout') {
    consecutiveTimeouts++
    return 'other'
  }
  consecutiveTimeouts = 0
  if (r.kind === 'noecu') return 'noecu'
  if (r.kind === 'nodata') {
    const n = (nodataCount.get(pid) ?? 0) + 1
    nodataCount.set(pid, n)
    // declarat dar nu răspunde niciodată (se întâmplă): nu-l mai cerem în sesiunea asta
    if (n >= 5) set({ polling: state.polling.filter((p) => p !== pid) })
    return 'nodata'
  }
  if (r.kind !== 'ok') return 'other'
  const d = mode01Data(r.lines, parseInt(pid, 16))
  if (!d) return 'other'
  nodataCount.set(pid, 0)
  const now = Date.now()
  lastRead.set(pid, now)
  const values = { ...state.values }
  const at = { ...state.at }
  for (const def of defs) {
    if (d.length < def.bytes) continue
    const value = def.decode(d)
    // NaN = senzorul nu există / valoarea nu e folosită de mașina asta
    if (!Number.isFinite(value)) continue
    pushHistory(def.key, value, now)
    values[def.key] = value
    at[def.key] = now
  }
  set({ values, at, ecuAt: now })
  return 'ok'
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
  set({ raw: { ...state.raw, [pid]: d.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ') } })
}

async function readVoltage() {
  const r = await send('ATRV', 1500)
  const v = r.kind === 'ok' ? parseVoltage(r.lines) : null
  lastVoltAt = Date.now()
  if (v != null && v > 5 && v < 20) pushHistory('adapterVoltage', v)
  if (v != null && v > 5 && v < 20) set({ values: { ...state.values, adapterVoltage: v }, at: { ...state.at, adapterVoltage: Date.now() } })
}

/**
 * Ce trebuie citit acum. Fără ecranul OBD deschis se cer doar:
 * - valorile din widgeturile de pe ecranul principal: cele rapide la fiecare ciclu, restul la 2 s;
 * - în fundal, la 5 s: turația (detecția motorului), temperatura, consumul și bateria EV
 *   (rezumatul călătoriei, Telegram).
 * Cu ecranul OBD deschis: tot ce are mașina (rapide la fiecare ciclu, lente la 2 s).
 * Adaptoarele ELM327 răspund la ~50–150 ms pe cerere, deci mai puține PID-uri = valori mai dese.
 */
const BACKGROUND: ObdKey[] = ['rpm', 'coolant', 'oilTemp', 'fuelRate', 'maf', 'speed', 'hybridBattery']

function shownKeys(): Set<ObdKey> | 'all' {
  if (screenUsers > 0 || remoteUsers) return 'all'
  const o = getSettings().obd
  return new Set(o.showInHud ? o.hudKeys ?? [] : [])
}

function duePids(now: number): string[] {
  const shown = shownKeys()
  const tripOn = !!liveTrip()
  const out: string[] = []
  for (const pid of state.polling) {
    const defs = defsOfPid(pid)
    if (!defs.length) continue
    const vis = shown === 'all' || defs.some((d) => shown.has(d.key))
    const bg = defs.some((d) => BACKGROUND.includes(d.key))
    const fast = defs.some((d) => d.fast && (shown === 'all' || shown.has(d.key)))
    // în timpul unei călătorii se citesc rar și celelalte valori, pentru raportul călătoriei
    const every = vis ? (fast ? 0 : 2000) : bg ? 5000 : tripOn ? 10_000 : -1
    if (every < 0) continue
    if (now - (lastRead.get(pid) ?? 0) >= every) out.push(pid)
  }
  return out
}

function voltageEvery(): number {
  const shown = shownKeys()
  return shown === 'all' || shown.has('adapterVoltage') ? 2000 : 5000
}

/** Câte cereri s-au trimis în ultimul ciclu (0 = nimic de citit încă, bucla poate dormi) */
let lastCycleReads = 0

async function cycle(): Promise<'ok' | 'noecu'> {
  const due = duePids(Date.now())
  let noecu = 0
  for (const p of due) if ((await readPid(p)) === 'noecu') noecu++
  lastCycleReads = due.length
  // ecranul OBD deschis: și PID-urile fără formulă standard, brute, câte unul pe ciclu, la 5 s
  if (screenUsers > 0) {
    const now0 = Date.now()
    const rawPid = rawPids().find((p) => now0 - (lastRead.get(`raw${p}`) ?? 0) >= 5000)
    if (rawPid) {
      await readRaw(rawPid)
      lastCycleReads++
    }
  }
  if (Date.now() - lastVoltAt > voltageEvery()) {
    await readVoltage()
    lastCycleReads++
  }
  if (due.length && noecu >= due.length) return 'noecu'
  logValues(state.values, state.at)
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
  const now = Date.now()
  const dt = lastCycleAt ? (now - lastCycleAt) / 3600_000 : 0
  lastCycleAt = now
  const lph = litersPerHour(state.values, state.car?.fuel ?? 'unknown')
  tripObd({
    litersDelta: lph != null && dt > 0 && dt < 0.01 ? lph * dt : undefined,
    rpm: obdValue('rpm') ?? undefined,
    coolant: obdValue('coolant', 60_000) ?? undefined,
    volt: obdValue('adapterVoltage', 20_000) ?? undefined,
    hv: obdValue('hybridBattery', 120_000) ?? undefined,
    car: state.car?.name,
  })
  return 'ok'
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
  const v = obdValue('adapterVoltage', 60_000)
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

async function session(address: string, id: number) {
  if (!obdNative) throw new Error(tr('Modulul OBD lipsește din această versiune a aplicației'))
  set({ status: 'connecting', message: tr('Conectare la adaptor…') })
  const ble = obdTransport() === 'ble'
  const name = ble && obdNative.connectBle ? await obdNative.connectBle(address) : await obdNative.connect(address)
  lastRead.clear()
  set({ device: name })
  sessionUp = true
  await initAdapter()
  let ecuOk = await connectEcu()
  let lastEcuTry = Date.now()
  let lastDtcTry = 0
  let lastMilTry = 0
  milCount = null
  milOn = null
  if (!ecuOk) set({ status: 'ecuOff', message: tr('Adaptor conectat, mașina nu răspunde (contact oprit?)') })
  else set({ status: 'ready', message: '' })
  while (running && id === sessionId) {
    if (!ecuOk) {
      await readVoltage()
      watchVoltage()
      logValues(state.values, state.at)
      // tensiune de alternator = motorul a pornit: încercăm ECU-ul imediat
      const v = obdValue('adapterVoltage', 20_000)
      if (v == null || v < 13.2) await sleep(5_000)
      if (!running || id !== sessionId) break
      if (ecuRetryNow || (v != null && v >= 13.2) || Date.now() - lastEcuTry > 10_000) {
        ecuRetryNow = false
        lastEcuTry = Date.now()
        ecuOk = await connectEcu()
        if (ecuOk) {
          set({ status: 'ready', message: '' })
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
      set(ecuOk ? { status: 'ready', message: '' } : { status: 'ecuOff', message: tr('Mașina nu răspunde după reset') })
    }
    await sleep(state.status !== 'ready' ? 1000 : lastCycleReads ? 40 : 150)
  }
}

/** Pornește OBD-ul (și reconectarea automată) după setări. Se poate chema de mai multe ori. */
export function obdStart() {
  const s = getSettings().obd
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
          set({ status: 'error', message: msg, values: {}, at: {} })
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
  clearHistory()
  clearLive(true)
  state = { ...empty(), car: state.car }
  listeners.forEach((l) => l())
}

export async function obdRestart() {
  await obdStop()
  obdStart()
}
