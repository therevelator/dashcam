import { requireOptionalNativeModule, type EventSubscription } from 'expo'
import { Platform } from 'react-native'
import { t } from '../../../src/i18n'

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
  /** numele dat de sistem (ex. „Card SD SanDisk”), poate lipsi */
  label?: string
  /** de ce nu se poate scrie pe volum (gol = merge) */
  error?: string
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
  /** text în fața ștampilei (ex. „IronGate Drive”, „FAȚĂ”) */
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

/** iOS: poziție primită cu aplicația în fundal; null = nemăsurat */
export interface BackgroundFix {
  latitude: number
  longitude: number
  altitude: number | null
  accuracy: number | null
  speed: number | null
  heading: number | null
  /** ms */
  timestamp: number
}

type Events = {
  onAudioDevicesChanged: (e: { devices: string[] }) => void
  onQuickAction: (e: { action: string }) => void
  onExportProgress: (e: { jobId: string; progress: number }) => void
  onBackgroundLocation: (e: BackgroundFix) => void
}

interface NativeModule {
  getVolumes(): StorageVolume[]
  stampVideo(input: string, output: string, opts: StampOptions): Promise<string>
  trimVideo(input: string, output: string, opts: { startMs: number; endMs: number; maxShortSide: number; bitrate: number }): Promise<string>
  getBluetoothAudioDevices(): string[]
  concurrentStreamLimit?(cameraId: string): { width: number; height: number } | null
  setWidgetRecording(recording: boolean): void
  keepAliveStart?(title: string, text: string, stopLabel: string | null): void
  keepAliveStop?(): void
  keepAliveRunning?(): boolean
  takePendingAction(): string | null
  blurVideoSupported?(): boolean
  blurPlatesImage?(input: string, output: string, modelPath: string | null): Promise<number>
  stampPhoto?(input: string, output: string, lines: string[], limit: number): Promise<string>
  blurPlatesVideo?(input: string, output: string, jobId: string, modelPath: string | null): Promise<number>
  blurPlatesVideoMode?(input: string, output: string, jobId: string, modelPath: string | null, fast: boolean, bitrate: number): Promise<number>
  liveBlurConfig?(enabled: boolean, modelPath: string | null): LiveBlurStatus
  lastBlurStats?(): string
  shareFile?(path: string, mimeType: string | null, title: string | null): Promise<boolean>
  probeVideo?(input: string): VideoProbe | null
  frameStats?(input: string): Promise<FrameStats>
  debugNativeLog?(maxLines: number, level: string): Promise<string>
  exitReasons?(): string[]
  videoThumbnail?(input: string, output: string, atMs: number): boolean
  isPlugged?(): boolean | null
  systemStatus?(): NativeSystemStatus | null
  captureScreen?(output: string, quality: number, cameraImage: string | null): Promise<{ path: string; width: number; height: number }>
  interfaceOrientation?(): Promise<'portrait' | 'portraitUpsideDown' | 'landscapeLeft' | 'landscapeRight' | 'unknown'>
  uiFramesWatch?(on: boolean): void
  uiFrames?(): { ms: number; frames: number; stuckMs: number } | null
  previewPixels?(maxSide: number): Promise<{ width: number; height: number; rgba: Uint8Array } | null>
  previewLuma?(maxW: number): Promise<{ width: number; height: number; luma: string; error?: string } | null>
  openSystemSetting?(kind: SystemSettingKind): boolean
  setSecureValue?(key: string, value: string): boolean
  getSecureValue?(key: string): string | null
  deleteSecureValue?(key: string): boolean
  satellitesWatch?(on: boolean): boolean
  satellites?(): { used: number; inView: number } | null
  liveStart?(port: number, key: string): number
  liveLocale?(lang: string, title: string, text: string): void
  setLanguage?(lang: string): void
  liveStop?(): void
  liveNewKey?(): string
  liveFrame?(jpeg: Uint8Array): void
  livePreviewRun?(maxW: number, quality: number, front: boolean, fps: number): boolean
  livePreviewStop?(): void
  livePushGopro?(maxW: number, quality: number): Promise<boolean>
  liveCam?(cam: string): void
  liveState?(json: string): void
  liveInfo?(): LiveInfo
  tunnelStart?(port: number, name: string | null): void
  tunnelStop?(): void
  tunnelInfo?(): { url: string | null; error: string | null }
  concurrentCameraInfo?(): { api: number; feature: boolean; sets: string[] } | null
  playAlarm?(count: number, toneMs: number, gapMs: number, maxVolume: boolean): boolean
  getThermal?(): { batteryTempC: number | null; status: number | null; headroom?: number | null }
  scanPlates?(input: string, jobId: string): Promise<{ ms: number; text: string }[]>
  googleAuthorize?(interactive: boolean): Promise<{ accessToken: string | null; email: string | null } | null>
  muteVideo?(input: string, output: string): Promise<string>
  evidenceKey?(): Promise<EvidenceKey>
  evidenceSign?(text: string): Promise<string>
  zipFiles?(entries: { path: string; name: string }[], output: string, jobId: string): Promise<string>
  cancelExport?(jobId: string): void
  addListener<K extends keyof Events>(name: K, listener: Events[K]): EventSubscription
}

