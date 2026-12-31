/**
 * Codecul și bitrate-ul filmării. Fără React Native: rulează și în Node (tools/storage/check_codec.mts).
 *
 * HEVC (H.265) ține aceeași imagine ca H.264 la cam jumătate din loc, AV1 cu încă ~25% mai puțin. Contează
 * doar ce poate cipul: un encoder software la 4K sacadează și încinge telefonul, deci nu se alege niciodată.
 */
export type VideoCodecChoice = 'auto' | 'hevc' | 'av1' | 'h264'
export type VideoMime = 'video/hevc' | 'video/av01' | 'video/avc'
export type VideoBitrate = 'auto' | 'low' | 'medium' | 'high' | 'max'

/** un codec pe care cipul îl face singur, cu latura mică maximă la 30 de cadre (2160 = 4K) */
export interface HwEncoder {
  mime: string
  maxShortSide: number
}
type Size = { width: number; height: number }

export const CODEC_NAMES: Record<VideoMime, string> = { 'video/hevc': 'HEVC', 'video/av01': 'AV1', 'video/avc': 'H.264' }
const WANTED: Record<Exclude<VideoCodecChoice, 'auto'>, VideoMime> = { hevc: 'video/hevc', av1: 'video/av01', h264: 'video/avc' }

export interface CodecEnv {
  ios: boolean
  /** Android sub 10: Auto rămâne pe profilul camerei, ca până acum */
  oldAndroid: boolean
  /** de la modulul nativ, doar Android */
  encoders: HwEncoder[]
  /** video HDR 10-bit: H.264 nu îl duce */
  hdr?: boolean
  /** codecuri cu care camera telefonului ăstuia nu a pornit */
  broken?: readonly string[]
}

const shortSide = (t: Size) => Math.min(t.width, t.height)

/** Codecul cerut camerei; undefined = nu cerem nimic, alege telefonul (cum era înainte). */
export function pickCodec(choice: VideoCodecChoice, t: Size, env: CodecEnv): VideoMime | undefined {
  const ok = (mime: VideoMime) => {
    if (env.broken?.includes(mime) || (mime === 'video/avc' && env.hdr)) return false
    // toate iPhone-urile pe care merge aplicația au HEVC în cip; AV1 la filmare, niciunul
    if (env.ios) return mime !== 'video/av01'
    return env.encoders.some((e) => e.mime === mime && e.maxShortSide >= shortSide(t))
  }
  if (choice === 'auto') return !env.oldAndroid && ok('video/hevc') ? 'video/hevc' : undefined
  const wanted = WANTED[choice]
  if (ok(wanted)) return wanted
  return choice === 'av1' && ok('video/hevc') ? 'video/hevc' : undefined
}

/**
 * Biți/pixel + un minim, ca la 1080p să nu iasă prea puțin: 4K ≈ 12 / 22 / 35 / 55 Mbps,
 * 1080p ≈ 3 / 6 / 10 / 16 Mbps. Plafon 100 Mbps (encoderele de telefon nu duc mai mult).
 */
// etichetele (label) se traduc la afișare cu t()
export const BITRATE_LEVELS: Record<Exclude<VideoBitrate, 'auto'>, { bpp: number; minMbps: number; label: string }> = {
  low: { bpp: 0.05, minMbps: 2, label: 'Economic' }, // i18n-ignore: tradus la afișare
  medium: { bpp: 0.09, minMbps: 6, label: 'Standard' }, // i18n-ignore: tradus la afișare
  high: { bpp: 0.14, minMbps: 10, label: 'Ridicat' }, // i18n-ignore: tradus la afișare
  max: { bpp: 0.22, minMbps: 16, label: 'Maxim' }, // i18n-ignore: tradus la afișare
}
const AV1_SAVES = 0.75

/**
 * Bitrate-ul cerut, la 30 fps; undefined = cât alege telefonul. Auto peste 1080p, cu HEVC sau AV1, e treapta
 * Standard: profilul telefonului e făcut pentru clipuri scurte (48 Mbps la 4K pe Note 8), nu pentru o buclă de o lună.
 */
export function videoBitRate(level: VideoBitrate, t: Size, mime?: VideoMime): number | undefined {
  const efficient = mime === 'video/hevc' || mime === 'video/av01'
  if (level === 'auto' && !(efficient && shortSide(t) > 1080)) return undefined
  const l = BITRATE_LEVELS[level === 'auto' ? 'medium' : level]
  if (!l) return undefined
  const bps = Math.min(100_000_000, Math.max(l.minMbps * 1_000_000, t.width * t.height * 30 * l.bpp))
  return Math.round(mime === 'video/av01' ? bps * AV1_SAVES : bps)
}

/** GB (cum îi arată aplicația, 1024³) pentru o oră de filmat, cu tot cu sunet */
export const gbPerHour = (bps: number) => ((bps + 128_000) * 3600) / 8 / 1024 ** 3

/** treptele limitei de stocare: cele mari doar dacă încap pe telefon sau pe card */
export function loopChoices(base: number[], totalBytes: number, current: number): number[] {
  const big = [256, 512, 1024].filter((g) => g * 1024 ** 3 < totalBytes)
  return Array.from(new Set([...base, ...big, current])).sort((a, b) => a - b)
}
