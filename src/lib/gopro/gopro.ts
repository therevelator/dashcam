import { useSyncExternalStore } from 'react'
import { type GoproFound, goproNative } from '../../../modules/dashcam-storage/src/gopro'
import { t as tr } from '../../i18n'
import { notify } from '../events'
import { journalEvent } from '../journal'
import { getSettings, updateSettings } from '../settings'
import {
  backoffMs,
  BLE,
  type GoproStatus,
  HTTP,
  loopIsMax,
  LOOPING,
  pairDone,
  parseBleStatus,
  parseHttpStatus,
  toStatus,
  videoChanges,
  videoLabel,
  wantedSub,
} from './protocol'

/**
 * GoPro ca a doua cameră. O singură buclă ține legătura și aduce camera în starea cerută:
 * filmează cât filmează telefonul, marchează momentele salvate (HiLight), se oprește odată cu el.
 *
 * Comenzile merg pe Bluetooth (trezește și camera adormită, iar internetul telefonului rămâne
 * neatins). Wi-Fi-ul camerei e doar pentru imaginea live și ca rezervă, dacă Bluetooth-ul nu merge.
 */

export type GoproLinkState = 'off' | 'connecting' | 'ready' | 'error'

export interface GoproState {
  link: GoproLinkState
  via: 'ble' | 'wifi' | null
  error: string | null
  camera: GoproStatus | null
  /** rezoluția și cadrele de pe cameră, ex. „4K 30” */
  video: string | null
  /** Wi-Fi-ul camerei: join = se leagă, manual = trebuie ales de utilizator din Setările telefonului */
  wifi: 'off' | 'join' | 'ready' | 'manual' | 'failed'
}

const IDLE: GoproState = { link: 'off', via: null, error: null, camera: null, video: null, wifi: 'off' }
let state = IDLE
const listeners = new Set<() => void>()
function set(patch: Partial<GoproState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const useGoproState = (): GoproState =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => state,
  )

export const goproAvailable = () => !!goproNative

/** cât așteptăm după oprirea telefonului: schimbările de segment / rezoluție nu taie filmarea GoPro */
const STOP_DELAY_MS = 5000
const POLL_MS = 4000
/** un moment marcat cât camera încă pornea se trimite dacă începe să filmeze în intervalul ăsta */
const MARK_WAIT_MS = 30_000
const MARK_GAP_MS = 3000
/** pe buclă: cât mai filmăm după un impact înainte să închidem fișierul, ca să nu fie suprascris */
const KEEP_AFTER_MS = 20_000
const JOIN_MS = 45_000
/** după atâtea porniri nereușite la rând spunem o dată că nu filmează */
const START_TRIES = 3

const want = { active: false, record: false, recordOffAt: 0 }
let ble = false
let running = false
let bleFails = 0
let nextBle = 0
/** filmarea în curs e a noastră: doar pe aceea o oprim */
let ours = false
let startTries = 0
let nextStart = 0
let markAt = 0
let lastMark = 0
let keepAt = 0
/** alegerea din Setări aplicată deja pe cameră (nu o rescriem la fiecare pas) */
let applied = ''
let wifiTries = 0
let joining = false
let nextJoin = 0
let apOn = false
/** de câte ori la rând camera e legată pe Bluetooth, dar nu-și spune starea */
let mute = 0
let testing = false
const warned = new Set<string>()
let wakeUp: (() => void) | null = null

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(done, ms)
    function done() {
      clearTimeout(t)
      wakeUp = null
      resolve()
    }
    wakeUp = done
  })
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const kick = () => wakeUp?.()
const errText = (e: unknown) => (e as Error)?.message ?? String(e)

/** Un avertisment o singură dată pe sesiune, pe ecran și în jurnal. */
function warnOnce(key: string, text: string) {
  if (warned.has(key)) return
  warned.add(key)
  notify(text, 'error')
  journalEvent('info', text, 1)
}

goproNative?.addListener('onGoproDisconnected', () => {
  ble = false
  apOn = false
  nextBle = 0
  if (want.active) set({ link: 'connecting', via: null })
  kick()
})
goproNative?.addListener('onGoproWifi', ({ connected }) => {
  if (!connected) {
    // Wi-Fi-ul camerei a căzut: îl repornim prin Bluetooth și ne legăm din nou
    apOn = false
    set({ wifi: 'off' })
  }
  kick()
})

