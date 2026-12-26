import type { CarColor } from './offroadCar'
import type { MiniMapPos } from './miniPlace'
import type { TileId, TileMode } from './offroadTiles'
import type { ObdKey } from './obd/pids'
import type { GoproCopy, GoproFps, GoproLoop, GoproRes } from './gopro/protocol'
import { File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { deleteSecureValue, getSecureValue, setSecureValue } from '../../modules/dashcam-storage/src'
import { logSettingsChange } from './debugLog'
import { IS_OLD_ANDROID } from './device'
import { createVault, hasSecrets } from './secrets'

export type VideoBitrate = 'auto' | 'low' | 'medium' | 'high' | 'max'

/**
 * Bitrate-ul video ales, pentru o rezoluție (la 30 fps). undefined = „auto” (profilul telefonului).
 * Biți/pixel + un minim, ca la 1080p să nu iasă prea puțin: 4K ≈ 12 / 22 / 35 / 55 Mbps,
 * 1080p ≈ 3 / 6 / 10 / 16 Mbps. Plafon 100 Mbps (encoderele de telefon nu duc mai mult).
 */
// etichetele (label) se traduc la afișare cu t() — settings.ts nu importă i18n (dependență circulară)
export const BITRATE_LEVELS: Record<Exclude<VideoBitrate, 'auto'>, { bpp: number; minMbps: number; label: string }> = {
  low: { bpp: 0.05, minMbps: 2, label: 'Economic' }, // i18n-ignore: tradus la afișare
  medium: { bpp: 0.09, minMbps: 6, label: 'Standard' }, // i18n-ignore: tradus la afișare
  high: { bpp: 0.14, minMbps: 10, label: 'Ridicat' }, // i18n-ignore: tradus la afișare
  max: { bpp: 0.22, minMbps: 16, label: 'Maxim' }, // i18n-ignore: tradus la afișare
}

export function videoBitRate(level: VideoBitrate, t: { width: number; height: number }): number | undefined {
  if (level === 'auto') return undefined
  const l = BITRATE_LEVELS[level]
  if (!l) return undefined
  return Math.round(Math.min(100_000_000, Math.max(l.minMbps * 1_000_000, t.width * t.height * 30 * l.bpp)))
}

/** Expunerea la condus (cer luminos, drum întunecat) */
export interface ExposureSettings {
  /** EV ales de mână (−2…+2), trimis camerei exact așa; null = Auto */
  comp: number | null
  /** camera măsoară lumina pe drum (jumătatea de jos), nu pe tot cadrul */
  roadMetering: boolean
  /** în Auto: coboară expunerea când cerul iese ars, fără să întunece drumul (din imaginea preview-ului) */
  skyGuard: boolean
  /** video HDR 10-bit (HLG), doar unde telefonul îl are; experimental */
  hdrVideo: boolean
}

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
  /** (vechi) limita unică pentru buclă; acum limita depinde de rezoluție: loopGb4k / loopGb1080 */
  maxLoopStorageGb: number
  /** limita buclei când filmăm peste 1080p (2K / 4K / 8K), în GB */
  loopGb4k: number
  /** limita buclei la 1080p și mai jos, în GB */
  loopGb1080: number
  /** câte secunde mai înregistrăm după un eveniment înainte să închidem clipul salvat */
  postEventSec: number
  /** triplu tap pe imagine = salvează clipul (numele vechi: înainte era o singură atingere) */
  tapToSave: boolean
  /** dublu tap pe imagine = captură de ecran cu tot overlay-ul */
  doubleTapShot: boolean
  /** fereastra dintre atingerile unui gest (ms) */
  tapWindowMs: number
  showSpeed: boolean
  /** overlay cu forța g din accelerometru */
  showGForce: boolean
  /** Mod doar text (păstrează cercul cu limita de viteză) */
  hudTextOnly: boolean
  /** overlay cu coordonatele GPS */
  showGps: boolean
  /** butoanele de zoom (0,6x / 1x / 2x…) pe ecranul camerei; ciupirea merge oricum */
  zoomButtons: boolean
  /** zoom-ul ales pe fiecare cameră (cheia camerei / „dual”), valoarea brută a camerei */
  zoom: Record<string, number>
  speedUnit: 'kmh' | 'mph'
  photoMaxResolution: boolean
  /** Android: permite codecuri care urcă peste profilele camcorder (8K etc.) */
  highResCodecs: boolean
  /** calitatea (bitrate-ul) video: „auto” = cât alege telefonul; restul = biți/pixel, vezi videoBitRate() */
  videoBitrate: VideoBitrate
  /** am cerut deja permisiunile la prima pornire; după asta nu mai cerem nimic */
  permissionsAsked: boolean
  /** unde se scriu clipurile: memoria internă sau cardul SD (Android) */
  storageLocation: 'internal' | 'sd'
  /** clipurile salvate se copiază și în galeria telefonului, dacă avem permisiune */
  copyToGallery: boolean
  telegram: TelegramSettings
  /** Starea verificării botului (token-ul nu se ține aici, ci în stocarea securizată) */
  telegramStatus?: {
    username?: string
    error?: string
    verifying?: boolean
  }
  drive: DriveSettings
  /** harta mică peste imaginea camerei, în mers */
  miniMap: boolean
  /** unde a fost dusă harta mică, ținută apăsat; lipsește = locul temei */
  miniMapPos?: MiniMapPos
  /** ce ia locul imaginii cât camera e oprită din buton */
  cameraOff: CameraOffSettings
  /** orientarea ecranului (și a clipurilor): automat după telefon, portret sau landscape blocat */
  orientation: 'auto' | 'portrait' | 'landscape'
  /** tema interfeței de pe ecranul camerei */
  uiTheme: 'frost' | 'neon' | 'crystal' | 'military' | 'carbon' | 'retro' | 'drive' | 'glass' | 'cluster' | 'hud'
  /**
   * ce se vede sus în temele noi (cu panouri sau ceasuri jos): collapsed (REC, camera și pictograme, restul la
   * atingere) sau permanent (toate butoanele, mereu)
   */
  topBar: 'permanent' | 'collapsed'
  /** poziția chenarului cu camera din față (mod dual), mutat cu degetul: fracții 0..1 din spațiul liber */
  pipPos?: { portrait?: { x: number; y: number }; landscape?: { x: number; y: number } }
  /** ștampila (dată, oră, viteză, coordonate) arsă în clipurile salvate și de impact */
  stampVideo: boolean
  /** spațiu liber minim pe volum; sub el se șterg cele mai vechi clipuri din buclă */
  minFreeGb: number
  /** bip când depășești viteza asta (km/h); 0 = oprit */
  speedAlertKmh: number
  /** frânare bruscă din accelerometru: 0 = oprit, 1 = mică, 2 = medie, 3 = mare; clipul merge în Salvate */
  hardBrakeSensitivity: 0 | 1 | 2 | 3
  /** rezumat la final de călătorie (distanță, viteze, durată, evenimente) */
  tripSummary: boolean
  /** comută singur între modurile Zi și Noapte după lumina de afară */
  autoNight: boolean
  batterySaver: BatterySaverSettings
  autoRecord: AutoRecordSettings
  parking: ParkingSettings
  signs: SignsSettings
  speedMap: SpeedMapSettings
  overlay: OverlaySettings
  photoOverlay: PhotoOverlaySettings
  tripStats: TripStatsSettings
  plates: PlatesSettings
  thermal: ThermalSettings
  journal: JournalSettings
  privacy: PrivacySettings
  sensors: SensorSettings
  offroad: OffroadSettings
  /** navigația: indicații cu voce, locurile arătate peste imaginea camerei */
  nav: { voice: boolean; sights: boolean }
  exposureCtl: ExposureSettings
  live: LiveSettings
  /** Mod Supraveghere (mașina dată altcuiva): Live + alerte Telegram și la condus, cu semn pe ecran */
  surveillance: SurveillanceSettings
  /** Developer mode (doar build-ul de test, DEV_TOOLS): panoul cu cifre peste cameră */
  devOverlay: boolean
  /** la export: „Cu overlay” pornit (ultima alegere, ținută minte); lipsă = pornit */
  exportOverlay?: boolean
  obd: ObdSettings
  gopro: GoproSettings
  /** ecranul rămâne aprins (fără ecran negru / economisire) în modurile de condus; parcarea nu e atinsă */
  keepScreenOn: boolean
  /** butonul „Alerte oprite” de pe ecranul principal: fără bipuri, oboseală și Telegram până la reactivare */
  alertsMuted: boolean
  fatigue: FatigueSettings
  /** migrarea „ștampilă la salvare” -> „overlay la export” s-a făcut (o dată) */
  overlayMigrated?: boolean
  thermalMigrated?: boolean
  /** o dată: orientarea implicită trece de la „landscape fix” la rotire după senzor */
  orientationMigrated?: boolean
  /** iOS: copia în galerie devine opțiune (oprită), o singură dată la upgrade */
  galleryMigrated?: boolean
  /** tema Drive pusă o dată ca implicită (temele vechi rămân de ales) */
  driveMigrated?: boolean
  /** o dată: trecerea pe temele noi (Frost), cu forța g și coordonatele în panourile de jos */
  deckMigrated?: boolean
  /** ecranul „Stare sistem” a fost arătat o dată (la prima pornire / prima pornire după actualizare) */
  systemStatusSeen?: boolean
  /** o dată: modul Noapte preia setările de înregistrare ale modului Zi și expunerea nouă (+1 EV) */
  nightSynced?: boolean
  /** o dată: aplicația nu mai coboară singură luminozitatea în Zi și Noapte */
  brightMigrated?: boolean
  /** o dată: compensarea veche oprea expunerea Auto; o ștergem ca Auto să pornească la toți */
  autoExposureMigrated?: boolean
  /** limba interfeței; lipsă = încă nealeasă (ecranul de alegere la prima pornire), se folosește engleza */
  language?: 'en' | 'ro'
  /**
   * presetul HUD: Drive (puțin pe ecran, la condus) / Telemetry (tot) / Custom (ales de mână).
   * Presetul doar setează toggle-urile de mai jos; orice toggle schimbat după => 'custom'.
   */
  hudPreset: HudPreset
  /** stare compactă: linia de stare devine puncte colorate (text doar la probleme), zoom-ul o pastilă */
  hudCompact: boolean
  /** câte widgeturi OBD pe ecranul camerei (null = toate cele bifate) */
  obdHudMax: number | null
  /** butonul Alerte de pe ecran: doar pictograma */
  quickCollapsed: boolean
}