const native = requireOptionalNativeModule<NativeModule>('DashcamStorage')

/** Volumele externe pe care putem scrie (doar Android; pe iOS lista e goală). */
/**
 * Captura ecranului cu tot overlay-ul (camera + HUD). Android: PixelCopy pe fereastră.
 * iOS: stratul camerei nu se poate citi, deci `cameraImage` (o poză făcută chiar înainte) se
 * pune în locul preview-ului și peste ea se desenează interfața. null = modul nativ vechi.
 */
export async function captureScreen(
  output: string,
  quality = 92,
  cameraImage: string | null = null,
): Promise<{ path: string; width: number; height: number } | null> {
  if (!native?.captureScreen) return null
  return native.captureScreen(output, quality, cameraImage)
}

/**
 * Bipuri de alarmă native (Android): pe fluxul de alarmă, volumul alarmei la maxim cât țin, muzica
 * coborâtă. false = modul nativ vechi / iOS -> JS-ul folosește fișierul audio.
 */
export function playNativeAlarm(count: number, toneMs: number, gapMs: number, maxVolume = true): boolean {
  try {
    return native?.playAlarm?.(count, toneMs, gapMs, maxVolume) ?? false
  } catch {
    return false
  }
}

/** Limba mesajelor native (erori din Kotlin/Swift). */
export function setNativeLanguage(lang: 'en' | 'ro') {
  try {
    native?.setLanguage?.(lang)
  } catch {}
}

export function getVolumes(): StorageVolume[] {
  try {
    return native?.getVolumes() ?? []
  } catch {
    return []
  }
}

export const stampAvailable = () => !!native?.stampVideo

/** Overlay pe poză (text jos în stânga + limita ca semn); lipsește în build-urile vechi. */
export const stampPhotoAvailable = () => !!native?.stampPhoto
export function stampPhoto(input: string, output: string, lines: string[], limit = 0): Promise<string> {
  if (!native?.stampPhoto) return Promise.reject(new Error(t('Modulul nativ lipsește')))
  return native.stampPhoto(input, output, lines, limit)
}

/** Re-encodează `input` în `output` cu ștampila arsă în imagine. */
export function stampVideo(input: string, output: string, opts: StampOptions): Promise<string> {
  if (!native?.stampVideo) return Promise.reject(new Error(t('Modulul nativ lipsește')))
  return native.stampVideo(input, output, opts)
}

