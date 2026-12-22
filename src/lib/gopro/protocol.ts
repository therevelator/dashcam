/**
 * Protocolul GoPro Hero 5 / 6 / 7 (neoficial: github.com/KonradIT/goprowifihack), fără partea nativă,
 * ca să poată fi verificat cu Node (tools/gopro/check_gopro.mts).
 *
 * Aceleași comenzi merg pe Bluetooth (octeți: lungime, cod, parametri) și pe Wi-Fi (HTTP la 10.5.5.9).
 * Codurile de stare sunt aceleași pe ambele căi (gpControl-HERO6Black.json).
 */

export const BLE = {
  shutter: (on: boolean) => [0x03, 0x01, 0x01, on ? 1 : 0],
  /** modul video, normal (submodul 0) sau buclă (submodul 3, Looping) */
  video: (looping: boolean) => [0x05, 0x03, 0x01, 0x00, 0x01, looping ? 3 : 0],
  videoMode: [0x03, 0x02, 0x01, 0x00],
  /** HiLight: marchează momentul în filmarea în curs */
  tag: [0x01, 0x18],
  wifiAp: (on: boolean) => [0x03, 0x17, 0x01, on ? 1 : 0],
  /** toată starea camerei */
  status: [0x01, 0x13],
  /** toate setările camerei */
  settings: [0x01, 0x12],
  /** schimbă o setare (pe canalul `setting`) */
  set: (id: number, value: number) => [0x03, id, 0x01, value],
} as const

export const HTTP = {
  shutter: (on: boolean) => `/gp/gpControl/command/shutter?p=${on ? 1 : 0}`,
  video: (looping: boolean) => `/gp/gpControl/command/sub_mode?mode=0&sub_mode=${looping ? 3 : 0}`,
  set: (id: number, value: number) => `/gp/gpControl/setting/${id}/${value}`,
  videoMode: '/gp/gpControl/command/mode?p=0',
  tag: '/gp/gpControl/command/storage/tag_moment',
  status: '/gp/gpControl/status',
  pairDone: '/gp/gpControl/command/wireless/pair/complete?success=1&deviceName=IronGate',
  streamStart: '/gp/gpControl/execute?p1=gpStream&c1=restart',
  streamStop: '/gp/gpControl/execute?p1=gpStream&c1=stop',
  /** cel mai bun flux al lui Hero 6: 720p, 4 Mbps; `small` (480p, 1 Mbps) dacă nu vine */
  streamSize: (small: boolean) => `/gp/gpControl/setting/64/${small ? 4 : 7}`,
  streamBitrate: (small: boolean) => `/gp/gpControl/setting/62/${small ? 1000000 : 4000000}`,
} as const

/** Încheierea împerecherii prin Bluetooth: {rezultat: succes, numele telefonului} în protobuf. */
export function pairDone(name: string): number[] {
  const n = [...name].map((c) => c.charCodeAt(0) & 0x7f).slice(0, 12)
  const body = [0x03, 0x01, 0x08, 0x01, 0x12, n.length, ...n]
  return [body.length, ...body]
}

export interface GoproStatus {
  recording: boolean
  /** procente, null = necunoscut (sau fără baterie, doar pe cablu) */
  battery: number | null
  /** ce are cardul: null = în regulă */
  sd: 'full' | 'missing' | 'error' | null
  /** minute de filmare rămase pe card */
  minutesLeft: number | null
  /** spațiul liber de pe card, în octeți */
  free: number | null
  /** camera încă scrie sau procesează */
  busy: boolean
  /** 0 = video, 1 = foto, 2 = multishot */
  mode: number | null
  /** bucla aleasă pe cameră (Looping): suprascrie, inclusiv momentele marcate */
  looping: boolean
  hot: boolean
}

type Raw = ReadonlyMap<number, number>

/** Răspunsul Bluetooth la `status`: [0x13, 0, apoi (id, lungime, valoare)…]; null dacă nu e bun. La setări codul e 0x12. */
export function parseBleStatus(r: readonly number[], code = 0x13): Raw | null {
  if (r.length < 2 || r[0] !== code || r[1] !== 0) return null
  const out = new Map<number, number>()
  let i = 2
  while (i + 1 < r.length) {
    const id = r[i]
    const len = r[i + 1]
    if (i + 2 + len > r.length) break
    // mai lungi de 8 octeți sunt texte
    if (len > 0 && len <= 8) out.set(id, r.slice(i + 2, i + 2 + len).reduce((a, b) => a * 256 + b, 0))
    i += 2 + len
  }
  return out
}