/** opțiunile temelor noi (Setări și Acces rapid); textele se traduc la afișare */
export const TOP_BAR_OPTIONS: { value: AppSettings['topBar']; label: string }[] = [
  { value: 'permanent', label: 'Permanent' },
  { value: 'collapsed', label: 'Collapsed' },
]
export const DECK_OBD_OPTIONS: { value: ObdSettings['deck']; label: string }[] = [
  { value: 'auto', label: 'Date OBD' }, // i18n-ignore: tradus la afișare
  { value: 'info', label: 'Busolă, călătorie, sistem' }, // i18n-ignore: tradus la afișare
]

export type HudPreset = 'drive' | 'telemetry' | 'custom'

type HudPresetValues = Pick<AppSettings, 'showSpeed' | 'showGForce' | 'showGps' | 'zoomButtons' | 'hudCompact' | 'obdHudMax' | 'quickCollapsed'> & {
  liveTelemetry: boolean
}

/** Valorile fiecărui preset HUD (toggle-urile individuale rămân unde sunt, presetul doar le setează). */
export const HUD_PRESETS: Record<Exclude<HudPreset, 'custom'>, HudPresetValues> = {
  // zoom-ul rămâne, dar ca pastilă (hudCompact); ciupirea pe imagine merge oricum
  drive: { showSpeed: true, showGForce: false, showGps: false, zoomButtons: true, liveTelemetry: false, hudCompact: true, obdHudMax: 2, quickCollapsed: true },
  telemetry: { showSpeed: true, showGForce: true, showGps: true, zoomButtons: true, liveTelemetry: true, hudCompact: false, obdHudMax: null, quickCollapsed: false },
}

function withPreset(s: AppSettings, preset: Exclude<HudPreset, 'custom'>): AppSettings {
  const { liveTelemetry, ...rest } = HUD_PRESETS[preset]
  return { ...s, ...rest, sensors: { ...s.sensors, liveTelemetry, telemetry: liveTelemetry ? true : s.sensors.telemetry }, hudPreset: preset }
}

function matchesPreset(s: AppSettings, preset: Exclude<HudPreset, 'custom'>) {
  const v = HUD_PRESETS[preset]
  return (
    s.showSpeed === v.showSpeed &&
    s.showGForce === v.showGForce &&
    s.showGps === v.showGps &&
    s.zoomButtons === v.zoomButtons &&
    s.hudCompact === v.hudCompact &&
    s.obdHudMax === v.obdHudMax &&
    s.quickCollapsed === v.quickCollapsed &&
    s.sensors.liveTelemetry === v.liveTelemetry
  )
}

/** Aplică un preset HUD (Setări → Afișaj, Acces rapid). 'custom' lasă toggle-urile cum sunt. */
export function applyHudPreset(preset: HudPreset) {
  updateSettings((s) => (preset === 'custom' ? { ...s, hudPreset: 'custom' } : withPreset(s, preset)))
}

/** Alerta de oboseală și semnul de condus agitat (fără insistență: o dată, apoi liniște). */
export interface FatigueSettings {
  enabled: boolean
  /** după atâtea minute de condus fără pauză vine alerta (o singură dată) */
  afterMin: number
  /** semn discret pe ecran când drumul devine mai agitat decât la început (fără sunet) */
  agitation: boolean
}

