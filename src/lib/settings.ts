import { File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'
import { IS_OLD_ANDROID } from './device'

/** Un mod de condus: preset rapid pentru ecran, cameră și înregistrare. */
export interface Mode {
  id: string
  name: string
  /** 0..1, sau null = luminozitatea sistemului */
  brightness: number | null
  /** după câte secunde fără atingere ecranul devine negru; 0 = niciodată */
  blackScreenAfterSec: number
  /** cheie din listCameraOptions(); '' = camera principală din spate; 'dual' = față + spate */
  cameraKey: string
  /** 'max', o cheie din RESOLUTION_PRESETS ('720p' … '8k') sau `${w}x${h}` (versiuni vechi) */
  videoResolution: string
  segmentSec: number
  recordAudio: boolean
  /** compensare expunere, în EV */
  exposure: number
  /** low light boost (noaptea, dacă telefonul îl suportă) */
  lowLightBoost: boolean
  /** 0 = oprit, 1 = mică, 2 = medie, 3 = mare */
  impactSensitivity: 0 | 1 | 2 | 3
  /** mod de parcare: camera stă la pândă și înregistrează doar la mișcare / persoană / impact */
  isParking: boolean
}

export interface AppSettings {
  modes: Mode[]
  activeModeId: string
  /** limita pentru clipurile din buclă, în GB */
  maxLoopStorageGb: number
  /** câte secunde mai înregistrăm după un eveniment înainte să închidem clipul salvat */
  postEventSec: number
  autoStartRecording: boolean
  tapToSave: boolean
  showSpeed: boolean
  /** overlay cu forța g din accelerometru */
  showGForce: boolean
  /** overlay cu coordonatele GPS */
  showGps: boolean
  speedUnit: 'kmh' | 'mph'
  photoMaxResolution: boolean
  /** Android: permite codecuri care urcă peste profilele camcorder (8K etc.) */
  highResCodecs: boolean
  /** am cerut deja permisiunile la prima pornire; după asta nu mai cerem nimic */
  permissionsAsked: boolean
  /** unde se scriu clipurile: memoria internă sau cardul SD (Android) */
  storageLocation: 'internal' | 'sd'
  /** clipurile salvate se copiază și în galeria telefonului, dacă avem permisiune */
  copyToGallery: boolean
  telegram: TelegramSettings
  /** orientarea ecranului (și a clipurilor): automat după telefon, portret sau landscape blocat */
  orientation: 'auto' | 'portrait' | 'landscape'
  /** tema interfeței de pe ecranul camerei */
  uiTheme: 'glass' | 'cluster' | 'hud'
  /** ștampila (dată, oră, viteză, coordonate) arsă în clipurile salvate și de impact */
  stampVideo: boolean
  /** spațiu liber minim pe volum; sub el se șterg cele mai vechi clipuri din buclă */
  minFreeGb: number
  /** bip când depășești viteza asta (km/h); 0 = oprit */
  speedAlertKmh: number
  /** frânare bruscă din accelerometru: 0 = oprit, 1 = mică, 2 = medie, 3 = mare; clipul merge în Impact */
  hardBrakeSensitivity: 0 | 1 | 2 | 3
  /** rezumat la final de călătorie (distanță, viteze, durată, evenimente) */
  tripSummary: boolean
  /** comută singur între modurile Zi și Noapte după lumina de afară */
  autoNight: boolean
  batterySaver: BatterySaverSettings
  autoRecord: AutoRecordSettings
  parking: ParkingSettings
  signs: SignsSettings
}

export interface SignsSettings {
  /** recunoașterea semnelor de circulație cu modelul local (Android 10+ / iOS) */
  enabled: boolean
  /** ultimul semn văzut intră și în ștampila de pe video */
  inStamp: boolean
}

export interface BatterySaverSettings {
  enabled: boolean
  /** după câte secunde fără atingere se reduce luminozitatea */
  afterSec: number
  /** luminozitatea în economisire, 0..1 (implicit 30%) */
  brightness: number
}

export interface AutoRecordSettings {
  /** pornește înregistrarea când se pune telefonul la încărcat */
  onCharger: boolean
  /** pornește când se conectează Bluetooth-ul mașinii */
  onBluetooth: boolean
  /** numele dispozitivului Bluetooth al mașinii ('' = orice dispozitiv audio Bluetooth) */
  btDevice: string
  /** oprește înregistrarea când se scoate încărcătorul / se deconectează mașina (nu în parcare) */
  stopOnDisconnect: boolean
}

export interface ParkingSettings {
  /** detecție de persoană (iOS) / mișcare (Android) în fața camerei */
  detection: boolean
  /** câte secunde trebuie să stea cineva în cadru ca să pornească înregistrarea */
  presenceSec: number
  /** cât mai înregistrăm după ultima detecție */
  recordSec: number
  /** 1 = mică … 3 = mare */
  sensitivity: 1 | 2 | 3
}

export interface TelegramSettings {
  enabled: boolean
  /** token-ul botului de la @BotFather; stă doar pe telefon */
  token: string
  chatId: string
  /** trimite și clipul, nu doar mesajul */
  sendVideo: boolean
  /** alertă la impact (detecția din accelerometru) */
  onImpact: boolean
  /** alertă și la salvare manuală (tap / buton) */
  onManualSave: boolean
}

const uid = () => Math.random().toString(36).slice(2, 10)

export const defaultModes = (): Mode[] => [
  {
    id: 'zi',
    name: 'Zi',
    brightness: null,
    blackScreenAfterSec: 0,
    cameraKey: '',
    videoResolution: 'max',
    segmentSec: 180,
    recordAudio: true,
    exposure: 0,
    lowLightBoost: false,
    impactSensitivity: 2,
    isParking: false,
  },
  {
    id: 'noapte',
    name: 'Noapte',
    brightness: 0.08,
    blackScreenAfterSec: 30,
    cameraKey: '',
    videoResolution: 'max',
    segmentSec: 180,
    recordAudio: true,
    exposure: 0.7,
    lowLightBoost: true,
    impactSensitivity: 2,
    isParking: false,
  },
  {
    id: 'parcare',
    name: 'Parcare',
    brightness: 0.02,
    blackScreenAfterSec: 5,
    cameraKey: 'dual',
    videoResolution: 'max',
    segmentSec: 300,
    recordAudio: false,
    exposure: 0,
    lowLightBoost: false,
    impactSensitivity: 3,
    isParking: true,
  },
]

export const defaultSettings = (): AppSettings => ({
  modes: defaultModes(),
  activeModeId: 'zi',
  maxLoopStorageGb: 8,
  postEventSec: 15,
  autoStartRecording: true,
  tapToSave: true,
  showSpeed: true,
  showGForce: true,
  showGps: true,
  speedUnit: 'kmh',
  photoMaxResolution: true,
  highResCodecs: false,
  permissionsAsked: false,
  storageLocation: 'internal',
  copyToGallery: true,
  orientation: 'landscape',
  uiTheme: 'glass',
  telegram: { enabled: false, token: '', chatId: '', sendVideo: true, onImpact: true, onManualSave: false },
  // pe Android sub 10, re-encodarea (ștampila) și analiza de cadre (parcare) pornesc oprite
  stampVideo: !IS_OLD_ANDROID,
  minFreeGb: 2,
  speedAlertKmh: 0,
  hardBrakeSensitivity: 2,
  tripSummary: true,
  autoNight: true,
  batterySaver: { enabled: true, afterSec: 30, brightness: 0.3 },
  autoRecord: { onCharger: false, onBluetooth: false, btDevice: '', stopOnDisconnect: true },
  parking: { detection: !IS_OLD_ANDROID, presenceSec: 5, recordSec: 60, sensitivity: 2 },
  signs: { enabled: false, inStamp: true },
})

export const newMode = (from?: Mode): Mode => ({
  ...(from ?? defaultModes()[0]),
  id: uid(),
  name: from ? `${from.name} (copie)` : 'Mod nou',
})

export const activeMode = (s: AppSettings): Mode =>
  s.modes.find((m) => m.id === s.activeModeId) ?? s.modes[0]

// ---- persistență: un JSON în directorul documentelor aplicației ----

const file = new File(Paths.document, 'settings.json')

function load(): AppSettings {
  try {
    if (!file.exists) return defaultSettings()
    const parsed = JSON.parse(file.textSync()) as Partial<AppSettings>
    const merged: AppSettings = { ...defaultSettings(), ...parsed }
    const d = defaultSettings()
    merged.telegram = { ...d.telegram, ...(parsed.telegram ?? {}) }
    merged.batterySaver = { ...d.batterySaver, ...(parsed.batterySaver ?? {}) }
    merged.autoRecord = { ...d.autoRecord, ...(parsed.autoRecord ?? {}) }
    merged.parking = { ...d.parking, ...(parsed.parking ?? {}) }
    merged.signs = { ...d.signs, ...(parsed.signs ?? {}) }
    // modurile salvate pot fi dintr-o versiune mai veche: completăm câmpurile noi
    merged.modes = (merged.modes?.length ? merged.modes : defaultModes()).map((m) => ({
      ...defaultModes()[0],
      ...m,
      isParking: m.isParking ?? m.id === 'parcare',
    }))
    return merged
  } catch {
    return defaultSettings()
  }
}

let state: AppSettings = load()
const listeners = new Set<() => void>()

export function getSettings(): AppSettings {
  return state
}

export function updateSettings(fn: (s: AppSettings) => AppSettings) {
  state = fn(state)
  try {
    file.write(JSON.stringify(state))
  } catch (e) {
    console.warn('Nu am putut salva setările', e)
  }
  listeners.forEach((l) => l())
}

export function updateMode(id: string, patch: Partial<Mode>) {
  updateSettings((s) => ({
    ...s,
    modes: s.modes.map((m) => (m.id === id ? { ...m, ...patch } : m)),
  }))
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
