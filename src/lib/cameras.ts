import type { CameraDevice, Size } from 'react-native-vision-camera'
import { N_, t } from '../i18n'

export interface CameraOption {
  key: string
  device: CameraDevice
  zoom: number
  label: string
  /** etichetă scurtă pentru chip-ul de pe ecranul principal */
  short: string
  detail: string
}

/** Cheia specială pentru modul față + spate simultan (multi-cam). */
export const DUAL_KEY = 'dual'

/** Presetările de rezoluție din care alegi în aplicație (orientare portret, width < height). */
export const RESOLUTION_PRESETS = [
  { key: '720p', label: '720p', size: { width: 720, height: 1280 } },
  { key: '1080p', label: '1080p', size: { width: 1080, height: 1920 } },
  { key: '2k', label: '2K', size: { width: 1440, height: 2560 } },
  { key: '4k', label: '4K', size: { width: 2160, height: 3840 } },
  { key: '8k', label: '8K', size: { width: 4320, height: 7680 } },
] as const
export type ResolutionPreset = (typeof RESOLUTION_PRESETS)[number]

/**
 * Presetările pe care camera le poate filma: căutăm o rezoluție video cu latura mică
 * cel puțin cât a presetării (4K DCI 4096×2160 contează tot ca 4K).
 */
export function supportedPresets(device: CameraDevice | undefined): ResolutionPreset[] {
  if (!device) return []
  const sizes = videoResolutions(device)
  return RESOLUTION_PRESETS.filter((p) =>
    sizes.some((s) => s.width >= p.size.width * 0.98 && s.height >= p.size.height * 0.9),
  )
}

export const presetLabel = (value: string) =>
  value === 'max' ? t('Max') : RESOLUTION_PRESETS.find((p) => p.key === value)?.label ?? value.replace('x', '×')

/**
 * Transformă valoarea din mod ('max', cheie de presetare sau `${w}x${h}` din versiunea veche)
 * într-o țintă de rezoluție pe care camera chiar o suportă. Dacă presetarea e prea mare
 * pentru cameră, coborâm la cea mai mare presetare suportată.
 */
export function resolveVideoTarget(device: CameraDevice, value: string, cap?: Size): Size {
  const max = maxResolution(device, 'video')
  let target: Size | undefined
  if (value === 'max') target = max ? portrait(max) : undefined
  else {
    const preset = RESOLUTION_PRESETS.find((p) => p.key === value)
    if (preset) {
      const ok = supportedPresets(device)
      target = ok.some((p) => p.key === preset.key)
        ? preset.size
        : [...ok].reverse().find((p) => p.size.width <= preset.size.width)?.size ?? (max ? portrait(max) : undefined)
    } else {
      const [w, h] = value.split('x').map(Number)
      if (w && h) target = { width: w, height: h }
    }
  }
  target ??= RESOLUTION_PRESETS[3].size
  if (cap && target.width * target.height > cap.width * cap.height) return cap
  return target
}

const typeLabel: Record<string, string> = {
  'ultra-wide-angle': N_('Ultra wide'),
  'wide-angle': N_('Principală'),
  telephoto: N_('Teleobiectiv'),
  dual: N_('Dublă (wide + tele)'),
  'dual-wide': N_('Dublă (ultra wide + wide)'),
  triple: N_('Triplă'),
  quad: N_('Cvadruplă'),
  external: N_('Externă'),
}

const positionLabel = (d: CameraDevice) =>
  d.position === 'front' ? t('Față') : d.position === 'back' ? t('Spate') : t('Externă')

export const megapixels = (s: Size) => (s.width * s.height) / 1e6

/** Cea mai mare rezoluție (după pixeli) pe care o raportează camera pentru un tip de stream. */
export function maxResolution(device: CameraDevice, kind: 'video' | 'photo'): Size | undefined {
  try {
    const sizes = kind === 'video' ? videoResolutions(device) : device.getSupportedResolutions(kind)
    return sizes.reduce<Size | undefined>(
      (best, s) => (!best || s.width * s.height > best.width * best.height ? s : best),
      undefined,
    )
  } catch {
    return undefined
  }
}

/** VisionCamera folosește convenția portret (width < height) pentru țintele de rezoluție. */
export const portrait = (s: Size): Size => ({
  width: Math.min(s.width, s.height),
  height: Math.max(s.width, s.height),
})

export function resolutionLabel(s: Size) {
  const p = portrait(s)
  const tag =
    p.width >= 4320 ? '8K' : p.width >= 2160 ? '4K' : p.width >= 1440 ? '1440p' : p.width >= 1080 ? '1080p' : p.width >= 720 ? '720p' : `${p.width}p`
  return `${p.height}×${p.width} (${tag})`
}

