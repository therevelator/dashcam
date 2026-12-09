import { requireOptionalNativeModule, type EventSubscription } from 'expo'

export interface StorageVolume {
  /** calea absolută a folderului `loop` de pe volum */
  path: string
  /** calea absolută a folderului `saved` (clipurile și pozele păstrate) */
  savedPath: string
  /** calea absolută a folderului `impact` (clipuri blocate, se șterg doar manual) */
  impactPath?: string
  /** card SD / stick USB */
  removable: boolean
  primary: boolean
  freeBytes: number
  totalBytes: number
  writable: boolean
}

export interface StampOptions {
  /** momentul de start al clipului, ms */
  startMs: number
  /** probele GPS: timp absolut (ms), latitudine, longitudine, viteză m/s (-1 = necunoscută) */
  times: number[]
  lats: number[]
  lons: number[]
  speeds: number[]
  mph: boolean
  /** text în fața ștampilei (ex. „DashCam”, „FAȚĂ”) */
  label: string
}

type Events = {
  onAudioDevicesChanged: (e: { devices: string[] }) => void
  onQuickAction: (e: { action: string }) => void
}

interface NativeModule {
  getVolumes(): StorageVolume[]
  stampVideo(input: string, output: string, opts: StampOptions): Promise<string>
  trimVideo(input: string, output: string, opts: { startMs: number; endMs: number; maxShortSide: number; bitrate: number }): Promise<string>
  getBluetoothAudioDevices(): string[]
  setWidgetRecording(recording: boolean): void
  takePendingAction(): string | null
  addListener<K extends keyof Events>(name: K, listener: Events[K]): EventSubscription
}

const native = requireOptionalNativeModule<NativeModule>('DashcamStorage')

/** Volumele externe pe care putem scrie (doar Android; pe iOS lista e goală). */
export function getVolumes(): StorageVolume[] {
  try {
    return native?.getVolumes() ?? []
  } catch {
    return []
  }
}

export const stampAvailable = () => !!native?.stampVideo

/** Re-encodează `input` în `output` cu ștampila arsă în imagine. */
export function stampVideo(input: string, output: string, opts: StampOptions): Promise<string> {
  if (!native?.stampVideo) return Promise.reject(new Error('Modulul nativ lipsește'))
  return native.stampVideo(input, output, opts)
}

export const trimAvailable = () => !!native?.trimVideo

/**
 * Copiază bucata startMs..endMs din `input` în `output`, micșorată la `maxShortSide`
 * (ex. 720) și re-encodată la `bitrate` (Android; pe iOS decide presetul). Originalul rămâne.
 */
export function trimVideo(
  input: string,
  output: string,
  startMs: number,
  endMs: number,
  maxShortSide = 720,
  bitrate = 3_500_000,
): Promise<string> {
  if (!native?.trimVideo) return Promise.reject(new Error('Modulul nativ lipsește'))
  return native.trimVideo(input, output, { startMs, endMs, maxShortSide, bitrate })
}

/** Numele dispozitivelor audio Bluetooth conectate acum (mașina apare aici). */
export function getBluetoothAudioDevices(): string[] {
  try {
    return native?.getBluetoothAudioDevices() ?? []
  } catch {
    return []
  }
}

export function onBluetoothAudioChanged(cb: (devices: string[]) => void): () => void {
  if (!native) return () => {}
  const sub = native.addListener('onAudioDevicesChanged', (e) => cb(e.devices))
  return () => sub.remove()
}

export function setWidgetRecording(recording: boolean) {
  try {
    native?.setWidgetRecording(recording)
  } catch {}
}

/** iOS: scurtătura apăsată (apăsare lungă pe iconiță), dacă aplicația a pornit din ea. */
export function takePendingAction(): string | null {
  try {
    return native?.takePendingAction() ?? null
  } catch {
    return null
  }
}

export function onQuickAction(cb: (action: string) => void): () => void {
  if (!native) return () => {}
  const sub = native.addListener('onQuickAction', (e) => cb(e.action))
  return () => sub.remove()
}
