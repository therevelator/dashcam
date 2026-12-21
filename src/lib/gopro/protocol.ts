/**
 * Protocolul GoPro Hero 5 / 6 / 7 (neoficial: github.com/KonradIT/goprowifihack), fără partea nativă,
 * ca să poată fi verificat cu Node (tools/gopro/check_gopro.mts).
 *
 * Aceleași comenzi merg pe Bluetooth (octeți: lungime, cod, parametri) și pe Wi-Fi (HTTP la 10.5.5.9).
 * Codurile de stare sunt aceleași pe ambele căi (gpControl-HERO6Black.json).
 */

export const BLE = {
  shutter: (on: boolean) => [0x03, 0x01, 0x01, on ? 1 : 0],
  videoMode: [0x03, 0x02, 0x01, 0x00],
  /** HiLight: marchează momentul în filmarea în curs */
  tag: [0x01, 0x18],
  wifiAp: (on: boolean) => [0x03, 0x17, 0x01, on ? 1 : 0],
  /** toată starea camerei */
  status: [0x01, 0x13],
} as const

export const HTTP = {
  shutter: (on: boolean) => `/gp/gpControl/command/shutter?p=${on ? 1 : 0}`,
  videoMode: '/gp/gpControl/command/mode?p=0',
  tag: '/gp/gpControl/command/storage/tag_moment',
  status: '/gp/gpControl/status',
  pairDone: '/gp/gpControl/command/wireless/pair/complete?success=1&deviceName=DashCam',
  streamStart: '/gp/gpControl/execute?p1=gpStream&c1=restart',
  streamStop: '/gp/gpControl/execute?p1=gpStream&c1=stop',
  /** imagine 480p, 1 Mbps: destul pentru un chenar mic, puțin de decodat */
  streamSize: '/gp/gpControl/setting/64/4',
  streamBitrate: '/gp/gpControl/setting/62/1000000',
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
  /** 0 = video, 1 = foto, 2 = multishot */
  mode: number | null
  /** bucla aleasă pe cameră (Looping): suprascrie, inclusiv momentele marcate */
  looping: boolean
  hot: boolean
}

type Raw = ReadonlyMap<number, number>

/** Răspunsul Bluetooth la `status`: [0x13, 0, apoi (id, lungime, valoare)…]; null dacă nu e bun. */
export function parseBleStatus(r: readonly number[]): Raw | null {
  if (r.length < 2 || r[0] !== 0x13 || r[1] !== 0) return null
  const out = new Map<number, number>()
  let i = 2
  while (i + 1 < r.length) {
    const id = r[i]
    const len = r[i + 1]
    if (i + 2 + len > r.length) break
    // valorile mai lungi de 6 octeți (texte, spațiu liber pe 8) nu ne trebuie și nu încap exact
    if (len > 0 && len <= 6) out.set(id, r.slice(i + 2, i + 2 + len).reduce((a, b) => a * 256 + b, 0))
    i += 2 + len
  }
  return out
}

/** Răspunsul HTTP: {"status":{"10":0,…},"settings":{…}}. */
export function parseHttpStatus(text: string): Raw | null {
  try {
    const s = (JSON.parse(text) as { status?: Record<string, unknown> }).status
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
  return {
    recording: r.get(10) === 1,
    battery: r.get(1) === 0 || pct == null || pct > 100 ? null : pct,
    // 255 = -1 pe un octet: încă necunoscut
    sd: sd === 1 ? 'full' : sd === 2 ? 'missing' : sd === 3 ? 'error' : null,
    minutesLeft: left == null ? null : Math.floor(left / 60),
    mode: r.get(43) ?? null,
    looping: r.get(43) === 0 && r.get(44) === 3,
    hot: r.get(6) === 1,
  }
}

/** Pauza până la următoarea încercare de conectare: 3, 6, 12, 24, apoi 30 s. */
export const backoffMs = (fails: number) => Math.min(30_000, 3000 * 2 ** Math.max(0, fails - 1))