/** Ce intră în overlay-ul arș în video (la export / Telegram / ștampila la salvare). */
export interface OverlaySettings {
  speed: boolean
  /** limita recunoscută ca semn rotund + viteza în roșu când o depășești */
  speedLimit: boolean
  position: boolean
  altitude: boolean
  /** panta drumului, în %, din altitudinea GPS */
  grade: boolean
  /** direcția de mers (N, NE…) */
  heading: boolean
  gforce: boolean
  /** strada și localitatea (geocodare din GPS, cere internet la export) */
  street: boolean
  /** semnele de circulație recunoscute (rămân până apare altul) */
  signs: boolean
  /** clipurile trimise pe Telegram pleacă cu overlay */
  telegram: boolean
  /** valorile OBD alese pentru ecranul principal (turație, temperatură…), dacă au fost citite */
  obd?: boolean
}

/** Overlay-ul pozelor (ultima alegere din meniul de export rămâne salvată). */
export interface PhotoOverlaySettings {
  /** false = poza simplă, fără nimic desenat */
  enabled: boolean
  speed: boolean
  /** coordonatele */
  location: boolean
  /** altitudinea și direcția */
  details: boolean
  /** strada și localitatea (geocodare, cere internet la export) */
  street: boolean
  /** ultimul semn și limita de viteză */
  signs: boolean
  /** valorile OBD-II din clipa pozei */
  obd: boolean
}

/** Numerele de înmatriculare găsite în clipuri, salvate doar pe telefon, lângă clip. */
export interface PlatesSettings {
  /** se pot căuta și salva (din detaliile clipului) */
  save: boolean
  /** caută automat în fiecare clip salvat / de impact (durează, consumă baterie) */
  autoOnSave: boolean
  /** numerele altora pixelate în ce pleacă singur din telefon: cadrele Live și clipurile trimise pe Telegram */
  blurOutgoing: boolean
}

/** Ce statistici apar în rezumatul de călătorie. */
export interface TripStatsSettings {
  /** accelerări bruște, viraje strânse (din GPS) */
  drivingEvents: boolean
  /** timp și maxim peste limita recunoscută */
  overLimit: boolean
  /** urcare / coborâre totală */
  elevation: boolean
  /** scor de condus 0–100 */
  score: boolean
}

/** Protecție termică: telefonul în parbriz, la soare, se poate încinge. */
export interface ThermalSettings {
  enabled: boolean
  /** cald: semne la 1/s; fierbinte: semne oprite */
  pauseSigns: boolean
  /** cald: max 1080p (filmarea se oprește și repornește), ecran 30%, Live mai rar; fierbinte: ecran la minim */
  lowerLoad: boolean
  /** urgență: oprește înregistrarea în siguranță (segmentul se salvează) */
  stopAtCritical: boolean
  /** repornește singură înregistrarea după ce s-a răcit */
  resumeWhenCool: boolean
  /**
   * prima treaptă, pe temperatura reală a telefonului (°C); următoarele sunt la +3 (fierbinte),
   * +7 (critic), +10 (urgență), vezi thermalSteps()
   */
  warmC: number
  /** avertizare din timp: estimează când ajunge la „sever” și spune înainte */
  earlyWarning: boolean
}

/** Funcțiile din senzorii telefonului; fiecare se oprește singură dacă senzorul lipsește. */
export interface SensorSettings {
  /** accelerări bruște și viraje strânse din accelerometru + giroscop (fără ei, din GPS) */
  motionEvents: boolean
  /** harta gropilor: șocuri verticale la mers, cu locul din GPS */
  potholes: boolean
  /** 1 = mică … 3 = mare */
  potholeSensitivity: 1 | 2 | 3
  /** șoc puternic urmat de oprire = posibil accident: clip blocat, locul, alertă */
  accident: boolean
  /** altitudine și pantă din barometru (dacă telefonul are) */
  barometer: boolean
  /** busola / direcția (magnetometru + GPS) pe ecran */
  compass: boolean
  /** senzorul de lumină corectează puțin expunerea (soare puternic / amurg) */
  lightExposure: boolean
  /** stabilizarea video a camerei (giroscop + decupare, făcută de telefon) */
  stabilization: boolean
  /** telemetria: forța g pe axele mașinii, 5/s, în clip (CSV) și în călătorie */
  telemetry: boolean
  /** widgetul de forță g (cerc + valori) pe ecranul camerei */
  liveTelemetry: boolean
  /** nivela de orizont pe cameră: auto = la pornire, cât mașina stă; always = mereu; off */
  horizon: 'auto' | 'always' | 'off'
}


/** Modul Offroad: busolă mare, înclinare, traseu cu întoarcere, obstacole marcate */
export interface OffroadSettings {
  enabled: boolean
  /** mount = în suport; free = în buzunar, pe scaun, în mână: înclinarea și busola telefonului nu spun nimic despre mașină */
  phoneIn: 'mount' | 'free'
  /** mașina ta: desenul de pe înclinometre (src/lib/offroadCar.ts) și tracțiunea; null = nespus, nu ghicim din model */
  vehicle: { id: string | null; /** marca și modelul scrise de om, când nu sunt în listă; `id` e atunci o formă generală */ name?: string; color: CarColor; drive: 'fwd' | 'rwd' | '4x4' | null }
  /** ce se vede pe ecranul Offroad */
  show: { tilt: boolean; altitude: boolean; speed: boolean; distance: boolean; climb: boolean; obd: boolean }
  /** ce ai ales pentru fiecare valoare; lipsă = alegerea noastră (src/lib/offroadTiles.ts) */
  tiles: Partial<Record<TileId, TileMode>>
  car: Partial<Record<ObdKey, TileMode>>
  /** ce e în mijlocul busolei: camera live sau harta */
  center: 'camera' | 'trail'
  /** culorile hărții; auto = zi / noapte după soare, iar noaptea după tema aplicației */
  mapTheme: 'auto' | 'day' | 'night' | 'hud'
  /** harta mare: înclinată, cu relief; false = văzută de sus */
  map3d: boolean
  /** cum ai lăsat harta urmărită din mers; null = alegerea noastră */
  mapView: { zoom: number | null; zoom3d: number | null; /** înclinarea 3D, grade */ tilt: number | null; /** nordul în sus */ north: boolean }
  /** cât timp arată graficele, minute */
  chartMin: number
  /** la deschiderea ecranului Offroad traseul începe singur */
  autoTrack: boolean
  obstacleAlerts: boolean
  /** de la câți metri anunță un obstacol */
  obstacleM: number
  /** ecranul roșu care pulsează la înclinare mare */
  tiltAlerts: boolean
  /** alarma cu sunet; oprită până o pornește omul */
  tiltSound: boolean
  /** grade de la care pornesc amândouă; portocaliu vine de la 70% din ele */
  rollLimit: number
  pitchLimit: number
  /** „4x4 recomandat” pe pante prea mari pentru o singură punte motoare */
  fourByFour: boolean
  /** poziția telefonului cu mașina pe loc drept; null = nepusă, avertizarea de răsturnare stă oprită */
  zero: { up: [number, number, number]; fwd: [number, number, number] } | null
  /** toate pozițiile puse la zero (portret, landscape…), cea mai nouă prima; gol la cine a pus zero înainte să existe lista */
  zeros: { up: [number, number, number]; fwd: [number, number, number] }[]
}

/** Înclinarea mașinii se poate citi doar cu telefonul fix în suport */
export const offroadTilt = (o: OffroadSettings) => o.phoneIn === 'mount' && o.show.tilt

