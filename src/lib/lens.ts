import { useSyncExternalStore } from 'react'
import type { ZoomRange } from '../components/ZoomControl'

/**
 * Camera văzută prin alt ecran (busola Offroad). Imaginea nu se mută și nu se dublează: ecranul de
 * deasupra lasă o gaură rotundă, iar CameraScreen își așază preview-ul sub ea. Butoanele de acolo
 * cheamă aceleași funcții ca butoanele camerei, deci clipurile și pozele ajung în același loc.
 */

/** pătratul în care stă imaginea, în coordonatele ferestrei */
export interface LensRect {
  x: number
  y: number
  size: number
  /** pe tot ecranul: înălțimea, când nu e pătrat; `size` rămâne lățimea */
  h?: number
}

export interface CameraLive {
  recording: boolean
  /** începutul segmentului de acum, ms */
  startedAt: number
  savingUntil: number
  camera: string
  micOn: boolean
  /** oprită din butonul „Camera off” */
  off: boolean
  parking: boolean
  zoom: number
  /** latura lungă împărțită la cea scurtă, la imaginea filmată */
  aspect: number
  /** camera mare privește drumul, nu în mașină */
  road: boolean
  zoomRange: ZoomRange | null
}

export interface CameraActions {
  record: () => void
  switchCamera: () => void
  photo: () => void
  save: () => void
  mic: () => void
  power: () => void
  zoom: (z: number) => void
}

function store<T>(value: T, same: (a: T, b: T) => boolean) {
  const listeners = new Set<() => void>()
  const get = () => value
  return {
    get,
    set(v: T) {
      if (same(value, v)) return
      value = v
      listeners.forEach((l) => l())
    },
    use: () =>
      useSyncExternalStore((l) => {
        listeners.add(l)
        return () => {
          listeners.delete(l)
        }
      }, get),
  }
}

const shallow = (a: object | null, b: object | null) =>
  a === b || (!!a && !!b && Object.keys({ ...a, ...b }).every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]))

const rect = store<LensRect | null>(null, shallow)
const live = store<CameraLive | null>(null, shallow)

/** null = camera se vede doar pe ecranul ei */
export const setLens = rect.set
export const useLens = rect.use

/** publicate de CameraScreen la fiecare randare */
export const setCameraLive = live.set
export const useCameraLive = live.use
export const cameraActions: { current: CameraActions | null } = { current: null }