/** Trimite o comandă pe Bluetooth; dacă nu merge și telefonul e pe Wi-Fi-ul camerei, prin HTTP. */
async function command(bytes: readonly number[], path: string, channel: 'command' | 'setting' = 'command') {
  if (!goproNative) return
  if (ble) {
    try {
      const r = await goproNative.request(channel, [...bytes], 5000)
      if (r[1] === 0) return
      if (!goproNative.wifiReady()) throw new Error(tr('camera a refuzat comanda (cod {0})', { 0: r[1] ?? '?' }))
    } catch (e) {
      if (!goproNative.wifiReady()) throw e
    }
  }
  await goproNative.httpGet(path, 4000)
}

async function readStatus(): Promise<{ via: 'ble' | 'wifi'; camera: GoproStatus } | null> {
  if (!goproNative) return null
  if (ble) {
    try {
      const raw = parseBleStatus(await goproNative.request('query', [...BLE.status], 4000))
      if (raw) return { via: 'ble', camera: toStatus(raw) }
    } catch {
      // încercăm pe Wi-Fi
    }
  }
  if (!goproNative.wifiReady()) return null
  try {
    const raw = parseHttpStatus(await goproNative.httpGet(HTTP.status, 4000))
    return raw ? { via: 'wifi', camera: toStatus(raw) } : null
  } catch {
    return null
  }
}

async function readSettings() {
  if (!goproNative) return null
  if (ble) {
    const raw = await goproNative
      .request('query', [...BLE.settings], 4000)
      .then((r) => parseBleStatus(r, 0x12))
      .catch(() => null)
    if (raw) return raw
  }
  if (!goproNative.wifiReady()) return null
  return goproNative
    .httpGet(HTTP.status, 4000)
    .then((x) => parseHttpStatus(x, 'settings'))
    .catch(() => null)
}

/**
 * Rezoluția, cadrele și bucla alese în aplicație, puse pe cameră cât nu filmează. Ce e „ca pe cameră”
 * nu se atinge. Un refuz se spune o dată și nu ține filmarea pe loc.
 */
async function applyVideo(cam: GoproStatus) {
  const { res, fps, loop } = getSettings().gopro
  const sub = wantedSub(loop)
  const key = `${res}|${fps}|${loop}`
  const modeOk = (cam.mode == null || cam.mode === 0) && (sub == null || (cam.mode === 0 && cam.looping === (sub === LOOPING)))
  if (modeOk && key === applied) return
  applied = key
  try {
    if (!modeOk) {
      if (sub == null) await command(BLE.videoMode, HTTP.videoMode)
      else await command(BLE.video(sub), HTTP.video(sub))
      await pause(800)
    }
    let now = await readSettings()
    const todo = now ? videoChanges(now, { res, fps, loop }) : []
    for (const [id, v] of todo) {
      await command(BLE.set(id, v), HTTP.set(id, v), 'setting')
      await pause(300)
    }
    if (todo.length) now = await readSettings()
    if (now) set({ video: videoLabel(now) })
    // unele combinații sunt acceptate, dar camera le schimbă la loc
    if (now && videoChanges(now, { res, fps, loop }).length) throw new Error(tr('camera a păstrat alte valori'))
  } catch (e) {
    warnOnce(`video-${key}`, tr('GoPro: setările video nu au fost aplicate ({0})', { 0: errText(e) }))
  }
}

/** Pe buclă, un impact s-ar suprascrie: la 20 s după el închidem fișierul și filmăm mai departe. */
async function keepLoop(cam: GoproStatus) {
  if (!keepAt || !ours || Date.now() - keepAt < KEEP_AFTER_MS) return
  keepAt = 0
  if (!cam.recording || !cam.looping) return
  const now = await readSettings()
  if (!now || loopIsMax(now)) return
  await command(BLE.shutter(false), HTTP.shutter(false))
  journalEvent('info', tr('GoPro: bucla cu impactul a fost păstrată pe card'))
  await pause(2000)
  if (shouldRecord()) await command(BLE.shutter(true), HTTP.shutter(true))
}

/**
 * Bluetooth-ul merge, dar camera nu-și spune starea: lucrăm pe încredere, după ce am cerut noi
 * (fiecare comandă e oricum confirmată de cameră).
 */