/** Răspunsul HTTP: {"status":{"10":0,…},"settings":{…}}. */
export function parseHttpStatus(text: string, part: 'status' | 'settings' = 'status'): Raw | null {
  try {
    const s = (JSON.parse(text) as Record<string, Record<string, unknown> | undefined>)[part]
    if (!s || typeof s !== 'object') return null
    return new Map(Object.entries(s).flatMap(([k, v]) => (typeof v === 'number' ? [[Number(k), v] as const] : [])))
  } catch {
    return null
  }
}

export function toStatus(r: Raw): GoproStatus {
  const sd = r.get(33)
  const left = r.get(35)
  const pct = r.get(70)
  // în KB (pe Hero 4: 31.798.784 = 31,8 GB pentru 7523 s de filmare)
  const free = r.get(54)
  return {
    recording: r.get(10) === 1,
    battery: r.get(1) === 0 || pct == null || pct > 100 ? null : pct,
    // 255 = -1 pe un octet: încă necunoscut
    sd: sd === 1 ? 'full' : sd === 2 ? 'missing' : sd === 3 ? 'error' : null,
    minutesLeft: left == null ? null : Math.floor(left / 60),
    free: free == null ? null : free * 1024,
    busy: r.get(8) === 1,
    mode: r.get(43) ?? null,
    looping: r.get(43) === 0 && r.get(44) === 3,
    hot: r.get(6) === 1,
  }
}

// ---- rezoluție, cadre, buclă (valorile din gpControl-HERO6Black.json) ----

export type GoproRes = 'camera' | '4k' | '2.7k' | '1440' | '1080'
export type GoproFps = 'camera' | 30 | 60
/** app = bucla o face aplicația; număr / max = bucla camerei (Looping), minute sau tot cardul; off = filmare normală, până se umple cardul; camera = cum e pus pe cameră */
export type GoproLoop = 'app' | 5 | 20 | 60 | 120 | 'max' | 'off' | 'camera'
/** ce se copiază pe telefon după cursă */
export type GoproCopy = 'none' | 'saved' | 'all'

const ID = { res: 2, fps: 3, loop: 6, format: 57 } as const
const RES: Record<Exclude<GoproRes, 'camera'>, number> = { '4k': 1, '2.7k': 4, '1440': 7, '1080': 9 }
const LOOP: Record<string, number> = { max: 0, 5: 1, 20: 2, 60: 3, 120: 4 }
const RES_NAME: Record<number, string> = { 1: '4K', 18: '4K 4:3', 4: '2.7K', 6: '2.7K 4:3', 7: '1440p', 9: '1080p', 12: '720p' }
const FPS_NAME: Record<number, string> = { 0: '240', 13: '200', 1: '120', 2: '100', 3: '90', 4: '80', 5: '60', 6: '50', 7: '48', 8: '30', 9: '25', 10: '24' }

/** Bucla o face camera (modul ei Looping). */
export const cameraLoop = (loop: GoproLoop) => typeof loop === 'number' || loop === 'max'

/**
 * Setările de schimbat ca să ajungem la alegerea din aplicație: doar cele diferite, rezoluția întâi
 * (de ea depind cadrele permise). Pe PAL camera are 25 / 50 în loc de 30 / 60.
 */
export function videoChanges(now: Raw, want: { res: GoproRes; fps: GoproFps; loop: GoproLoop }): [number, number][] {
  const out: [number, number][] = []
  const put = (id: number, v: number) => {
    if (now.get(id) !== v) out.push([id, v])
  }
  if (want.res !== 'camera') put(ID.res, RES[want.res])
  const pal = now.get(ID.format) === 1
  if (want.fps !== 'camera') put(ID.fps, want.fps === 60 ? (pal ? 6 : 5) : pal ? 9 : 8)
  if (cameraLoop(want.loop)) put(ID.loop, LOOP[want.loop])
  return out
}

/** Pentru afișat: „4K 30”. */
export function videoLabel(now: Raw): string | null {
  const r = RES_NAME[now.get(ID.res) ?? -1]
  const f = FPS_NAME[now.get(ID.fps) ?? -1]
  return r ? (f ? `${r} ${f}` : r) : null
}

/** Bucla „Max” ține tot cardul: oprită ca să păstrăm un impact, n-ar mai avea loc să continue. */
export const loopIsMax = (now: Raw) => now.get(ID.loop) === 0

/** Pauza până la următoarea încercare de conectare: 3, 6, 12, 24, apoi 30 s. */
export const backoffMs = (fails: number) => Math.min(30_000, 3000 * 2 ** Math.max(0, fails - 1))
