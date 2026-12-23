import { useSyncExternalStore } from 'react'
import { type GoproFound, goproNative } from '../../../modules/dashcam-storage/src/gopro'
import { t as tr } from '../../i18n'
import { notify } from '../events'
import { journalEvent, offroadAt } from '../journal'
import { getSettings, updateSettings } from '../settings'
import { currentFreeBytes, goproCopyPath, stamp } from '../storage'
import { type CardClip, claim, claimLooping, deletePath, filePath, MEDIA_LIST, type OwnClip, parseMediaList, type Segment, stillThere, toDelete } from './card'
import { loadOwn, saveOwn } from './clips'
import {
  backoffMs,
  BLE,
  cameraLoop,
  type GoproStatus,
  HTTP,
  loopIsMax,
  pairDone,
  parseBleStatus,
  parseHttpStatus,
  toStatus,
  videoChanges,
  videoLabel,
} from './protocol'

/**
 * GoPro ca a doua cameră. O singură buclă ține legătura și aduce camera în starea cerută:
 * filmează cât filmează telefonul, marchează momentele salvate (HiLight), se oprește odată cu el.
 *
 * Filmările stau pe cardul camerei, la rezoluția ei. Bucla o face aplicația: închide fișierul la
 * câteva minute și, când se umple cardul, le șterge pe cele mai vechi pornite de ea. După cursă
 * copiază pe telefon ce are impact sau a fost salvat. Lista, ștergerea și copierea merg doar prin
 * Wi-Fi-ul camerei și doar cât nu filmează.
 *
 * Comenzile merg pe Bluetooth (trezește și camera adormită, iar internetul telefonului rămâne
 * neatins). Wi-Fi-ul camerei e pentru imaginea live, pentru fișiere și ca rezervă, dacă Bluetooth-ul nu merge.
 */

export type GoproLinkState = 'off' | 'connecting' | 'ready' | 'error'

export interface GoproState {
  link: GoproLinkState
  via: 'ble' | 'wifi' | null
  error: string | null
  camera: GoproStatus | null
  /** rezoluția și cadrele de pe cameră, ex. „4K 30” */
  video: string | null
  /** copierea în curs pe telefon, 0–1 */
  copying: { name: string; done: number } | null
  /** filmări care așteaptă copierea */
  waiting: number
  /** vin cadre de la cameră (imaginea live) */
  image: boolean
  /** Wi-Fi-ul camerei: join = se leagă, manual = trebuie ales de utilizator din Setările telefonului */
  wifi: 'off' | 'join' | 'ready' | 'manual' | 'failed'
}