/** Alertele de înclinare: doar cu telefonul în suport și cu măcar una din ele pornită */
export const offroadTiltAlert = (o: OffroadSettings) => offroadTilt(o) && (o.tiltAlerts || o.tiltSound)

/** Jurnalul de călătorie: tot ce știm despre un drum, în afară de video. */
export interface JournalSettings {
  enabled: boolean
  /** traseul complet (puncte GPS) în jurnal */
  route: boolean
  /** temperaturi și baterie pe parcurs */
  temps: boolean
  /** numerele de înmatriculare găsite în clipurile drumului */
  plates: boolean
  /** câte zile păstrăm jurnalele; 0 = pentru totdeauna */
  keepDays: number
}

/** Ce păstrăm, cât timp, și ce iese de pe telefon (vezi docs/privacy.md). */
export interface PrivacySettings {
  /** după câte zile telemetria brută (forța g pe axe, valorile OBD pe secundă) se scoate din traseele clipurilor; 0 = niciodată */
  rawTelemetryDays: number
  /** după câte zile numerele de înmatriculare citite se șterg din trasee; 0 = niciodată */
  platesDays: number
  /** după câte zile se șterg copiile de pe Google Drive (doar cele care mai sunt și pe telefon); 0 = niciodată */
  driveDays: number
  /** lanțul de amprente SHA-256 la fiecare segment (pentru pachetul de probă) */
  integrity: boolean
  /** clipurile trimise din aplicație pleacă fără sunet (pachetul de probă păstrează originalul) */
  muteExports: boolean
  /** pagina Live arată și valorile OBD / problemele motorului */
  liveObd: boolean
  /** pagina Live arată și forța g, înclinarea și cifrele călătoriei */
  liveTelemetry: boolean
}

export interface SignsSettings {
  /** recunoașterea semnelor de circulație cu modelul local (Android 10+ / iOS) */
  enabled: boolean
  /** ultimul semn văzut intră și în ștampila de pe video */
  inStamp: boolean
  /** bip după limita recunoscută (nu doar după valoarea fixă de la Alertă de viteză) */
  limitAlert: boolean
  /** toleranță peste limită înainte de bip, km/h */
  limitTolerance: number
  /** modul diagnostic: cutiile și scorurile modelului peste imagine */
  debug?: boolean
}

/** Backup automat pe Google Drive (doar clipurile blocate și cele de eveniment, doar pe Wi-Fi). */
export interface DriveSettings {
  /** urcă singur clipurile noi când telefonul e pe Wi-Fi și aplicația e deschisă */
  autoBackup: boolean
  /** client OAuth Google („TV și dispozitive cu input limitat”); gol = cel din build (EXPO_PUBLIC_GDRIVE_*) */
  clientId: string
  clientSecret: string
  /** tokenul de reîmprospătare primit la conectarea cu cod (iOS); gol = neconectat */
  refreshToken: string
  /** conectat cu „Conectează cu Google” nativ (Android): tokenul îl dă telefonul, nu-l ținem noi */
  nativeLinked: boolean
  /** contul conectat (afișat în Setări) */
  account: string
  /** spațiul maxim ocupat de folderul IronGate Drive pe Drive, GB; peste el se șterg cele mai vechi copii (0 = fără limită) */
  maxGb: number
  /** după urcarea verificată, clipul se șterge de pe telefon */
  deleteLocal: boolean
  /** linkurile (codurile QR din raport) se deschid de oricine le are, fără cont Google */
  publicLinks: boolean
}

/** GoPro ca a doua cameră: comenzi pe Bluetooth, imagine pe Wi-Fi-ul camerei; filmarea rămâne pe cardul ei. */
export interface GoproSettings {
  enabled: boolean
  /** adresa Bluetooth (Android) / identificatorul (iPhone) camerei împerecheate; gol = niciuna */
  address: string
  name: string
  /** Wi-Fi-ul camerei, citit prin Bluetooth la împerechere (parola stă în stocarea securizată) */
  ssid: string
  password: string
  /** imaginea live pe ecranul camerei (cere Wi-Fi-ul camerei) */
  preview: boolean
  /** ce punem pe cameră înainte să filmeze; „camera” = rămâne cum e setată ea */
  res: GoproRes
  fps: GoproFps
  loop: GoproLoop
  /** ce filmări se copiază de pe cameră pe telefon după cursă */
  copy: GoproCopy
  /** poziția chenarului pe ecran, ca la pipPos */
  pos?: { portrait?: { x: number; y: number }; landscape?: { x: number; y: number } }
}

/** Live: pagină cu video + hartă + viteză, servită chiar de telefon; poziția și pe Telegram. */
export interface LiveSettings {
  /** serverul pornește în modul Parcare */
  enabled: boolean
  /** și la condus (doar poziție + viteză; video doar dacă e bifat `videoWhileDriving`) */
  whileDriving: boolean
  videoWhileDriving: boolean
  port: number
  /** cheia din link; goală = se generează la prima pornire */
  key: string
  /** cadre pe secundă trimise cât se uită cineva (1–5) */
  fps: number
  /** poziție live pe Telegram (hartă care se mișcă în chat) + viteza, cât e pornit */
  telegramLocation: boolean
  /** s-a răspuns o dată la „Cine poate vedea?” */
  asked?: boolean
  /** tunel de oriunde (serveo) cât e pornit Live-ul: linkul https vine pe Telegram */
  tunnel: boolean
  /** numele cerut serviciului de tunel, ales o dată: linkul rămâne același după reconectare */
  tunnelName?: string
  /** ultimul link trimis pe Telegram (se retrimite doar când se schimbă: IP, port, cheie) */
  sentUrl?: string
}

/**
 * Mod Supraveghere: pentru când mașina e dată altcuiva (care știe: semn discret pe ecran).
 * Doar în acest mod pleacă pe Telegram și alerte la condus (altfel doar în Parcare).
 */
export interface SurveillanceSettings {
  enabled: boolean
  /** alertă la depășirea vitezei (km/h; 0 = oprit) */
  speedKmh: number
  /** câte secunde peste prag până la alertă (fără alarme la o depășire de o clipă) */
  speedHoldSec: number
  /** zona permisă (geofence): centru + rază în km; lat null = nesetată */
  zoneOn: boolean
  zoneLat: number | null
  zoneLon: number | null
  zoneKm: number
  /** frânări / accelerări bruște, viraje strânse */
  harsh: boolean
  /** impacturi (și „posibil accident”) */
  impact: boolean
  /** raport la sfârșitul drumului: traseu, scor, viteză maximă, opriri (+ PDF) */
  report: boolean
  /** poziția live pe hartă în Telegram, cu viteza */
  liveLocation: boolean
  /** video Live la condus (altfel doar hartă + overlay) */
  video: boolean
}