const blind = (): GoproStatus => ({ recording: ours, battery: null, sd: null, minutesLeft: null, mode: null, looping: false, hot: false })

/** Conectarea Bluetooth; ține minte numele și Wi-Fi-ul camerei. */
async function connectBle(address: string) {
  if (!goproNative) return
  const r = await goproNative.connect(address)
  ble = true
  apOn = false
  bleFails = 0
  mute = 0
  applied = ''
  const g = getSettings().gopro
  const next = { address, name: r.name || g.name, ssid: r.ssid || g.ssid, password: r.password || g.password }
  if (next.address !== g.address || next.name !== g.name || next.ssid !== g.ssid || next.password !== g.password)
    updateSettings((s) => ({ ...s, gopro: { ...s.gopro, ...next } }))
}

/** Pornește Wi-Fi-ul camerei prin Bluetooth și, pe Android, se leagă la el. */
async function ensureWifi() {
  const g = getSettings().gopro
  if (!goproNative || joining) return
  if (!g.preview) {
    goproNative.leaveWifi()
    if (state.wifi !== 'off') set({ wifi: 'off' })
    return
  }
  if (ble && !apOn) {
    apOn = true
    await goproNative.request('command', [...BLE.wifiAp(true)], 5000).catch(() => {
      apOn = false
    })
  }
  if (goproNative.wifiReady()) {
    wifiTries = 0
    if (state.wifi !== 'ready') set({ wifi: 'ready' })
    return
  }
  if (!goproNative.canJoinWifi() || !g.ssid || !g.password) {
    if (state.wifi !== 'manual') set({ wifi: 'manual' })
    return
  }
  // dialogul sistemului nu are voie să revină la nesfârșit în mers: două încercări, apoi la cerere
  if (wifiTries >= 2) {
    if (state.wifi !== 'failed') set({ wifi: 'failed' })
    return
  }
  if (Date.now() < nextJoin) return
  wifiTries++
  joining = true
  set({ wifi: 'join' })
  // în paralel: comenzile Bluetooth nu așteaptă dialogul Wi-Fi
  void Promise.race([
    goproNative.joinWifi(g.ssid, g.password, JOIN_MS).catch(() => false),
    new Promise<boolean>((r) => setTimeout(() => r(false), JOIN_MS + 5000)),
  ]).then((ok) => {
    joining = false
    if (!want.active) goproNative?.leaveWifi()
    else if (ok) set({ wifi: 'ready' })
    else {
      // poate Wi-Fi-ul camerei s-a stins între timp: îl pornim din nou înainte de a doua încercare
      apOn = false
      nextJoin = Date.now() + 5000
    }
    kick()
  })
}

/** Camera filmează pentru noi: de acum o oprim tot noi. */
function started() {
  if (!ours) journalEvent('info', tr('GoPro: filmează'))
  ours = true
  startTries = 0
}

const shouldRecord = () =>
  want.active && (want.record || (ours && Date.now() - want.recordOffAt < STOP_DELAY_MS))

async function control(cam: GoproStatus) {
  const now = Date.now()
  if (shouldRecord()) {
    if (cam.recording) {
      started()
      return
    }
    if (now < nextStart) return
    if (startTries >= START_TRIES)
      warnOnce(
        'start',
        cam.sd === 'full'
          ? tr('GoPro: cardul e plin, camera nu filmează')
          : cam.sd === 'missing'
            ? tr('GoPro: lipsește cardul, camera nu filmează')
            : tr('GoPro nu pornește filmarea. Verifică ecranul camerei.'),
      )
    startTries++
    nextStart = now + (startTries > START_TRIES ? 30_000 : 3000)
    await applyVideo(cam)
    if (!shouldRecord()) return
    await command(BLE.shutter(true), HTTP.shutter(true))
    if (mute >= 2) started()
  } else if (ours) {
    if (cam.recording) await command(BLE.shutter(false), HTTP.shutter(false))
    ours = false
    journalEvent('info', tr('GoPro: filmarea s-a oprit'))
  } else if (!cam.recording && !testing) await applyVideo(cam)
}

async function sendMark(cam: GoproStatus) {
  if (!markAt) return
  if (Date.now() - markAt > MARK_WAIT_MS) {
    markAt = 0
    return
  }
  if (!cam.recording) return
  const at = markAt
  await command(BLE.tag, HTTP.tag)
  if (markAt === at) markAt = 0
  journalEvent('info', tr('GoPro: moment marcat (HiLight)'))
}

