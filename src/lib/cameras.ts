import type { CameraDevice, Size } from 'react-native-vision-camera'

export interface CameraOption {
  key: string
  device: CameraDevice
  zoom: number
  label: string
  detail: string
}

const typeLabel: Record<string, string> = {
  'ultra-wide-angle': 'Ultra wide',
  'wide-angle': 'Principală',
  telephoto: 'Teleobiectiv',
  dual: 'Dublă (wide + tele)',
  'dual-wide': 'Dublă (ultra wide + wide)',
  triple: 'Triplă',
  quad: 'Cvadruplă',
  external: 'Externă',
}

const positionLabel = (d: CameraDevice) =>
  d.position === 'front' ? 'Față' : d.position === 'back' ? 'Spate' : 'Externă'

export const megapixels = (s: Size) => (s.width * s.height) / 1e6

/** Cea mai mare rezoluție (după pixeli) pe care o raportează camera pentru un tip de stream. */
export function maxResolution(device: CameraDevice, kind: 'video' | 'photo'): Size | undefined {
  try {
    const sizes = device.getSupportedResolutions(kind)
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
  const seen = new Set<string>()
  return sizes
    .map(portrait)
    .filter((s) => {
      const k = `${s.width}x${s.height}`
      if (seen.has(k)) return false
      seen.add(k)
      return s.width >= 480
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
    const base = typeLabel[d.type] ?? d.localizedName ?? 'Cameră'
    const photo = maxResolution(d, 'photo')
    const video = maxResolution(d, 'video')
    const detail = [
      photo ? `foto max ${megapixels(photo).toFixed(0)} MP` : null,
      video ? `video max ${resolutionLabel(video)}` : null,
      d.focalLength ? `${d.focalLength.toFixed(0)} mm` : null,
    ]
      .filter(Boolean)
      .join(' · ')
    out.push({
      key: `${d.id}@1`,
      device: d,
      zoom: 1,
      label: `${positionLabel(d)} · ${base}`,
      detail,
    })
    if (d.minZoom < 0.99 && d.position !== 'front') {
      out.push({
        key: `${d.id}@${d.minZoom}`,
        device: d,
        zoom: d.minZoom,
        label: `${positionLabel(d)} · Ultra wide (zoom ${d.minZoom.toFixed(1)}x pe ${base.toLowerCase()})`,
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