/** Limita de viteză din harta descărcată (OpenStreetMap), după poziția GPS: fără cameră, merge și noaptea. */
export interface SpeedMapSettings {
  enabled: boolean
  /** bipul de viteză folosește limita din hartă */
  alert: boolean
  /** și limitele legale deduse din tipul drumului (unde harta nu are semnul pus) */
  useEstimated: boolean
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
  /**
   * oprire grațioasă: câte secunde mai înregistrăm după ce pică alimentarea; dacă revine
   * în intervalul ăsta (o sughițare de cablu), înregistrarea merge mai departe
   */
  graceSec: number
}

export interface ParkingSettings {
  /** detecție de persoană (iOS) / mișcare (Android) în fața camerei */
  detection: boolean
  /** câte secunde trebuie să stea cineva APROAPE de mașină până la alertă (mișcarea la distanță doar înregistrează) */
  presenceSec: number
  /** cât mai înregistrăm după ultima detecție */
  recordSec: number
  /** 1 = mică … 3 = mare */
  sensitivity: 1 | 2 | 3
  /** mișcarea telefonului (accelerometru: înclinare / zdruncinare) pornește înregistrarea */
  motion: boolean
  /** pauza dintre două alerte (persoană aproape / înclinare), în minute; loviturile trec mereu */
  alertCooldownMin: number
  /** și mișcarea la distanță trimite alertă (ca înainte); implicit doar înregistrare locală */
  alertFar: boolean
  /** în intervalul ăsta alertele fără lovitură vin fără sunet */
  quietHours: { enabled: boolean; from: number; to: number }
  /** în Parcare linkul Live (video la cerere) intră în alerte, chiar dacă Live e oprit în rest */
  liveLink: boolean
  /** butonul Parcare: dacă reiei condusul în atâtea minute, călătoria continuă (oprirea e o pauză) */
  resumeMin: number
  /** la condus, după atâtea minute pe loc se trece singur pe Parcare; 0 = niciodată */
  autoMin: number
  /** cât loc au clipurile din parcare; peste, cele mai vechi se șterg singure */
  maxGb: number
  /** migrarea la alertele „inteligente” (presenceSec 5 -> 8) s-a făcut */
  alertsV2?: boolean
}

export interface TelegramSettings {
  enabled: boolean
  /** token-ul botului de la @BotFather; stă doar pe telefon */
  token: string
  /** chatId detectat automat sau pus de mână */
  chatId: string
  /** trimite și clipul, nu doar mesajul */
  sendVideo: boolean
  /** alertă la impact (detecția din accelerometru) */
  onImpact: boolean
  /**
   * impactul / frâna bruscă din MERS pe Telegram (implicit nu: gropile și frânele dădeau alerte „din
   * senin”); accidentul probabil (g mare + oprire) pleacă oricum, sub „Alertă la impact”
   */
  impactWhileDriving: boolean
  /** alertă și la salvare manuală (tap / buton) */
  onManualSave: boolean
  /** ce alte evenimente pleacă pe Telegram (impactul și salvarea manuală au comutatoarele de mai sus) */
  events: Record<TelegramEvent, boolean>
  /** ora (0–23) la care pleacă rezumatul zilei, dacă e bifat */
  dailyHour: number
  /** informările (rezumate, GPS, motor) vin fără sunet; alertele (impact, parcare, baterie) cu sunet */
  silentInfo: boolean
  /** adresa (geocodare inversă), viteza, bateria, temperatura și spațiul liber în fiecare alertă */
  richDetails: boolean
}

/** Evenimentele care pot pleca pe Telegram, pe lângă impact / salvare manuală. */
export type TelegramEvent =
  | 'parking'
  | 'recStopped'
  | 'thermal'
  | 'storage'
  | 'gpsLost'
  | 'power'
  | 'battery'
  | 'engine'
  | 'trip'
  | 'daily'
  | 'appStart'
  | 'obd'

/** Adaptorul OBD-II (ELM327) și profilurile mașinilor. */
/** Valorile panoului de senzori care apare cu camera oprită, în ordinea de pe ecran. */
export type DashTile = 'speed' | 'compass' | 'altitude' | 'slope' | 'gforce' | 'tilt' | 'trip' | 'average' | 'gps' | 'phone' | 'storage' | 'clock'

export type CameraOffView = 'map' | 'dash' | 'obd'

export interface CameraOffSettings {
  /** camera oprită din butonul ei; rămâne așa și după redeschiderea aplicației */
  off: boolean
  /** harta offroad (dacă nu are de unde veni, tot panoul), panoul cu senzori sau bordul OBD (fără mașină conectată: harta) */
  view: CameraOffView
  /** ce s-a pornit / oprit de mână; restul rămân ca la început */
  tiles: Partial<Record<DashTile, boolean>>
  /** valorile OBD din panou; se văd și se aleg doar cu OBD pornit */
  obdKeys: ObdKey[]
  /** ordinea casetelor (`obd:rpm` pentru valorile mașinii); cele care lipsesc vin la sfârșit */
  order: string[]
  /** viteza stă jos (în lat: în dreapta) */
  speedEnd: boolean
}

export interface ObdSettings {
  enabled: boolean
  /** adresa adaptorului și tipul legăturii; '' = niciunul ales */
  address: string
  name: string
  transport: 'classic' | 'ble'
  /** se conectează singur când pornește aplicația / revine adaptorul */
  autoConnect: boolean
  /** valorile OBD în HUD (doar cele pe care mașina chiar le are) */
  showInHud: boolean
  /** alertă pe ecran + Telegram sub tensiunea asta în parcare (V); 0 = oprit */
  lowVoltage: number
  /** citește codurile de eroare la conectare și anunță dacă apar unele noi */
  checkDtc: boolean
  /** problemele motorului (coduri + praguri live) pe ecranul camerei, cu recomandare și 5 bipuri la cele grave */
  engineAlerts: boolean
  /** bipurile grave (Oprește acum) se aud și cu butonul Alerte oprit */
  criticalBeepsOverMute: boolean
  /** id-ul profilului ales pentru mașina curentă (detectat după VIN când se poate) */
  activeCarId: string
  cars: ObdCarProfile[]
  /** valorile alese pentru widgeturile de pe ecranul principal (0–4, în ordinea afișării) */
  hudKeys: ObdKey[]
  /** cum arată widgeturile: cifre, indicatoare (arc) sau bare */
  widgetStyle: 'numbers' | 'gauges' | 'bars'
  /** unde stau pe ecranul principal */
  widgetPos: 'top' | 'left' | 'right'
  /** tema indicatoarelor (ecranul OBD + widgeturi) */
  gaugeTheme: GaugeTheme
  /**
   * temele noi (cu panouri sau ceasuri jos): ce arată zona de jos cât OBD-ul trimite date. auto = valorile OBD
   * în locul busolei, călătoriei și stării; info = rămân panourile obișnuite
   */
  deck: 'auto' | 'info'
  /** câte valori OBD încap în zona de jos */
  deckCount: 4 | 6 | 8
  /** fereastra graficelor de pe ecranul OBD, minute */
  chartMin: number
}

export type GaugeTheme = 'neon' | 'sport' | 'classic' | 'minimal'

