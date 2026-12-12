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
  /** semnele de circulație recunoscute: timp absolut (ms) și textul lor (opțional) */
  signTimes?: number[]
  signLabels?: string[]
  /**
   * Overlay-ul complet, câte unul pe secundă de clip (index = secunda): textul (rânduri cu \n),
   * limita de desenat ca semn rotund (0 = niciuna), viteza peste limită (fundal roșu).
   * Dacă lipsește, se desenează ștampila simplă din câmpurile de mai sus.
   */
  frameLines?: string[]
  frameLimits?: number[]
  frameOver?: boolean[]
  /** pictograma semnului pe secundă (clasa GTSRB, -1 = niciunul), desenată lângă limită */
  frameSigns?: number[]
  /** clasele 74+ (fără pictogramă): „tip\ttext” pe clasă, de la indicele 74 */
  extraSigns?: string[]
}

type Events = {
  onAudioDevicesChanged: (e: { devices: string[] }) => void
  onQuickAction: (e: { action: string }) => void
  onExportProgress: (e: { jobId: string; progress: number }) => void
  onRemoteCommand: (e: { cmd: string; arg: string; source: string }) => void
  onServerStopped: (e: { reason: string }) => void
}

interface NativeModule {
  getVolumes(): StorageVolume[]
  stampVideo(input: string, output: string, opts: StampOptions): Promise<string>
  trimVideo(input: string, output: string, opts: { startMs: number; endMs: number; maxShortSide: number; bitrate: number }): Promise<string>
  getBluetoothAudioDevices(): string[]
  concurrentStreamLimit?(cameraId: string): { width: number; height: number } | null
  setWidgetRecording(recording: boolean): void
  takePendingAction(): string | null
  blurVideoSupported?(): boolean
  blurPlatesImage?(input: string, output: string, modelPath: string | null): Promise<number>
  blurPlatesVideo?(input: string, output: string, jobId: string, modelPath: string | null): Promise<number>
  lastBlurStats?(): string
  probeVideo?(input: string): VideoProbe | null
  videoThumbnail?(input: string, output: string, atMs: number): boolean
  isPlugged?(): boolean | null
  concurrentCameraInfo?(): { api: number; feature: boolean; sets: string[] } | null
  getThermal?(): { batteryTempC: number | null; status: number | null; headroom?: number | null }
  scanPlates?(input: string, jobId: string): Promise<{ ms: number; text: string }[]>
  zipFiles?(entries: { path: string; name: string }[], output: string, jobId: string): Promise<string>
  cancelExport?(jobId: string): void
  startLocalServer?(folders: { label: string; path: string }[], port: number, idleMin: number): LocalServerInfo
  stopLocalServer?(): void
  localServerInfo?(): LocalServerInfo | null
  setServerStatus?(json: string): void
  startHotspot?(): Promise<{ ssid: string; password: string | null; addresses: string[] }>
  stopHotspot?(): void
  makeQr?(text: string, output: string): string
  wifiQrText?(ssid: string, pass: string | null): string
  setTorch?(on: boolean): boolean
  shareToDrive?(paths: string[], mime: string): string | null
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

export interface VideoProbe {
  mime: string | null
  audioMime: string | null
  hdr: boolean
  width: number
  height: number
  bitrate: number
  /** H.264 SDR (+ AAC): se redă oriunde fără conversie */
  shareable: boolean
}

/** Miniatura JPEG ≤320 px (sendVideo pe Telegram). false dacă n-a mers sau nu e suportat. */
export function videoThumbnail(input: string, output: string, atMs = 1000): boolean {
  try {
    return native?.videoThumbnail?.(input, output, atMs) ?? false
  } catch {
    return false
  }
}

/** Codecul / HDR-ul real al clipului (doar Android; altundeva null = nu știm). */
export function probeVideo(input: string): VideoProbe | null {
  try {
    return native?.probeVideo?.(input) ?? null
  } catch {
    return null
  }
}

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

// ---- export: blur pe numere, pachet de probă ----

/** Poze: blur pe orice versiune. Clipuri: Android 10+ și iOS. */
export const blurImageAvailable = () => !!native?.blurPlatesImage
export function blurVideoAvailable(): boolean {
  try {
    return !!native?.blurPlatesVideo && !!native.blurVideoSupported?.()
  } catch {
    return false
  }
}

/** Pixelează numerele dintr-o poză; întoarce câte a găsit. */
export function blurPlatesImage(input: string, output: string, modelPath: string | null = null): Promise<number> {
  if (!native?.blurPlatesImage) return Promise.reject(new Error('Modulul nativ lipsește'))
  return native.blurPlatesImage(input, output, modelPath)
}

/**
 * Re-encodează clipul cu numerele pixelate; progresul vine prin onExportProgress.
 * `modelPath` = detectorul de numere (fiecare cadru); null = varianta veche cu OCR.
 */
/** cât a durat ultimul blur pe clip (căutare / re-encodare, GPU sau CPU); gol dacă nu știm */
export function lastBlurStats(): string {
  try {
    return native?.lastBlurStats?.() ?? ''
  } catch {
    return ''
  }
}

export function blurPlatesVideo(input: string, output: string, jobId: string, modelPath: string | null = null): Promise<number> {
  if (!native?.blurPlatesVideo) return Promise.reject(new Error('Modulul nativ lipsește'))
  return native.blurPlatesVideo(input, output, jobId, modelPath)
}

/** ZIP fără compresie pe clipuri (sunt deja comprimate). */
export function zipFiles(entries: { path: string; name: string }[], output: string, jobId: string): Promise<string> {
  if (!native?.zipFiles) return Promise.reject(new Error('Modulul nativ lipsește'))
  return native.zipFiles(entries, output, jobId)
}

export function cancelExport(jobId: string) {
  try {
    native?.cancelExport?.(jobId)
  } catch {}
}

export function onExportProgress(jobId: string, cb: (progress: number) => void): () => void {
  if (!native) return () => {}
  const sub = native.addListener('onExportProgress', (e) => {
    if (e.jobId === jobId) cb(e.progress)
  })
  return () => sub.remove()
}

/** Rezoluția garantată de telefon pentru o cameră în modul față + spate (portret: width < height). */
export function concurrentStreamLimit(cameraId: string): { width: number; height: number } | null {
  try {
    return native?.concurrentStreamLimit?.(cameraId) ?? null
  } catch {
    return null
  }
}

export const scanPlatesAvailable = () => !!native?.scanPlates

/** Numerele de înmatriculare din clip, cu momentul apariției (ms de la începutul clipului). */
export function scanPlates(input: string, jobId: string): Promise<{ ms: number; text: string }[]> {
  if (!native?.scanPlates) return Promise.reject(new Error('Modulul nativ lipsește'))
  return native.scanPlates(input, jobId)
}

/**
 * Temperatura bateriei (°C, doar Android) și starea termică a sistemului
 * (0 normal, 1 ușoară, 2 moderată, 3 severă, 4 critică, 5 urgență, 6 oprire; iOS: 0/1/3/4).
 */
/**
 * De ce nu merge Spate + Față pe un telefon, pe limba omului (null = nu știm / iOS).
 * Android 11+ are API-ul de camere simultane, dar producătorul trebuie să-l declare.
 */
export function dualUnsupportedReason(): string | null {
  try {
    const i = native?.concurrentCameraInfo?.()
    if (!i) return null
    if (i.api < 30) return 'Android-ul telefonului e mai vechi de 11, iar camerele simultane au apărut în Android 11.'
    if (!i.feature || i.sets.length === 0)
      return 'Producătorul telefonului nu declară nicio pereche de camere care să meargă deodată (limită a telefonului, nu a aplicației).'
    return `Telefonul declară camere simultane (${i.sets.join(', ')}), dar nu și o pereche față + spate folosibilă.`
  } catch {
    return null
  }
}

/** în priză (Android: EXTRA_PLUGGED), chiar dacă încărcarea e pusă pe pauză de căldură; null = nu știm */
export function isPlugged(): boolean | null {
  try {
    return native?.isPlugged?.() ?? null
  } catch {
    return null
  }
}

export function getThermal(): { batteryTempC: number | null; status: number | null; headroom: number | null } {
  try {
    const r = native?.getThermal?.()
    const h = r?.headroom
    return {
      batteryTempC: r?.batteryTempC ?? null,
      status: r?.status ?? null,
      headroom: typeof h === 'number' && Number.isFinite(h) ? h : null,
    }
  } catch {
    return { batteryTempC: null, status: null, headroom: null }
  }
}


// ---- transfer local fără internet (server HTTP pe telefon) + acces de la distanță ----

export interface LocalServerInfo {
  port: number
  token: string
  /** adresele IPv4 locale (Wi‑Fi / hotspot) */
  addresses: string[]
  requests?: number
  hotspot?: boolean
}

export const localServerAvailable = () => !!native?.startLocalServer
export const hotspotAvailable = () => !!native?.startHotspot

export function startLocalServer(folders: { label: string; path: string }[], idleMin: number, port = 8080): LocalServerInfo {
  if (!native?.startLocalServer) throw new Error('Transferul local merge doar pe Android')
  return native.startLocalServer(folders, port, idleMin)
}

export function stopLocalServer() {
  try {
    native?.stopLocalServer?.()
  } catch {}
}

export function localServerInfo(): LocalServerInfo | null {
  try {
    return native?.localServerInfo?.() ?? null
  } catch {
    return null
  }
}

/** starea afișată în pagina din browser (JSON) */
export function setServerStatus(status: object) {
  try {
    native?.setServerStatus?.(JSON.stringify(status))
  } catch {}
}

export function startHotspot() {
  if (!native?.startHotspot) return Promise.reject(new Error('Hotspot-ul local nu e disponibil'))
  return native.startHotspot()
}

export function stopHotspot() {
  try {
    native?.stopHotspot?.()
  } catch {}
}

/** cod QR ca PNG; întoarce calea sau null */
export function makeQr(text: string, output: string): string | null {
  try {
    return native?.makeQr?.(text, output) ?? null
  } catch {
    return null
  }
}

export function wifiQrText(ssid: string, pass: string | null): string {
  if (native?.wifiQrText) return native.wifiQrText(ssid, pass)
  const esc = (v: string) => v.replace(/([\\;,:"])/g, '\\$1')
  return pass ? `WIFI:T:WPA;S:${esc(ssid)};P:${esc(pass)};;` : `WIFI:T:nopass;S:${esc(ssid)};;`
}

/** lanterna direct prin CameraManager (doar când camera nu e ținută de sesiunea aplicației) */
export function setTorchNative(on: boolean): boolean {
  try {
    return native?.setTorch?.(on) ?? false
  } catch {
    return false
  }
}

/** trimite fișierele în aplicația Google Drive; întoarce eroarea sau null */
export function shareToDrive(paths: string[], mime: string): string | null | undefined {
  if (!native?.shareToDrive) return undefined
  try {
    return native.shareToDrive(paths, mime)
  } catch (e) {
    return (e as Error).message
  }
}

export function onRemoteCommand(cb: (cmd: string, arg: string, source: string) => void): () => void {
  if (!native) return () => {}
  const sub = native.addListener('onRemoteCommand', (e) => cb(e.cmd, e.arg, e.source))
  return () => sub.remove()
}

export function onServerStopped(cb: (reason: string) => void): () => void {
  if (!native) return () => {}
  const sub = native.addListener('onServerStopped', (e) => cb(e.reason))
  return () => sub.remove()
}
