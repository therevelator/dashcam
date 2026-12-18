import { useSyncExternalStore } from 'react'
import { PermissionsAndroid, Platform } from 'react-native'
import { obdAvailable, obdNative } from '../../../modules/dashcam-storage/src/obd'
import { notify } from '../events'
import { journalEvent } from '../journal'
import { getSettings, type ObdCarProfile, updateSettings } from '../settings'
import { tripObd } from '../trip'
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
import { decodeDtc, DTC_TEXT, fuelFromPid51, litersPerHour, type ObdKey, PIDS } from './pids'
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

function set(patch: Partial<ObdState>) {
  state = { ...state, ...patch }
  // multe valori pe secundă: cel mult un update de UI pe secundă (ecranul camerei e greu)
  if (emitQueued) return
  emitQueued = true
  setTimeout(() => {
    emitQueued = false
    listeners.forEach((l) => l())
  }, 1000)
}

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

/** Permisiunea Bluetooth (Android 12+: „Dispozitive din apropiere”). */
export async function obdEnsurePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false
  if (obdNative?.hasPermission()) return true
  if ((Platform.Version as number) < 31) return true
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)
  return r === PermissionsAndroid.RESULTS.GRANTED
}

export function obdBondedDevices() {
  try {
    return obdNative?.bondedDevices() ?? []
  } catch {
    return []
  }
}

let consecutiveTimeouts = 0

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
  set({ supported, protocol, isCan: pr.isCan })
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
  const polling = PIDS.filter((p) => supported.includes(p.pid)).map((p) => p.pid)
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
let slowIdx = 0
let lastVoltAt = 0
let lastCycleAt = 0

async function readPid(pid: string): Promise<'ok' | 'nodata' | 'noecu' | 'other'> {
  const def = PIDS.find((p) => p.pid === pid)
  if (!def) return 'other'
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
  if (!d || d.length < def.bytes) return 'other'
  nodataCount.set(pid, 0)
  const now = Date.now()
  set({ values: { ...state.values, [def.key]: def.decode(d) }, at: { ...state.at, [def.key]: now }, ecuAt: now })
  return 'ok'
}

async function readVoltage() {
  const r = await send('ATRV', 1500)
  const v = r.kind === 'ok' ? parseVoltage(r.lines) : null
  lastVoltAt = Date.now()
  if (v != null && v > 5 && v < 20) set({ values: { ...state.values, adapterVoltage: v }, at: { ...state.at, adapterVoltage: Date.now() } })
}

async function cycle(): Promise<'ok' | 'noecu'> {
  const fast = state.polling.filter((p) => PIDS.find((d) => d.pid === p)?.fast)
  const slow = state.polling.filter((p) => !fast.includes(p))
  let noecu = 0
  for (const p of fast) if ((await readPid(p)) === 'noecu') noecu++
  if (slow.length) {
    const p = slow[slowIdx++ % slow.length]
    if ((await readPid(p)) === 'noecu') noecu++
  }
  if (Date.now() - lastVoltAt > 5000) await readVoltage()
  if (noecu && noecu >= Math.max(1, fast.length)) return 'noecu'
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
  if (announce && car) {
    const known = new Set(lastDtcs.get(car.id) ?? [])
    const fresh = [...dtcs, ...pending].filter((c) => !known.has(c))
    if (fresh.length) {
      const text = fresh.map((c) => `${c}${DTC_TEXT[c] ? `: ${DTC_TEXT[c]}` : ''}`).join('\n')
      journalEvent('obd', tr('Erori motor noi ({name}): {0}', { name: car.name, 0: fresh.join(', ') }), 2)
      notify(tr('OBD: {length} {0} la motor ({1})', { length: fresh.length, 0: fresh.length === 1 ? tr('eroare nouă') : tr('erori noi'), 1: fresh.join(', ') }), 'error')
      onObdAlert?.(tr('⚠️ Check Engine: {name}\n{text}', { name: car.name, text }), 'dtc')
    }
  }
  if (car) lastDtcs.set(car.id, [...dtcs, ...pending])
  return [...dtcs, ...pending]
}
const lastDtcs = new Map<string, string[]>()