export interface ObdCarProfile {
  id: string
  name: string
  /** VIN-ul citit (mod 09), dacă mașina îl dă */
  vin?: string
  /** protocolul raportat de adaptor (ATDPN / ATDP) */
  protocol?: string
  /** PID-urile mod 01 pe care mașina zice că le are (din 0100/0120/…), hex „0C”, „0D”… */
  pids: string[]
  /** combustibilul mașinii */
  fuel: 'petrol' | 'diesel' | 'ev' | 'unknown'
  /** ultima dată când s-a conectat */
  lastSeen?: number
  /** mașina are gateway de securitate (SGW): răspunde doar la câteva PID-uri mod 01 */
  gateway?: boolean
  /** adaptorul nu suportă cereri cu mai multe PID-uri pe mașina asta (ținut minte între sesiuni) */
  noMultiPid?: boolean
}

/** compensarea de expunere a modului Noapte: +1 EV dă o imagine clar mai luminoasă, fără să ardă farurile */
export const NIGHT_EXPOSURE = 1

/**
 * Zi și Noapte sunt același mod de condus, diferă doar imaginea (expunere, low light boost) și
 * ecranul (luminozitate, ecran negru). Restul (sunet, rezoluție, cameră, segment, impact) e comun:
 * schimbat la unul se schimbă și la celălalt, ca trecerea automată pe Noapte să nu-ți strice setările.
 */
export const DAY_NIGHT_SHARED = ['cameraKey', 'videoResolution', 'segmentSec', 'recordAudio', 'impactSensitivity'] as const
export const isDayNight = (id: string) => id === 'zi' || id === 'noapte'
export function sharedOf(m: Partial<Mode>): Partial<Mode> {
  const out: Partial<Mode> = {}
  for (const k of DAY_NIGHT_SHARED) if (m[k] !== undefined) (out as Record<string, unknown>)[k] = m[k]
  return out
}

const uid = () => Math.random().toString(36).slice(2, 10)

export const defaultModes = (): Mode[] => [
  {
    id: 'zi',
    name: 'Zi', // i18n-ignore: tradus la afișare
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
    id: 'noapte', // i18n-ignore
    name: 'Noapte', // i18n-ignore: tradus la afișare
    brightness: null,
    blackScreenAfterSec: 30,
    cameraKey: '',
    videoResolution: 'max',
    segmentSec: 180,
    recordAudio: true,
    exposure: NIGHT_EXPOSURE,
    lowLightBoost: true,
    impactSensitivity: 2,
    isParking: false,
  },
  {
    id: 'parcare', // i18n-ignore
    name: 'Parcare', // i18n-ignore: tradus la afișare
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
  loopGb4k: 16,
  loopGb1080: 8,
  postEventSec: 15,
  tapToSave: true,
  doubleTapShot: true,
  tapWindowMs: 350,
  showSpeed: true,
  showGForce: true,
  hudTextOnly: false,
  zoomButtons: true,
  zoom: {},
  showGps: true,
  speedUnit: 'kmh',
  photoMaxResolution: true,
  highResCodecs: false,
  videoBitrate: 'auto',
  permissionsAsked: false,
  storageLocation: 'internal',
  // pe iOS clipurile stau în aplicație (și în Fișiere → IronGate Drive); galeria e doar la cerere
  copyToGallery: Platform.OS !== 'ios',
  orientation: 'auto',
  uiTheme: 'frost',
  topBar: 'collapsed',
  // instalare nouă: tot ce au panourile de jos (presetul Telemetry)
  hudPreset: 'telemetry',
  hudCompact: false,
  obdHudMax: null,
  quickCollapsed: false,
  telegram: {
    enabled: false,
    token: '',
    chatId: '',
    sendVideo: true,
    onImpact: true,
    impactWhileDriving: false,
    onManualSave: false,
    events: {
      parking: true,
      recStopped: true,
      thermal: true,
      storage: true,
      gpsLost: true,
      power: true,
      battery: true,
      engine: true,
      trip: true,
      daily: true,
      appStart: false,
      obd: true,
    },
    dailyHour: 21,
    silentInfo: true,
    richDetails: true,
  },
  // pe Android sub 10, re-encodarea (ștampila) și analiza de cadre (parcare) pornesc oprite
  // overlay-ul se alege la export; arderea automată la salvare e opțională (oprită implicit)
  stampVideo: false,
  minFreeGb: 2,
  speedAlertKmh: 0,
  hardBrakeSensitivity: 2,
  tripSummary: true,
  autoNight: true,
  batterySaver: { enabled: true, afterSec: 30, brightness: 0.3 },
  autoRecord: { onCharger: false, onBluetooth: false, btDevice: '', stopOnDisconnect: true, graceSec: 10 },
  parking: {
    detection: true,
    presenceSec: 8,
    recordSec: 60,
    sensitivity: 2,
    motion: true,
    alertCooldownMin: 10,
    alertFar: false,
    quietHours: { enabled: false, from: 23, to: 6 },
    liveLink: false,
    resumeMin: 20,
    autoMin: 5,
    maxGb: 5,
    alertsV2: true,
  },
  alertsMuted: false,
  fatigue: { enabled: true, afterMin: 120, agitation: true },
  signs: { enabled: false, inStamp: true, limitAlert: true, limitTolerance: 5 },
  speedMap: { enabled: true, alert: true, useEstimated: true },
  overlay: {
    speed: true,
    speedLimit: true,
    position: true,
    altitude: true,
    grade: true,
    heading: true,
    gforce: true,
    street: false,
    signs: true,
    telegram: true,
    obd: true,
  },
  photoOverlay: { enabled: false, speed: true, location: true, details: false, street: false, signs: true, obd: true },
  tripStats: { drivingEvents: true, overLimit: true, elevation: true, score: true },
  plates: { save: false, autoOnSave: false, blurOutgoing: true },
  thermal: {
    enabled: true,
    pauseSigns: true,
    lowerLoad: true,
    stopAtCritical: true,
    resumeWhenCool: true,
    warmC: 45,
    earlyWarning: true,
  },
  journal: { enabled: true, route: true, temps: true, plates: true, keepDays: 90 },
  privacy: { rawTelemetryDays: 30, platesDays: 7, driveDays: 0, integrity: true, muteExports: false, liveObd: true, liveTelemetry: true },
  drive: { autoBackup: true, clientId: '', clientSecret: '', refreshToken: '', nativeLinked: false, account: '', maxGb: 10, deleteLocal: false, publicLinks: false },
  // la o instalare nouă nu pleacă nimic din telefon până nu cere omul (vezi liveAsk)
  live: { enabled: false, whileDriving: false, videoWhileDriving: true, port: 8080, key: '', fps: 3, telegramLocation: true, tunnel: false },
  surveillance: {
    enabled: false,
    speedKmh: 0,
    speedHoldSec: 10,
    zoneOn: false,
    zoneLat: null,
    zoneLon: null,
    zoneKm: 30,
    harsh: true,
    impact: true,
    report: true,
    liveLocation: true,
    video: true,
  },
  exposureCtl: { comp: null, roadMetering: true, skyGuard: true, hdrVideo: false },
  sensors: {
    motionEvents: true,
    potholes: true,
    potholeSensitivity: 2,
    accident: true,
    barometer: true,
    compass: true,
    lightExposure: true,
    // pe telefoanele vechi stabilizarea mai adaugă o trecere prin GPU la 4K: pornită doar pe Android 10+
    stabilization: !IS_OLD_ANDROID,
    telemetry: true,
    liveTelemetry: true,
    horizon: 'auto',
  },
  nav: { voice: true, sights: true },
  offroad: { enabled: false, phoneIn: 'mount', vehicle: { id: null, color: 'silver', drive: null }, show: { tilt: true, altitude: true, speed: true, distance: true, climb: true, obd: true }, tiles: {}, car: {}, center: 'camera', mapTheme: 'auto', map3d: true, mapView: { zoom: null, zoom3d: null, tilt: null, north: false }, chartMin: 5, autoTrack: true, obstacleAlerts: true, obstacleM: 100, tiltAlerts: true, tiltSound: false, rollLimit: 30, pitchLimit: 35, fourByFour: true, zero: null, zeros: [] },
  devOverlay: true,
  obd: {
    enabled: false,
    address: '',
    name: '',
    transport: 'classic',
    autoConnect: true,
    showInHud: true,
    lowVoltage: 11.9,
    checkDtc: true,
    engineAlerts: true,
    criticalBeepsOverMute: true,
    activeCarId: '',
    cars: [],
    hudKeys: ['rpm', 'coolant', 'adapterVoltage'],
    widgetStyle: 'gauges',
    widgetPos: 'top',
    gaugeTheme: 'neon',
    deck: 'auto',
    deckCount: 6,
    chartMin: 2,
  },
  gopro: { enabled: false, address: '', name: '', ssid: '', password: '', preview: true, res: 'camera', fps: 'camera', loop: 'app', copy: 'saved' },
  miniMap: false,
  cameraOff: { off: false, view: 'map', tiles: {}, obdKeys: ['rpm', 'coolant', 'fuelLevel', 'load'], order: [], speedEnd: false },
  keepScreenOn: true,
  overlayMigrated: true,
  thermalMigrated: true,
  orientationMigrated: true,
  galleryMigrated: true,
  driveMigrated: true,
  deckMigrated: true,
  nightSynced: true,
  autoExposureMigrated: true,
})

