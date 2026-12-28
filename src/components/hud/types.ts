import type { ExposureProps } from '../ExposureControl'
import type { ReactNode } from 'react'
import type { EdgeInsets } from 'react-native-safe-area-context'
import type { GForce } from '../../hooks/useGForce'
import type { GpsFix } from '../../hooks/useLocation'
import type { ObdKey } from '../../lib/obd/pids'

/** O stare de arătat printre pastilele HUD-ului. Nu se desenează separat peste ecran: ar acoperi butoane. */
export interface HudNote {
  key: string
  color: string
  text: string
  onPress?: () => void
}

/** Tot ce afișează interfața de deasupra camerei; temele decid doar cum arată. */
export interface HudProps {
  /** semnele recunoscute, mici, lângă viteză (null = nimic) */
  signs?: ReactNode
  portrait: boolean
  insets: EdgeInsets
  isRecording: boolean
  /** se înregistrează doar drumul, cu camera oprită */
  noVideo?: boolean
  /** „02:41” */
  elapsed: string
  /** secunde rămase din salvarea în curs, sau null */
  savingLeft: number | null
  modeName: string
  camLabel: string
  resLabel: string
  onMode: () => void
  onCamera: () => void
  onRes: () => void
  /** „SD · 41 GB” sau „Intern · 12 GB” */
  storageLabel: string
  telegramOn: boolean
  /** null = ascuns din setări */
  speed: string | null
  speedUnit: string
  /** undefined = ascuns din setări; null = încă nu avem date */
  gforce: GForce | null | undefined
  gThreshold: number
  /**
   * starea salvării automate în repaus („Salvare auto ≥1,5 g” / „Salvare auto oprită”), sau, timp de
   * 10 s după un impact real, severitatea lui („Impact · Mediu · 2.6 g”). NU e o severitate în repaus.
   */
  sensitivityLabel: string
  onSensitivity: () => void
  gps: GpsFix | null | undefined
  /** fără fix GPS de cel puțin 30 s (la pornire e normal să caute, nu alarmăm) */
  gpsStale?: boolean
  onRecord: () => void
  onPhoto: () => void
  /** camera oprită din buton (în orice mod); același buton o pornește */
  cameraOff: boolean
  onCameraPower: () => void
  /** meniul (hamburger) cu toate setările */
  onSettings: () => void
  /** panoul de acces rapid (microfon, alerte, ce apare pe ecran, temă…) */
  onQuick: () => void
  /** widgeturile OBD pe ecran: true/false; null = OBD oprit, fără buton */
  obdOn: boolean | null
  /** modul parcare: „supraveghere”, „mișcare 3s”, „înregistrez” etc.; null = nu suntem în parcare */
  parkingState: string | null
  /** semnele care nu merg, cineva se uită Live etc. */
  notes?: readonly HudNote[]
  /** limita de viteză setată (km/h sau mph, cum e afișajul); 0 = fără */
  speedLimit: number
  speedOver: boolean
  /** culoarea vitezei: undefined = sub limită (culoarea temei); galben → roșu (+50 km/h) peste limită */
  speedColor?: string
  /** busolă / pantă / altitudine din senzori, ex. „NE 45° · ↗ 6% · 312 m”; null = ascuns */
  compass?: string | null
  /** valorile OBD-II alese pentru widgeturile de pe ecranul principal; null = ascunse */
  obdKeys?: readonly ObdKey[] | null
  /** deschide ecranul OBD (graficele) */
  onObd?: () => void
  /** butoanele Parcare / Alerte (modul doar text) */
  quick?: ReactNode
  /** treptele de zoom  */
  zoom?: ReactNode
  /** pastila de expunere: lângă zoom în landscape, sus în portret; null = ascunsă */
  exposure?: ExposureProps | null
  /** cardul problemei de motor, desenat în slotul de alertă când e rândul lui */
  engineAlert?: ReactNode
  /** harta mică și butonul ei; null = fără buton (parcare, camera oprită) */
  map?: HudMap | null
  /** datele brute pentru temele cu panouri jos și cu ceasuri, care își desenează singure butoanele */
  deck?: DeckData
  /** obiectivul de pe ecran, pentru overlay-ul așezat pe imagine; null = nu știm încă */
  optics?: Optics | null
}

/** Cum se vede drumul pe ecran: din astea iese câte puncte are un grad. */
export interface Optics {
  /** latura lungă împărțită la cea scurtă, la imaginea filmată */
  aspect: number
  /** zoom-ul afișat („0,5×”, „1×”) */
  zoom: number
  /** obiectiv ales separat, nu prin zoom */
  lens?: string
  /** privește drumul, nu în mașină */
  road: boolean
}

export interface HudMap {
  on: boolean
  onToggle: () => void
  /** mutată cu degetul: stă peste temă, care nu-i mai ține loc */
  moved: boolean
  /** locul hărții, la mărimea pe care o are loc tema */
  view: (width: number, height: number) => ReactNode
}

export interface DeckData {
  /** direcția (grade), altitudinea (m) și panta (%); null = nu știm */
  heading: number | null
  /** direcția: din GPS în mers, din magnetometru pe loc */
  headingSrc?: 'gps' | 'mag' | null
  /** viteza GPS, m/s */
  speedMs?: number | null
  /** limita drumului sau alerta fixă, în unitatea afișată; 0 = fără. Spre deosebire de speedLimit, rămâne și când se vede semnul. */
  limit?: number
  altitude: number | null
  grade: number | null
  micOn: boolean
  onMic: () => void
  /** detecția de impact e pornită în modul curent */
  impactOn: boolean
  parking: boolean
  /** minute în care reluarea continuă aceeași călătorie; null = fără pauză */
  resumeLeftMin: number | null
  muted: boolean
  agitated: boolean
  surveillance: boolean
  /** lipsește în Offroad: de acolo nu se intră în Parcare */
  onPark?: () => void
  onResume: () => void
  onToggleAlerts: () => void
}

/** Mărimea hărții mici într-un loc liber de w × h: jos în stânga, fără să ia tot locul. */
export function miniMapSize(w: number, h: number, portrait: boolean, k = 1) {
  const height = Math.round(portrait ? Math.min(150 * k, w * 0.42, h * 0.45) : Math.min(132 * k, h * 0.62))
  return height < 50 ? null : { width: Math.round(portrait ? height : Math.min(height * 1.35, w * 0.4)), height }
}

/** valoare care lipsește (fără măsurătoare): niciodată 0 */
export const NA = '—' // i18n-ignore

/** forța g afișată: „—” până la primul eșantion */
export const gText = (v: number | null | undefined) => (v == null ? NA : v.toFixed(2))

export const gRatio = (p: HudProps) => {
  const g = p.gforce?.g ?? 0
  return Math.min(1, p.gThreshold > 0 ? g / p.gThreshold : g / 3)
}

export const gColor = (ratio: number, ok = '#34c759') => (ratio > 0.8 ? '#ff3b30' : ratio > 0.5 ? '#ffcc00' : ok)
