import { requireNativeView, requireOptionalNativeModule, type EventSubscription } from 'expo'
import type { ComponentType } from 'react'
import type { ViewProps } from 'react-native'

export interface GoproFound {
  name: string
  address: string
  rssi: number
}

/** canalele Bluetooth ale camerei: comenzi, setări, întrebări (stare), rețea (împerechere) */
export type GoproChannel = 'command' | 'setting' | 'query' | 'network'

type Events = {
  onGoproDisconnected: (e: { reason: string }) => void
  onGoproWifi: (e: { connected: boolean }) => void
  onGoproDownload: (e: { done: number; total: number }) => void
}

interface NativeModule {
  scan(ms: number): Promise<GoproFound[]>
  /** conectare (și împerechere, prima dată); citește numele și parola Wi-Fi-ului camerei */
  connect(address: string): Promise<{ name: string; ssid?: string | null; password?: string | null }>
  /** cerere brută; răspunsul e [cod, stare, date…] */
  request(channel: GoproChannel, bytes: number[], timeoutMs: number): Promise<number[]>
  disconnect(): Promise<void>
  canJoinWifi(): boolean
  wifiReady(): boolean
  joinWifi(ssid: string, password: string, timeoutMs: number): Promise<boolean>
  leaveWifi(): void
  /** GET pe portul 80; „:8080/cale” pentru alt port */
  httpGet(path: string, timeoutMs: number): Promise<string>
  /** copiază un fișier de pe cameră; continuă un `.part` rămas. Întoarce mărimea fișierului. */
  download(path: string, dest: string): Promise<number>
  cancelDownload(): void
  addListener<K extends keyof Events>(name: K, l: Events[K]): EventSubscription
}

/** Partea nativă pentru GoPro (Bluetooth + Wi-Fi-ul camerei); null într-un build mai vechi. */
export const goproNative = requireOptionalNativeModule<NativeModule>('DashcamGopro')

export interface GoproPreviewState {
  state: 'playing' | 'stalled' | 'error'
  error: string
}

/** Imaginea live de la cameră (H.264 prin UDP). */
export const GoproPreview: ComponentType<
  ViewProps & { running: boolean; onPreviewState?: (e: { nativeEvent: GoproPreviewState }) => void }
> | null = goproNative ? requireNativeView('DashcamGopro') : null