/** Cheia cu care telefonul semnează probele; partea privată nu iese din cip. */
export interface EvidenceKey {
  /** primele 16 cifre din SHA-256 al cheii publice */
  id: string
  /** X.509 SubjectPublicKeyInfo, base64 */
  publicKey: string
  /** ținută de cipul de securitate al telefonului */
  hardware: boolean
  /** certificatele de atestare (Android), base64 DER; gol = telefonul nu le dă */
  certs: string[]
}
/** null = modul nativ vechi sau telefonul nu poate */
export const evidenceKey = async (): Promise<EvidenceKey | null> => (native?.evidenceKey ? native.evidenceKey() : null)
export const evidenceSign = async (text: string): Promise<string | null> => (native?.evidenceSign ? native.evidenceSign(text) : null)

export const muteAvailable = () => !!native?.muteVideo
/** Copie a clipului fără sunet; imaginea rămâne neatinsă. */
export function muteVideo(input: string, output: string): Promise<string> {
  if (!native?.muteVideo) return Promise.reject(new Error(t('Modulul nativ lipsește')))
  return native.muteVideo(input, output)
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

export interface FrameStats {
  frames: number
  durationMs?: number
  fps?: number
  /** intervalul obișnuit dintre cadre */
  frameMs?: number
  maxGapMs?: number
  /** goluri peste 1,5× intervalul obișnuit */
  gaps?: number
  lostFrames?: number
}

/** Cadrele reale ale unui clip (Developer mode; doar Android). */
export function frameStats(input: string): Promise<FrameStats | null> {
  if (!native?.frameStats) return Promise.resolve(null)
  return native.frameStats(input).catch(() => null)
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
  if (!native?.trimVideo) return Promise.reject(new Error(t('Modulul nativ lipsește')))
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

// ---- mersul în fundal: Android KeepAliveService.kt (tot), iOS BackgroundKeeper.swift (fără cameră) ----

export const keepAlive = {
  /** pornește doar cu aplicația pe ecran; chemată din nou schimbă textul notificării */
  start(title: string, text: string, stopLabel: string | null) {
    try {
      native?.keepAliveStart?.(title, text, stopLabel)
    } catch (e) {
      console.warn('Mersul în fundal nu a pornit', e)
    }
  },
  stop() {
    try {
      native?.keepAliveStop?.()
    } catch {}
  },
  running(): boolean {
    try {
      return native?.keepAliveRunning?.() ?? false
    } catch {
      return false
    }
  },
}

/** iOS: pozițiile primite cât aplicația e în fundal (expo-location le dă doar pe cele de pe ecran) */
export function onBackgroundLocation(cb: (fix: BackgroundFix) => void): () => void {
  if (!native || Platform.OS !== 'ios') return () => {}
  const sub = native.addListener('onBackgroundLocation', cb)
  return () => sub.remove()
}

// ---- export: blur pe numere, pachet de probă ----

/** Poze: blur pe orice versiune. Clipuri: Android 10+ și iOS. */
/** Partajare nativă (Android): FileProvider propriu, merge și pentru clipuri de pe cardul SD. */
export const nativeShareAvailable = () => !!native?.shareFile

export function nativeShareFile(path: string, mimeType: string | null, title: string | null): Promise<boolean> {
  if (!native?.shareFile) return Promise.reject(new Error(t('Modulul nativ lipsește')))
  return native.shareFile(path, mimeType, title)
}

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
  if (!native?.blurPlatesImage) return Promise.reject(new Error(t('Modulul nativ lipsește')))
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
  if (!native?.blurPlatesVideo) return Promise.reject(new Error(t('Modulul nativ lipsește')))
  return native.blurPlatesVideo(input, output, jobId, modelPath)
}

/**
 * Ca blurPlatesVideo, cu modul: `fast` = detectorul la fiecare al 3-lea cadru (copiile pentru Telegram),
 * altfel pe fiecare cadru (Trimite → Blur). `bitrate` 0 = după original. Lipsește pe build-uri vechi.
 */
export const blurVideoModeAvailable = () => !!native?.blurPlatesVideoMode
export function blurPlatesVideoMode(
  input: string,
  output: string,
  jobId: string,
  modelPath: string | null,
  fast: boolean,
  bitrate = 0,
): Promise<number> {
  if (!native?.blurPlatesVideoMode) return blurPlatesVideo(input, output, jobId, modelPath)
  return native.blurPlatesVideoMode(input, output, jobId, modelPath, fast, Math.round(bitrate))
}

/** starea blur-ului pe cadrele Live: on, off, unsupported (telefon vechi), nomodel (detectorul nu e descărcat) */
export type LiveBlurStatus = 'on' | 'off' | 'unsupported' | 'nomodel'
export function liveBlurConfig(enabled: boolean, modelPath: string | null): LiveBlurStatus {
  try {
    return native?.liveBlurConfig?.(enabled, modelPath) ?? (enabled ? 'unsupported' : 'off')
  } catch {
    return enabled ? 'unsupported' : 'off'
  }
}

/** ZIP fără compresie pe clipuri (sunt deja comprimate). */
export function zipFiles(entries: { path: string; name: string }[], output: string, jobId: string): Promise<string> {
  if (!native?.zipFiles) return Promise.reject(new Error(t('Modulul nativ lipsește')))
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
  if (!native?.scanPlates) return Promise.reject(new Error(t('Modulul nativ lipsește')))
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
    if (i.api < 30) return t('Android-ul telefonului e mai vechi de 11, iar camerele simultane au apărut în Android 11.')
    if (!i.feature || i.sets.length === 0)
      return t('Producătorul telefonului nu declară nicio pereche de camere care să meargă deodată (limită a telefonului, nu a aplicației).')
    return t('Telefonul declară camere simultane ({sets}), dar nu și o pereche față + spate folosibilă.', { sets: i.sets.join(', ') })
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

export interface NativeSystemStatus {
  sdk: number
  manufacturer: string
  /** exclusă din optimizarea bateriei (Doze) */
  ignoringBatteryOptimizations: boolean | null
  /** economisirea energiei e pornită */
  powerSaveMode: boolean | null
  /** „Restricționat” în Utilizare baterie: fără voie în fundal */
  backgroundRestricted: boolean | null
  /** afișare peste alte aplicații */
  canDrawOverlays: boolean | null
  /** GPS-ul (furnizorul gps) e pornit */
  gpsEnabled: boolean | null
}

export type SystemSettingKind = 'battery' | 'overlay' | 'powerSave' | 'location' | 'notifications' | 'storage' | 'app'

/** Setările Android care pot opri aplicația în fundal (doar Android; altundeva null). */
export function systemStatus(): NativeSystemStatus | null {
  try {
    return native?.systemStatus?.() ?? null
  } catch {
    return null
  }
}

/** Android: pornește / oprește numărarea cadrelor ecranului (vezi uiFrames) */
export function uiFramesWatch(on: boolean) {
  try {
    native?.uiFramesWatch?.(on)
  } catch {}
}

/** Android: de la citirea trecută, durata, cadrele desenate și timpul înțepenit; null = oprit / iOS */
export function uiFrames(): { ms: number; frames: number; stuckMs: number } | null {
  try {
    return native?.uiFrames?.() ?? null
  } catch {
    return null
  }
}

/**
 * Imaginea camerei din spate micșorată la cel mult `maxW` lățime, dreaptă, ca luminanță (un octet pe
 * pixel, base64). Android: GPU-ul desenează preview-ul direct în bitmap-ul mic (nu citește tot ecranul).
 * iOS: pixeli aleși dintr-un cadru al înregistrării (LumaSampler.swift, în patch-ul VisionCamera).
 * null = nu e disponibil (camera oprită, preview încă negru, modul nativ vechi).
 */
export async function previewLuma(maxW: number): Promise<{ width: number; height: number; luma: Uint8Array } | null> {
  if (!native?.previewLuma) return null
  const r = await native.previewLuma(maxW)
  if (!r) return null
  if (r.error) throw new Error(r.error)
  return { width: r.width, height: r.height, luma: decodeBase64(r.luma) }
}

/**
 * Android: imaginea preview-ului (RGBA, dreaptă, cel mult `maxSide` pe latura lungă), fără
 * takeSnapshot, care citește tot ecranul pe firul UI și scapă cadre. null = nu e disponibilă.
 */
export async function previewPixels(maxSide: number): Promise<{ width: number; height: number; rgba: Uint8Array } | null> {
  return (await native?.previewPixels?.(maxSide)) ?? null
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_IDX = (() => {
  const t = new Uint8Array(128)
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i
  return t
})()
function decodeBase64(s: string): Uint8Array {
  let len = s.length
  while (len > 0 && s[len - 1] === '=') len--
  const out = new Uint8Array(Math.floor((len * 3) / 4))
  let o = 0
  for (let i = 0; i < len; i += 4) {
    const a = B64_IDX[s.charCodeAt(i)]
    const b = B64_IDX[s.charCodeAt(i + 1)]
    const c = i + 2 < len ? B64_IDX[s.charCodeAt(i + 2)] : 0
    const d = i + 3 < len ? B64_IDX[s.charCodeAt(i + 3)] : 0
    const n = (a << 18) | (b << 12) | (c << 6) | d
    if (o < out.length) out[o++] = (n >> 16) & 255
    if (o < out.length) out[o++] = (n >> 8) & 255
    if (o < out.length) out[o++] = n & 255
  }
  return out
}

/** Deschide pagina de sistem potrivită (Android); false = nu s-a putut, se cade pe setările aplicației. */
export function openSystemSetting(kind: SystemSettingKind): boolean {
  try {
    return native?.openSystemSetting?.(kind) ?? false
  } catch {
    return false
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

export interface LiveInfo {
  running: boolean
  port: number
  /** câți se uită acum la video */
  viewers: number
  /** ms de la ultima cerere a cuiva (pagină / poziție / video) */
  idleMs: number
  /** IPv4 ale telefonului, cele din Wi-Fi / hotspot primele */
  addresses: string[]
  /** camera cerută de pagina Live (sau aleasă pe telefon) */
  wantedCam: 'back' | 'front' | 'gopro'
  /** blițul cerut de pagina Live: 'off' | 'blink' */
  flash: 'off' | 'blink'
  /** rezoluția video cerută de pagina Live (lățimea țintă): '360' | '480' | '720' | '1080' */
  quality: '360' | '480' | '720' | '1080'
  /** cadre/s cerute de pagina Live (1..60), sau 0 = Auto (cât poate telefonul) */
  fps: number
  /** zoom-ul cerut de pagina Live (factor); 0 = nimic cerut încă */
  zoom: number
  /** cadre trimise pe rețea până acum (cumulativ); pagina calculează rata reală pentru „Auto” */
  framesSent: number
  /** cât se micșorează cadrul pe rețea slabă (1 = deloc) și cadrele/s potrivite pentru „Auto” */
  scale?: number
  autoFps?: number
  /** blur-ul numerelor pe cadrele care pleacă */
  blur?: LiveBlurStatus
}

/** Serverul Live (doar Android); `null` dacă modulul nativ nu-l are. */
export const live = {
  available: () => typeof native?.liveStart === 'function',
  start(port: number, key: string, locale?: { lang: string; title: string; text: string }): number | null {
    try {
      if (locale) native?.liveLocale?.(locale.lang, locale.title, locale.text)
      return native?.liveStart?.(port, key) ?? null
    } catch (e) {
      console.warn('Live: serverul nu a pornit', e)
      return null
    }
  },
  /** cheie nouă, aleatoare (SecureRandom, 144 biți) */
  newKey(): string | null {
    try {
      return native?.liveNewKey?.() ?? null
    } catch {
      return null
    }
  },
  stop() {
    try {
      native?.liveStop?.()
    } catch {}
  },
  frame(jpeg: Uint8Array) {
    try {
      native?.liveFrame?.(jpeg)
    } catch {}
  },
  /**
   * Android: cadrele preview-ului (spate sau PiP-ul din față), făcute nativ în ritm constant. De chemat
   * la fiecare ~300 ms cât se uită cineva; fără apel se oprește singur în 5 s.
   * null = funcția lipsește (alt build), false = preview-ul nu se găsește acum.
   */
  previewRun(maxW: number, quality: number, front: boolean, fps: number): boolean | null {
    return native?.livePreviewRun?.(maxW, quality, front, fps) ?? null
  },
  previewStop() {
    try {
      native?.livePreviewStop?.()
    } catch {}
  },
  /** cadrul de la GoPro; false = camera nu trimite imagine acum */
  async pushGopro(maxW: number, quality: number): Promise<boolean> {
    return (await native?.livePushGopro?.(maxW, quality)) ?? false
  },
  /** camera arătată pe pagină, când se schimbă de pe telefon */
  cam(cam: 'back' | 'front' | 'gopro') {
    try {
      native?.liveCam?.(cam)
    } catch {}
  },
  state(s: object) {
    try {
      native?.liveState?.(JSON.stringify(s))
    } catch {}
  },
  /** tunel „de oriunde”: adresa https apare după câteva secunde în tunnelInfo(). `name` = subdomeniul cerut */
  tunnelStart(port: number, name: string | null) {
    try {
      native?.tunnelStart?.(port, name)
    } catch (e) {
      console.warn('Live: tunelul nu a pornit', e)
    }
  },
  tunnelStop() {
    try {
      native?.tunnelStop?.()
    } catch {}
  },
  tunnelInfo(): { url: string | null; error: string | null } {
    try {
      return native?.tunnelInfo?.() ?? { url: null, error: null }
    } catch {
      return { url: null, error: null }
    }
  },
  info(): LiveInfo | null {
    try {
      return native?.liveInfo?.() ?? null
    } catch {
      return null
    }
  },
}

/** „Conectează cu Google” nativ (Android): token de acces Drive (drive.file); null = trebuie apăsat butonul. */
export const googleAuthAvailable = () => !!native?.googleAuthorize
export function googleAuthorize(interactive: boolean): Promise<{ accessToken: string | null; email: string | null } | null> {
  if (!native?.googleAuthorize) return Promise.reject(new Error(t('Modulul nativ lipsește')))
  return native.googleAuthorize(interactive)
}

/** iOS: orientarea reală a interfeței (scena ferestrei); null dacă modulul nu o are (Android, build vechi). */
export async function interfaceOrientation() {
  if (!native?.interfaceOrientation) return null
  return native.interfaceOrientation()
}

/** Stocare securizată (Android Keystore + AES-GCM / iOS Keychain). */
export function setSecureValue(key: string, value: string): boolean {
  try {
    return native?.setSecureValue?.(key, value) ?? false
  } catch {
    return false
  }
}

export function getSecureValue(key: string): string | null {
  try {
    return native?.getSecureValue?.(key) ?? null
  } catch {
    return null
  }
}

/** ultimele rânduri din jurnalul sistemului, doar ale aplicației noastre; '' = nu se poate citi */
export function nativeDebugLog(maxLines: number, level: 'D' | 'W'): Promise<string> {
  return Promise.resolve(native?.debugNativeLog?.(maxLines, level) ?? '').catch(() => '')
}

/** de ce s-a închis aplicația ultimele dăți (Android 11+) */
export function nativeExitReasons(): string[] {
  try {
    return native?.exitReasons?.() ?? []
  } catch {
    return []
  }
}

export function deleteSecureValue(key: string): boolean {
  try {
    return native?.deleteSecureValue?.(key) ?? false
  } catch {
    return false
  }
}

/** telefonul poate spune câți sateliți folosește (doar Android; iOS nu dă numărul aplicațiilor) */
export const satellitesSupported = () => !!native?.satellites

export function satellitesWatch(on: boolean) {
  try {
    native?.satellitesWatch?.(on)
  } catch {}
}

/** sateliții folosiți în poziție / văzuți; null = nu știm (iOS, fără semnal, build vechi) */
export function satellites(): { used: number; inView: number } | null {
  try {
    return native?.satellites?.() ?? null
  } catch {
    return null
  }
}