/** Rezoluțiile video distincte suportate, de la mare la mică. */
export function videoResolutions(device: CameraDevice): Size[] {
  let sizes: Size[] = []
  try {
    sizes = device.getSupportedResolutions('video')
  } catch {}
  // Unele camere (ex. cea din față pe Samsung) raportează pentru formatele „video” doar până la
  // 1440p, deși encoderul face 4K din fluxul obișnuit. Luăm și rezoluțiile de stream; ce nu merge
  // în encoder coboară singur (QualitySelector cu listă de rezervă).
  try {
    // doar 16:9: altfel „Max” ar ajunge o rezoluție 4:3 de senzor
    const wide = device.getSupportedResolutions('stream').filter((x) => {
      const r = Math.max(x.width, x.height) / Math.min(x.width, x.height)
      return r > 1.7 && r < 1.8
    })
    sizes = sizes.concat(wide)
  } catch {}
  const seen = new Set<string>()
  return sizes
    .map(portrait)
    .filter((s) => {
      const k = `${s.width}x${s.height}`
      if (seen.has(k)) return false
      seen.add(k)
      if (s.width < 480) return false
      // Unele camere vechi (ex. Note 8, Android 9) dau la „video” și mărimea senzorului 4:3
      // (4032×3024), pe care encoderul nu o poate înregistra. Peste 4K acceptăm doar 16:9 (8K real).
      const r = s.height / s.width
      if (s.height > 4096 && (r < 1.7 || r > 1.8)) return false
      return true
    })
    .sort((a, b) => b.width * b.height - a.width * a.height)
}

/**
 * Lista de camere din care alegi în setări. Pe iPhone primești lentilele fizice
 * (ultra wide, wide, tele) plus camerele virtuale; pe multe Android-uri ultra wide-ul
 * e accesibil doar prin zoom sub 1x pe camera logică, așa că îl adăugăm și pe acela.
 */
export function listCameraOptions(devices: CameraDevice[]): CameraOption[] {
  const out: CameraOption[] = []
  const sorted = [...devices].sort((a, b) => {
    const order = (d: CameraDevice) => (d.position === 'back' ? 0 : d.position === 'external' ? 1 : 2)
    return order(a) - order(b)
  })
  for (const d of sorted) {
    const base = (typeLabel[d.type] ? t(typeLabel[d.type]) : null) ?? d.localizedName ?? t('Cameră')
    const photo = maxResolution(d, 'photo')
    const video = maxResolution(d, 'video')
    const detail = [
      photo ? t('foto max {0} MP', { 0: megapixels(photo).toFixed(0) }) : null,
      video ? t('video max {0}', { 0: resolutionLabel(video) }) : null,
      d.focalLength ? `${d.focalLength.toFixed(0)} mm` : null,
    ]
      .filter(Boolean)
      .join(' · ')
    out.push({
      key: `${d.id}@1`,
      device: d,
      zoom: 1,
      label: `${positionLabel(d)} · ${base}`,
      short: d.position === 'front' ? t('Față') : d.position === 'back' ? (d.type === 'wide-angle' ? t('Spate') : base) : t('Externă'),
      detail,
    })
    if (d.minZoom < 0.99 && d.position !== 'front') {
      out.push({
        key: `${d.id}@${d.minZoom}`,
        device: d,
        zoom: d.minZoom,
        label: t('{0} · Ultra wide (zoom {1}x pe {2})', { 0: positionLabel(d), 1: d.minZoom.toFixed(1), 2: base.toLowerCase() }),
        short: t('Ultra wide'),
        detail,
      })
    }
  }
  return out
}

export function resolveCameraOption(options: CameraOption[], key: string): CameraOption | undefined {
  return (
    options.find((o) => o.key === key) ??
    options.find((o) => o.device.position === 'back' && o.zoom === 1 && o.device.type === 'wide-angle') ??
    options.find((o) => o.device.position === 'back' && o.zoom === 1) ??
    options[0]
  )
}

/**
 * Ordinea în care chip-ul de cameră de pe ecranul principal trece prin camere:
 * întâi camera principală din spate, apoi restul camerelor din spate, cele din față,
 * iar la final modul față + spate (dacă telefonul îl suportă).
 */
export function cameraCycle(options: CameraOption[], dualAvailable: boolean): string[] {
  const main = resolveCameraOption(options, '')
  const keys = options.map((o) => o.key)
  const ordered = main ? [main.key, ...keys.filter((k) => k !== main.key)] : keys
  return dualAvailable ? [...ordered, DUAL_KEY] : ordered
}