export const newMode = (from?: Mode): Mode => ({
  ...(from ?? defaultModes()[0]),
  id: uid(),
  // numele afișat îl pune SettingsScreen în limba aleasă
  name: from ? `${from.name} (copie)` : 'Mod nou', // i18n-ignore
})

export const activeMode = (s: AppSettings): Mode =>
  s.modes.find((m) => m.id === s.activeModeId) ?? s.modes[0]

// ---- persistență: un JSON în directorul documentelor aplicației ----

const file = new File(Paths.document, 'settings.json')
/** copie de rezervă: dacă aplicația e oprită fix în timpul scrierii, settings.json poate rămâne
 * gol sau tăiat; atunci citim copia și nu mai pornim cu setările implicite (pierdeai tot layout-ul) */
const backup = new File(Paths.document, 'settings.bak.json')

function readParsed(): Partial<AppSettings> | null {
  for (const f of [file, backup]) {
    try {
      if (!f.exists) continue
      const v = JSON.parse(f.textSync())
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Partial<AppSettings>
    } catch {
      // stricat: încercăm copia
    }
  }
  return null
}

/**
 * Din Offroad nu se intră în Parcare, oricine ar cere-o. O schimbare de mod se anulează; dacă Offroad a
 * pornit din Parcare, se trece pe un mod de condus.
 */
function withoutOffroadParking(next: AppSettings, prev: AppSettings): AppSettings {
  const parking = (id: string) => !!next.modes.find((m) => m.id === id)?.isParking
  if (!next.offroad.enabled || !parking(next.activeModeId)) return next
  const back = parking(prev.activeModeId) ? next.modes.find((m) => !m.isParking)?.id : prev.activeModeId
  // fără niciun mod de condus nu avem unde trece
  return back ? { ...next, activeModeId: back } : next
}

/** cum pornea Live până la build 135 */
const LIVE_BEFORE = { enabled: true, tunnel: true }

