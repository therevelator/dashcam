/**
 * Codecul, cadrele pe secundă și bitrate-ul filmării. Fără React Native: rulează și în Node
 * (tools/storage/check_codec.mts).
 *
 * Contează doar ce face cipul: un encoder software la 4K sacadează și încinge telefonul, deci nu se
 * cere niciodată. HEVC (H.265) ține aceeași imagine ca H.264 la cam 60% din bitrate, AV1 la cam 45%.
 */
export type VideoCodecChoice = 'hevc' | 'h264' | 'av1'
export type VideoMime = 'video/hevc' | 'video/av01' | 'video/avc'
export type VideoQuality = 'low' | 'medium' | 'high'
export type VideoFps = 30 | 60

/** un codec pe care cipul îl face singur, cu latura mică maximă la 30 și la 60 de cadre (2160 = 4K, 0 = deloc) */
export interface HwEncoder {
  mime: string
  maxShortSide: number
  maxShortSide60: number
}
type Size = { width: number; height: number }

export const CODEC_NAMES: Record<VideoMime, string> = { 'video/hevc': 'H.265', 'video/av01': 'AV1', 'video/avc': 'H.264' }
/** codecul ales, apoi pe ce se coboară dacă cipul nu îl face la rezoluția și cadrele cerute */
const CHAIN: Record<VideoCodecChoice, VideoMime[]> = {
  hevc: ['video/hevc', 'video/avc'],
  h264: ['video/avc'],
  av1: ['video/av01', 'video/hevc', 'video/avc'],
}

export interface CodecEnv {
  ios: boolean
  /** de la modulul nativ, doar Android; listă goală = nu știm */
  encoders: HwEncoder[]
  /** video HDR 10-bit: H.264 nu îl duce */
  hdr?: boolean
  /** codecuri cu care camera telefonului ăstuia nu a pornit */
  broken?: readonly string[]
}

export interface VideoPlan<S extends Size = Size> {
  /** undefined = nu cerem niciun codec, alege telefonul */
  mime: VideoMime | undefined
  fps: VideoFps
  size: S
}

const shortSide = (t: Size) => Math.min(t.width, t.height)

/**
 * Ce se cere camerei: întâi codecul ales, apoi H.264, la aceeași rezoluție și aceleași cadre; dacă nu
 * merge niciunul, 30 de cadre; abia la urmă cea mai mare rezoluție din `smaller` pe care o duce cipul.
 */
export function planVideo<S extends Size>(choice: VideoCodecChoice, size: S, fps: VideoFps, env: CodecEnv, smaller: readonly S[] = []): VideoPlan<S> {
  const chain = CHAIN[choice].filter((m) => !env.broken?.includes(m) && !(m === 'video/avc' && env.hdr))
  // toate iPhone-urile pe care merge aplicația au H.265 și H.264 în cip; AV1 la filmare, niciunul
  if (env.ios) return { mime: chain.find((m) => m !== 'video/av01'), fps, size }
  const find = (t: Size, f: VideoFps) =>
    chain.find((m) => env.encoders.some((e) => e.mime === m && (f === 60 ? e.maxShortSide60 : e.maxShortSide) >= shortSide(t)))
  for (const f of fps === 60 ? ([60, 30] as const) : ([30] as const)) {
    const mime = find(size, f)
    if (mime) return { mime, fps: f, size }
  }
  const fits = [...smaller].filter((t) => shortSide(t) < shortSide(size)).sort((a, b) => shortSide(b) - shortSide(a)).find((t) => find(t, 30))
  if (fits) return { mime: find(fits, 30), fps: 30, size: fits }
  return { mime: undefined, fps: 30, size }
}

/** H.265 la 4K, în Mbps, pentru 30 și 60 de cadre */
export const QUALITY_4K: Record<VideoQuality, Record<VideoFps, number>> = {
  low: { 30: 8, 60: 14 },
  medium: { 30: 10, 60: 17 },
  high: { 30: 12, 60: 20 },
}
const UHD_PIXELS = 3840 * 2160
/** cât cere fiecare codec pentru aceeași imagine, față de H.265 */
const CODEC_FACTOR: Record<VideoMime, number> = { 'video/hevc': 1, 'video/avc': 1.7, 'video/av01': 0.75 }

/**
 * Bitrate-ul cerut. Aceeași treaptă la orice rezoluție: scade mai încet decât numărul de pixeli
 * (puterea 0,75), fiindcă la rezoluții mici fiecare pixel poartă mai mult detaliu. `manualMbps` = exact atât.
 */
export function videoBitRate(q: VideoQuality, plan: VideoPlan, manualMbps = 0): number {
  if (manualMbps > 0) return manualMbps * 1_000_000
  const mbps = QUALITY_4K[q][plan.fps] * Math.pow((plan.size.width * plan.size.height) / UHD_PIXELS, 0.75)
  return Math.round(mbps * CODEC_FACTOR[plan.mime ?? 'video/avc'] * 1_000_000)
}

/** noaptea zgomotul senzorului mănâncă din biți, iar numerele se fac pătrățele */
export const NIGHT_FACTOR = 1.5
/** bitrate-ul clipurilor care încep noaptea; cel pus de mână rămâne exact */
export const nightBitRate = (bps: number, manualMbps = 0) => (manualMbps > 0 ? bps : Math.round(bps * NIGHT_FACTOR))

/** AAC mono; aceeași cifră e cerută în patch-ul VisionCamera */
export const AUDIO_BPS = 64_000

/** GB (cum îi arată aplicația, 1024³) pentru o oră de filmat, cu sunet */
export const gbPerHour = (bps: number) => ((bps + AUDIO_BPS) * 3600) / 8 / 1024 ** 3

/** treptele limitei de stocare: cele mari doar dacă încap pe telefon sau pe card */
export function loopChoices(base: number[], totalBytes: number, current: number): number[] {
  const big = [256, 512, 1024].filter((g) => g * 1024 ** 3 < totalBytes)
  return Array.from(new Set([...base, ...big, current])).sort((a, b) => a - b)
}