/** Șterge codurile de eroare (mod 04). Stinge martorul; codurile revin dacă defectul e real. */
export async function obdClearDtc(): Promise<boolean> {
  if (state.status !== 'ready') return false
  const r = await send('04', 5000)
  if (r.kind !== 'ok') return false
  journalEvent('obd', tr('Coduri de eroare șterse ({0})', { 0: state.car?.name ?? tr('mașină') }), 1)
  await obdReadDtc(false)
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
  if (!obdNative) throw new Error(tr('OBD este disponibil doar pe Android'))
  set({ status: 'connecting', message: tr('Conectare la adaptor…') })
  const name = await obdNative.connect(address)
  set({ device: name })
  await initAdapter()
  let ecuOk = await connectEcu()
  let lastEcuTry = Date.now()
  let lastDtcTry = 0
  if (!ecuOk) set({ status: 'ecuOff', message: tr('Adaptor conectat, mașina nu răspunde (contact oprit?)') })
  else set({ status: 'ready', message: '' })
  while (running && id === sessionId) {
    if (!ecuOk) {
      await readVoltage()
      watchVoltage()
      await sleep(15_000)
      if (!running || id !== sessionId) break
      if (Date.now() - lastEcuTry > 30_000) {
        lastEcuTry = Date.now()
        ecuOk = await connectEcu()
        if (ecuOk) {
          set({ status: 'ready', message: '' })
          journalEvent('obd', tr('Mașina răspunde din nou (contact pus)'))
        }
      }
      continue
    }
    if (getSettings().obd.checkDtc && Date.now() - lastDtcTry > 10 * 60_000) {
      lastDtcTry = Date.now()
      await obdReadDtc(true)
    }
    const r = await cycle()
    watchVoltage()
    if (r === 'noecu') {
      ecuOk = false
      lastEcuTry = Date.now()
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
    await sleep(state.status === 'ready' ? 60 : 1000)
  }
}

/** Pornește OBD-ul (și reconectarea automată) după setări. Se poate chema de mai multe ori. */
export function obdStart() {
  const s = getSettings().obd
  if (!s.enabled || !s.address || !obdAvailable()) return
  if (running) return
  running = true
  const id = ++sessionId
  void (async () => {
    let fails = 0
    const sub = obdNative?.addListener('onObdDisconnected', ({ reason }) => {
      set({ message: tr('Legătura s-a pierdut: {reason}', { reason }) })
      wake?.()
    })
    try {
      while (running && id === sessionId) {
        try {
          if (!(await obdEnsurePermission())) {
            set({ status: 'error', message: tr('Lipsește permisiunea Bluetooth (Dispozitive din apropiere)') })
            break
          }
          if (!obdNative?.isEnabled()) {
            set({ status: 'error', message: tr('Bluetooth-ul telefonului e oprit') })
            await sleep(30_000)
            continue
          }
          await session(getSettings().obd.address, id)
          fails = 0
        } catch (e) {
          const msg = (e as Error)?.message ?? String(e)
          fails++
          set({ status: 'error', message: msg, values: {}, at: {} })
          if (fails === 1) journalEvent('obd', `OBD: ${msg}`, 1)
          try {
            await obdNative?.disconnect()
          } catch {}
        }
        if (!running || id !== sessionId) break
        if (!getSettings().obd.autoConnect) break
        // adaptorul scos / mașina departe: reîncercăm rar, ca să nu consumăm degeaba
        await sleep([5, 10, 20, 30, 60, 120][Math.min(fails, 5)] * 1000)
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
  state = { ...empty(), car: state.car }
  listeners.forEach((l) => l())
}

export async function obdRestart() {
  await obdStop()
  obdStart()
}