function warnings(cam: GoproStatus) {
  if (cam.sd === 'missing') warnOnce('sd', tr('GoPro: lipsește cardul de memorie'))
  else if (cam.sd === 'error') warnOnce('sd', tr('GoPro: cardul are o eroare; verifică-l în cameră'))
  else if (cam.recording && cam.minutesLeft != null && cam.minutesLeft < 15 && !cam.looping)
    warnOnce('space', tr('GoPro: mai sunt {0} min de filmare pe card', { 0: cam.minutesLeft }))
  if (cam.hot) warnOnce('hot', tr('GoPro: camera e supraîncălzită'))
  if (cam.battery != null && cam.battery <= 10) warnOnce('battery', tr('GoPro: baterie {0}%', { 0: cam.battery }))
}

async function step() {
  const g = getSettings().gopro
  if (!ble && g.address && Date.now() >= nextBle) {
    if (state.link !== 'ready') set({ link: 'connecting' })
    try {
      await connectBle(g.address)
    } catch (e) {
      bleFails++
      nextBle = Date.now() + backoffMs(bleFails)
      set({ error: errText(e) })
    }
    if (!want.active) return
  }
  await ensureWifi()
  let s = await readStatus()
  mute = s || !ble ? 0 : mute + 1
  if (!s && mute >= 2) s = { via: 'ble', camera: blind() }
  if (!s) {
    if (state.camera?.recording && !ble) journalEvent('info', tr('GoPro: legătura s-a pierdut; camera continuă să filmeze singură'), 1)
    set({ link: ble || !state.error ? 'connecting' : 'error', via: null, camera: null })
    return
  }
  set({ link: 'ready', via: s.via, camera: s.camera, error: null })
  warnings(s.camera)
  const before = s.camera.recording
  try {
    await control(s.camera)
    if (shouldRecord() !== before) {
      await pause(1200)
      s = (await readStatus()) ?? { ...s, camera: blind() }
      set({ via: s.via, camera: s.camera })
      if (shouldRecord() && s.camera.recording) started()
    }
    await sendMark(s.camera)
    await keepLoop(s.camera)
  } catch (e) {
    set({ error: errText(e) })
  }
}

/** Oprirea ordonată: filmarea pornită de noi, apoi legăturile (camera poate adormi). */
async function shutdown() {
  if (ours) {
    ours = false
    try {
      await command(BLE.shutter(false), HTTP.shutter(false))
      journalEvent('info', tr('GoPro: filmarea s-a oprit'))
    } catch (e) {
      journalEvent('info', tr('GoPro: oprirea nu a ajuns la cameră ({0}); oprește-o de pe buton', { 0: errText(e) }), 1)
    }
  }
  if (want.active) return
  if (ble && apOn) await goproNative?.request('command', [...BLE.wifiAp(false)], 3000).catch(() => {})
  goproNative?.leaveWifi()
  await goproNative?.disconnect().catch(() => {})
  ble = false
  apOn = false
}

async function loop() {
  if (running || !goproNative) return
  running = true
  try {
    while (want.active) {
      const from = Date.now()
      try {
        await step()
      } catch (e) {
        set({ error: errText(e) })
      }
      if (!want.active) break
      // oprirea amânată cade între două verificări: ne trezim fix atunci
      const stopIn = ours && !want.record ? Math.max(200, want.recordOffAt + STOP_DELAY_MS - Date.now()) : Infinity
      await sleep(Math.min(stopIn, state.link === 'ready' || !ble ? Math.max(500, POLL_MS - (Date.now() - from)) : 1500))
    }
    await shutdown()
  } finally {
    running = false
    if (want.active) void loop()
    else set(IDLE)
  }
}

/** Ce vrea ecranul camerei: legătura activă (la condus) și filmarea, odată cu telefonul. */
export function goproWant(active: boolean, record: boolean) {
  const on = active && !!goproNative
  if (on === want.active && record === want.record) return
  if (want.record && !record) want.recordOffAt = Date.now()
  if (on && !want.active) {
    bleFails = 0
    nextBle = 0
    wifiTries = 0
    nextJoin = 0
    startTries = 0
    nextStart = 0
    markAt = 0
    keepAt = 0
    warned.clear()
  }
  if (record && !want.record) {
    startTries = 0
    nextStart = 0
  }
  want.active = on
  want.record = record
  if (on && !running) void loop()
  else kick()
}