const IDLE: GoproState = { link: 'off', via: null, error: null, camera: null, video: null, copying: null, waiting: 0, image: false, wifi: 'off' }
let state = IDLE
const listeners = new Set<() => void>()
function set(patch: Partial<GoproState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const useGoproState = (): GoproState => useSyncExternalStore(subscribe, () => state)
/** Pentru ecranul camerei și Live, fără redesenare la fiecare citire: null = nelegată, wait = fără imagine. */
export const useGoproImage = (): 'ok' | 'wait' | null =>
  useSyncExternalStore(subscribe, () => (state.link === 'off' ? null : state.image ? 'ok' : 'wait'))

export const goproAvailable = () => !!goproNative

/** cât așteptăm după oprirea telefonului: schimbările de segment / rezoluție nu taie filmarea GoPro */
const STOP_DELAY_MS = 5000
const POLL_MS = 4000
/** un moment marcat cât camera încă pornea se trimite dacă începe să filmeze în intervalul ăsta */
const MARK_WAIT_MS = 30_000
const MARK_GAP_MS = 3000
/** bucla aplicației: lungimea unui fișier (scurt, ca impactul să se copieze repede) */
const SEGMENT_MS = 3 * 60_000
/** nu tăiem fișierul imediat după un impact, iar unul abia început ia și filmarea dinainte */
const KEEP_AFTER_MS = 20_000
const KEEP_BEFORE_MS = 10_000
/** loc liber pe card, făcut înainte de fiecare fișier (3 min la 78 Mbps ≈ 1,8 GB) */
const CARD_ROOM = 4e9
/** loc care rămâne liber pe telefon după o copiere */
const PHONE_ROOM = 2e9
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
/** fișierul în care filmează camera acum */
let seg: Omit<Segment, 'end'> | null = null
/** oprite, dar încă negăsite pe card (ține lista mică: cardul se citește la fiecare pauză) */
let pending: Segment[] = []
/** pe bucla camerei: oprirea de după un impact, de căutat pe card */
let loopKeep: Segment | null = null
/** un impact cât camera încă pornea: ține de fișierul care urmează */
let keepNext = 0
let own: OwnClip[] = loadOwn()
let clips: CardClip[] = []
/** ultima pornire a cerut-o aplicația, nu butonul camerei */
let asked = false
let nextTidy = 0
let copyFails = 0
let nextCopy = 0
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
  const key = `${res}|${fps}|${loop}`
  const modeOk = (cam.mode == null || cam.mode === 0) && (loop === 'camera' || (cam.mode === 0 && cam.looping === cameraLoop(loop)))
  if (modeOk && key === applied) return
  applied = key
  try {
    if (!modeOk) {
      if (loop === 'camera') await command(BLE.videoMode, HTTP.videoMode)
      else await command(BLE.video(cameraLoop(loop)), HTTP.video(cameraLoop(loop)))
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

// ---- cardul: filmările noastre, bucla, copierea ----

/** Fișierul s-a închis. `own` = l-am oprit noi, deci știm sigur care e. */
function closeSegment(byUs: boolean) {
  const s = seg && { ...seg, end: Date.now(), own: seg.own && byUs }
  if (s && !state.camera?.looping) pending.push(s)
  else if (s?.keep) loopKeep = s
  seg = null
  asked = false
}

const toCopy = () => {
  const { copy } = getSettings().gopro
  return copy === 'none' ? [] : own.filter((o) => !o.copied && (o.keep || copy === 'all'))
}

function setOwn(next: OwnClip[]) {
  own = next
  saveOwn(own)
  set({ waiting: toCopy().length })
}

/** Citește cardul și își găsește filmările abia oprite. */
async function readCard(): Promise<CardClip[]> {
  if (!goproNative?.wifiReady()) throw new Error(tr('Telefonul nu e pe Wi-Fi-ul camerei'))
  const list = parseMediaList(await goproNative.httpGet(MEDIA_LIST, 8000))
  if (!list) throw new Error(tr('Lista de pe card nu a putut fi citită'))
  clips = list
  const found = claim(clips, pending, own)
  pending = []
  if (loopKeep) found.push(...claimLooping(clips, loopKeep, own))
  loopKeep = null
  setOwn([...stillThere(clips, own), ...found])
  return clips
}

async function deleteClip(c: CardClip) {
  for (const f of c.files) await goproNative!.httpGet(deletePath(c.dir, f.name), 5000)
  clips = clips.filter((x) => x !== c)
}

/** După oprire camera mai scrie puțin; lista e bună abia când a terminat. */
async function settled() {
  for (let i = 0; i < 6; i++) {
    await pause(700)
    const s = await readStatus()
    if (s && !s.camera.recording && !s.camera.busy) return s.camera
  }
  return null
}

/** Între două fișiere: găsește filmarea abia oprită și face loc pe card. */
async function tidy(free: number | null) {
  await readCard()
  if (getSettings().gopro.loop !== 'app' || free == null) return
  const old = toDelete(clips, own, free, CARD_ROOM)
  for (const c of old) {
    await deleteClip(c)
    free += c.size
  }
  if (old.length) {
    setOwn(stillThere(clips, own))
    journalEvent('info', tr('GoPro: {0} filmări vechi șterse de pe card', { 0: old.length }))
  }
  if (free < CARD_ROOM)
    warnOnce('room', tr('GoPro: cardul e aproape plin cu filmări pe care aplicația nu le șterge. Copiază-le sau șterge-le din Setări → GoPro.'))
}

/** Pe bucla camerei un impact s-ar suprascrie: la 20 s după el o oprim, ca să rămână, și pornim alta. */
async function keepCameraLoop(cam: GoproStatus) {
  if (!ours || !seg?.keep || !cam.recording || !cam.looping || !want.record || Date.now() - keepAt < KEEP_AFTER_MS) return
  const now = await readSettings()
  if (!now || loopIsMax(now)) return
  await command(BLE.shutter(false), HTTP.shutter(false))
  closeSegment(true)
  journalEvent('info', tr('GoPro: bucla cu impactul a fost păstrată pe card'))
  if ((await settled()) && goproNative?.wifiReady()) await readCard().catch(() => {})
  if (shouldRecord()) await shutterOn()
}

/** Bucla aplicației: închide fișierul la câteva minute, face loc și filmează mai departe. */
async function rotate(cam: GoproStatus) {
  if (getSettings().gopro.loop !== 'app' || !ours || !seg || !cam.recording || !want.record) return
  const now = Date.now()
  if (now - seg.start < SEGMENT_MS || now - keepAt < KEEP_AFTER_MS) return
  if (!goproNative?.wifiReady()) {
    warnOnce('loop-wifi', tr('GoPro: fără Wi-Fi-ul camerei bucla nu poate șterge; filmarea merge până se umple cardul.'))
    return
  }
  await command(BLE.shutter(false), HTTP.shutter(false))
  closeSegment(true)
  try {
    const c = await settled()
    if (c) await tidy(c.free)
  } catch (e) {
    warnOnce('tidy', tr('GoPro: bucla nu a putut elibera cardul ({0})', { 0: errText(e) }))
  }
  if (shouldRecord()) await shutterOn()
}

async function shutterOn() {
  await command(BLE.shutter(true), HTTP.shutter(true))
  asked = true
}

/** Cu filmarea oprită: găsește ultima filmare și copiază ce așteaptă, câte una. */
async function idle(cam: GoproStatus) {
  if (state.waiting !== toCopy().length) set({ waiting: toCopy().length })
  if (!goproNative?.wifiReady() || cam.busy || state.copying) return
  const now = Date.now()
  if (now >= nextTidy && (pending.length || loopKeep || (toCopy().length && !clips.length))) {
    nextTidy = now + 15_000
    await tidy(cam.free)
  }
  if (now < nextCopy || copyFails >= 3) return
  const o = toCopy()[0]
  const c = o && clips.find((x) => x.key === o.key && x.at === o.at)
  // în paralel: starea și pornirea filmării nu așteaptă copierea
  if (c)
    void copyClip(c, o.start, o.keep).catch((e) => {
      if (shouldRecord() || !want.active) return
      copyFails++
      nextCopy = Date.now() + 20_000
      if (copyFails >= 3) warnOnce('copy', tr('GoPro: copierea pe telefon nu a mers ({0})', { 0: errText(e) }))
    })
}

/** Copiază o filmare la rezoluția ei; o marchează copiată abia când e întreagă pe telefon. */
async function copyClip(c: CardClip, start: number, impact: boolean) {
  if (!goproNative) return
  if (state.copying) throw new Error(tr('O copiere e deja în curs'))
  if (currentFreeBytes() - c.size < PHONE_ROOM) throw new Error(tr('nu e loc pe telefon'))
  const day = stamp(new Date(start)).replace('_', '-')
  let before = 0
  const sub = goproNative.addListener('onGoproDownload', ({ done }) => {
    set({ copying: { name: c.key, done: Math.min(1, (before + done) / Math.max(1, c.size)) } })
  })
  set({ copying: { name: c.key, done: 0 } })
  try {
    for (const [i, f] of c.files.entries()) {
      const name = `GOPRO-${day}-${c.key.slice(-4)}${i ? `-${i + 1}` : ''}.mp4`
      const got = await goproNative.download(filePath(c.dir, f.name), goproCopyPath(name, impact, offroadAt(start)))
      if (f.size && got !== f.size) throw new Error(tr('fișierul copiat nu e întreg'))
      before += f.size
    }
    setOwn(own.map((o) => (o.key === c.key && o.at === c.at ? { ...o, copied: true } : o)))
    journalEvent('save', tr('GoPro: filmare copiată pe telefon'))
    notify(tr('GoPro: filmare copiată pe telefon'), 'save')
    copyFails = 0
  } finally {
    sub.remove()
    set({ copying: null })
    kick()
  }
}

export interface GoproClip extends CardClip {
  mine: boolean
  keep: boolean
  copied: boolean
}

/** Pentru Setări: cardul se poate citi, șterge și copia doar cât camera nu filmează. */
async function cardFree() {
  const s = await readStatus()
  if (!s) throw new Error(tr('Camera nu răspunde. Verifică dacă e pornită și aproape.'))
  if (s.camera.recording || shouldRecord()) throw new Error(tr('Oprește întâi filmarea.'))
}

export async function goproClips(): Promise<GoproClip[]> {
  await cardFree()
  return [...(await readCard())].reverse().map((c) => {
    const o = own.find((x) => x.key === c.key && x.at === c.at)
    return { ...c, mine: !!o?.own, keep: !!o?.keep, copied: !!o?.copied }
  })
}

const current = (c: CardClip) => {
  const x = clips.find((y) => y.key === c.key && y.at === c.at)
  if (!x) throw new Error(tr('Filmarea nu mai e pe card'))
  return x
}

export async function goproDelete(c: CardClip) {
  await cardFree()
  if (state.copying) throw new Error(tr('O copiere e deja în curs'))
  await deleteClip(current(c))
  setOwn(stillThere(clips, own))
}

export async function goproCopy(c: CardClip) {
  await cardFree()
  // ceasul camerei e scris ca oră locală, fără fus
  const at = new Date(c.at * 1000)
  const local = new Date(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds())
  await copyClip(current(c), local.getTime(), false)
}

export const goproCopyStop = () => goproNative?.cancelDownload()

/**
 * Bluetooth-ul merge, dar camera nu-și spune starea: lucrăm pe încredere, după ce am cerut noi
 * (fiecare comandă e oricum confirmată de cameră).
 */
const blind = (): GoproStatus => ({ recording: ours, battery: null, sd: null, minutesLeft: null, free: null, busy: false, mode: null, looping: false, hot: false })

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
  // imaginea, bucla și copierea au toate nevoie de Wi-Fi-ul camerei
  if (!g.preview && !wantView && g.loop !== 'app' && g.copy === 'none') {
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
  if (!seg) {
    seg = { start: Date.now(), keep: Date.now() - keepNext < MARK_WAIT_MS, own: asked }
    keepNext = 0
  }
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
    // s-a oprit fără noi (buton, card plin): fișierul se poate copia, dar nu-l mai ștergem singuri
    if (seg) closeSegment(false)
    if (state.copying) goproNative?.cancelDownload()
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
    if (getSettings().gopro.loop === 'app' && goproNative?.wifiReady() && (cam.sd === 'full' || (cam.free != null && cam.free < CARD_ROOM)))
      await tidy(cam.free ?? 0).catch(() => {})
    if (!shouldRecord()) return
    await shutterOn()
    if (mute >= 2) started()
  } else if (ours) {
    if (cam.recording) await command(BLE.shutter(false), HTTP.shutter(false))
    ours = false
    closeSegment(cam.recording)
    journalEvent('info', tr('GoPro: filmarea s-a oprit'))
  } else if (!cam.recording && !testing) {
    await applyVideo(cam)
    await idle(cam)
  }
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
  else if (cam.recording && cam.minutesLeft != null && cam.minutesLeft < 15 && !cam.looping && getSettings().gopro.loop !== 'app')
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
    await rotate(s.camera)
    await keepCameraLoop(s.camera)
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
      closeSegment(true)
      journalEvent('info', tr('GoPro: filmarea s-a oprit'))
      // cât mai avem legătura: aflăm care e ultima filmare, ca să poată fi copiată data viitoare
      if (goproNative?.wifiReady() && (await settled())) await readCard().catch(() => {})
    } catch (e) {
      journalEvent('info', tr('GoPro: oprirea nu a ajuns la cameră ({0}); oprește-o de pe buton', { 0: errText(e) }), 1)
    }
  }
  if (want.active) return
  goproNative?.cancelDownload()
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
    seg = null
    pending = []
    loopKeep = null
    keepNext = 0
    clips = []
    asked = false
    nextTidy = 0
    copyFails = 0
    nextCopy = 0
    set({ waiting: toCopy().length })
    warned.clear()
  }
  if (record && !want.record) {
    startTries = 0
    nextStart = 0
    if (state.copying) goproNative?.cancelDownload()
  }
  want.active = on
  want.record = record
  if (on && !running) void loop()
  else kick()
}