function load(): AppSettings {
  try {
    const parsed = readParsed()
    if (!parsed) return defaultSettings()
    const merged: AppSettings = { ...defaultSettings(), ...parsed }
    const d = defaultSettings()
    merged.telegram = { ...d.telegram, ...(parsed.telegram ?? {}) }
    merged.telegram.events = { ...d.telegram.events, ...(parsed.telegram?.events ?? {}) }
    merged.obd = { ...d.obd, ...(parsed.obd ?? {}) }
    merged.cameraOff = { ...d.cameraOff, ...(parsed.cameraOff ?? {}) }
    merged.gopro = { ...d.gopro, ...(parsed.gopro ?? {}) }
    merged.batterySaver = { ...d.batterySaver, ...(parsed.batterySaver ?? {}) }
    merged.autoRecord = { ...d.autoRecord, ...(parsed.autoRecord ?? {}) }
    merged.parking = { ...d.parking, liveLink: true, ...(parsed.parking ?? {}) }
    merged.parking.quietHours = { ...d.parking.quietHours, ...(parsed.parking?.quietHours ?? {}) }
    // alertele noi: „prezența” înseamnă acum cineva LÂNGĂ mașină; 3–5 s prindea și trecătorii (o dată)
    if (!parsed.parking?.alertsV2) {
      if (merged.parking.presenceSec < 8) merged.parking.presenceSec = 8
      merged.parking.alertsV2 = true
    }
    merged.fatigue = { ...d.fatigue, ...(parsed.fatigue ?? {}) }
    merged.signs = { ...d.signs, ...(parsed.signs ?? {}) }
    merged.speedMap = { ...d.speedMap, ...(parsed.speedMap ?? {}) }
    merged.overlay = { ...d.overlay, ...(parsed.overlay ?? {}) }
    merged.photoOverlay = { ...d.photoOverlay, ...(parsed.photoOverlay ?? {}) }
    merged.tripStats = { ...d.tripStats, ...(parsed.tripStats ?? {}) }
    merged.plates = { ...d.plates, ...(parsed.plates ?? {}) }
    merged.thermal = { ...d.thermal, ...(parsed.thermal ?? {}) }
    merged.journal = { ...d.journal, ...(parsed.journal ?? {}) }
    merged.privacy = { ...d.privacy, ...(parsed.privacy ?? {}) }
    merged.sensors = { ...d.sensors, ...(parsed.sensors ?? {}) }
    merged.offroad = { ...d.offroad, ...(parsed.offroad ?? {}) }
    merged.nav = { ...d.nav, ...(parsed.nav ?? {}) }
    merged.offroad.vehicle = { ...d.offroad.vehicle, ...(parsed.offroad?.vehicle ?? {}) }
    merged.offroad.mapView = { ...d.offroad.mapView, ...(parsed.offroad?.mapView ?? {}) }
    merged.offroad.show = { ...d.offroad.show, ...(parsed.offroad?.show ?? {}) }
    merged.exposureCtl = { ...d.exposureCtl, ...(parsed.exposureCtl ?? {}) }
    // cine folosea deja aplicația rămâne cu Live pornit, cum era înainte să devină oprit din start
    merged.live = { ...d.live, ...LIVE_BEFORE, ...(parsed.live ?? {}) }
    // linkul fix prin Cloudflare a fost scos: ce a rămas din el nu se mai păstrează
    for (const k of ['relayUrl', 'relayId', 'relaySecret', 'relayVersion']) delete (merged.live as unknown as Record<string, unknown>)[k]
    merged.surveillance = { ...d.surveillance, ...(parsed.surveillance ?? {}) }
    merged.drive = { ...d.drive, ...(parsed.drive ?? {}) }
    merged.zoom = { ...(parsed.zoom ?? {}) }
    // overlay-ul se alege acum la export: clipurile salvate rămân curate (o singură dată, la upgrade)
    // landscape-ul fix implicit bloca rotirea pe telefoanele noi (Note 8, Moto G04): trecem pe automat, o dată
    if (!parsed.orientationMigrated) {
      if (merged.orientation === 'landscape') merged.orientation = 'auto'
      merged.orientationMigrated = true
    }
    // iOS: până acum fiecare clip salvat se copia și în Poze; de acum e opțiune, pornită doar manual
    if (!parsed.galleryMigrated) {
      if (Platform.OS === 'ios') merged.copyToGallery = false
      merged.galleryMigrated = true
    }
    if (!parsed.driveMigrated) {
      merged.uiTheme = 'drive'
      merged.driveMigrated = true
    }
    // pragurile termice vechi (42 °C + stările Samsung de la ~39 °C) reduceau totul la cald: o dată, 45 °C
    if (!parsed.thermalMigrated) {
      merged.thermal = { ...merged.thermal, warmC: d.thermal.warmC }
      delete (merged.thermal as unknown as Record<string, unknown>).hotC
      delete (merged.thermal as unknown as Record<string, unknown>).criticalC
      merged.thermalMigrated = true
    }
    // presetul HUD a apărut după: cine avea deja aplicația rămâne pe ce își alesese (Custom),
    // cu afișajul de până acum (stare completă, toate widgeturile OBD, Parcare / Alerte separate)
    if (parsed.hudPreset == null) {
      merged.hudPreset = 'custom'
      merged.hudCompact = false
      merged.obdHudMax = null
      merged.quickCollapsed = false
      merged.showGForce = parsed.showGForce ?? true
      merged.showGps = parsed.showGps ?? true
    }
    // temele noi, o dată (cele vechi rămân de ales); panourile de jos au nevoie de forța g și coordonate
    if (!parsed.deckMigrated) {
      merged.uiTheme = 'frost'
      merged.showGForce = true
      merged.showGps = true
      merged.hudPreset = 'custom'
      merged.deckMigrated = true
    }
    // bordul Cockpit a fost înlocuit de Carbon
    if ((merged.uiTheme as string) === 'cockpit') merged.uiTheme = 'carbon'
    if (!parsed.overlayMigrated) {
      merged.stampVideo = false
      merged.overlayMigrated = true
    }
    // modurile salvate pot fi dintr-o versiune mai veche: completăm câmpurile noi
    merged.modes = (merged.modes?.length ? merged.modes : defaultModes()).map((m) => ({
      ...defaultModes()[0],
      ...m,
      isParking: m.isParking ?? m.id === 'parcare',
    }))
    // o dată: Noapte preia de la Zi sunetul, rezoluția, camera etc. și primește expunerea nouă
    // (doar dacă era încă cea veche implicită, +0,7 EV; o valoare aleasă de mână rămâne)
    if (!parsed.nightSynced) {
      const day = merged.modes.find((m) => m.id === 'zi')
      merged.modes = merged.modes.map((m) =>
        m.id === 'noapte'
          ? { ...m, ...(day && !day.isParking ? sharedOf(day) : {}), exposure: m.exposure === 0.7 ? NIGHT_EXPOSURE : m.exposure }
          : m,
      )
      merged.nightSynced = true
    }
    // o dată: la condus ecranul rămâne la luminozitatea telefonului, ziua și noaptea
    if (!parsed.brightMigrated) {
      merged.modes = merged.modes.map((m) => (isDayNight(m.id) ? { ...m, brightness: null } : m))
      merged.keepScreenOn = true
      merged.brightMigrated = true
    }
    if (!parsed.autoExposureMigrated) {
      merged.exposureCtl = { ...merged.exposureCtl, comp: null }
      merged.autoExposureMigrated = true
    }
    return withoutOffroadParking(merged, merged)
  } catch {
    return defaultSettings()
  }
}

// secretele stau în Keychain / Keystore, nu în settings.json (vezi secrets.ts)
const vault = createVault({ get: getSecureValue, set: setSecureValue, remove: deleteSecureValue })

function writeFiles(json: string) {
  // întâi copia, apoi fișierul principal: oricând s-ar opri aplicația, unul din ele e întreg
  backup.writeSync(json)
  file.writeSync(json)
}

/** true dacă fișierul are secrete în clar (sau e stricat și nu putem ști) */
function exposesSecrets(f: File): boolean {
  if (!f.exists) return false
  try {
    return hasSecrets(JSON.parse(f.textSync()))
  } catch {
    return true
  }
}

function loadWithSecrets(): AppSettings {
  try {
    if (!file.exists && !backup.exists) vault.clear()
  } catch {}
  const full = vault.load(load())
  try {
    // versiunile vechi le scriau în clar: rescriem ambele fișiere fără ele, restul rămâne neatins
    if (exposesSecrets(file) || exposesSecrets(backup)) {
      const parsed = readParsed()
      if (parsed) writeFiles(JSON.stringify(vault.strip(parsed)))
    }
  } catch (e) {
    console.warn('Secretele nu au putut fi scoase din settings.json', e)
  }
  return full
}

let state: AppSettings = loadWithSecrets()
const listeners = new Set<() => void>()

export function getSettings(): AppSettings {
  return state
}

export function updateSettings(fn: (s: AppSettings) => AppSettings) {
  const prev = state
  let next = withoutOffroadParking(fn(state), prev)
  // un toggle din preset schimbat de mână (presetul în sine neschimbat) => Custom
  if (next.hudPreset !== 'custom' && next.hudPreset === prev.hudPreset && !matchesPreset(next, next.hudPreset)) {
    next = { ...next, hudPreset: 'custom' }
  }
  logSettingsChange(prev, next)
  state = next
  const json = JSON.stringify(vault.save(state))
  try {
    writeFiles(json)
  } catch (e) {
    console.warn('Setările nu au putut fi salvate', e)
  }
  listeners.forEach((l) => l())
}

export function updateMode(id: string, patch: Partial<Mode>) {
  // la Zi / Noapte setările comune merg pe amândouă (vezi DAY_NIGHT_SHARED)
  const shared = isDayNight(id) ? sharedOf(patch) : {}
  updateSettings((s) => ({
    ...s,
    modes: s.modes.map((m) =>
      m.id === id ? { ...m, ...patch } : isDayNight(m.id) && !m.isParking ? { ...m, ...shared } : m,
    ),
  }))
}

export function subscribeSettings(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(subscribeSettings, () => state)
}