/**
 * Marchează momentul de acum în filmarea GoPro (impact, frână bruscă, salvare de mână). Cu `keep`,
 * dacă GoPro filmează în buclă, fișierul se și închide după el, ca să nu fie suprascris.
 */
export function goproMark(keep: boolean) {
  if (want.active && keep) keepAt = Date.now()
  if (!want.active || Date.now() - lastMark < MARK_GAP_MS) return
  lastMark = Date.now()
  markAt = lastMark
  kick()
}

/** Rezoluția / bucla s-au schimbat în Setări: le punem pe cameră acum, dacă nu filmează. */
export const goproVideoChanged = () => kick()

/** Reia legăturile acum (butonul din Setări / atingerea chenarului). */
export function goproRetry() {
  wifiTries = 0
  nextJoin = 0
  nextBle = 0
  apOn = false
  kick()
}

export async function goproScan(): Promise<GoproFound[]> {
  if (!goproNative) return []
  return goproNative.scan(8000)
}

/** Împerecherea din Setări: conectare, Wi-Fi-ul camerei, anunțul „gata” pentru ecranul ei. */
export async function goproPair(address: string) {
  if (!goproNative) return
  nextBle = Infinity
  try {
    ble = false
    await connectBle(address)
    await goproNative.request('network', pairDone('DashCam'), 4000).catch(() => {})
    updateSettings((s) => ({ ...s, gopro: { ...s.gopro, enabled: true } }))
  } finally {
    goproRetry()
  }
}

/**
 * Proba din Setări: pornește filmarea, marchează un moment, oprește, verificând starea după fiecare
 * pas. Aruncă o eroare cu pasul care nu a mers.
 */
export async function goproTest() {
  testing = true
  try {
    await runTest()
  } finally {
    testing = false
  }
}

async function runTest() {
  const read = async () => {
    const s = await readStatus()
    if (!s) throw new Error(tr('Camera nu răspunde. Verifică dacă e pornită și aproape.'))
    return s.camera
  }
  const cam = await read()
  if (cam.sd === 'missing') throw new Error(tr('GoPro: lipsește cardul de memorie'))
  if (cam.sd === 'full') throw new Error(tr('GoPro: cardul e plin, camera nu filmează'))
  if (cam.recording) {
    // filmează deja, cu telefonul: probăm doar marcajul
    await command(BLE.tag, HTTP.tag)
    return
  }
  await applyVideo(cam)
  await command(BLE.shutter(true), HTTP.shutter(true))
  try {
    await pause(2500)
    if (!(await read()).recording) throw new Error(tr('GoPro nu pornește filmarea. Verifică ecranul camerei.'))
    await command(BLE.tag, HTTP.tag)
    await pause(2500)
  } finally {
    // dacă între timp a pornit filmarea pe telefon, camera rămâne pornită
    if (!shouldRecord()) await command(BLE.shutter(false), HTTP.shutter(false))
  }
  await pause(2000)
  if (!shouldRecord() && (await read()).recording) throw new Error(tr('GoPro nu a oprit filmarea. Oprește-o de pe buton.'))
}

export function goproForget() {
  updateSettings((s) => ({ ...s, gopro: { ...s.gopro, enabled: false, address: '', name: '', ssid: '', password: '' } }))
}

// ---- imaginea live ----

let sizeSet = false

/** Cere camerei să trimită imaginea. Setările fluxului, o singură dată; dacă le refuză, merge și fără. */
export async function goproStreamStart() {
  if (!goproNative?.wifiReady()) return
  // închide ecranul de împerechere al camerei, dacă anunțul prin Bluetooth nu a fost înțeles
  if (!sizeSet) {
    sizeSet = true
    for (const p of [HTTP.pairDone, HTTP.streamSize, HTTP.streamBitrate]) await goproNative.httpGet(p, 3000).catch(() => {})
  }
  await goproNative.httpGet(HTTP.streamStart, 4000).catch(() => {})
}

export async function goproStreamStop() {
  if (!goproNative?.wifiReady()) return
  await goproNative.httpGet(HTTP.streamStop, 3000).catch(() => {})
}