/**
 * Marchează momentul de acum în filmarea GoPro (impact, frână bruscă, salvare de mână). Cu `keep`
 * filmarea nu mai e ștearsă de buclă și se copiază pe telefon după cursă.
 */
export function goproMark(keep: boolean) {
  if (want.active && keep) {
    keepAt = Date.now()
    if (!seg) keepNext = keepAt
    else {
      seg.keep = true
      // fișierul abia a început: ce a dus la impact e în cel dinainte
      if (keepAt - seg.start < KEEP_BEFORE_MS) {
        const near = (x: Segment) => seg!.start - x.end < 30_000
        if (pending.length) pending = pending.map((x, i) => (i === pending.length - 1 && near(x) ? { ...x, keep: true } : x))
        else if (own.length && near(own[own.length - 1])) setOwn(own.map((x, i) => (i === own.length - 1 ? { ...x, keep: true, copied: false } : x)))
      }
    }
  }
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
    await goproNative.request('network', pairDone('IronGate'), 4000).catch(() => {})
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

let paired = false
let streamSize: 'big' | 'small' | null = null
let wantView = false

/** Imaginea e cerută pe tot ecranul sau de pagina Live, chiar dacă chenarul e oprit din Setări. */
export function goproView(on: boolean) {
  if (wantView === on) return
  wantView = on
  if (on) goproRetry()
  else kick()
}

/** Vin cadre (pentru pagina Live). */
export function goproImage(on: boolean) {
  if (state.image !== on) set({ image: on })
}

/**
 * Cere camerei să trimită imaginea. `small` = după câteva încercări fără imagine, un flux mai mic.
 * Dacă refuză setările fluxului, merge și cu ce are.
 */
export async function goproStreamStart(small = false) {
  if (!goproNative?.wifiReady()) return
  const get = (p: string) => goproNative!.httpGet(p, 3000).catch(() => {})
  // închide ecranul de împerechere al camerei, dacă anunțul prin Bluetooth nu a fost înțeles
  if (!paired) {
    paired = true
    await get(HTTP.pairDone)
  }
  const size = small ? 'small' : 'big'
  if (streamSize !== size) {
    streamSize = size
    await get(HTTP.streamSize(small))
    await get(HTTP.streamBitrate(small))
  }
  await goproNative.httpGet(HTTP.streamStart, 4000).catch(() => {})
}

export async function goproStreamStop() {
  if (!goproNative?.wifiReady()) return
  await goproNative.httpGet(HTTP.streamStop, 3000).catch(() => {})
}
