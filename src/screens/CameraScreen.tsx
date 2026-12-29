import { Ionicons } from '@expo/vector-icons'
import { useKeepAwake } from 'expo-keep-awake'
import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, AppState, Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import * as Location from 'expo-location'
import { callback } from 'react-native-nitro-modules'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  CommonResolutions,
  CommonDynamicRanges,
  NativePreviewView,
  type PreviewView,
  type Size,
  useCameraDevices,
  useMicrophonePermission,
  usePhotoOutput,
  VisionCamera,
} from 'react-native-vision-camera'
import { hudScale, LiveHud, pipFrame, textScale } from '../components/hud'
import { SKINS } from '../components/hud/deck/skins'
import { TripCard, WarningBanner } from '../components/TripCard'
import { hasZoom, ZoomButtons, ZoomTapLayer, type ZoomRange } from '../components/ZoomControl'
import { useAutoNight, useSunDark } from '../hooks/useAutoNight'
import { useHardBrake } from '../hooks/useHardBrake'
import { useDrivingSensors } from '../hooks/useDrivingSensors'
import { useLightExposure } from '../hooks/useLightExposure'
import { useSkyGuard } from '../hooks/useSkyGuard'
import { ROAD_ZONE } from '../lib/exposure'
import { compassText, useOrientationSensors } from '../hooks/useOrientationSensors'
import { useParkingMotion } from '../hooks/useParkingMotion'
import { linkLines, markLiveLinkSent, useLive, useLiveLinkNotice } from '../hooks/useLive'
import type { PublicLink } from '../lib/publicLinks'
import { useSurveillance } from '../hooks/useSurveillance'
import { sendSurveillanceReport } from '../lib/surveillanceReport'
import { engineIssues } from '../lib/obd/engineHealth'
import type { GpsFix } from '../hooks/useLocation'
import { addPothole, potholeLevel, POTHOLE_LABELS } from '../lib/potholes'
import { useStartupCheck } from '../hooks/useStartupCheck'
import {
  endTrip,
  pauseTrip,
  resumeTrip,
  setTripSensorEvents,
  setTripAside, setTripScore,
  startTrip,
  takeTripBack,
  tripActive,
  tripFilmed,
  tripAgitated,
  tripDrivingFor,
  tripEvent,
  tripPausedAt,
  tripSample,
  tripSnapshot,
  tripTelegramText,
  type TripSummary,
} from '../lib/trip'
import { probing, setProbeCamera } from '../lib/probe'
import { markIdle, markWorking } from '../lib/lastRun'
import { dropOpenTrip, saveOpenTrip } from '../lib/tripRecovery'
import { QuickActions } from '../components/QuickActions'
import { QuickPanel } from '../components/QuickPanel'
import { MiniFloat, MiniSlot, useMiniMoved } from '../components/offroad/MiniFloat'
import { RoadMini, RoadWay, startWayBack } from '../components/offroad/RoadWay'
import { QuickPicker } from '../components/Overlay'
import { useDualPair } from '../hooks/useDualCamera'
import { type EngineConnection, useCameraEngine } from '../hooks/useCameraEngine'
import { usePipDrag } from '../hooks/usePipDrag'
import { useGLog } from '../hooks/useGLog'
import { attitudeGps } from '../lib/attitude'
import { takeHorizonRequest, vehicleFrame } from '../lib/telemetry'
import { HorizonLevel } from '../components/hud/HorizonLevel'
import { DevPanel } from '../components/hud/DevPanel'
import { useDevProbes } from '../hooks/useDevProbes'
import { devSet } from '../lib/devMetrics'
import { IMPACT_THRESHOLDS, useImpact } from '../hooks/useImpact'
import { CERTAIN_H } from '../lib/impactDetector'
import { useLocation } from '../hooks/useLocation'
import { useOffroad } from '../hooks/useOffroad'
import { useOffroadCare } from '../hooks/useOffroadCare'
import { currentGuide, currentTask, loadOffroad, setOffroad, stopBacktrack } from '../lib/offroad'
import { CameraOffDash, CameraOffMap, setOffView, useOffView } from '../components/CameraOff'
import { debugLog } from '../lib/debugLog'
import { errorText } from '../lib/share'
import { cameraIsOff, setCameraOff, useCameraOff } from '../lib/cameraPower'
import { cameraActions, type LensRect, setCameraLive, useLens } from '../lib/lens'
import { useMapSpeedLimit } from '../hooks/useMapSpeedLimit'
import { ensureSpeedMap } from '../lib/speedMap'
import { ROAD_CLASS_RO } from '../lib/speedMapCore'
import { useLoopRecorder } from '../hooks/useLoopRecorder'
import { useScreenBrightness } from '../hooks/useScreenBrightness'
import { useAutoRecord } from '../hooks/useAutoRecord'
import { useThermalGuard } from '../hooks/useThermalGuard'
import { batteryLow, batteryRefuses, useBatteryLow } from '../lib/battery'
import { RESUME_MS } from '../lib/parkingAutoCore'
import { askStop, cancelStop, stopAsked, stopNow } from '../lib/stopAsk'
import { journalClip, journalDuration, journalEnd, journalEvent, journalStart, setJournalAside, takeJournalBack } from '../lib/journal'
import '../lib/score'
import { DETECTION_KIND, isParkingReason, useParkingDetector } from '../hooks/useParkingDetector'
import { ParkingAlertPolicy, type ParkSignal } from '../lib/parkingAlerts'
import { beepSequence, softBeep, useSpeedAlert } from '../hooks/useSpeedAlert'
import { setEngineCriticalHandler } from '../lib/obd/engineHealth'
import { EngineAlert, useEngineAlertQueue } from '../components/obd/EngineAlert'
import { speedColor } from '../lib/speedColor'
import { useSignsAutoOff, useSignsLoad } from '../hooks/useSignsLoad'
import { useSignRecognizer, type RecognizedSign, type RoadContext } from '../hooks/useSignRecognizer'
import { useCountry } from '../hooks/useCountry'
import { shownLimit as pickLimit, zoneOfMap } from '../lib/limitDecider'
import type { HudNote } from '../components/hud/types'
import { SignBadge, SignChips, SignDiagLayer, type SignStatus } from '../components/SignBadge'
import { DEV_TOOLS, IS_OLD_ANDROID, SIGNS_SUPPORTED } from '../lib/device'
import { TurnTracker } from '../lib/signFilter'
import { checkPlatesModel } from '../lib/platesModel'
import { checkSignsModel, limitClassOf, SIGNS } from '../lib/signs'
import { captureScreen, getThermal, isPlugged, onQuickAction, setWidgetRecording, takePendingAction } from '../../modules/dashcam-storage/src'
import { File, Paths } from 'expo-file-system'
import { lastSample, pushSample } from '../lib/track'
import { scoreJournal } from '../lib/score'
import { judgedLimit } from '../lib/speedJudge'
import {
  cameraCycle,
  DUAL_KEY,
  listCameraOptions,
  RESOLUTION_PRESETS,
  resolveCameraOption,
  resolveVideoTarget,
  supportedPresets,
} from '../lib/cameras'
import { notify } from '../lib/events'
import { backgroundRuns, CAMERA_IN_BACKGROUND, useBackgroundOn } from '../lib/background'
import { useBackground } from '../hooks/useBackground'
import { clearAlert, hudAlert, parkingNote as parkingAlert } from '../lib/hudAlerts'
import { autoSaveLabel, HUD, num } from '../i18n/hud'
import { armCameraBoot, clearCameraBoot, takeRecoveredCamera } from '../lib/cameraBoot'
import { concurrentStreamLimit, dualUnsupportedReason, live } from '../../modules/dashcam-storage/src'
import { activeMode, getSettings, NIGHT_EXPOSURE, updateMode, updateSettings, useSettings, videoBitRate } from '../lib/settings'
import { hasBurnedOverlay, overlayAvailable, overlayCopy } from '../lib/stamp'
import { savePhotoMeta } from '../lib/photoMeta'
import { formatBytes, keepFile, noSpace, storageStatus, whenProcessed } from '../lib/storage'
import { telegramReady } from '../lib/telegram'
import { alertAsync, setTelegramLive, startTelegramQueue } from '../lib/telegramQueue'
import { useTelegramWatch } from '../hooks/useTelegramWatch'
import { useParkingAuto } from '../hooks/useParkingAuto'
import { obdKick, obdRestart, obdStop, obdSummaryLine, setObdAlertHandler } from '../lib/obd/obd'
import { t as tr, useLang, N_ } from '../i18n'

interface Props {
  /** ecranul de cameră e vizibil (nu suntem în setări / clipuri) */
  visible: boolean
  onOpenSettings: () => void
  /** deschide călătoria abia încheiată în Înregistrări → Călătorii */
  onOpenTrip: (start: number) => void
  /** ecranul Condus / Telemetrie */
  onOpenDrive?: () => void
  onOpenObd?: () => void
  onOpenOffroad?: () => void
  /** s-a cerut navigația din meniu: se deschide căutarea, apoi onNavOpened stinge cererea */
  openNav: boolean
  onNavOpened: () => void
}

/** „Impact: posibil accident …”, scris de detecția de accident */
const isAccidentReason = (reason: string) => /posibil accident|possible accident/.test(reason)

/**
 * Suprapunerea dintre segmente: următorul pornește cu 1 s înainte să se închidă cel curent. Pe iOS
 * output-ul AVAssetWriter acceptă două recordere în paralel. Pe Android o singură înregistrare CameraX
 * scrie în mai multe fișiere (LoopRecording.kt, patch), iar cel nou începe de la ultimul cadru-cheie.
 */
const OVERLAP_SEC = 1

/** peste viteza asta (GPS) un „incident de parcare” e de fapt mersul: fără alertă */
const PARK_MOVING_KMH = 8

/** ~0,12 biți/pixel la 30 fps: 720p ≈ 3,3 Mbps, 1080p ≈ 7,5 Mbps, 1440p ≈ 13 Mbps, 4K plafonat la 20 Mbps. */
function frontBitRate(t: { width: number; height: number }): number {
  return Math.round(Math.min(20_000_000, Math.max(2_000_000, t.width * t.height * 30 * 0.12)))
}

/**
 * Android sub 10 (ex. Note 8, Android 9) peste 1080p: bitrate fix ~0,14 biți/pixel, max 35 Mbps
 * (profilul camerei dădea ~48 Mbps la 4K, prea mult pentru encoderul / stocarea lor în buclă continuă).
 */
function oldAndroidBitRate(t: { width: number; height: number }): number {
  return Math.round(Math.min(35_000_000, Math.max(8_000_000, t.width * t.height * 30 * 0.14)))
}

/** cât durează clipul cu camera din față la un eveniment, pe telefoanele fără multi-cam */
const FRONT_SHOT_SEC = 10

/** în parcare, clipul trimis pe Telegram e o copie scurtă (720p) în jurul evenimentului */
// clipul trimis pe Telegram: scurt și ușor (15 s, 720p), la orice incident; pentru „live” merge linkul
const INCIDENT_TELEGRAM_SEC = 15
/** la intrarea în Parcare așteptăm atât linkul public Live (tunelul) înainte de primul mesaj */
const PARK_LINK_WAIT_MS = 40_000
const NO_SPACE = N_('Nu se filmează: telefonul nu mai are spațiu liber. Șterge din Clipuri sau din telefon.')
const cameraTaken = (e: string) => /already in use|max.*cameras?.*use/i.test(e)
/** erorile camerei, pe înțeles; restul rămân cum le spune sistemul */
const cameraWhy = (e: string) =>
  cameraTaken(e) ? tr('altă aplicație folosește camera') : /camera is disabled/i.test(e) ? tr('camera e blocată din setările telefonului') : e.split('\n')[0]
const clockHM = (t: number) => {
  const d = new Date(t)
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}
/** un gol în filmare, în Cronologie: de când până când și de ce */
const logGap = (since: number, why: string) =>
  journalEvent('stop', tr('Nu s-a filmat {from} – {to} ({dur}): {why}', { from: clockHM(since), to: clockHM(Date.now()), dur: journalDuration(Date.now() - since), why }), 1)
/** goluri mai scurte de atât (schimbarea camerei sau a rezoluției) nu merită un rând */
const GAP_TELL_MS = 15_000
/** cine a oprit filmarea; apare în Cronologie și în logul de debug */
const STOP_BY = {
  rec: N_('butonul REC'),
  widget: N_('widgetul sau scurtătura'),
  notification: N_('„Oprește” din notificare'),
  closed: N_('aplicația închisă din lista de recente'),
} as const
/** după o oprire automată, călătoria rămâne deschisă atât: dacă repornim în interval, continuă același drum */
const TRIP_RESUME_MS = 5 * 60_000

/** mesajele de Parcare / Alerte trec prin slotul de alertă (prioritate 40); fără el, toast */
const noOffroadParking = () => notify(tr('Din Offroad nu se intră în Parcare. Oprește întâi modul Offroad.'))
const parkingNote = (m: string, k: 'info' | 'error' = 'info') => parkingAlert(m, k, notify)

export function CameraScreen({ visible, onOpenSettings, onOpenTrip, onOpenDrive, onOpenObd, onOpenOffroad, openNav, onNavOpened }: Props) {
  useLang()
  useKeepAwake()
  const insets = useSafeAreaInsets()
  const { width: winW, height: winH } = useWindowDimensions()
  const portrait = winH > winW
  const settings = useSettings()
  // chenarul camerei din față (dual): poziția temei, mutabil cu degetul
  // pe tabletă HUD-ul crește; modul doar text se mărește cu totul în HudLayer, deci piesele lui rămân 1:1
  const hudK = (settings.hudTextOnly ? textScale : hudScale)(winW, winH)
  const partK = settings.hudTextOnly ? 1 : hudK
  const pipBase = pipFrame(portrait, insets, winW, hudK)
  const pipDrag = usePipDrag(pipBase, winW, winH, portrait)
  const { right: _pipRight, ...pipRest } = pipBase
  const pip = { ...pipRest, left: winW - pipBase.right - pipBase.width }
  const mode = activeMode(settings)
  const mic = useMicrophonePermission()
  // protecție termică pe temperatura reală (useThermalGuard): cald (45 °C) -> max 1080p, semne la 1/s,
  // ecran 30%; fierbinte -> semne oprite, ecran la minim; critic -> alertă; urgență -> oprire, repornire după răcire
  const thermal = useThermalGuard(settings.thermal)
  const thermalOn = settings.thermal.enabled && settings.thermal.lowerLoad
  // plafonul de 1080p se aplică abia după ce segmentul curent s-a închis (vezi „trecerea pe 1080p” mai jos)
  const [thermalHot, setThermalHot] = useState(false)

  // ---- cameră + rezoluție ----
  const devices = useCameraDevices()
  const options = useMemo(() => listCameraOptions(devices), [devices])
  const detectedPair = useDualPair()
  // telefonul zice că poate, dar sesiunea dublă pică la pornire (unele Android-uri vechi): renunțăm până la repornire
  const [dualFailed, setDualFailed] = useState(false)
  const dualPair = dualFailed ? null : detectedPair
  // modul dual cerut, dar telefonul nu-l suportă -> rămânem pe camera principală din spate
  const isDual = mode.cameraKey === DUAL_KEY && !!dualPair
  const frontOption = useMemo(() => options.find((o) => o.device.position === 'front'), [options])
  const [frontShot, setFrontShot] = useState<string | null>(null)
  // comanda de cameră de pe pagina Live (telefon cu o singură cameră): trece pe față / spate
  const [liveCam, setLiveCam] = useState<'back' | 'front' | null>(null)
  // fără multi-cam rămânem doar pe spate (Ionut, 2026-12-11: clipul scurt cu fața după impact n-are rost)
  const frontFallback = false
  const option = isDual
    ? undefined
    : frontShot && frontOption
      ? frontOption
      : liveCam === 'front' && frontOption
        ? frontOption
        : resolveCameraOption(options, mode.cameraKey)
  const device = isDual ? dualPair!.back : option?.device

  // Față + spate: pornim cu rezoluția aleasă (și 4K, dacă o au camerele). Telefonul garantează în
  // paralel doar până la limita din SCALER_MANDATORY_CONCURRENT_STREAM_COMBINATIONS; dacă sesiunea
  // nu pornește peste ea, coborâm pe rând: limita garantată, apoi presetările mai mici.
  const [dualCap, setDualCap] = useState<Size | null>(null)
  useEffect(() => setDualCap(null), [isDual, mode.videoResolution, dualPair?.back.id])
  const parkingDetect = settings.parking.detection
  const videoTarget = useMemo(() => {
    if (!device) return CommonResolutions.UHD_16_9
    let cap = isDual ? dualCap ?? undefined : undefined
    // telefonul e fierbinte: coborâm la cel mult 1080p până se răcește
    const hot = RESOLUTION_PRESETS[1].size
    if (thermalHot && (!cap || cap.width * cap.height > hot.width * hot.height)) cap = hot
    // parcare cu detecție pe Android 9 și mai vechi: preview + video + YUV de analiză peste 1080p nu e
    // o combinație garantată (sesiunea poate să nu pornească deloc), deci cel mult 1080p acolo
    if (mode.isParking && parkingDetect && IS_OLD_ANDROID && (!cap || cap.width * cap.height > hot.width * hot.height)) cap = hot
    return resolveVideoTarget(device, mode.videoResolution, cap)
  }, [device, mode.videoResolution, isDual, dualCap, thermalHot, mode.isParking, parkingDetect])
  // rezoluția fără plafonul de căldură (ca să știm dacă trecerea pe 1080p schimbă ceva)
  const coldTarget = useMemo(
    () => (device ? resolveVideoTarget(device, mode.videoResolution, isDual ? dualCap ?? undefined : undefined) : videoTarget),
    [device, mode.videoResolution, isDual, dualCap, videoTarget],
  )
  // limita buclei după rezoluția aleasă în mod (nu după cea redusă temporar de căldură, ca să nu ștergem clipuri 4K)
  const loopBytes = useMemo(() => {
    const chosen = device ? resolveVideoTarget(device, mode.videoResolution) : null
    const uhd = !!chosen && Math.min(chosen.width, chosen.height) > 1080
    return (uhd ? settings.loopGb4k : settings.loopGb1080) * 1024 ** 3
  }, [device, mode.videoResolution, settings.loopGb4k, settings.loopGb1080])
  // camera din față: aceeași alegere, dar nu peste spate și nu peste ce poate ea
  const frontTarget = useMemo(
    () => (isDual && dualPair ? resolveVideoTarget(dualPair.front, mode.videoResolution, videoTarget) : null),
    [isDual, dualPair, mode.videoResolution, videoTarget],
  )
  const stepDownDual = useCallback((): boolean => {
    if (!dualPair) return false
    const cur = videoTarget.width
    const limit = concurrentStreamLimit(dualPair.back.id)
    const smaller = [...RESOLUTION_PRESETS].reverse().filter((p) => p.size.width < cur)
    const next =
      (limit && limit.width < cur ? smaller.find((p) => p.size.width <= limit.width) : undefined) ?? smaller[0]
    if (!next) return false
    notify(tr('Față + spate nu pornește la {cur}p, se încearcă {label}', { cur, label: next.label }), 'info')
    setDualCap(next.size)
    return true
  }, [dualPair, videoTarget.width])
  const resolutionChoices = useMemo(() => {
    const ok = supportedPresets(device)
    return RESOLUTION_PRESETS.map((p): { value: string; label: string; disabled: boolean } => ({
      value: p.key as string,
      label: p.label,
      disabled: !ok.some((x) => x.key === p.key),
    })).concat([{ value: 'max', label: tr('Max'), disabled: false }])
  }, [device])
  const currentResLabel =
    RESOLUTION_PRESETS.find((p) => p.size.width === videoTarget.width)?.label ?? `${videoTarget.width}p`

  // Android sub 10 peste 1080p (Note 8): Camera2 garantează acolo doar preview + video (RECORD) +
  // JPEG cel mult cât video-ul. Cu un al treilea output mai mare (poză 12 MP) sau YUV de analiză,
  // CameraX trecea pe stream sharing: un singur flux 4K copiat prin OpenGL în preview și encoder,
  // ce sacada pe GPU-urile vechi. Aici rămânem în combinația garantată.
  const heavyOld = IS_OLD_ANDROID && !isDual && Math.min(videoTarget.width, videoTarget.height) > 1080
  const parking = mode.isParking
  const detect = parking && settings.parking.detection
  const offroad = settings.offroad.enabled
  /** unde se filmează: intră în numele clipurilor */
  const place = parking ? 'parking' : offroad ? 'offroad' : undefined
  const audio = mode.recordAudio && mic.hasPermission
  // recorderul nativ s-a blocat (nu pornește / nu se închide): refacem output-urile video de la zero
  const [outputGen, setOutputGen] = useState(0)
  // creăm output-ul direct ca să putem trimite și enableHigherResolutionCodecs (hook-ul nu-l expune)
  const videoOutput = useMemo(
    () =>
      VisionCamera.createVideoOutput({
        targetResolution: videoTarget,
        enableAudio: audio,
        // 4K+: capabilitățile encoderului, nu profilul de cameră (care la unele camere se oprește la 1440p)
        // pe Android vechi rămânem pe profilul de cameră (CAMCORDER): rezoluția lui e mărimea „RECORD”
        // garantată de cameră, deci nu forțăm combinații pe care HAL-ul le face doar cu sacadări
        enableHigherResolutionCodecs: settings.highResCodecs || (videoTarget.width >= 2160 && !IS_OLD_ANDROID),
        // bitrate ales în Setări; pe Android vechi peste 1080p rămâne plafonul de 35 Mbps (altfel sacadează)
        targetBitRate: heavyOld
          ? Math.min(oldAndroidBitRate(videoTarget), videoBitRate(settings.videoBitrate, videoTarget) ?? Infinity)
          : videoBitRate(settings.videoBitrate, videoTarget),
        fileType: 'mp4',
        // iOS: pipeline AVAssetWriter, care acceptă două recordere deodată -> segmente suprapuse 1 s
        enablePersistentRecorder: Platform.OS === 'ios',
      }),
    // outputGen: recorder nou dacă cel vechi s-a blocat
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [videoTarget, audio, settings.highResCodecs, settings.videoBitrate, heavyOld, outputGen],
  )
  const frontVideoOutput = useMemo(
    () =>
      isDual && frontTarget
        ? VisionCamera.createVideoOutput({
            targetResolution: frontTarget,
            enableHigherResolutionCodecs: frontTarget.width >= 2160,
            // camera față filmează habitaclul: profilul implicit dădea ~20 Mbps (30 MB la 12 s)
            targetBitRate: videoBitRate(settings.videoBitrate, frontTarget) ?? frontBitRate(frontTarget),
            enableAudio: false,
            fileType: 'mp4',
            enablePersistentRecorder: Platform.OS === 'ios',
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isDual, frontTarget?.width, frontTarget?.height, settings.videoBitrate, outputGen],
  )
  const backPreview = useMemo(() => VisionCamera.createPreviewOutput(), [])
  const backPreviewView = useRef<PreviewView | null>(null)
  const backPreviewRef = useMemo(() => callback((r: PreviewView) => (backPreviewView.current = r)), [])
  const frontPreviewView = useRef<PreviewView | null>(null)
  const frontPreviewRef = useMemo(() => callback((r: PreviewView) => (frontPreviewView.current = r)), [])
  const frontPreview = useMemo(() => VisionCamera.createPreviewOutput(), [])
  const photoOutput = usePhotoOutput({
    // Android vechi peste 1080p: poza nu trece de mărimea video-ului (JPEG ≤ RECORD, combinație garantată)
    targetResolution: heavyOld
      ? { width: 2160, height: 2880 }
      : settings.photoMaxResolution
        ? CommonResolutions.HIGHEST_4_3
        : CommonResolutions.UHD_4_3,
    qualityPrioritization: settings.photoMaxResolution ? 'quality' : 'speed',
  })

  // ---- starea sesiunii ----
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      setAppActive(s === 'active')
      // Android: cu serviciul de înregistrare pornit, camera nu se închide la ieșirea de pe ecran
      setBgCam(s !== 'active' && CAMERA_IN_BACKGROUND && wantsBgCam.current && backgroundRuns())
    })
    return () => sub.remove()
  }, [])
  /** camera merge cu aplicația în fundal (doar Android) */
  const [bgCam, setBgCam] = useState(false)
  /** filmăm sau suntem în Parcare; completat mai jos, după buclă */
  const wantsBgCam = useRef(false)
  const appActiveRef = useRef(appActive)
  appActiveRef.current = appActive
  /** camera și senzorii au voie să meargă acum */
  const alive = appActive || bgCam
  // butonul „Camera off”: întâi se închide clipul, abia apoi camera (camClosed)
  const camOff = useCameraOff()
  const [camClosed, setCamClosed] = useState(camOff)
  /** camera oprită și harta nu are de unde veni: se arată panoul */
  const [noMap, setNoMap] = useState(false)
  /** harta mare, peste cameră */
  const [wayMap, setWayMap] = useState(false)
  /** se face o poză: oprirea camerei o așteaptă, altfel ieșea eroarea „Camera is closed” */
  const [photoBusy, setPhotoBusy] = useState(false)
  // semnele de circulație: tot pe al treilea output, doar în mers (în parcare are prioritate detecția)
  // În față + spate camera din spate are doar preview + video (vezi mai jos), deci semnele nu au cadre
  // cald (45 °C): semne la 1/s; fierbinte (48 °C): semne oprite
  const signsPaused = settings.thermal.enabled && settings.thermal.pauseSigns && thermal.level >= 2
  // pe Android 9 și mai vechi, la peste 1080p, semnele merg la 1/s: encoderul 4K are nevoie de procesor
  const signsSlow = (settings.thermal.enabled && settings.thermal.pauseSigns && thermal.level >= 1) || heavyOld
  const signsDiag = !!settings.signs.debug
  // țara (pentru limitele legale) și distanța parcursă (expirarea limitelor citite); se completează mai jos, după GPS
  const roadCtx = useRef<RoadContext>({ country: 'RO', odoM: 0 })
  const turnTracker = useRef(new TurnTracker())
  // pe loc (sub 5 km/h): o analiză pe secundă în loc de 3, telefonul se încălzește mai puțin; la
  // semafor semnele se recunosc în continuare, doar mai rar
  const stoppedRef = useRef(false)
  // telefonul nu ține pasul: semnele merg mai rar, apoi se opresc cu mesaj (useSignsLoad)
  const signsAutoOff = useSignsAutoOff()
  const [signsRunning, setSignsRunning] = useState(false)
  const signsMs = useRef(0)
  const signsLoad = useSignsLoad(signsRunning && visible && appActive && !camOff, () => signsMs.current)
  // o cameră: al treilea output; Spate+Față: imaginea preview-ului din spate (fața nu se analizează)
  const signs = useSignRecognizer(
    SIGNS_SUPPORTED && settings.signs.enabled && !signsAutoOff && !parking && !offroad && !signsPaused,
    signsDiag,
    // Android vechi peste 1080p: tot din preview, fără al treilea flux YUV (vezi heavyOld)
    isDual || heavyOld ? 'preview' : 'frames',
    backPreviewView,
    // camera oprită: ultima imagine rămâne în preview, nu o analizăm la nesfârșit
    camOff ? 'hold' : signsLoad === 'normal' && (signsSlow || stoppedRef.current) ? 'slow' : signsLoad,
    roadCtx,
  )
  signsMs.current = signs.stats?.ms ?? 0
  useEffect(() => setSignsRunning(signs.active), [signs.active])
  // limita recunoscută, pentru statisticile de călătorie (timp peste limită)
  const limitRef = useRef(0)
  const limitKnown = useRef(true)
  const judgeRef = useRef(0)
  limitRef.current = signs.active ? signs.limit?.limit ?? 0 : 0
  // la pornire, la revenirea în aplicație și cât stă deschisă: a apărut un model mai nou, sau a picat
  // prima descărcare? checkSignsModel știe singur când e prea devreme să întrebe din nou
  useEffect(() => {
    const check = () => {
      if (SIGNS_SUPPORTED && settings.signs.enabled) checkSignsModel()
      checkPlatesModel()
    }
    check()
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') check()
    })
    const timer = setInterval(check, 60_000)
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [settings.signs.enabled])
  // indicatorul de stare al semnelor: rulează sau de ce nu rulează (null = oprite din Setări)
  const signsStatus: SignStatus | null = (() => {
    // în Parcare pauza e normală, iar pastila Parcare o spune deja
    if (!SIGNS_SUPPORTED || !settings.signs.enabled || signsAutoOff || offroad || parking || camOff) return null
    const m = signs.modelStatus
    if (m.state === 'missing') return { tone: 'warn', text: tr('Semne: model lipsă (Setări → Sistem → Descărcări)') }
    if (m.state === 'downloading') return { tone: 'warn', text: tr('Semne: se descarcă modelul…') }
    if (m.state === 'error') return { tone: 'error', text: tr('Semne: descărcarea a eșuat') }
    if (signsPaused)
      return {
        tone: 'warn',
        text: tr('Semne oprite temporar: sistemul raportează supraîncălzire (nivel „sever”). Pornesc singure după răcire.'),
      }
    if (signs.loadError) return { tone: 'error', text: tr('Semne: modelul nu pornește ({0})', { 0: signs.loadError.slice(0, 60) }) }
    if (!signs.active) return { tone: 'warn', text: tr('Semne: se pornește modelul…') }
    const st = signs.stats
    if (!st || Date.now() - st.at > 3000) return { tone: 'warn', text: tr('Semne: aștept imagine de la cameră') }
    if (st.errors > 0 && st.rate === 0) return { tone: 'error', text: tr('Semne: eroare: {0}', { 0: st.lastError.slice(0, 300) }) }
    const upd = m.state === 'ready' && m.updating ? tr(' · se descarcă modelul nou') : ''
    const src = signs.source === 'preview' ? (isDual ? tr(' (spate, ecran)') : tr(' (ecran)')) : ''
    return {
      tone: 'ok',
      text: tr('Semne active{src} · {0} analize/s · {1} ms · {boxes} detecții{upd}', { src, 0: st.rate.toFixed(1), 1: Math.round(st.ms), boxes: st.boxes, upd }),
    }
  })()
  // Developer mode: inferența semnelor
  useEffect(() => {
    const st = signs.stats
    if (!DEV_TOOLS || !st) return
    devSet(tr('Semne: inferență'), tr('{0} ms · {1}/s · {boxes} detecții · {frame}', { 0: Math.round(st.ms), 1: st.rate.toFixed(1), boxes: st.boxes, frame: st.frame }))
    if (st.errors) devSet(tr('Semne: erori'), `${st.errors} · ${st.lastError.slice(0, 80)}`)
  }, [signs.stats])
  const devOn = DEV_TOOLS && settings.devOverlay && visible
  useDevProbes(devOn)
  // în Jurnal: de ce nu merg semnele (pauză termică, eroare, fără cadre), o dată pe schimbare
  const signsWhy = signsStatus && signsStatus.tone !== 'ok' ? signsStatus.text : ''
  const lastSignsWhy = useRef('')
  useEffect(() => {
    if (!signsWhy || signsWhy === lastSignsWhy.current) return
    const t = setTimeout(() => {
      lastSignsWhy.current = signsWhy
      journalEvent('sign', signsWhy, 1)
    }, 5000)
    return () => clearTimeout(t)
  }, [signsWhy])
  // stabilizarea video a telefonului (giroscop + decupare); dacă nu merge cu restul, CameraX renunță singur la ea
  const stabilize = (() => {
    if (!settings.sensors.stabilization || !device || detect || isDual || thermalHot) return false
    try {
      return device.supportsVideoStabilizationMode('standard')
    } catch {
      return false
    }
  })()
  const expo = settings.exposureCtl
  // HDR video: doar o cameră, la condus, pe camerele care îl au
  const hdrVideo =
    expo.hdrVideo && !isDual && !parking && !!device?.supportedVideoDynamicRanges?.some((r) => r.bitDepth === 'hdr-10-bit')
  const configKey = `${isDual ? 'dual' : 'single'}|${device?.id}|${videoTarget.width}x${videoTarget.height}|${heavyOld ? 'old' : ''}|${audio}|${settings.highResCodecs}|${settings.photoMaxResolution}|${detect}|${signs.output ? 1 : 0}|${frontTarget?.width ?? 0}|${stabilize ? 1 : 0}|${outputGen}|${hdrVideo ? 'hdr' : ''}`

  // ---- parcare: detecția înlocuiește output-ul de poze (CameraX are buget de 3–4 output-uri) ----
  const parkingTrigger = useRef<(reason: string, kind: ParkSignal) => void>(() => {})
  const parkingActivity = useRef<() => void>(() => {})
  const detector = useParkingDetector({
    enabled: parking && settings.parking.detection,
    sensitivity: settings.parking.sensitivity,
    presenceSec: settings.parking.presenceSec,
    onPresence: (kind, sec) =>
      parkingTrigger.current(
        kind === 'near'
          ? tr('Parcare: {0} lângă mașină ({sec} s)', { 0: DETECTION_KIND === 'persoană' ? tr('persoană') : tr('mișcare'), sec })
          : tr('Parcare: {DETECTION_KIND} la distanță', { DETECTION_KIND: tr(DETECTION_KIND) }),
        kind,
      ),
    onActivity: () => parkingActivity.current(),
  })
  const thirdOutput = detect ? detector.output : signs.output ?? photoOutput
  // Față + spate la condus: camera din spate primește doar preview + video. Cu un al treilea output,
  // CameraX nu le mai poate da separat în multi-cam și le servește dintr-un flux partajat (stream
  // sharing), pe care preview-ul l-a desenat rotit greșit în landscape (Fold 8: imagine pe diagonală,
  // cerul jos), în timp ce camera din față, cu 2 output-uri, era corectă. Pozele se fac atunci din
  // imaginea preview-ului. În parcare detecția rămâne (ecranul e stins oricum).
  const backThird = isDual && !detect ? null : thirdOutput
  // ---- expunerea (vezi lib/exposure) ----
  // La condus: valoarea aleasă pe riglă (`comp`) merge la cameră exact așa și rămâne acolo; fără ea reglează
  // Auto (useSkyGuard), în jurul expunerii modului. Fără măsurători: ziua, senzorul de lumină.
  const nightMode = mode.id === 'noapte' // i18n-ignore: id
  const gpsRef = useRef<{ latitude: number; longitude: number } | null>(null)
  const sunDark = useSunDark(gpsRef)
  const autoNightEv = nightMode || sunDark
  const lightEv = useLightExposure(settings.sensors.lightExposure && !parking && !autoNightEv)
  const exposureNow = useRef<((auto: number) => void) | null>(null)
  const minEv = device?.supportsExposureBias ? device.minExposureBias : 0
  const maxEv = device?.supportsExposureBias ? device.maxExposureBias : 0
  const inRange = (ev: number) => Math.max(minEv, Math.min(maxEv, ev))
  const manualEv = expo.comp
  const evPref = mode.exposure - (nightMode ? NIGHT_EXPOSURE : 0)
  const sky = useSkyGuard({
    enabled: manualEv == null && !parking && !camOff && !!device?.supportsExposureBias,
    // doar căldura o rărește: și pe loc vin mașini cu faza lungă
    slow: thermal.level >= 1,
    night: autoNightEv,
    skyGuard: expo.skyGuard,
    pref: evPref,
    min: minEv,
    max: maxEv,
    applyNow: exposureNow,
  })
  // null = Auto trimite singur, direct la cameră (de mai multe ori pe secundă); altfel valoarea de aici
  const exposure =
    manualEv != null
      ? inRange(manualEv)
      : parking || camOff
        ? inRange(mode.exposure)
        : sky.active || !lightEv ? null : inRange(evPref + lightEv)
  // măsurarea pe drum: la condus (nu în parcare, unde camera supraveghează tot cadrul)
  const meterZone = expo.roadMetering && !parking ? ROAD_ZONE : null
  // zoom-ul ales pe camera curentă (ciupire / butoane), ținut separat pe fiecare cameră; implicit cel al
  // opțiunii (ex. ultra wide = zoom sub 1x pe camera logică)
  const zoomKey = isDual ? DUAL_KEY : option?.key ?? ''
  const zoomWanted = settings.zoom[zoomKey] ?? option?.zoom ?? 1
  const zoom = device ? Math.max(device.minZoom, Math.min(device.maxZoom, zoomWanted)) : 1
  const [llbBroken, setLlbBroken] = useState(false)
  useEffect(() => setLlbBroken(false), [device?.id])

  // o singură sesiune pentru camera simplă și pentru față + spate (vezi useCameraEngine)
  const connections = useMemo((): EngineConnection[] => {
    if (!device) return []
    const main: EngineConnection = {
      device,
      outputs: backThird ? [backPreview, videoOutput, backThird] : [backPreview, videoOutput],
      mirrorMode: isDual ? 'off' : 'auto',
      constraints: [
        { resolutionBias: videoOutput },
        { fps: 30 },
        ...(backThird ? [{ resolutionBias: backThird }] : []),
        // HDR 10-bit (HLG), doar dacă e cerut și camera îl are; altfel nimic (SDR implicit)
        ...(hdrVideo ? [{ videoDynamicRange: CommonDynamicRanges.ANY_HDR }] : []),
        // stabilizarea din Setări → Filmare: avansat; pe Android vechi oprită explicit (procesare în plus pe fiecare cadru 4K)
        ...(stabilize
          ? [{ videoStabilizationMode: 'standard' as const }]
          : IS_OLD_ANDROID
            ? [{ videoStabilizationMode: 'off' as const }]
            : []),
      ],
    }
    if (!isDual || !dualPair || !frontVideoOutput) return [main]
    return [
      main,
      {
        device: dualPair.front,
        outputs: [frontPreview, frontVideoOutput],
        mirrorMode: 'auto',
        constraints: [{ resolutionBias: frontVideoOutput }, { fps: 30 }],
      },
    ]
  }, [device, isDual, dualPair, backPreview, frontPreview, videoOutput, frontVideoOutput, backThird, stabilize, hdrVideo])
  const engine = useCameraEngine({
    connections,
    configKey,
    isActive: alive && !!device && !(camOff && camClosed),
    zoom,
    exposure,
    autoExposure: sky.live,
    meterZone,
    // CameraX aruncă „Low-light boost is not supported” și la enable(false) pe camerele
    // fără suport, deci pe acelea nu trimitem deloc proprietatea
    lowLightBoost: device?.supportsLowLightBoost && !llbBroken ? mode.lowLightBoost : undefined,
    onLowLightBoostError: () => {
      if (!llbBroken) notify(tr('Low light boost nu e compatibil cu setările curente și a fost dezactivat'), 'info')
      setLlbBroken(true)
    },
    onError: (e, wasReady) => {
      if (isDual && !wasReady && stepDownDual()) return
      if (isDual && !wasReady) {
        // modul dual n-a pornit deloc: trecem pe camera din spate în loc să rămânem cu ecran negru
        setDualFailed(true)
        notify(tr('Telefonul nu poate folosi camera din față și din spate simultan. Se folosește doar camera din spate.'), 'error')
      } else {
        setCamTaken(cameraTaken(e.message))
        notify(tr('Cameră: {0}', { 0: cameraWhy(e.message) }), 'error')
      }
    },
    onReset: (why) => journalEvent('stop', tr('Camera se reia de la zero: {why}', { why: cameraWhy(why) }), 1),
    // iPhone: față + spate cerut, dar încă nu știm dacă merge -> nu pornim întâi o sesiune simplă
    // pe care s-o aruncăm imediat (comenzile în zbor ajungeau pe sesiunea eliberată = crash)
    hold: Platform.OS === 'ios' && mode.cameraKey === DUAL_KEY && detectedPair === undefined,
  })
  // ---- pază la pornire: camera aleasă a crăpat aplicația data trecută -> camera implicită ----
  useEffect(() => {
    const bad = takeRecoveredCamera()
    if (!bad) return
    const what = bad === DUAL_KEY ? tr('Spate + Față') : options.find((x) => x.key === bad)?.label ?? tr('camera aleasă')
    notify(tr('Aplicația s-a oprit data trecută pe {what}. S-a revenit la camera principală din spate.', { what }), 'error')
    journalEvent('stop', tr('Cameră: revenire la implicit după oprire neașteptată ({bad})', { bad }), 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!alive) {
      // trecerea în fundal nu e un crash
      clearCameraBoot()
      return
    }
    armCameraBoot(mode.id, mode.cameraKey)
  }, [mode.id, mode.cameraKey, alive])
  useEffect(() => {
    if (!engine.ready) return
    // camera a mers câteva secunde: setarea e bună
    const t = setTimeout(clearCameraBoot, 5000)
    return () => clearTimeout(t)
  }, [engine.ready, mode.cameraKey])
  // modul cere față + spate, dar telefonul nu suportă: spunem o dată, nu doar trecem tăcut pe spate
  const dualWarned = useRef(false)
  useEffect(() => {
    if (mode.cameraKey === DUAL_KEY && detectedPair === null && !dualWarned.current) {
      dualWarned.current = true
      notify(tr('Telefonul nu suportă față + spate în același timp. {0} Se folosește doar camera din spate.', { 0: dualUnsupportedReason() ?? '' }), 'info')
    }
  }, [mode.cameraKey, detectedPair])
  const ready = engine.ready
  useEffect(() => debugLog('D', 'cameră', ready ? 'gata' : 'nu e gata', configKey), [ready, configKey])
  useEffect(() => {
    const id = setInterval(() => {
      const h = getThermal()
      debugLog('D', 'stare', `${Math.round(Paths.availableDiskSpace / 1e9)} GB liberi, baterie ${h.batteryTempC ?? '?'} °C, termic ${h.status ?? '?'}`)
    }, 60_000)
    return () => clearInterval(id)
  }, [])
  exposureNow.current = (ev) => engine.setExposureNow(inRange(ev))

  // ---- alerte Telegram ----
  // linkul Live curent (completat mai jos, după useLive): intră în alertele de incident
  const liveLinksRef = useRef<PublicLink[]>([])
  const localLinkRef = useRef<string | null>(null)
  /** linkul public încă se ridică */
  const linksPendingRef = useRef(false)
  /** pornit Live-ul (serverul + tunelul)? și de ce nu s-a ridicat tunelul — completate după useLive */
  const liveOnRef = useRef(false)
  const tunnelErrRef = useRef<string | null>(null)
  const parkingRef = useRef(parking)
  parkingRef.current = parking
  /** pentru butonul din alertă: linkul public (tunelul) */
  const publicLiveUrl = () => liveLinksRef.current[0]?.url ?? null
  /** linkurile Live; în Parcare spune și când lipsesc (și de ce) */
  const liveText = () => {
    const links = liveLinksRef.current
    if (links.length) return [tr('📺 Live (video doar cât e deschis linkul):'), ...linkLines(links)].join('\n')
    const u = localLinkRef.current
    if (!parkingRef.current) return u ? tr('📺 Live (video doar cât e deschis linkul): {u}', { u }) : ''
    const st = getSettings()
    // oprit din Setări: nu e o problemă de anunțat la fiecare mesaj
    if (!liveOnRef.current) return ''
    if (!st.live.tunnel) return u ? tr('📺 Live, doar din aceeași rețea Wi-Fi: {u}', { u }) : ''
    const why = tunnelErrRef.current ?? tr('tunelul nu s-a ridicat încă')
    return u
      ? tr('📺 Live: linkul public nu e disponibil ({why}); doar din aceeași rețea Wi-Fi: {u}', { why, u })
      : tr('📺 Live: link indisponibil ({why})', { why })
  }
  const liveLine = () => {
    const l = liveText()
    return l ? `\n${l}` : ''
  }
  const wantsAlert = useCallback((reason: string) => {
    const st = getSettings()
    if (isParkingReason(reason)) return st.telegram.events.parking !== false
    if (!reason.startsWith('Impact')) return false
    // accidentul probabil pleacă mereu; gropile și frânele bruște din mers nu
    if (isAccidentReason(reason)) return true
    if (parkingRef.current) return st.telegram.events.parking !== false
    return st.surveillance.enabled && st.surveillance.impact
  }, [])
  // Ultima poziție bună: fix-ul live dispare după 5 s fără semnal (ex. parcat sub acoperiș), iar
  // alertele de parcare plecau atunci fără locație.
  const lastFix = useRef<{ latitude: number; longitude: number } | null>(null)
  const whereNow = useCallback(async () => {
    const g = gpsRef.current ?? lastFix.current
    if (g) return g
    try {
      const p = await Location.getLastKnownPositionAsync()
      return p ? { latitude: p.coords.latitude, longitude: p.coords.longitude } : null
    } catch {
      return null
    }
  }, [])
  const sendAlert = useCallback(
    (reason: string, o: { silent?: boolean; note?: string } = {}) => {
      void whereNow().then((g) =>
        alertAsync(`🚨 ${reason}${o.note ? `\n${o.note}` : ''}${liveLine()}`, undefined, {
          location: g,
          silent: o.silent ?? false,
          liveUrl: publicLiveUrl(),
          // la condus Telegramul e oprit; accidentul probabil trece
          force: isAccidentReason(reason),
        }),
      )
    },
    [whereNow],
  )
  // Parcare: ce merită alertă (persoană aproape, înclinare, lovitură) și ce doar se înregistrează
  const parkPolicy = useRef(new ParkingAlertPolicy())
  /** ultima alertă de parcare trimisă și pentru care a plecat deja un clip (un clip pe alertă) */
  const parkAlertAt = useRef(0)
  const parkClipFor = useRef(0)
  // momentul ultimului eveniment și dacă eram în parcare atunci (pentru clipul scurt de Telegram)
  const lastEventAt = useRef(0)
  const onClipKept = useCallback(
    (label: string) => (path: string, reason: string, isEventClip: boolean) => {
      journalClip(path, label, reason, isEventClip)
      // clipul pleacă după ștampilă, ca proba de pe Telegram să aibă data, viteza și poziția arse în ea
      if (!isEventClip || !wantsAlert(reason)) return
      // pe Telegram pleacă doar clipul din spate; alerta lui are deja textul și locația
      if (label === 'Habitaclu') return
      // Parcare: un singur clip pe alertă; incidentele fără alertă (trecători, zdruncinături) rămân
      // doar pe telefon
      if (isParkingReason(reason)) {
        if (!parkAlertAt.current || parkClipFor.current === parkAlertAt.current) return
        if (Date.now() - parkAlertAt.current > 10 * 60_000) return
        parkClipFor.current = parkAlertAt.current
      }
      // mereu un clip SCURT (15 s, 720p): e ușor și pleacă repede; pentru „live” e linkul din text
      const opts = { trimToSec: INCIDENT_TELEGRAM_SEC, eventAt: lastEventAt.current || undefined }
      const g = gpsRef.current ?? lastFix.current
      void whenProcessed(path).then(async () => {
        // clipurile rămân curate; pe Telegram pleacă o copie cu overlay, dacă e bifat
        let file = path
        const st = getSettings()
        if (!st.stampVideo && st.overlay.telegram && overlayAvailable() && !hasBurnedOverlay(path)) {
          try {
            file = await overlayCopy(path, '_telegram')
          } catch (e) {
            console.warn('Overlay Telegram', e)
          }
        }
        await alertAsync(tr('🎥 {reason} · {label} (clip 15 s){0}', { reason, label, 0: liveLine() }), file, {
          ...opts,
          location: g ?? (await whereNow()),
          silent: false,
          liveUrl: publicLiveUrl(),
          force: isAccidentReason(reason),
        })
      })
    },
    [wantsAlert, whereNow],
  )

  const frontFallbackRef = useRef(frontFallback)
  frontFallbackRef.current = frontFallback
  const frontShotTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (frontShotTimer.current) clearTimeout(frontShotTimer.current)
  }, [])
  // un recorder blocat (ambele bucle pot raporta deodată): refacem output-urile o singură dată
  const lastStuck = useRef(0)
  const stuckTelegramAt = useRef(0)
  const engineRef = useRef(engine)
  engineRef.current = engine
  const onStuck = useCallback((why: string, round: number) => {
    if (Date.now() - lastStuck.current < 5000) return
    lastStuck.current = Date.now()
    // la un minut o încercare, ore în șir: în jurnal doar începutul, apoi din când în când
    if (round <= 6 || round % 15 === 0) journalEvent('stop', tr('Recorder blocat ({why}): refacere {0}, încercarea {round}', { why, 0: round === 1 ? tr('output video') : tr('sesiune cameră'), round }), 1)
    // pe Telegram o dată la 15 min, nu la fiecare reîncercare
    if (Date.now() - stuckTelegramAt.current > 15 * 60_000) {
      stuckTelegramAt.current = Date.now()
      alertAsync(tr('⚠️ Recorderul s-a blocat\n{why}. Se reface automat camera.', { why }), undefined, { event: 'recStopped' })
    }
    // prima dată ajunge un output video nou; de la a doua, camera se reia de la zero (sesiune nouă)
    if (round >= 2) engineRef.current.reset(why)
    setOutputGen((g) => g + 1)
  }, [])
  const onStillStuck = useCallback((why: string) => {
    journalEvent('stop', tr('Camera nu își revine ({why}); se încearcă mai departe, o dată pe minut', { why }), 2)
    alertAsync(tr('⏹ Nu se filmează\nCamera nu își revine după mai multe refaceri: {why}. Se încearcă mai departe; dacă poți, redeschide aplicația.', { why }), undefined, { event: 'recStopped' })
  }, [])
  // s-a cerut filmarea, dar nu se scrie nimic: se aude și se vede, nu mai pare că filmează
  /** cât ține golul: de ce nu se filmează, deși s-a cerut (pastila de lângă „OPRIT”) */
  /** altă aplicație ține camera */
  const [camTaken, setCamTaken] = useState(false)
  const [gapWhy, setGapWhy] = useState<string | null>(null)
  const onGap = useCallback((since: number, why: string) => {
    setGapWhy(why)
    debugLog('W', 'filmare', `nu se mai scrie de la ${clockHM(since)}: ${why}`)
    if (!getSettings().alertsMuted) beepSequence(2)
    notify(noSpace() ? tr(NO_SPACE) : tr('Nu se filmează: {why}. Camera se reface singură.', { why }), 'error')
  }, [])
  const onGapEnd = useCallback((since: number, why: string, quiet: boolean) => {
    setGapWhy(null)
    setCamTaken(false)
    // iPhone: ieșirea din aplicație are deja rândurile ei în jurnal (useBackground)
    if (quiet && !CAMERA_IN_BACKGROUND) return
    logGap(since, why)
    if (!quiet) notify(tr('Se filmează din nou'))
  }, [])
  const loop = useLoopRecorder({
    videoOutput,
    fileTag: frontShot ? 'FATA' : undefined, // i18n-ignore: eticheta din numele fișierului
    configKey,
    ready,
    place,
    segmentSec: mode.segmentSec,
    postEventSec: settings.postEventSec,
    maxLoopBytes: loopBytes,
    overlapSec: OVERLAP_SEC,
    onClipKept: onClipKept(isDual ? N_('Spate') : N_('Clip')),
    onStuck,
    onStillStuck,
    onGap,
    onGapEnd,
    paused: !alive,
  })
  // camera din față în modul dual: buclă separată, în paralel, salvată odată cu spatele
  const frontLoop = useLoopRecorder({
    videoOutput: frontVideoOutput,
    configKey,
    ready: isDual && ready,
    segmentSec: mode.segmentSec,
    postEventSec: settings.postEventSec,
    maxLoopBytes: loopBytes,
    overlapSec: OVERLAP_SEC,
    place,
    fileTag: 'FATA',
    label: tr('FAȚĂ'),
    silent: true,
    paused: !alive,
    onClipKept: onClipKept('Habitaclu'),
    onStuck,
  })
  // clipul de pe drum se încheie când pornește Offroad și invers, ca numele lui să fie adevărat. Când se
  // opresc și semnele, camera se reconfigurează și taie ea clipul.
  // La fel la plecarea din Parcare; la intrare filmarea se oprește cu totul.
  const cutFor = useRef({ place, configKey })
  useEffect(() => {
    const was = cutFor.current
    cutFor.current = { place, configKey }
    // la ieșirea din Offroad filmarea se oprește, nu începe alt clip
    if (was.place === place || place === 'parking' || was.place === 'offroad' || was.configKey !== configKey) return
    loop.cut()
    frontLoop.cut()
  }, [place, configKey, loop, frontLoop])
  // intrarea în Offroad oprește înregistrarea drumului și o pornește pe cea a traseului (clipul îl taie
  // efectul de mai sus). La Finish se oprește tot: condusul sau Parcarea le pornești tu.
  /**
   * Record cu camera oprită: drumul, viteza și senzorii, fără video (telefon într-un suport de unde nu vede
   * drumul). Rămâne pornit și prin Parcare, ca la plecare drumul să continue la fel.
   */
  const [routeOnly, setRouteOnly] = useState(false)
  const [routeSince, setRouteSince] = useState(0)
  // și cât se închide sau se deschide camera din mers: drumul nu se rupe
  const routeOpen = routeOnly && !parking && !offroad
  /** acum nu se filmează, doar drumul merge */
  const routeRec = routeOpen && !loop.isRecording
  /** drumul se înregistrează, cu sau fără video */
  const driveRec = loop.isRecording || routeOpen
  const routeRecRef = useRef(false)
  routeRecRef.current = routeRec
  const startRoute = useCallback(() => {
    setRouteSince(Date.now())
    setRouteOnly(true)
  }, [])
  useEffect(() => {
    // camera filmează din nou: de aici înregistrarea ține de ea
    if (routeOnly && !camOff && loop.isRecording) setRouteOnly(false)
  }, [routeOnly, camOff, loop.isRecording])
  const wasOffroad = useRef(offroad)
  const offroadStop = useRef(false)
  useEffect(() => {
    if (wasOffroad.current === offroad) return
    wasOffroad.current = offroad
    const on = loop.wantsRecording.current
    const all = (go: 'start' | 'stop') => (loop[go](), frontLoop[go]())
    offroadStop.current = false
    setRouteOnly(false)
    if (offroad) {
      // din buzunar n-are ce filma
      loadOffroad()
      if (!on && !cameraIsOff() && !batteryLow() && getSettings().offroad.phoneIn === 'mount') all('start')
    } else {
      // nici repornirile care așteaptă (rezoluție la cald, răcire) nu mai au ce porni
      hotSwitch.current = null
      if (thermalStopped.current) {
        thermalStopped.current = false
        clearAlert('thermal_critical')
      }
      offroadStop.current = loop.isRecording
      // „după aceea nu mai filmează nimic până nu pornești tu”
      autoRecRef.current?.block()
      all('stop')
    }
  }, [offroad, loop, frontLoop])
  /** „Oprește” din notificare: ieșirea din Parcare nu mai pornește filmarea, iar călătoria se încheie */
  const quitting = useRef(false)
  /** de ce s-a oprit singură înregistrarea (pentru jurnal); null = ai oprit-o tu, vezi stopBy */
  const stopReason = useRef<string | null>(null)
  const stopBy = useRef<string | null>(null)
  /** filmarea s-a oprit: de când și de ce, pentru golul din Cronologie */
  const lastStop = useRef<{ at: number; why: string } | null>(null)
  /** oprită de căldură, reia după răcire */
  const thermalStopped = useRef(false)
  /** până când așteptăm plecarea ca să reluăm singuri (Auto-resume), și cu aplicația în fundal */
  const [waitUntil, setWaitUntil] = useState(0)
  const autoRecRef = useRef<{ stopped: (byUser: boolean) => void; block: () => void } | null>(null)
  /** de chemat la orice oprire a filmării la condus */
  const noteStop = useCallback((why: string, how: 'user' | 'auto' | 'closed') => {
    debugLog('I', 'filmare', `oprire cerută: ${why}`)
    lastStop.current = { at: Date.now(), why }
    autoRecRef.current?.stopped(how === 'user')
    setWaitUntil(how !== 'closed' && getSettings().autoRecord.resume && !getSettings().offroad.enabled ? Date.now() + RESUME_MS : 0)
  }, [])
  const startAll = useCallback(() => {
    // oprită din buton: nimic nu o pornește singur (încărcător, parcare, răcire…), doar tu
    if (cameraIsOff()) return
    if (batteryRefuses()) return
    setWaitUntil(0)
    quitting.current = false
    // pornire automată cu aplicația în fundal: camera se deschide la loc, dacă serviciul încă merge
    if (!appActiveRef.current && CAMERA_IN_BACKGROUND && backgroundRuns()) setBgCam(true)
    loop.start()
    frontLoop.start()
  }, [loop, frontLoop])
  const stopAll = useCallback(() => {
    loop.stop()
    frontLoop.stop()
  }, [loop, frontLoop])
  /** înregistrarea drumului: cu video sau, cu camera oprită, fără */
  const startDrive = useCallback(() => {
    if (!cameraIsOff()) return startAll()
    if (batteryRefuses()) return
    setWaitUntil(0)
    quitting.current = false
    startRoute()
    // din Parcare: la fel ca „Reia condusul”
    if (parkingRef.current) resumeDriving()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAll, startRoute])
  const stopDrive = useCallback(
    (by: keyof typeof STOP_BY) => {
      const why = tr(STOP_BY[by])
      noteStop(why, by === 'closed' ? 'closed' : 'user')
      stopBy.current = why
      if (getSettings().offroad.enabled) journalEvent('stop', tr('Filmarea oprită: {why}', { why }))
      setRouteOnly(false)
      stopAll()
    },
    [stopAll, noteStop],
  )
  /** oprire cu degetul: câteva secunde se poate anula; a doua atingere o confirmă */
  const askStopDrive = useCallback(
    (by: 'rec' | 'widget') => {
      if (stopAsked()) return stopNow()
      softBeep()
      askStop(() => stopDrive(by))
    },
    [stopDrive],
  )
  // s-a oprit altfel între timp: nu mai e nimic de anulat
  useEffect(() => {
    if (!loop.wanted && !routeOpen) cancelStop()
  }, [loop.wanted, routeOpen])
  // golul dintre oprire și reluare, cu motivul lui
  useEffect(() => {
    if (!loop.isRecording) return
    const s = lastStop.current
    lastStop.current = null
    if (s && !parkingRef.current && Date.now() - s.at > GAP_TELL_MS) logGap(s.at, s.why)
  }, [loop.isRecording])
  useEffect(() => {
    if (!camOff) {
      setCamClosed(false)
      return
    }
    if (loop.wantsRecording.current || frontLoop.wantsRecording.current) stopAll()
    if (!loop.isRecording && !frontLoop.isRecording && !photoBusy) {
      setCamClosed(true)
      return
    }
    // plasă: recorderul nu confirmă oprirea sau poza nu se mai termină
    const t = setTimeout(() => setCamClosed(true), 5000)
    return () => clearTimeout(t)
    // loop / frontLoop sunt obiecte noi la fiecare randare: ar reporni plasa la nesfârșit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camOff, loop.isRecording, frontLoop.isRecording, photoBusy])
  /** re-blochează segmentele curente fără alertă nouă (parcare: altă lovitură în timp ce filmăm) */
  const relock = useCallback(
    (reason: string) => {
      loop.saveEvent(reason, true)
      frontLoop.saveEvent(reason, true)
    },
    [loop, frontLoop],
  )
  const saveAll = useCallback(
    (reason: string) => {
      lastEventAt.current = Date.now()
      // drum fără video: nu e clip de păstrat, rămâne doar alerta
      if (routeRecRef.current) {
        if (wantsAlert(reason)) sendAlert(reason)
        return
      }
      if (!/^Impact/.test(reason)) journalEvent('save', tr('Clip salvat: {reason}', { reason }))
      loop.saveEvent(reason)
      frontLoop.saveEvent(reason)
      // mesajul pleacă imediat, clipul după ce se închide segmentul (Parcare: alerta o decide parkingTrigger)
      if (!isParkingReason(reason) && wantsAlert(reason)) sendAlert(reason)
      // fără multi-cam: după ce se închide clipul din spate, trecem scurt pe camera din față
      if (frontFallbackRef.current && /^(Impact|Parcare|Parking)/.test(reason) && !frontShotTimer.current) {
        frontShotTimer.current = setTimeout(() => {
          frontShotTimer.current = null
          setFrontShot(reason)
        }, settings.postEventSec * 1000 + 300)
      }
    },
    [loop, frontLoop, wantsAlert, sendAlert, settings.postEventSec],
  )
  // clipul din față: îl blocăm imediat ce pornește, îl ținem FRONT_SHOT_SEC, apoi revenim pe spate
  useEffect(() => {
    if (!frontShot || !loop.isRecording || !ready) return
    const lock = setTimeout(() => loop.saveEvent(frontShot, true), 800)
    const end = setTimeout(() => setFrontShot(null), FRONT_SHOT_SEC * 1000)
    return () => {
      clearTimeout(lock)
      clearTimeout(end)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frontShot, loop.isRecording, ready, loop.segmentStartedAt])
  // dacă înregistrarea nu pornește pe față (ex. oprită între timp), nu rămânem blocați pe ea
  useEffect(() => {
    if (!frontShot) return
    const t = setTimeout(() => setFrontShot(null), (FRONT_SHOT_SEC + 10) * 1000)
    return () => clearTimeout(t)
  }, [frontShot])

  // ---- senzori ----
  // GPS-ul merge mereu: din el se face traseul clipului și ștampila
  // fiecare probă intră în traseu și în călătorie direct, nu prin randare (vezi useLocation)
  const eachFix = useRef<(g: GpsFix, t: number) => void>(() => {})
  // în fundal doar cât avem voie: serviciul oprit acolo nu lasă GPS-ul pornit (vezi patch-ul expo-location)
  const bgOn = useBackgroundOn()
  const wasBgOn = useRef(bgOn)
  const bgEnded = useRef(false)
  if (appActive || bgOn) bgEnded.current = false
  else if (wasBgOn.current) bgEnded.current = true
  wasBgOn.current = bgOn
  const gps = useLocation(!bgEnded.current, (g, t) => eachFix.current(g, t))
  const speed = gps?.speed ?? null
  gpsRef.current = gps
  const gpsFixRef = useRef<GpsFix | null>(null)
  gpsFixRef.current = gps
  if (gps) lastFix.current = gps
  const speedRef = useRef<number | null>(null)
  speedRef.current = speed
  // GPS fără fix: la pornire < 30 s e normal (punct gri, fără text); după 30 s „Fără GPS”;
  // pierdut după ce a avut fix peste 30 s = alertă scurtă (4 s)
  const gpsHasFix = !!gps
  const [gpsStale, setGpsStale] = useState(false)
  const fixSince = useRef<number | null>(null)
  useEffect(() => {
    if (gpsHasFix) {
      fixSince.current ??= Date.now()
      setGpsStale(false)
      clearAlert('gps')
      return
    }
    const hadFix = fixSince.current != null && Date.now() - fixSince.current > 30_000
    fixSince.current = null
    if (hadFix) hudAlert('gps', tr(HUD.gpsLost))
    const id = setTimeout(() => setGpsStale(true), 30_000)
    return () => clearTimeout(id)
  }, [gpsHasFix])
  stoppedRef.current = speed != null && speed * 3.6 < 5
  // ---- reguli de circulație: țara + odometru ----
  const country = useCountry(gps)
  const odoPrev = useRef<{ lat: number; lon: number } | null>(null)
  useEffect(() => {
    if (!gps) {
      // fără GPS nu știm nici viteza, nici virajul: nu tăiem semne după valori vechi
      roadCtx.current.motion = undefined
      return
    }
    const kmh = gps.speed != null && gps.speed >= 0 ? gps.speed * 3.6 : null
    const now = Date.now()
    turnTracker.current.push(now, gps.heading, kmh)
    roadCtx.current.motion = { speedKmh: kmh, turnDeg: turnTracker.current.turn(now) }
    const p = odoPrev.current
    odoPrev.current = { lat: gps.latitude, lon: gps.longitude }
    if (!p) return
    const k = Math.cos((gps.latitude * Math.PI) / 180)
    const d = Math.hypot((gps.latitude - p.lat) * 111_320, (gps.longitude - p.lon) * 111_320 * k)
    // salturi de GPS (tunel, fix nou) nu se adună; nici tremuratul poziției cât stăm pe loc, altfel o
    // limită de 30 (300 m) ar expira la semafor
    if (d < 300 && (kmh == null || kmh >= 3)) roadCtx.current.odoM += d
  }, [gps])
  roadCtx.current.country = country

  // ---- Telegram: coada (trimite și ce a rămas de data trecută) + starea curentă pentru detalii ----
  useEffect(() => startTelegramQueue(), [])
  setTelegramLive({
    speedKmh: speed != null ? speed * 3.6 : null,
    heading: gps?.heading ?? null,
    modeName: tr(mode.name),
    recording: loop.isRecording,
    parking,
  })
  useTelegramWatch({ gps, recording: driveRec, parking, thermalLevel: thermal.level, thermalC: thermal.tempC, modeName: tr(mode.name) })
  // ---- Live: pagină cu video + hartă + viteză servită de telefon; poziția și pe Telegram ----
  // serverul și tunelul rămân active cât e pornit Live-ul, chiar dacă aplicația trece în fundal
  // (serviciu de prim-plan): linkul nu moare când ieși din aplicație. Video doar cu ecranul pe app.
  // se alege separat pentru Parcare (linkul intră în alerte) și pentru condus
  const surv = settings.surveillance.enabled
  const liveOn = (parking ? settings.parking.liveLink : settings.live.enabled) || surv
  /** restul overlay-ului pentru pagina Live (completat mai jos, unde se calculează limita etc.) */
  const liveExtraRef = useRef<object>({})
  const liveStatus = useLive({
    active: liveOn,
    // camera oprită: altfel pagina ar primi la nesfârșit ultima imagine, ca și cum ar fi de acum
    video: !camOff && (parking || settings.live.videoWhileDriving),
    foreground: appActive,
    telegram: settings.live.telegramLocation || (surv && settings.surveillance.liveLocation),
    // de la prima treaptă termică (cald, 45 °C) video-ul Live merge la 1 cadru/s
    slow: thermal.level >= 1,
    frontView: isDual ? frontPreviewView : undefined,
    dual: isDual,
    hasFront: isDual || !!frontOption,
    onWantCam: (cam) => setLiveCam((c) => (c === cam ? c : cam)),
    previewView: backPreviewView,
    gps,
    modeName: tr(mode.name),
    recording: loop.isRecording,
    parking,
    // zoom din pagina Live: aplicat pe cameră fără reconfigurare (REC continuă)
    zoomRange: engine.zoomInfo,
    setZoom: engine.setZoomNow,
    speedUnit: settings.speedUnit,
    extra: () => liveExtraRef.current,
  })
  useLiveLinkNotice(liveOn)
  // blițul comandat din pagina Live: clipește cât pagina cere „blink”, apoi se stinge
  useEffect(() => {
    if (!liveOn || !ready) return
    let on = false
    let stopped = false
    const id = setInterval(() => {
      const want = live.info()?.flash === 'blink'
      if (!want) {
        if (on) {
          on = false
          engine.setTorch(false)
        }
        return
      }
      on = !on
      engine.setTorch(on)
    }, 500)
    return () => {
      stopped = true
      clearInterval(id)
      if (on && !stopped) engine.setTorch(false)
      engine.setTorch(false)
    }
  }, [liveOn, ready, engine])
  liveLinksRef.current = liveStatus.links
  localLinkRef.current = liveStatus.urls[0] ?? null
  linksPendingRef.current = liveStatus.pending
  // Supraveghere: viteză peste prag, ieșire din zonă, evenimente bruște (Telegram și la condus)
  useSurveillance({ enabled: surv, gps, parking, liveUrl: publicLiveUrl })
  liveOnRef.current = liveOn
  tunnelErrRef.current = liveStatus.linkError
  // busolă (magnetometru) și altitudine / pantă (barometru), dacă telefonul le are
  const orient = useOrientationSensors(
    { compass: settings.sensors.compass && visible, barometer: settings.sensors.barometer, fast: wayMap || camOff },
    gpsFixRef,
  )
  const orientRef = useRef(orient)
  orientRef.current = orient
  // modul Offroad: traseul, întoarcerea, obstacolele și avertizarea de răsturnare, pe orice ecran
  const tracking = useOffroad(gps, orientRef, parking)
  // limita drumului din harta descărcată (OSM), după GPS: nu depinde de cameră / lumină; în Offroad, fără semne și limite
  const mapLimit = useMapSpeedLimit(gps, settings.speedMap.enabled && !parking && !offroad)
  // harta lipsește (funcția e pornită implicit, dar fișierul nu venea decât la apăsarea butonului)
  useEffect(() => {
    if (settings.speedMap.enabled) ensureSpeedMap()
  }, [settings.speedMap.enabled])
  const mapKmh =
    mapLimit && mapLimit.limit > 0 && (mapLimit.explicit || settings.speedMap.useEstimated) ? mapLimit.limit : 0
  roadCtx.current.map = mapLimit
    ? {
        cls: mapLimit.cls,
        urban: mapLimit.urban,
        oneway: mapLimit.oneway,
        limitKmh: mapLimit.limit,
        explicitKmh: mapLimit.explicit ? mapLimit.limit : 0,
      }
    : null
  // harta arată alt tip de drum (ex. ieșire din localitate, panou nevăzut): limita citită pe drumul
  // de dinainte nu mai e valabilă
  const mapZone = roadCtx.current.map ? zoneOfMap(roadCtx.current.map) : null
  useEffect(() => {
    if (mapZone) signs.mapChanged()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapZone])
  const mapWay = mapLimit?.wayId ?? 0
  const prevMapWay = useRef(0)
  useEffect(() => {
    const prev = prevMapWay.current
    if (mapWay) prevMapWay.current = mapWay
    // doar dacă harta are ce arăta în loc; altfel limita citită rămâne până expiră după distanță
    if (prev && mapWay && prev !== mapWay && mapKmh > 0) signs.leftRoad()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapWay])
  // semnul citit (inclusiv cel galben, temporar) > limita pusă în hartă > limita legală după panoul
  // văzut > limita estimată din hartă. Dacă semnul se aplică a hotărât deja lib/limitDecider.ts.
  const signKmh = signs.active ? signs.limit?.limit ?? 0 : 0
  const implied = !!signs.limit?.implied
  const picked = pickLimit(implied ? 0 : signKmh, implied ? signKmh : 0, mapKmh, !!mapLimit?.explicit)
  const useMapLimit = picked.source === 'map'
  limitRef.current = picked.kmh
  // depășirile din raport: doar după o limită citită sau pusă în hartă, nu estimată
  limitKnown.current = !useMapLimit || !!mapLimit?.explicit
  // scorul are regulile lui, mai îngăduitoare
  judgeRef.current = judgedLimit(signKmh, mapLimit?.limit ?? 0, !!mapLimit?.explicit)
  // în Jurnal: fiecare limită nouă din hartă, cu drumul și sursa (ca să se poată verifica după drum)
  const loggedMap = useRef('')
  useEffect(() => {
    if (!mapLimit) return
    const key = `${mapLimit.limit}|${mapLimit.explicit}|${mapLimit.cls}`
    if (key === loggedMap.current) return
    loggedMap.current = key
    journalEvent(
      'info',
      tr('Hartă: {0}{1}, ', { 0: tr(ROAD_CLASS_RO[mapLimit.cls] ?? mapLimit.cls), 1: mapLimit.urban ? tr(' (localitate)') : '' }) +
        (mapLimit.limit ? tr('limită {limit} km/h {0}', { limit: mapLimit.limit, 0: mapLimit.explicit ? tr('din hartă') : tr('estimată') }) : tr('limită necunoscută')),
    )
  }, [mapLimit])
  eachFix.current = (gps, t) => {
    speedRef.current = gps.speed
    // altitudinea barometrică (legată de GPS) e mult mai liniștită; direcția pe loc vine din busolă
    const o = orientRef.current
    const altitude = o.altitude ?? gps.altitude
    const heading = gps.heading ?? (o.headingSrc === 'mag' ? o.heading : null)
    pushSample(gps.latitude, gps.longitude, gps.speed, altitude, heading, limitRef.current, { t, accuracy: gps.accuracy })
    // variația vitezei din GPS învață axa „înainte” a telefonului (telemetria pe axele mașinii)
    vehicleFrame.gps(gps.speed, gps.heading ?? -1, t)
    attitudeGps(gps.speed)
    tripSample(gps.latitude, gps.longitude, gps.speed, gps.accuracy, {
      altitude,
      heading: gps.heading,
      limitKmh: limitKnown.current ? limitRef.current : 0,
      judgeKmh: judgeRef.current,
      t,
    })
  }
  // forța g intră în traseul clipului (pentru pachetul de probă); g-metrul live merge cât ecranul e vizibil
  useGLog(driveRec || tracking, settings.sensors.telemetry, visible)
  // nivela de orizont: cerută din Setări, mereu, sau „auto” = la intrarea pe cameră cât mașina stă (30 s), până e salvat nivelul
  const [horizon, setHorizon] = useState(false)
  const horizonMode = settings.sensors.horizon
  useEffect(() => {
    if (!visible) return
    if (takeHorizonRequest() || horizonMode === 'always') {
      setHorizon(true)
      return
    }
    if (horizonMode !== 'auto' || parking) return
    // „auto” apare doar până salvezi nivelul o dată (sau după ce telefonul a fost mutat în suport)
    if (vehicleFrame.s.level || (speedRef.current ?? 0) > 1.5) return
    setHorizon(true)
    const id = setTimeout(() => setHorizon(false), 30_000)
    return () => clearTimeout(id)
  }, [visible, horizonMode, parking])
  useEffect(() => {
    // „auto”: dispare singură când pleacă mașina
    if (horizon && horizonMode === 'auto' && (speed ?? 0) > 3) setHorizon(false)
  }, [horizon, horizonMode, speed])
  // ultimul impact real: 10 s severitatea lui în locul etichetei „Salvare auto ≥…”
  const [lastImpact, setLastImpact] = useState<{ text: string; g: number; at: number } | null>(null)
  useEffect(() => {
    if (!lastImpact) return
    const id = setTimeout(() => setLastImpact(null), Math.max(0, lastImpact.at + 10_000 - Date.now()))
    return () => clearTimeout(id)
  }, [lastImpact])
  // Doar cât filmăm sau în Parcare. Cu înregistrarea oprită telefonul e de obicei în mână: nu e lovitură
  // și nimic nu pornește singur (cerut de proprietar).
  // în parcare accelerometrul merge și fără cameră (sesiunea poate să nu pornească): impactul tot alertează
  useImpact(mode.impactSensitivity, driveRec || (parking && alive), (g, ev) => {
    // telefonul atins cu mașina pe loc (butonul de ieșire din Parcare, așezat în suport) nu e lovitură
    if (Date.now() - touchedAt.current < 4000 && (speedRef.current ?? 0) * 3.6 < PARK_MOVING_KMH && (ev?.h ?? 0) < CERTAIN_H) return
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    if (parking) parkingTrigger.current(tr('Parcare: impact {0}g', { 0: g.toFixed(1) }), 'impact')
    else {
      const reason = tr('Impact {0}g', { 0: g.toFixed(1) })
      tripEvent('impact')
      journalEvent('impact', reason, 2)
      // severitatea apare doar acum, după un impact real (10 s), în slotul de alertă și lângă forța g
      const sev = tr(HUD.sev[ev?.severity ?? 'low'])
      setLastImpact({ text: tr(HUD.impact, { sev, g: num(g) }), g, at: Date.now() })
      hudAlert('impact', tr(routeRecRef.current ? HUD.impact : HUD.impactSaved, { sev, g: num(g) }), {
        fallback: (m) => notify(m, 'save'),
      })
      saveAll(reason)
    }
  })
  // frânare bruscă (doar la condus, cu înregistrarea pornită): se notează în călătorie, clipul nu se
  // salvează (cerut de proprietar: doar triplu tap, butonul Salvează sau o lovitură)
  useHardBrake(settings.hardBrakeSensitivity, driveRec && !parking, speedRef, (g) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    tripEvent('brake')
    const v = speedRef.current
    journalEvent('brake', v != null ? tr('Frânare bruscă {0}g la {1} km/h', { 0: g.toFixed(2), 1: Math.round(v * 3.6) }) : tr('Frânare bruscă {0}g', { 0: g.toFixed(2) }), 1)
    const reason = tr('Frânare bruscă {0}g', { 0: g.toFixed(2) })
    if (wantsAlert(reason)) sendAlert(reason)
  })

  // ---- accelerometru + giroscop la condus: accelerări, viraje, gropi, accident ----
  const sn = settings.sensors
  const drivingHas = useDrivingSensors(
    {
      enabled: driveRec && !parking,
      motionEvents: sn.motionEvents,
      potholes: sn.potholes,
      potholeSensitivity: sn.potholeSensitivity,
      accident: sn.accident,
      speedRef,
    },
    {
      onAccel: (from, to) => {
        tripEvent('accel')
        journalEvent('accel', tr('Accelerare bruscă: {0} → {1} km/h', { 0: Math.round(from), 1: Math.round(to) }), 1)
      },
      onTurn: (lat, kmh) => {
        tripEvent('turn')
        journalEvent('turn', tr('Viraj strâns la {0} km/h ({1} g lateral)', { 0: Math.round(kmh), 1: (lat / 9.81).toFixed(2) }), 1)
      },
      onPothole: (g, kmh) => {
        // locul exact: ultima probă GPS dusă înainte pe direcția de mers cu cât am mers de la ea
        // (GPS-ul vine o dată pe secundă: la 50 km/h asta înseamnă până la 14 m în urmă)
        const s = lastSample()
        const age = s ? (Date.now() - s.t) / 1000 : Infinity
        let pos: { latitude: number; longitude: number } | null = null
        if (s && age < 3 && s.spd >= 0 && s.hdg >= 0) {
          const d = s.spd * age
          const h = (s.hdg * Math.PI) / 180
          pos = {
            latitude: s.lat + (d * Math.cos(h)) / 111_320,
            longitude: s.lon + (d * Math.sin(h)) / (111_320 * Math.cos((s.lat * Math.PI) / 180)),
          }
        }
        const f = pos ?? gpsRef.current ?? lastFix.current
        if (!f) return
        const p = addPothole(f.latitude, f.longitude, g, kmh)
        const lvl = potholeLevel(g)
        tripEvent('pothole')
        // în jurnal intră toate, dar doar cele mari apar ca eveniment de atenție (pe hartă)
        journalEvent('pothole', tr('Groapă {0} ({1} g){2}', { 0: tr(POTHOLE_LABELS[lvl]), 1: g.toFixed(2), 2: p.n > 1 ? tr(', a {n}-a trecere', { n: p.n }) : '' }), lvl === 2 ? 1 : 0)
      },
      onAccident: (g, kmh) => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {})
        const why = tr('Impact: posibil accident ({0}g la {1} km/h, apoi oprire)', { 0: g.toFixed(1), 1: Math.round(kmh) })
        journalEvent('accident', why.replace(/^Impact: p/, 'P'), 2)
        const what = why.replace(/^Impact: p/, 'P')
        notify(routeRecRef.current ? what : tr('{0}: clipul e blocat cu locul', { 0: what }), 'error')
        saveAll(why)
      },
    },
  )
  // cu senzori, accelerările / virajele nu se mai deduc din GPS (1/s, mai grosier)
  useEffect(() => {
    const on = sn.motionEvents && !!drivingHas?.accel
    setTripSensorEvents(on, on && !!drivingHas?.gyro)
  }, [sn.motionEvents, drivingHas])

  const modeNameRef = useRef(mode.name)
  modeNameRef.current = mode.name
  // schimbarea de mod intră în jurnal
  const prevModeName = useRef(mode.name)
  useEffect(() => {
    if (prevModeName.current !== mode.name) journalEvent('mode', tr('Mod schimbat: {current} → {name}', { current: tr(prevModeName.current), name: tr(mode.name) }))
    prevModeName.current = mode.name
  }, [mode.name])
  // ---- rezumat de călătorie: începe cu înregistrarea la condus, se închide la oprire / parcare ----
  const [trip, setTrip] = useState<TripSummary | null>(null)
  /** ultima oprire a venit din pornirea / oprirea automată (curent / Bluetooth), nu de la buton */
  const autoStopped = useRef(false)
  const tripSummaryOn = useRef(settings.tripSummary)
  tripSummaryOn.current = settings.tripSummary
  /** drumul deschis acum e unul offroad */
  const tripOffroad = useRef(offroad)
  const tripParked = useRef(parking)
  /** mașina stă de mult cu filmarea pornită (de când): drumul s-a încheiat, următoarea plecare e altul */
  const [longStop, setLongStop] = useState<number | false>(false)
  useEffect(() => {
    const leftParking = tripParked.current && !parking
    tripParked.current = parking
    const resumeMs = getSettings().parking.resumeMin * 60_000
    const quit = quitting.current && !loop.wantsRecording.current && !routeOpen
    // ieșire din Parcare (butonul „Reia condusul” sau alt mod) în timpul pauzei: același drum
    const pAt = tripPausedAt()
    if (pAt != null && leftParking && !quit && Date.now() - pAt <= resumeMs) {
      resumeTrip()
      journalEvent('halt', tr('Pauză încheiată după {0} min; călătoria continuă', { 0: Math.max(1, Math.round((Date.now() - pAt) / 60_000)) }))
      // până repornește filmarea pe modul de condus, călătoria rămâne deschisă
      if (!loop.isRecording) autoStopped.current = true
    }
    const close = (reason: string, endAt?: number) => {
      const open = tripSnapshot()
      const wasOffroad = !!open?.offroad
      const s = endTrip()
      const j = journalEnd(s, reason, endAt)
      if (open) dropOpenTrip(wasOffroad)
      // același scor peste tot: card, listă, Telegram, detalii
      if (s && j && !j.offroad) setTripScore(s, scoreJournal(j).total)
      // la Finish se vede doar rezumatul Offroad, deschis de el
      if (s && !s.offroad && endAt == null && tripSummaryOn.current) setTrip(s)
      // rezumatul pleacă și pe Telegram, sub comutatorul general de alerte
      const sv = getSettings().surveillance
      // Supraveghere: raportul complet (traseu, scor, opriri, PDF) în locul rezumatului scurt
      if (j && sv.enabled && sv.report && telegramReady()) void sendSurveillanceReport(j, getSettings().speedUnit === 'mph')
      else if (s && telegramReady()) alertAsync(tripTelegramText(s, getSettings().speedUnit === 'mph'), undefined, { event: 'trip', plain: true })
    }
    // Offroad e altă zonă: drumul normal intră în pauză cât ține traseul, iar la Finish se încheie la momentul pauzei
    if (tripOffroad.current !== offroad) {
      tripOffroad.current = offroad
      if (offroad) {
        setTripAside()
        setJournalAside()
      } else {
        if (tripActive()) close(tr('traseu încheiat'))
        const since = takeJournalBack()
        if (takeTripBack()) close(tr('a început un traseu Offroad'), since ?? undefined)
      }
    }
    if (longStop !== false && !offroad && !parking) {
      if (tripActive()) close(tr('mașina stă de {0} min', { 0: Math.round((Date.now() - longStop) / 60_000) }), longStop)
      return
    }
    // zece secunde de probă nu sunt un drum
    if (probing()) return
    // traseul Offroad ține până la Finish, chiar dacă oprești filmarea
    if (offroad ? tracking || loop.isRecording : (loop.isRecording && loop.wanted && !parking) || routeOpen) {
      stopBy.current = null
      autoStopped.current = false
      if (!tripActive()) {
        journalStart(offroad ? undefined : modeNameRef.current, offroad)
        startTrip(offroad, loop.isRecording)
        if (routeRec) journalEvent('mode', tr('Camera e oprită: drumul se înregistrează fără video'))
      }
      if (loop.isRecording) tripFilmed()
      return
    }
    if (!tripActive()) return
    // camera se reface: filmarea e tot cerută, deci drumul rămâne deschis
    if (!offroad && !parking && loop.wanted) return
    // pauza cu butonul Parcare: drumul se închide (la momentul opririi) doar dacă nu reiei la timp
    const paused = tripPausedAt()
    const delay = quit
      ? 4000
      : parking
      ? paused != null
        ? Math.max(0, paused + resumeMs - Date.now())
        : 0
      : autoStopped.current
        ? TRIP_RESUME_MS
        : 4000
    // o pauză scurtă (schimbare de cameră / rezoluție) nu închide călătoria; după o oprire automată
    // (motorul oprit la semafor, priza care pică) așteptăm câteva minute: dacă repornim, e același drum
    const t = setTimeout(() => {
      // trecerea pe 1080p la cald oprește și repornește filmarea: același drum
      if (hotSwitch.current) return
      const reason =
        stopReason.current ??
        stopBy.current ??
        (paused != null ? tr('pauză mai lungă de {0} min', { 0: Math.round(resumeMs / 60_000) }) : parking ? tr('intrare în parcare') : tr('oprită manual'))
      stopReason.current = stopBy.current = null
      close(reason)
    }, delay)
    return () => clearTimeout(t)
    // și wantsRecording: după Finish filmarea se închide abia peste o clipă, iar REC poate fi apăsat între timp
  }, [loop.isRecording, loop.wanted, routeOpen, parking, offroad, tracking, longStop, settings.parking.resumeMin])

  // copia de siguranță a drumului, dacă aplicația e închisă fără oprire
  useEffect(() => {
    const id = setInterval(saveOpenTrip, 30_000)
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') saveOpenTrip()
    })
    return () => {
      clearInterval(id)
      sub.remove()
    }
  }, [])

  // ---- butonul Parcare / Reia condusul + Alerte (ecranul principal) ----
  /** modul de condus din care am intrat în Parcare (la „Reia condusul” revenim pe el) */
  const lastDriveMode = useRef(mode.id)
  if (!parking) lastDriveMode.current = mode.id
  const goParking = useCallback((since?: number) => {
    const s = getSettings()
    if (s.offroad.enabled) return noOffroadParking()
    const pm = s.modes.find((m) => m.isParking)
    if (!pm) {
      notify(tr('Nu există niciun mod Parcare. Setări → Filmare: avansat'), 'error')
      return
    }
    if (tripActive()) {
      pauseTrip(since)
      journalEvent('halt', tr('Pauză (Parcare): călătoria continuă dacă reiei condusul în {resumeMin} min', { resumeMin: s.parking.resumeMin }))
    }
    updateSettings((x) => ({ ...x, activeModeId: pm.id }))
  }, [])
  const resumeDriving = useCallback(() => {
    const s = getSettings()
    const back = s.modes.find((m) => m.id === lastDriveMode.current && !m.isParking) ?? s.modes.find((m) => !m.isParking)
    if (back) updateSettings((x) => ({ ...x, activeModeId: back.id }))
  }, [])
  // minutele rămase din pauză, pe buton (se reîmprospătează la 15 s)
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!parking) return
    const id = setInterval(() => setTick((n) => n + 1), 15_000)
    return () => clearInterval(id)
  }, [parking])
  const pausedAtNow = parking ? tripPausedAt() : null
  const resumeLeftMin =
    pausedAtNow != null ? Math.ceil((pausedAtNow + settings.parking.resumeMin * 60_000 - Date.now()) / 60_000) : null
  const toggleAlerts = useCallback(() => {
    const next = !getSettings().alertsMuted
    updateSettings((x) => ({ ...x, alertsMuted: next }))
    parkingNote(next ? tr('Alerte oprite: fără bipuri, oboseală și Telegram până le repornești') : tr('Alerte pornite'))
    journalEvent('info', next ? tr('Alerte oprite din ecranul principal') : tr('Alerte repornite'))
  }, [])

  // ---- oboseală (o singură dată după N ore fără pauză) + semn discret de condus agitat ----
  const fatigueDone = useRef(false)
  const [agitated, setAgitated] = useState(false)
  useEffect(() => {
    const check = () => {
      const s = getSettings()
      const f = s.fatigue
      const driving = tripDrivingFor()
      // călătorie nouă sau pauză luată: alerta se poate repeta după alte N ore
      if (driving < f.afterMin * 60_000) fatigueDone.current = false
      else if (!fatigueDone.current && f.enabled && !s.alertsMuted && !parkingRef.current && !s.offroad.enabled) {
        fatigueDone.current = true
        const h = Math.floor(driving / 3_600_000)
        const m = Math.round((driving % 3_600_000) / 60_000)
        const dur = h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
        notify(tr('{dur} de condus fără pauză. O pauză scurtă ajută.', { dur }))
        journalEvent('info', tr('Alertă oboseală: {dur} de condus fără pauză', { dur }), 1)
        softBeep()
      }
      setAgitated(f.agitation && !s.alertsMuted && !parkingRef.current && tripAgitated())
    }
    const id = setInterval(check, 30_000)
    return () => clearInterval(id)
  }, [])

  // ---- avertizare la pornire (spațiu / baterie) + mod noapte automat ----
  const [warnings, hideWarnings] = useStartupCheck()
  useAutoNight(settings.autoNight && !parking, gpsRef)

  // ---- parcare: detecție / impact -> pornim ambele camere, blocăm clipul, alertă; oprim după recordSec ----
  const pendingParkingEvent = useRef<string | null>(null)
  const movingParkLogged = useRef(0)
  const lastActivity = useRef(0)
  const incidentAt = useRef(0)
  const isRecRef = useRef(false)
  isRecRef.current = loop.isRecording
  parkingTrigger.current = (reason: string, kind: ParkSignal) => {
    lastActivity.current = Date.now()
    if (!parking) return
    // mașina merge (GPS ≥ 8 km/h): nu e incident de parcare, ci plecarea / Parcarea rămasă pornită
    // din greșeală. Fără alertă; detecția motorului scoate singură din Parcare în câteva secunde.
    const kmhNow = (speedRef.current ?? 0) * 3.6
    if (kmhNow >= PARK_MOVING_KMH) {
      if (Date.now() - movingParkLogged.current > 60_000) {
        movingParkLogged.current = Date.now()
        journalEvent('mode', tr('Parcare: „{0}” ignorat, mașina merge ({1} km/h)', { 0: reason.replace(/^(Parcare|Parking): /, ''), 1: Math.round(kmhNow) }), 1)
      }
      return
    }
    // un incident nou (nu continuarea celui de acum < 2 min): în Jurnal și alertă text IMEDIAT, cu
    // locul. Înainte, cu înregistrarea oprită, alerta pleca doar odată cu clipul (după ce se închidea
    // segmentul și se converteau 30 s), iar dacă înregistrarea nu pornea, nu pleca nimic.
    // Filtrul de alerte (src/lib/parkingAlerts.ts): trecătorii și zdruncinăturile doar se înregistrează;
    // persoana stă lângă mașină / înclinarea dau alertă, apoi pauză; loviturile trec mereu.
    const fresh = Date.now() - incidentAt.current > 120_000
    incidentAt.current = Date.now()
    const p = settings.parking
    const d = parkPolicy.current.decide(kind, Date.now(), {
      cooldownMin: p.alertCooldownMin,
      alertFar: p.alertFar,
      quietHours: p.quietHours,
    })
    const what = d.escalated ? tr('{reason} (+ alt semnal în ultimul minut)', { reason }) : reason
    // În Parcare nu mai trimitem alerte la mișcare/trecători: doar la atingerea/impactul mașinii.
    if (kind === 'impact' && d.alert && wantsAlert(reason)) {
      journalEvent('impact', what, 2)
      parkAlertAt.current = Date.now()
      sendAlert(what, { silent: d.silent, note: d.note })
    } else if (fresh || d.level >= 2) {
      // doar lovitura e impact: înclinarea și zdruncinătura apăreau pe hartă și în scor ca șocuri
      journalEvent(kind === 'impact' ? 'impact' : 'info', tr('{what} · fără alertă: {0}', { what, 0: kind !== 'impact' ? tr('doar la atingerea mașinii') : (d.why ?? tr('alertele de parcare sunt oprite')) }), d.level >= 2 ? 2 : 1)
    }
    // Clipul se blochează doar la lovitură. Restul (om lângă mașină, înclinare, zdruncinătură, ca
    // atunci când urci și pleci) se filmează în Clipuri → Parcare, dar nu se salvează ca impact.
    if (isRecRef.current) {
      if (kind === 'impact') relock(reason)
      return
    }
    // camera oprită din buton: alerta a plecat, clip nu avem
    if (cameraIsOff()) return
    if (kind === 'impact') pendingParkingEvent.current = reason
    notify(tr('{reason}: înregistrarea pornește', { reason }), 'save')
    startAll()
  }
  parkingActivity.current = () => {
    lastActivity.current = Date.now()
  }
  // mașina mișcată (înclinare / zgâlțâială) trezește camera, ca detecția din imagine
  // (atingerea ecranului mișcă și ea telefonul în suport: 5 s după o atingere nu contează)
  const touchedAt = useRef(0)
  useParkingMotion(parking && alive && settings.parking.motion, settings.parking.sensitivity, (kind, what) => {
    if (Date.now() - touchedAt.current < 5000) return
    parkingTrigger.current(tr('Parcare: {what}', { what }), kind)
  })
  // rezumatul celor ținute în pauza dintre alerte (fără sunet), o dată după ce trece pauza
  useEffect(() => {
    if (!parking) {
      parkPolicy.current.reset()
      return
    }
    const id = setInterval(() => {
      const p = getSettings().parking
      const text = parkPolicy.current.summary(Date.now(), { cooldownMin: p.alertCooldownMin, alertFar: p.alertFar, quietHours: p.quietHours })
      if (!text) return
      journalEvent('info', tr('Parcare: {text}', { text }), 1)
      void whereNow().then((g) =>
        alertAsync(tr('🅿️ Parcare: rezumat\n{text}{0}', { text, 0: liveLine() }), undefined, {
          event: 'parking',
          silent: true,
          liveUrl: publicLiveUrl(),
          // adresa + Maps/Waze în mesaj; fără pin separat la fiecare rezumat
          location: g,
          pin: false,
        }),
      )
    }, 30_000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parking])
  // după ce a pornit înregistrarea, blocăm segmentul și trimitem alerta
  useEffect(() => {
    if (!loop.isRecording || !pendingParkingEvent.current) return
    const reason = pendingParkingEvent.current
    pendingParkingEvent.current = null
    const t = setTimeout(() => saveAll(reason), 600)
    return () => clearTimeout(t)
  }, [loop.isRecording, saveAll])
  // filmăm cât timp e activitate; după recordSec de liniște oprim
  useEffect(() => {
    if (!parking || !loop.isRecording) return
    const t = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      if (idle > settings.parking.recordSec * 1000 && Date.now() > loop.savingUntil) {
        stopAll()
        parkingNote(tr('Parcare: nicio activitate, înregistrarea s-a oprit'))
      }
    }, 5000)
    return () => clearInterval(t)
  }, [parking, loop.isRecording, loop.savingUntil, stopAll, settings.parking.recordSec])
  // intrare în parcare: oprim bucla de condus; ieșire din parcare: pornim normal
  const prevParking = useRef(parking)
  const parkNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (parkNoticeTimer.current) clearTimeout(parkNoticeTimer.current)
  }, [])
  useEffect(() => {
    if (prevParking.current === parking) return
    prevParking.current = parking
    // un incident rămas în așteptare nu blochează primul clip de la condus
    if (!parking) pendingParkingEvent.current = null
    if (parking) {
      quitting.current = false
      // filmarea de drum se oprește aici, și dacă tocmai pornea
      if (loop.isRecording || loop.wantsRecording.current) stopAll()
      const what = [settings.parking.detection && tr(DETECTION_KIND), settings.parking.motion && tr('înclinare/zdruncinare'), 'impact']
        .filter(Boolean)
        .join(' + ')
      parkingNote(tr('Parcare: supraveghere activă ({what})', { what }))
      journalEvent('mode', tr('Parcare: supraveghere pornită ({what})', { what }))
      const t = getSettings().telegram
      if (t.enabled && !t.token.trim()) {
        // doar cu alertele Telegram pornite din Setări; oprite = nu avertizăm și nu scriem în Jurnal
        // setările sunt pe fiecare telefon; după ce există un token nu mai avertizăm (cerința lui Ionut)
        parkingNote(tr('Parcare: niciun token Telegram pe acest telefon, alertele nu pleacă. Setări → Telegram'), 'error')
        journalEvent('telegram', tr('Parcare fără alerte Telegram: niciun token'), 1)
      } else if (telegramReady(t) && t.events.parking !== false) {
        // Primul mesaj din Parcare (la fiecare intrare, și prin butonul „Parcare”): locația (adresă,
        // Maps/Waze, pin) și linkul Live. Tunelul public se ridică în câteva secunde: îl așteptăm
        // până la PARK_LINK_WAIT_MS; dacă tot nu e, mesajul spune asta, iar linkul vine separat
        // imediat ce merge (useLiveLinkNotice).
        const started = Date.now()
        const tryNotice = () => {
          parkNoticeTimer.current = null
          if (!parkingRef.current) return
          const waitMore = liveOnRef.current && getSettings().live.tunnel && (linksPendingRef.current || !publicLiveUrl()) && !tunnelErrRef.current
          if (waitMore && Date.now() - started < PARK_LINK_WAIT_MS) {
            parkNoticeTimer.current = setTimeout(tryNotice, 2000)
            return
          }
          const url = publicLiveUrl()
          markLiveLinkSent(liveLinksRef.current)
          void whereNow().then((g) =>
            alertAsync(
              tr('🅿️ Supraveghere parcare pornită\nDetecție: {what}. Alertă doar când cineva stă lângă mașină, o înclină sau o lovește; trecătorii se înregistrează doar pe telefon.{1}{0}', { what, 0: liveLine(), 1: CAMERA_IN_BACKGROUND ? '' : tr(' Ține aplicația deschisă, cu telefonul deblocat.') }) +
                (g ? '' : tr('\n📍 Locația nu e încă disponibilă (fără semnal GPS)')),
              undefined,
              { event: 'parking', silent: true, liveUrl: url, location: g },
            ),
          )
        }
        if (parkNoticeTimer.current) clearTimeout(parkNoticeTimer.current)
        parkNoticeTimer.current = setTimeout(tryNotice, 3000)
      }
    } else if (!loop.isRecording && !offroad && !quitting.current) {
      // ieșire din Parcare (mașina a plecat sau ai ales condusul): ecranul s-a aprins, filmăm imediat
      // (dacă sesiunea se reconfigurează pe noul mod, bucla pornește singură când e gata).
      // Dacă un incident din parcare filma deja, bucla continuă singură pe noul mod (fără oprire).
      // Cu camera oprită se înregistrează drumul, fără video.
      startDrive()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parking])

  // Când începem să conducem pe mod Zi sau Noapte, trimitem pe Telegram linkul către video live
  const driveStartLiveSent = useRef(false)
  useEffect(() => {
    if (parking || !loop.isRecording) {
      if (parking) driveStartLiveSent.current = false
      return
    }
    if (driveStartLiveSent.current) return
    const t = getSettings().telegram
    if (!telegramReady(t)) return
    let cancelled = false
    const started = Date.now()
    const sendDriveLive = () => {
      if (cancelled || parkingRef.current || !isRecRef.current || driveStartLiveSent.current) return
      const url = publicLiveUrl()
      const waitMore = liveOnRef.current && getSettings().live.tunnel && (linksPendingRef.current || !publicLiveUrl()) && !tunnelErrRef.current
      if (waitMore && Date.now() - started < PARK_LINK_WAIT_MS) {
        setTimeout(sendDriveLive, 2000)
        return
      }
      if (!url) return
      driveStartLiveSent.current = true
      markLiveLinkSent(liveLinksRef.current)
      void whereNow().then((g) =>
        alertAsync(
          tr('🚗 Condus pornit ({mode})\n{0}', { mode: modeNameRef.current, 0: liveText() }),
          undefined,
          { event: 'trip', force: true, silent: true, liveUrl: url, location: g, pin: false },
        ),
      )
    }
    const timer = setTimeout(sendDriveLive, 2500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parking, loop.isRecording])
  // Parcare și aplicația iese din prim-plan (ecran blocat cu butonul, altă aplicație peste ea): pe Android
  // supravegherea continuă cu serviciul de înregistrare. Fără el, și pe iPhone, se oprește. Anunțăm asta pe
  // Telegram cât încă avem câteva secunde, ca să nu pară că „nu face nimic”, și la revenire.
  const parkPausedAt = useRef(0)
  useEffect(() => {
    if (!parking) {
      parkPausedAt.current = 0
      return
    }
    if (!alive) {
      parkPausedAt.current = Date.now()
      journalEvent('mode', tr('Parcare: supraveghere întreruptă (aplicația nu mai e pe ecran)'), 1)
      alertAsync(
        tr('⚠️ Supraveghere parcare întreruptă\nAplicația nu mai e pe ecran (telefon blocat sau altă aplicație deschisă); camera și senzorii sunt opriți până o redeschizi.'),
        undefined,
        { event: 'parking' },
      )
    } else if (parkPausedAt.current) {
      const off = Math.round((Date.now() - parkPausedAt.current) / 60_000)
      parkPausedAt.current = 0
      journalEvent('mode', tr('Parcare: supraveghere reluată'))
      const text = tr('🅿️ Supraveghere parcare reluată\nA fost întreruptă {0}.', { 0: off < 1 ? tr('sub un minut') : `${off} min` })
      void whereNow().then((g) =>
        alertAsync(text + liveLine(), undefined, { event: 'parking', silent: true, liveUrl: publicLiveUrl(), location: g, pin: false }),
      )
    }
  }, [parking, alive])
  // camera nu pornește în parcare (ex. combinație de fluxuri refuzată): spunem o dată, senzorii merg în continuare
  const camWarned = useRef(false)
  useEffect(() => {
    if (!parking || !alive || ready || loop.isRecording || camOff) {
      if (ready) camWarned.current = false
      return
    }
    const t = setTimeout(() => {
      if (camWarned.current) return
      camWarned.current = true
      journalEvent('mode', tr('Parcare: camera nu a pornit în 30 s; supraveghere doar cu accelerometrul'), 1)
      parkingNote(tr('Parcare: camera nu a pornit; supravegherea merge doar cu accelerometrul'), 'error')
      alertAsync(tr('⚠️ Parcare: camera nu a pornit\nSupravegherea merge doar cu accelerometrul (impact, înclinare); fără clip.'), undefined, {
        event: 'parking',
      })
    }, 30_000)
    return () => clearTimeout(t)
  }, [parking, alive, ready, loop.isRecording, camOff])

  // ---- Auto-record / Auto-resume: filmarea pornește singură la plecare ----
  /** camera poate porni acum: e gata sau, în fundal, se redeschide ea (vezi startAll) */
  const canStart = ready || (!appActive && CAMERA_IN_BACKGROUND && bgOn && !camOff)
  const autoRec = useAutoRecord({
    settings: settings.autoRecord,
    gps,
    recording: driveRec || loop.wanted,
    allowed: canStart && !camOff && !parking && !offroad && !thermalStopped.current && !batteryLow(),
    start: (why) => {
      const text = why === 'resume' ? tr('Mașina a plecat: filmarea reia') : tr('Mașina a plecat: filmarea pornește')
      journalEvent('mode', text)
      notify(text)
      startAll()
    },
  })
  autoRecRef.current = autoRec
  useEffect(() => {
    if (offroad || parking || camOff || !settings.autoRecord.resume) setWaitUntil(0)
  }, [offroad, parking, camOff, settings.autoRecord.resume])
  useEffect(() => {
    if (!waitUntil) return
    const id = setInterval(() => {
      // oprită de căldură: așteptăm cât ține răcirea
      if (Date.now() > waitUntil && !thermalStopped.current) setWaitUntil(0)
    }, 15_000)
    return () => clearInterval(id)
  }, [waitUntil])

  // ---- baterie: sub prag și scos din priză, filmarea se oprește curat ----
  const lowPct = useBatteryLow(settings.minBatteryPct)
  useEffect(() => {
    // după oprire, `driveRec` mai ține o clipă: contează ce se cere, ca să nu anunțăm de două ori
    if (lowPct == null || !(loop.wantsRecording.current || routeOnly)) return
    const why = tr('baterie {0}%, telefonul nu e la încărcat', { 0: lowPct })
    journalEvent('power', tr('Filmarea oprită: {why}', { why }), 2)
    notify(tr('Filmarea oprită: {why}', { why }), 'error')
    if (!settings.alertsMuted) beepSequence(2)
    if (!parking) {
      noteStop(why, 'auto')
      stopReason.current = why
      void whereNow().then((g) => alertAsync(tr('🔋 Filmarea oprită: {why}', { why }), undefined, { event: 'recStopped', location: g }))
    }
    setRouteOnly(false)
    stopAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lowPct != null, routeOnly, loop.wanted])

  // ---- înregistrarea s-a oprit la condus (de la buton, widget, ieșire din aplicație…) -> Telegram ----
  // opririle automate (Bluetooth / alimentare / termic) au alerta lor; intrarea în Parcare nu contează.
  // Așteptăm puțin: schimbarea de cameră / rezoluție oprește scurt și pornește la loc.
  const wasRecording = useRef(false)
  useEffect(() => {
    const was = wasRecording.current
    wasRecording.current = loop.isRecording
    // în Offroad oprești și pornești filmarea când vrei, iar la Finish se oprește singură
    if (!was || loop.isRecording || parking || stopReason.current || offroad || cameraIsOff() || probing()) return
    if (offroadStop.current) {
      offroadStop.current = false
      return
    }
    const t = setTimeout(() => {
      // încă cerută: camera se reface, iar golul are rândul lui (vezi onGap)
      if (isRecRef.current || loop.wantsRecording.current || parkingRef.current || stopReason.current || cameraIsOff()) return
      journalEvent('stop', tr('Înregistrarea s-a oprit (la condus)'), 1)
      void whereNow().then((g) =>
        alertAsync(
          tr('⏹ Înregistrarea s-a oprit\nMod {current}: camera nu mai filmează. Dacă n-ai oprit-o tu, deschide aplicația.', { current: modeNameRef.current }),
          undefined,
          { event: 'recStopped', location: g },
        ),
      )
    }, 20_000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loop.isRecording])

  // ---- OBD-II: sesiunea cu adaptorul (reconectare singură), alertele lui pe Telegram ----
  useEffect(() => {
    // adaptor nou ales (sau alt tip de legătură): sesiunea pornește de la capăt cu el
    if (settings.obd.enabled && settings.obd.address) void obdRestart()
    else void obdStop()
  }, [settings.obd.enabled, settings.obd.address, settings.obd.transport])
  useEffect(() => {
    setObdAlertHandler((text) => {
      void whereNow().then((g) => alertAsync(text, undefined, { event: 'obd', location: g }))
    })
    return () => setObdAlertHandler(null)
  }, [whereNow])
  setTelegramLive({ obdLine: settings.obd.enabled ? obdSummaryLine : null })
  // înregistrarea a pornit (de obicei: mașina a pornit) -> adaptorul OBD e alimentat, reîncercăm acum
  useEffect(() => {
    if (driveRec) obdKick()
  }, [driveRec])

  // ---- mașina oprită (călătoria în pauză, filmarea continuă); din Parcare înapoi la condus când pleacă ----
  useParkingAuto({ gps, parking, driving: (driveRec || loop.wanted) && !parking && !offroad, onLongStop: setLongStop, canPark: () => appActiveRef.current || isPlugged() === true, onPark: goParking, driveModeRef: lastDriveMode })

  // ---- proba de filmare din configurare ----
  const probeCam = useRef({ ready, recording: loop.isRecording, start: startAll, stop: stopAll })
  probeCam.current = { ready, recording: loop.isRecording, start: startAll, stop: stopAll }
  useEffect(() => {
    setProbeCamera({
      ready: () => probeCam.current.ready,
      recording: () => probeCam.current.recording,
      start: () => probeCam.current.start(),
      stop: () => probeCam.current.stop(),
    })
    return () => setProbeCamera(null)
  }, [])

  // ---- semnul de viață: dacă aplicația moare cât lucrează, la pornire spunem când și de ce ----
  const working = offroad ? (tracking || loop.isRecording ? 'offroad' : null) : parking ? 'parking' : driveRec || loop.wanted ? 'drive' : null
  useEffect(() => {
    if (!working) return markIdle()
    markWorking(working)
    const id = setInterval(() => markWorking(working), 30_000)
    return () => clearInterval(id)
  }, [working])

  // ---- mersul în fundal: cât filmăm, așteptăm plecarea, în Parcare sau pe un traseu Offroad ----
  // „cerută” și nu doar „se scrie”: cât se reface camera, serviciul trebuie să rămână
  wantsBgCam.current = !camOff && (loop.isRecording || loop.wanted || parking)
  useBackground(
    offroad ? (tracking || loop.isRecording || loop.wanted ? 'offroad' : null) : parking ? 'parking' : driveRec || loop.wanted ? 'drive' : waitUntil ? 'wait' : null,
    speed,
    loop.isRecording,
    () => tripActive() && tripPausedAt() == null,
  )
  useOffroadCare({ on: offroad, tracking, recording: loop.isRecording, speed, start: startAll, stop: stopAll, filmable: !camOff && settings.offroad.phoneIn === 'mount' })
  // filmarea oprită în fundal: după ce clipul s-a închis, camera se eliberează pentru alte aplicații
  useEffect(() => {
    if (!bgCam || parking || loop.isRecording || frontLoop.isRecording) return
    const t = setTimeout(() => {
      if (!loop.wantsRecording.current) setBgCam(false)
    }, 3000)
    return () => clearTimeout(t)
  }, [bgCam, parking, loop.isRecording, frontLoop.isRecording, loop.wantsRecording])

  // ---- trecerea pe 1080p la cald (și înapoi după răcire) ----
  // Nu lăsăm reconfigurarea să taie înregistrarea din mers: oprim filmarea, așteptăm să se închidă
  // segmentul (fișierul finalizat), abia apoi schimbăm rezoluția și pornim din nou.
  const wantHot = thermalOn && thermal.level >= 1
  // plafonul schimbă ceva doar peste 1080p sau cu stabilizarea pornită; altfel nu oprim filmarea degeaba
  const hotMatters = Math.min(coldTarget.width, coldTarget.height) > 1080 || (settings.sensors.stabilization && !detect && !isDual)
  const hotSwitch = useRef<{ target: boolean; phase: 'stopping' | 'restart' } | null>(null)
  useEffect(() => {
    if (hotSwitch.current || wantHot === thermalHot) return
    const rec = loop.isRecording || frontLoop.isRecording
    // în parcare filmarea pornește doar la eveniment: schimbăm între clipuri, fără repornire
    if (!rec || !hotMatters || parking) {
      if (!rec || !hotMatters) setThermalHot(wantHot)
      return
    }
    hotSwitch.current = { target: wantHot, phase: 'stopping' }
    journalEvent('thermal', wantHot ? tr('Cald: filmarea se oprește și repornește la 1080p') : tr('Răcit: filmarea repornește la rezoluția modului'))
    stopAll()
    // plasă: dacă recorderul nu confirmă oprirea, schimbăm oricum după 4 s
    setTimeout(() => {
      if (hotSwitch.current?.phase === 'stopping') {
        hotSwitch.current.phase = 'restart'
        setThermalHot(hotSwitch.current.target)
      }
    }, 4000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantHot, thermalHot, hotMatters, parking, loop.isRecording])
  useEffect(() => {
    const sw = hotSwitch.current
    if (!sw) return
    if (sw.phase === 'stopping' && !loop.isRecording && !frontLoop.isRecording) {
      sw.phase = 'restart'
      setThermalHot(sw.target)
      // plasă: camera nu mai raportează „gata” -> cerem oricum filmarea (pornește când e gata)
      setTimeout(() => {
        if (hotSwitch.current !== sw) return
        hotSwitch.current = null
        if (!thermalStopped.current) startAll()
      }, 10_000)
    } else if (sw.phase === 'restart' && thermalHot === sw.target && ready) {
      hotSwitch.current = null
      // între timp a ajuns la „urgență” și s-a oprit: repornirea o face răcirea
      if (!thermalStopped.current) startAll()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loop.isRecording, frontLoop.isRecording, thermalHot, ready])

  // ---- protecție termică: la nivel critic oprim curat (segmentul se închide), repornim după răcire ----
  useEffect(() => {
    const t = settings.thermal
    if (thermal.level >= 4 && t.enabled && t.stopAtCritical && loop.isRecording) {
      thermalStopped.current = true
      const why =
        thermal.tempC != null
          ? tr('Telefonul a ajuns la {0} °C (supraîncălzire)', { 0: thermal.tempC.toFixed(1) })
          : tr('Sistemul raportează supraîncălzire de urgență')
      journalEvent('thermal', tr('{why}: înregistrarea oprită în siguranță', { why }), 2)
      // sticky până la răcire (nivel <= 2); textul lung la tap
      hudAlert('thermal_critical', tr(HUD.thermalCritical), {
        detail: tr('{why}: înregistrarea se oprește pentru răcire', { why }),
        fallback: () => notify(tr('{why}: înregistrarea se oprește pentru răcire', { why }), 'info'),
      })
      void whereNow().then((g) =>
        alertAsync(tr('🌡️ Înregistrarea oprită: supraîncălzire\n{why}. Segmentul a fost salvat; înregistrarea repornește automat după răcire.', { why }), undefined, {
          event: 'recStopped',
          location: g,
        }),
      )
      stopReason.current = why
      autoStopped.current = true
      if (!parking && !offroad) noteStop(why, 'auto')
      stopAll()
    } else if (thermal.level <= 2 && thermalStopped.current) {
      clearAlert('thermal_critical')
      // camera nu e gata chiar acum: rămâne de reluat când e (înainte, reluarea se pierdea)
      const again = t.resumeWhenCool && !parking && !loop.wanted
      if (again && !canStart && !camOff && Date.now() - (lastStop.current?.at ?? 0) < RESUME_MS) return
      thermalStopped.current = false
      if (again && canStart) {
        journalEvent('thermal', tr('Telefonul s-a răcit: înregistrarea repornește'))
        notify(tr('Telefonul s-a răcit, înregistrarea repornește'))
        startAll()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thermal.level, loop.isRecording, canStart])

  // ---- alertă de viteză (bip) ----
  // limita recunoscută de pe drum (semne) are prioritate față de valoarea fixă din Setări
  const signLimit = signs.active && settings.signs.limitAlert ? signKmh : 0
  // limita drumului pentru bip (vezi prioritatea mai sus), apoi valoarea fixă din Setări
  const roadLimit = useMapLimit ? (settings.speedMap.alert ? mapKmh : 0) : signLimit
  // ce limită arătăm (chiar dacă bipul după ea e oprit)
  const shownLimit = useMapLimit ? mapKmh : signKmh
  const mapSign = useMemo<RecognizedSign | null>(() => {
    const lc = useMapLimit ? limitClassOf(mapKmh) : -1
    // since 0: fără animația „mare” de la semnele noi, apare direct lângă viteză
    return lc >= 0 ? { ...SIGNS[lc], classId: lc, at: Date.now(), since: 0 } : null
  }, [mapKmh, useMapLimit])
  const alertKmh = roadLimit > 0 ? roadLimit + (settings.signs.limitTolerance ?? 0) : settings.speedAlertKmh
  // în Offroad nu există limite, deci nici bip, oricât ar fi valoarea fixă
  const speedOver = useSpeedAlert(speed, offroad ? 0 : alertKmh, settings.alertsMuted)
  // culoarea vitezei: față de limita reală (fără toleranță), albă până la ea, roșie la +50 km/h
  const colorLimit = roadLimit > 0 ? roadLimit : shownLimit > 0 ? shownLimit : settings.speedAlertKmh
  // rotunjit ca pe afișaj: „50” la limita 50 rămâne alb
  const speedKmh = speed != null ? Math.round(speed * 3.6) : null
  const speedTint = speedKmh != null && colorLimit > 0 && speedKmh > colorLimit ? speedColor(speedKmh, colorLimit) : undefined
  // overlay-ul complet pe pagina Live: limita, semnul, culoarea vitezei, motorul, căldura, Supravegherea
  {
    const sg = signs.active ? signs.current : null
    const issues = engineIssues()
    const worst = issues.find((i) => i.severity === 'stop') ?? issues.find((i) => i.severity === 'service') ?? null
    liveExtraRef.current = {
      limit: shownLimit > 0 ? shownLimit : null,
      speedTint: speedTint ?? null,
      // semnul de limită e deja în cercul de lângă viteză
      sign: sg && !sg.limit ? tr(sg.label) : null,
      engine: worst ? { sev: worst.severity, text: tr(worst.title) + (worst.value ? ` (${worst.value})` : ''), n: issues.length } : null,
      tempC: thermal.tempC != null ? Math.round(thermal.tempC) : null,
      surv,
      muted: settings.alertsMuted,
    }
  }

  // ---- widget + scurtături: dashcam://action/<toggle|save|parking> ----
  useEffect(() => setWidgetRecording(driveRec), [driveRec])
  const actionRef = useRef<(a: string) => void>(() => {})
  actionRef.current = (action: string) => {
    if (action === 'toggle') {
      if (driveRec || loop.wanted) askStopDrive('widget')
      else startDrive()
    } else if (action === 'start') {
      if (!driveRec) startDrive()
    } else if (action === 'stop') {
      if (driveRec || loop.wanted) askStopDrive('widget')
    } else if (action === 'save') {
      if (loop.isRecording) saveAll('Widget')
      else {
        // aplicația abia s-a deschis: pornim și salvăm imediat ce merge
        pendingParkingEvent.current = 'Widget'
        startAll()
      }
    } else if (action === 'parking') {
      if (!parking) goParking()
    } else if (action === 'quit' || action === 'closed') {
      // „Oprește” din notificare sau aplicația închisă din lista de recente; traseul Offroad rămâne deschis.
      // Din notificare, cu Auto-resume, filmarea reia la plecare; apăsat a doua oară, nu mai așteaptă.
      cancelStop()
      quitting.current = true
      if (driveRec || loop.wanted) stopDrive(action === 'closed' ? 'closed' : 'notification')
      else {
        setWaitUntil(0)
        if (!parking) autoRecRef.current?.block()
      }
      if (parking) resumeDriving()
    }
  }
  const pendingAction = useRef<string | null>(null)
  useEffect(() => {
    const handle = (url: string | null | undefined) => {
      const m = url ? /^dashcam:\/\/action\/(\w+)/.exec(url) : null
      if (m) pendingAction.current = m[1]
    }
    Linking.getInitialURL().then(handle).catch(() => {})
    const sub = Linking.addEventListener('url', (e) => handle(e.url))
    const ios = takePendingAction()
    if (ios) pendingAction.current = ios
    const off = onQuickAction((a) => (pendingAction.current = a))
    return () => {
      sub.remove()
      off()
    }
  }, [])
  // acțiunile se execută doar cu camera gata (la pornire la rece mai durează o secundă)
  useEffect(() => {
    const t = setInterval(() => {
      const a = pendingAction.current
      if (!a) return
      if (a === 'quit' || a === 'closed') {
        // oprirea nu așteaptă camera
      } else if (cameraIsOff()) {
        // „salvează” cerut de tine din widget pornește și camera, ca și „pornește” în Offroad; restul merg și fără ea
        if (a === 'save' || (getSettings().offroad.enabled && a !== 'stop' && a !== 'parking')) return setCameraOff(false)
      } else if (!ready) return
      pendingAction.current = null
      actionRef.current(a)
    }, 400)
    return () => clearInterval(t)
  }, [ready])

  // ---- ecran negru + luminozitate ----
  const [lastTouch, setLastTouch] = useState(Date.now())
  const [black, setBlack] = useState(parking)
  const [parkingWoken, setParkingWoken] = useState(false)
  const touch = useCallback(() => {
    touchedAt.current = Date.now()
    setLastTouch(Date.now())
    setBlack(false)
    if (parkingRef.current) setParkingWoken(true)
  }, [])
  // problemă gravă la motor (supraîncălzire, ulei, rateuri…): 5 bipuri lipite și tari, o singură secvență pe problemă
  useEffect(() => {
    setEngineCriticalHandler(() => {
      // ecranul negru / micșorat se aprinde, ca pictograma și „Oprește acum” să se vadă din mers
      touch()
      const st = getSettings()
      if (st.alertsMuted && !st.obd.criticalBeepsOverMute) return
      beepSequence(5)
    })
    return () => setEngineCriticalHandler(null)
  }, [touch])
  // „Ține ecranul aprins”: în modurile de condus fără ecran negru și fără economisire (parcarea rămâne cum e)
  const keepOn = settings.keepScreenOn && !parking
  // La intrarea în modul Parcare, ecranul se stinge imediat (negru)
  useEffect(() => {
    if (parking && visible) {
      setBlack(true)
      setParkingWoken(false)
    } else if (!parking) {
      setParkingWoken(false)
    }
  }, [parking, visible])
  useEffect(() => {
    if (parking) {
      if (!visible || !parkingWoken) return
      const delayMs = (mode.blackScreenAfterSec > 0 ? mode.blackScreenAfterSec : 15) * 1000
      const t = setTimeout(() => {
        setBlack(true)
        setParkingWoken(false)
      }, delayMs)
      return () => clearTimeout(t)
    }
    setBlack(false)
    if (!visible || keepOn || mode.blackScreenAfterSec <= 0) return
    const t = setTimeout(() => setBlack(true), mode.blackScreenAfterSec * 1000)
    return () => clearTimeout(t)
  }, [lastTouch, mode.blackScreenAfterSec, visible, keepOn, parking, parkingWoken])
  // economisire baterie: după afterSec fără atingere luminozitatea coboară la procentul setat (implicit 30%)
  const [dimmed, setDimmed] = useState(false)
  const bs = settings.batterySaver
  useEffect(() => {
    setDimmed(false)
    if (!visible || keepOn || !bs.enabled || bs.afterSec <= 0) return
    const t = setTimeout(() => setDimmed(true), bs.afterSec * 1000)
    return () => clearTimeout(t)
  }, [lastTouch, visible, keepOn, bs.enabled, bs.afterSec])
  let dimTarget = dimmed ? Math.min(bs.brightness, mode.brightness ?? 1) : mode.brightness
  // ecranul încălzește și el: moderat -> cel mult 30%, sever și peste -> 15%. La 5% (cât era)
  // imaginea părea neagră ziua, în mașină, iar atingerea nu ajuta. Acum o atingere dă ecranul
  // normal pentru un minut, chiar și cu telefonul încins.
  const [touchedRecently, setTouchedRecently] = useState(true)
  useEffect(() => {
    setTouchedRecently(true)
    const t = setTimeout(() => setTouchedRecently(false), 60_000)
    return () => clearTimeout(t)
  }, [lastTouch])
  if (parking && parkingWoken && !black) dimTarget = 1
  if (!touchedRecently && thermalOn && thermal.level >= 2) dimTarget = Math.min(dimTarget ?? 1, 0.15)
  else if (!touchedRecently && thermalOn && thermal.level >= 1) dimTarget = Math.min(dimTarget ?? 1, 0.3)
  useScreenBrightness(!visible ? null : black ? 0.01 : dimTarget)


  // ceasul segmentului și secundele de salvare se numără în LiveHud (nu re-randăm tot ecranul de 2 ori pe secundă);
  // aici doar: salvarea în curs (chenarul roșu) și un tic pe minut pentru spațiul liber
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    const left = loop.savingUntil - Date.now()
    if (left <= 0) {
      setSaving(false)
      return
    }
    setSaving(true)
    const t = setTimeout(() => setSaving(false), left)
    return () => clearTimeout(t)
  }, [loop.savingUntil])
  const [minuteTick, setMinuteTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setMinuteTick((x) => x + 1), 60_000)
    return () => clearInterval(t)
  }, [])

  // ---- acțiuni ----
  const [flash, setFlash] = useState(false)
  const takePhoto = useCallback(async () => {
    touch()
    if (cameraIsOff()) {
      notify(tr('Camera e oprită'), 'info')
      return
    }
    if (detect) {
      notify(tr('În Parcare camera este folosită pentru detecție; fotografiile nu sunt disponibile'), 'info')
      return
    }
    // semnele țin locul output-ului de poze; pe Android poza iese atunci din preview, ca în față + spate
    if (signs.output && Platform.OS !== 'android') {
      notify(tr('Cât timp recunoașterea semnelor e activă, camera e ocupată și nu se pot face fotografii'), 'info')
      return
    }
    // imediat după pornirea camerei (sau cât se schimbă rezoluția) nu are cine face poza
    if (!engineRef.current.ready) {
      notify(tr('Camera pornește, mai încearcă o dată'), 'info')
      return
    }
    setFlash(true)
    setTimeout(() => setFlash(false), 120)
    debugLog('D', 'cameră', 'poză cerută')
    if (isDual || signs.output) {
      // fără output de poze pe camera din spate: salvăm imaginea preview-ului
      try {
        const view = backPreviewView.current
        if (!view || Platform.OS !== 'android') throw new Error(tr('în modul Spate + Față fotografiile sunt disponibile doar pe Android'))
        const img = await view.takeSnapshot()
        const path = await img.saveToTemporaryFileAsync('jpg', 92)
        const at = Date.now()
        const kept = await keepFile(path, { offroad: getSettings().offroad.enabled })
        savePhotoMeta(kept.path, at)
        notify(tr('Poză salvată din preview ({width}×{height})', { width: img.width, height: img.height }), 'save')
      } catch (e) {
        console.warn('Eroare la poză', e)
        if (cameraIsOff()) notify(tr('Poza nu s-a mai făcut: camera a fost oprită'), 'info')
        else notify(tr('Eroare la poză: {message}', { message: errorText(e) }), 'error')
      }
      return
    }
    setPhotoBusy(true)
    try {
      const at = Date.now()
      const file = await photoOutput.capturePhotoToFile({ flashMode: 'off', enableShutterSound: false }, {})
      const kept = await keepFile(file.filePath, { offroad: getSettings().offroad.enabled })
      // poziția, viteza, semnul și OBD-ul din clipa pozei: overlay-ul se alege la export
      savePhotoMeta(kept.path, at)
      notify(tr('Poză salvată ({width}×{height})', { width: file.width, height: file.height }), 'save')
    } catch (e) {
      console.warn('Eroare la poză', e)
      if (cameraIsOff()) notify(tr('Poza nu s-a mai făcut: camera a fost oprită'), 'info')
      else notify(tr('Eroare la poză: {message}', { message: errorText(e) }), 'error')
    } finally {
      setPhotoBusy(false)
    }
  }, [photoOutput, touch, detect, signs.output, isDual])

  const save = useCallback(
    (reason: string) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
      if (routeRecRef.current) return notify(tr('Drumul se înregistrează fără video: nu există clip de salvat'), 'info')
      saveAll(reason)
    },
    [saveAll],
  )

  // captură de ecran cu tot overlay-ul (dublu tap): ce se vede pe ecran, cu imaginea camerei
  const shotBusy = useRef(false)
  const takeScreenshot = useCallback(async () => {
    if (shotBusy.current) return
    shotBusy.current = true
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15)
    const out = new File(Paths.cache, `SCREEN_${stamp}.jpg`) // i18n-ignore
    let photoPath: string | null = null
    try {
      // iPhone: stratul camerei nu se poate citi din interfață; o poză făcută acum ține locul preview-ului
      if (Platform.OS === 'ios' && !detect && !signs.output && !isDual) {
        try {
          const ph = await photoOutput.capturePhotoToFile({ flashMode: 'off', enableShutterSound: false }, {})
          photoPath = ph.filePath
        } catch {}
      }
      const r = await captureScreen(out.uri, 92, photoPath)
      if (!r) throw new Error(tr('captura ecranului cere versiunea nouă a aplicației'))
      // blițul vine după captură, ca să nu iasă alb în imagine
      setFlash(true)
      setTimeout(() => setFlash(false), 90)
      await keepFile(r.path, { offroad: getSettings().offroad.enabled })
      notify(
        Platform.OS === 'ios' && !photoPath
          ? tr('Captură de ecran salvată (fără imaginea camerei în modul acesta)')
          : tr('Captură de ecran salvată ({width}×{height})', { width: r.width, height: r.height }),
        'save',
      )
    } catch (e) {
      notify(tr('Captura de ecran nu a putut fi salvată: {message}', { message: (e as Error).message }), 'error')
    } finally {
      shotBusy.current = false
      if (photoPath) {
        try {
          new File(photoPath.startsWith('file://') ? photoPath : `file://${photoPath}`).delete()
        } catch {}
      }
    }
  }, [photoOutput, detect, signs.output, isDual])

  // atingeri pe imagine: 1 = doar trezește ecranul, 2 = captură de ecran, 3 = salvează clipul.
  // Așteptăm fereastra de timp după fiecare atingere ca dublul să nu pornească înaintea triplului.
  const taps = useRef<{ n: number; timer: ReturnType<typeof setTimeout> | null }>({ n: 0, timer: null })
  const tapCfg = useRef({ save: settings.tapToSave, shot: settings.doubleTapShot, ms: settings.tapWindowMs })
  tapCfg.current = { save: settings.tapToSave, shot: settings.doubleTapShot, ms: settings.tapWindowMs }
  const gestureActions = useRef({ save, takeScreenshot })
  gestureActions.current = { save, takeScreenshot }
  useEffect(() => () => {
    if (taps.current.timer) clearTimeout(taps.current.timer)
  }, [])
  const onTapScreen = useCallback(() => {
    touch()
    // În modul Parcare, un tap doar aprinde ecranul (nu pornește înregistrarea, nu salvează, nu face captură)
    if (parkingRef.current) return
    const t = taps.current
    const cfg = tapCfg.current
    if (t.timer) clearTimeout(t.timer)
    t.timer = null
    t.n += 1
    const fire = (n: number) => {
      t.n = 0
      t.timer = null
      if (n >= 3 && cfg.save) gestureActions.current.save('Tap')
      else if (n === 2 && cfg.shot) void gestureActions.current.takeScreenshot()
    }
    if (t.n >= 3) return fire(3)
    // fără triplu tap, dublul pornește imediat
    if (t.n === 2 && !cfg.save) return fire(2)
    if (!cfg.save && !cfg.shot) return fire(0)
    const n = t.n
    t.timer = setTimeout(() => fire(n), Math.max(200, Math.min(800, cfg.ms || 350)))
  }, [touch])

  // ---- selecție rapidă de pe ecranul principal ----
  const [picker, setPicker] = useState<'mode' | 'res' | null>(null)
  /** panoul de acces rapid (butonul cu glisoare) */
  const [quick, setQuick] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  useEffect(() => {
    if (!visible || !openNav) return
    setNavOpen(true)
    onNavOpened()
  }, [visible, openNav, onNavOpened])
  useEffect(() => {
    if (!visible) setQuick(false)
  }, [visible])
  const pickMode = useCallback(
    (id: string) => {
      touch()
      setPicker(null)
      if (getSettings().offroad.enabled && settings.modes.find((m) => m.id === id)?.isParking) return noOffroadParking()
      updateSettings((s) => ({ ...s, activeModeId: id }))
      notify(tr('Mod: {0}', { 0: tr(settings.modes.find((m) => m.id === id)?.name ?? '') }))
    },
    [settings.modes, touch],
  )
  const pickResolution = useCallback(
    (videoResolution: string) => {
      touch()
      setPicker(null)
      updateMode(mode.id, { videoResolution })
    },
    [mode.id, touch],
  )
  const cycle = useMemo(() => cameraCycle(options, !!dualPair), [options, dualPair])
  const currentCamKey = isDual ? DUAL_KEY : option?.key ?? ''
  const camLabel = isDual ? tr('Spate + Față') : option?.short ?? tr('Cameră')
  const cycleCamera = useCallback(() => {
    touch()
    setPicker(null)
    if (cycle.length < 2) {
      if (dualPair === null) notify(tr('Față + spate simultan nu este disponibil aici. {0}', { 0: dualUnsupportedReason() ?? '' }).trim(), 'info')
      return
    }
    const next = cycle[(cycle.indexOf(currentCamKey) + 1) % cycle.length]
    // ultimul pas al ciclului: pe telefoanele fără față + spate simultan spunem de ce lipsește
    if (dualPair === null && cycle.indexOf(next) === 0) {
      notify(tr('Față + spate simultan nu este suportat pe acest telefon. {0}', { 0: dualUnsupportedReason() ?? '' }).trim(), 'info')
    }
    updateMode(mode.id, { cameraKey: next })
    const label = next === DUAL_KEY ? tr('Spate + Față') : options.find((o) => o.key === next)?.label ?? next
    notify(tr('Cameră: {label}', { label }))
  }, [cycle, currentCamKey, mode.id, options, option, touch, dualPair])
  const toggleMic = useCallback(() => {
    touch()
    if (!mic.hasPermission) {
      notify(tr('Aplicația nu are acces la microfon (din setările telefonului)'), 'error')
      return
    }
    const next = !mode.recordAudio
    updateMode(mode.id, { recordAudio: next })
    notify(next ? tr('Microfon pornit') : tr('Fără sunet'))
  }, [mic.hasPermission, mode.id, mode.recordAudio, touch])
  const cycleSensitivity = useCallback(() => {
    touch()
    const next = ((mode.impactSensitivity + 1) % 4) as 0 | 1 | 2 | 3
    updateMode(mode.id, { impactSensitivity: next })
  }, [mode.id, mode.impactSensitivity, touch])

  const isRecording = driveRec || frontLoop.isRecording
  // problemele motorului (OBD) trec prin slotul de alertă, cu prioritate (Oprește acum = 90)
  const engineOn = visible && !parking && settings.obd.enabled && settings.obd.engineAlerts !== false
  useEngineAlertQueue(engineOn)
  // eticheta de stocare se recalculează rar (la fiecare minut / schimbare de setare)
  const storageLabel = useMemo(() => {
    const st = storageStatus()
    return `${st.label} · ${formatBytes(st.freeBytes)}`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.storageLocation, minuteTick])
  // spațiul contează doar când filmarea cerută nu merge: altfel bucla își face singură loc
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const full = useMemo(() => gapWhy != null && noSpace(), [gapWhy, minuteTick, visible])
  // intervalul real al sesiunii (după output-uri), plafonat la 3x afișat în useCameraEngine
  const zi = engine.zoomInfo
  const zoomRange = useMemo<ZoomRange | null>(
    () => (zi ? { min: zi.min, max: zi.max, scale: zi.scale } : null),
    [zi?.min, zi?.max, zi?.scale],
  )
  const commitZoom = useCallback(
    (z: number) => {
      if (!zoomKey) return
      engine.setZoomNow(z)
      updateSettings((x) => ({ ...x, zoom: { ...x.zoom, [zoomKey]: Math.round(z * 100) / 100 } }))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoomKey, engine.setZoomNow],
  )
  // un zoom salvat înainte de limita de 3x coboară la maxim
  useEffect(() => {
    if (zoomRange && zoom > zoomRange.max + 0.01) commitZoom(zoomRange.max)
  }, [zoomRange, zoom, commitZoom])
  const speedText =
    speed == null ? '—' : String(Math.round(settings.speedUnit === 'kmh' ? speed * 3.6 : speed * 2.23694))

  // stările stau printre pastilele HUD-ului, care se așază singure: puse separat peste ecran acopereau butoane
  const notes: HudNote[] = []
  // și când merg: fără semne pe drum nu se vedea nicăieri că rulează
  if (signsStatus)
    notes.push({
      key: 'signs',
      color: signsStatus.tone === 'ok' ? '#2ee66b' : signsStatus.tone === 'warn' ? '#ffb020' : '#ff4040',
      text: signsStatus.tone === 'ok' && !signsDiag ? tr('Semne active') : signsStatus.text,
      onPress: () => {
        touch()
        updateSettings((x) => ({ ...x, signs: { ...x.signs, debug: !x.signs.debug } }))
      },
    })
  // de ce scrie „OPRIT” deși n-ai oprit tu: stă cât ține problema, nu câteva secunde ca un mesaj
  const blocked = isRecording
    ? null
    : lowPct != null
      ? { text: tr('Baterie mică'), more: batteryRefuses }
      : gapWhy == null
        ? null
        : camTaken && !full
          ? { text: tr('Cameră ocupată'), more: () => notify(tr('Altă aplicație folosește camera. Închide-o; filmarea reia singură.'), 'error') }
        : full
          ? { text: tr('Fără spațiu'), more: () => notify(tr(NO_SPACE), 'error') }
          : { text: tr('Camera nu răspunde'), more: () => notify(tr('Nu se filmează: {why}. Camera se reface singură.', { why: gapWhy }), 'error') }
  if (blocked) notes.unshift({ key: 'blocked', color: '#ffb340', text: blocked.text, onPress: () => (touch(), blocked.more()) })
  if (liveStatus.viewers > 0) notes.push({ key: 'live', color: '#0a84ff', text: tr('Live: {0} se uită', { 0: liveStatus.viewers }) })
  const onRecord = () => {
    touch()
    // „vreau să înregistrez” contează ca pornit: un al doilea tap oprește, nu se pierde
    if (offroad && camOff && tracking) return notify(tr('Traseul se înregistrează deja, fără video. Pentru filmare pornește camera.'), 'info')
    if (isRecording || loop.wantsRecording.current) askStopDrive('rec')
    else if (camOff && !offroad) {
      notify(tr('Se înregistrează drumul, fără video'))
      startDrive()
    } else {
      setCameraOff(false)
      if (!ready && !batteryLow()) notify(tr('Camera pornește; înregistrarea începe imediat ce este pregătită'))
      startAll()
    }
  }
  const onCameraPower = () => {
    touch()
    const next = !cameraIsOff()
    // drumul nu se rupe: camera oprită din mers îl lasă să continue fără video, iar pornită reia filmarea
    const going = next ? !parking && !offroad && (loop.isRecording || loop.wantsRecording.current) : routeRec
    setCameraOff(next)
    if (going) {
      if (next) startRoute()
      else startAll()
    } else if (!next && offroad) startAll()
    // în Offroad camera pornită înseamnă și înregistrare: degeaba ar merge doar imaginea
    const text = next ? tr('Camera e oprită') : offroad ? tr('Camera pornește și înregistrează') : tr('Camera pornește')
    journalEvent('mode', text)
    notify(!next || parking || offroad ? text : going ? tr('Camera e oprită. Drumul se înregistrează mai departe, fără video') : tr('Camera e oprită. Record înregistrează drumul, fără video'), 'info')
  }
  const onSave = () => (touch(), save('Buton')) // i18n-ignore: motivul salvat în date
  // imaginea din mijlocul busolei Offroad: aceeași cameră, aceleași comenzi
  const lens = useLens()
  const lensBox = lens && !visible ? { position: 'absolute' as const, left: lens.x, top: lens.y, width: lens.size, height: lens.h ?? lens.size } : null
  useEffect(() => {
    cameraActions.current = { record: onRecord, switchCamera: cycleCamera, photo: () => void takePhoto(), save: onSave, mic: toggleMic, power: onCameraPower, zoom: commitZoom }
    setCameraLive({
      recording: isRecording,
      startedAt: loop.segmentStartedAt,
      savingUntil: loop.savingUntil,
      camera: camLabel,
      micOn: audio,
      off: camOff,
      parking,
      zoom,
      aspect: Math.max(videoTarget.width, videoTarget.height) / Math.min(videoTarget.width, videoTarget.height),
      road: device?.position !== 'front',
      zoomRange,
    })
  })
  useEffect(
    () => () => {
      cameraActions.current = null
      setCameraLive(null)
    },
    [],
  )

  // camera oprită: harta sau panoul cu senzori, doar cât ecranul camerei chiar se vede
  const onScreen = visible && appActive && !black
  const offView = useOffView()
  const offDash = camOff && onScreen && (offView !== 'map' || noMap)
  const openWayMap = useCallback(() => setWayMap(true), [])
  const miniMoved = useMiniMoved('road', portrait)
  const showMini = settings.miniMap && !settings.hudTextOnly && !parking && !camOff && onScreen && !wayMap && !lensBox
  const mini = parking || camOff
    ? null
    : {
        on: settings.miniMap,
        onToggle: () => (touch(), updateSettings((x) => ({ ...x, miniMap: !x.miniMap }))),
        // sub harta mare și cu ecranul stins n-are cine s-o vadă
        view: (width: number, height: number) => (showMini ? <MiniSlot screen="road" width={width} height={height} /> : null),
        moved: miniMoved,
      }
  // limita din cadranele temei Avionics: aceeași cifră, și când se vede deja ca semn
  const limitKmh = settings.showSpeed ? shownLimit || settings.speedAlertKmh : 0
  const shownDeckLimit = Math.round(settings.speedUnit === 'kmh' ? limitKmh : limitKmh / 1.609)
  const engineAlert = engineOn ? (
    <EngineAlert inline portrait={portrait} onOpen={onOpenObd ? () => (touch(), onOpenObd()) : undefined} onTouch={touch} />
  ) : null

  if (!device) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text style={styles.msg}>{tr('Se detectează camerele…')}</Text>
      </View>
    )
  }

  return (
    <View style={styles.fill}>
      {/* Preview-urile stau montate tot timpul, în același loc din arbore: remontarea lor (rotire,
          temă, revenire din fundal) schimba surfaceProvider-ul în timpul sesiunii și lăsa
          imaginea neagră / chenarul din față gol. Se schimbă doar stilul. */}
      {/* TextureView ca la PiP (care se rotea corect): rotația vine din Preview.targetRotation,
          nu din afișaj, deci și un flux fără transformarea camerei iese drept */}
      <NativePreviewView
        style={lensBox ?? StyleSheet.absoluteFill}
        previewOutput={backPreview}
        resizeMode={lensBox ? 'cover' : 'contain'}
        implementationMode="compatible"
        hybridRef={backPreviewRef}
      />
      {isDual && (
        <Animated.View pointerEvents="none" style={[styles.pipFrame, pip, lens && lensBox ? lensPip(lens) : { transform: pipDrag.transform }]}>
          {/* TextureView: stă corect peste preview-ul mare, se taie la colțuri și nu-și pierde
              suprafața când aplicația trece prin fundal (SurfaceView da chenar alb) */}
          <NativePreviewView
            style={StyleSheet.absoluteFill}
            previewOutput={frontPreview}
            resizeMode="cover"
            implementationMode="compatible"
            hybridRef={frontPreviewRef}
          />
        </Animated.View>
      )}

      {/* pe imagine: dublu tap = captură de ecran, triplu tap = salvează clipul; două degete = zoom */}
      <ZoomTapLayer
        range={zoomRange}
        value={zoom}
        onTap={onTapScreen}
        onStart={touch}
        onLive={engine.setZoomNow}
        onCommit={commitZoom}
      />
      {camOff && !lensBox && (
        // acoperă ultima imagine, care ar rămâne înghețată pe ecran
        <View style={[StyleSheet.absoluteFill, styles.camOff]} onTouchStart={touch}>
          {onScreen && offView === 'map' && <CameraOffMap gps={gps} heading={orient.heading ?? gps?.heading ?? null} hidden={offDash} onMissing={setNoMap} onPower={onCameraPower} />}
        </View>
      )}
      {/* mânerul de tragere al chenarului din față: deasupra zonei de tap, același loc cu chenarul */}
      {isDual && (
        <Animated.View
          {...pipDrag.panHandlers}
          style={[styles.pipHandle, { left: pip.left, top: pip.top, width: pip.width, height: pip.height }, { transform: pipDrag.transform }]}
        />
      )}

      {/* prin busola Offroad se vede doar imaginea, fără interfața camerei */}
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, lensBox && { opacity: 0 }]}>
      {saving && <View pointerEvents="none" style={styles.savingBorder} />}

      {offDash ? (
        <View style={StyleSheet.absoluteFill} onTouchStart={touch}>
          <CameraOffDash
            gps={gps}
            heading={orient.heading ?? gps?.heading ?? null}
            altitude={orient.altitude ?? gps?.altitude ?? null}
            grade={orient.grade}
            speedColor={speedTint}
            limit={shownLimit > 0 ? Math.round(settings.speedUnit === 'kmh' ? shownLimit : shownLimit / 1.609) : 0}
            status={tr(mode.name)}
            car={offView === 'obd'}
            note={offView === 'map' ? tr('Harta nu poate fi arătată acum: nu e descărcată și internetul lipsește.') : null}
            alerts
            engine={engineAlert}
            extra={[parking ? { icon: 'car-sport-outline', label: tr('Reia condusul'), onPress: () => (touch(), resumeDriving()) } : { icon: 'moon-outline', label: tr('Parcare'), onPress: () => (touch(), goParking()) }]}
            onPower={onCameraPower}
            onRecord={onRecord}
            since={routeRec ? routeSince : null}
            onMap={() => (touch(), setOffView('map'))}
            onQuick={() => (touch(), setQuick(true))}
            onMenu={() => (touch(), onOpenSettings())}
            onObd={onOpenObd ? () => (touch(), onOpenObd()) : undefined}
          />
        </View>
      ) : (
      <LiveHud
        theme={settings.uiTheme}
        segmentStartedAt={routeRec ? routeSince : loop.segmentStartedAt}
        noVideo={routeRec}
        savingUntil={loop.savingUntil}
        gforceOn={settings.showGForce && visible}
        impactG={lastImpact?.g}
        portrait={portrait}
        insets={insets}
        isRecording={isRecording}
        modeName={tr(mode.name)}
        camLabel={camLabel}
        resLabel={currentResLabel}
        onMode={() => (touch(), setPicker(picker === 'mode' ? null : 'mode'))}
        onCamera={cycleCamera}
        onRes={() => (touch(), setPicker(picker === 'res' ? null : 'res'))}
        storageLabel={storageLabel}
        telegramOn={telegramReady(settings.telegram)}
        speed={settings.showSpeed ? speedText : null}
        speedUnit={settings.speedUnit === 'kmh' ? 'km/h' : 'mph'}
        gThreshold={IMPACT_THRESHOLDS[mode.impactSensitivity] ?? 0}
        sensitivityLabel={lastImpact ? lastImpact.text : autoSaveLabel(IMPACT_THRESHOLDS[mode.impactSensitivity] ?? 0, !routeRec)}
        onSensitivity={cycleSensitivity}
        gps={settings.showGps ? gps : undefined}
        gpsStale={gpsStale}
        // sub harta mare nu s-ar vedea: atunci apar ca mesaje peste tot ecranul
        alertsOn={visible && !black && !(wayMap && !parking)}
        onRecord={onRecord}
        onPhoto={takePhoto}
        map={mini}
        cameraOff={camOff}
        onCameraPower={onCameraPower}
        onSettings={() => (touch(), onOpenSettings())}
        onQuick={() => (touch(), setQuick(true))}
        obdOn={settings.obd.enabled ? settings.obd.showInHud : null}
        notes={notes}
        parkingState={
          !parking
            ? null
            : camOff
              ? tr('camera oprită')
              : isRecording
              ? tr('înregistrare')
              : !settings.parking.detection
                ? tr('supraveghere: impact')
                : detector.presentFor > 0
                  ? `${tr(DETECTION_KIND)} ${detector.presentFor}s`
                  : tr('supraveghere')
        }
        signs={
          (mapSign || signs.active) && settings.showSpeed ? (
            <SignChips
              sign={signs.active ? signs.current : null}
              limit={mapSign ?? (useMapLimit ? null : signs.limit)}
              estimated={!!mapSign && !mapLimit?.explicit}
              over={speedOver && roadLimit > 0}
              size={(portrait ? 44 : 40) * partK}
              column
            />
          ) : null
        }
        speedLimit={
          // limita drumului se vede deja ca semn lângă viteză; pastila rămâne pentru alerta fixă
          // (sau pentru o limită din hartă fără pictogramă)
          (mapSign || (!useMapLimit && signKmh > 0 && signs.limit)) && settings.showSpeed
            ? 0
            : (shownLimit || settings.speedAlertKmh) > 0
              ? Math.round(
                  settings.speedUnit === 'kmh'
                    ? shownLimit || settings.speedAlertKmh
                    : (shownLimit || settings.speedAlertKmh) / 1.609,
                )
              : 0
        }
        speedOver={speedOver}
        speedColor={speedTint}
        obdKeys={
          settings.obd.enabled && settings.obd.showInHud && !parking
            ? (settings.obd.hudKeys ?? []).slice(0, settings.obd.deckCount)
            : null
        }
        onObd={onOpenObd ? () => (touch(), onOpenObd()) : undefined}
        compass={(() => {
          if (!settings.sensors.compass || parking) return null
          const parts: string[] = []
          if (orient.heading != null) parts.push(compassText(orient.heading))
          if (orient.grade != null && Math.abs(orient.grade) >= 2)
            parts.push(`${orient.grade > 0 ? '↗' : '↘'} ${Math.abs(Math.round(orient.grade))}%`)
          if (orient.altitude != null && orient.hasBaro) parts.push(`${Math.round(orient.altitude)} m`)
          return parts.length ? parts.join(' · ') : null
        })()}
        quick={
          visible && !black ? (
            <QuickActions
              parking={parking}
              resumeLeftMin={resumeLeftMin != null && resumeLeftMin > 0 ? resumeLeftMin : null}
              muted={settings.alertsMuted}
              agitated={agitated}
              surveillance={surv}
              onResume={() => (touch(), resumeDriving())}
              onToggleAlerts={() => (touch(), toggleAlerts())}
              style={{ position: 'relative' }}
            />
          ) : null
        }
        zoom={
          settings.zoomButtons && hasZoom(zoomRange) && !parking && visible && !black ? (
            <ZoomButtons
              range={zoomRange}
              value={zoom}
              onPick={(z) => {
                touch()
                commitZoom(z)
              }}
              accent={SKINS[settings.uiTheme].zoom ?? SKINS[settings.uiTheme].accent}
              k={partK}
              skin={SKINS[settings.uiTheme]}
              style={{ position: 'relative' }}
            />
          ) : null
        }
        exposure={
          !parking && visible && !black && !!device?.supportsExposureBias
            ? {
                value: settings.exposureCtl.comp,
                auto: true,
                onTouch: touch,
                onChange: (comp) => updateSettings((x) => ({ ...x, exposureCtl: { ...x.exposureCtl, comp } })),
              }
            : null
        }
        deck={{
          heading: settings.sensors.compass ? orient.heading : null,
          altitude: orient.altitude ?? gps?.altitude ?? null,
          grade: orient.grade,
          micOn: audio,
          onMic: toggleMic,
          impactOn: mode.impactSensitivity > 0,
          parking,
          resumeLeftMin: resumeLeftMin != null && resumeLeftMin > 0 ? resumeLeftMin : null,
          muted: settings.alertsMuted,
          agitated,
          surveillance: surv,
          onPark: offroad ? undefined : () => (touch(), goParking()),
          onResume: () => (touch(), resumeDriving()),
          onToggleAlerts: () => (touch(), toggleAlerts()),
          headingSrc: orient.headingSrc,
          speedMs: speed,
          limit: shownDeckLimit,
        }}
        optics={{
          aspect: Math.max(videoTarget.width, videoTarget.height) / Math.min(videoTarget.width, videoTarget.height),
          zoom: zoom * (zoomRange?.scale ?? 1),
          lens: device.type,
          road: device.position !== 'front',
        }}
        engineAlert={engineAlert}
      />
      )}
      {black && liveStatus.viewers > 0 && (
        // cine e în mașină trebuie să vadă că cineva urmărește Live și cu ecranul stins; altfel o spune HUD-ul
        <View pointerEvents="none" style={[styles.badge, styles.liveWatch, { top: insets.top + 6 }]}>
          <Ionicons name="eye" size={14} color="#fff" />
          <Text style={styles.badgeText}>{tr('Live: {0} se uită', { 0: liveStatus.viewers })}</Text>
        </View>
      )}
      {devOn && <DevPanel top={insets.top + 70} left={insets.left + 70} />}
      {showMini && (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onTouchStart={touch}>
          <MiniFloat screen="road" portrait={portrait} onPress={openWayMap}>
            {(width, height, touch) => (
              <RoadMini gps={gpsStale ? null : gps} heading={orient.heading ?? gps?.heading ?? null} width={width} height={height} touch={touch} />
            )}
          </MiniFloat>
        </View>
      )}
      {onScreen && !parking && (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onTouchStart={touch}>
          <RoadWay
            gps={gpsStale ? null : gps}
            heading={orient.heading ?? gps?.heading ?? null}
            altitude={orient.altitude ?? gps?.altitude ?? null}
            arrows={!camOff}
            mapOpen={wayMap}
            onMap={setWayMap}
            navOpen={navOpen}
            onNav={setNavOpen}
          />
        </View>
      )}
      {horizon && <HorizonLevel onClose={() => setHorizon(false)} />}

      {signs.active && signsDiag && <SignDiagLayer diag={signs.diag} stats={signs.stats} insets={insets} portrait={portrait} />}
      <SignBadge
        sign={signs.active ? signs.current : null}
        limit={signs.active && !useMapLimit ? signs.limit : null}
        over={speedOver && roadLimit > 0}
        portrait={portrait}
        insets={insets}
        chipsInHud={settings.showSpeed}
        topOffset={portrait ? 220 : 72}
        k={hudK}
      />

      {picker && (
        <Pressable style={[StyleSheet.absoluteFill, styles.pickerBackdrop]} onPress={() => setPicker(null)}>
          <Pressable style={styles.pickerSheet} onPress={() => {}}>
            <Text style={styles.pickerTitle}>{picker === 'mode' ? tr('Mod') : tr('Rezoluție video')}</Text>
            {picker === 'mode' ? (
              <QuickPicker
                options={settings.modes.map((m) => ({ value: m.id, label: m.name }))}
                value={mode.id}
                onPick={pickMode}
              />
            ) : (
              <QuickPicker options={resolutionChoices} value={mode.videoResolution} onPick={pickResolution} />
            )}
          </Pressable>
        </Pressable>
      )}

      {warnings.length > 0 && <WarningBanner lines={warnings} onClose={hideWarnings} />}

      {trip && (
        <TripCard
          trip={trip}
          mph={settings.speedUnit === 'mph'}
          onClose={() => {
            touch()
            setTrip(null)
          }}
          onOpen={() => {
            touch()
            const start = trip.start
            setTrip(null)
            onOpenTrip(start)
          }}
        />
      )}

      {quick && visible && !black && (
        <QuickPanel
          portrait={portrait}
          insets={insets}
          micOn={audio}
          onMic={toggleMic}
          // închis după apăsare: se vede confirmarea de pe ecranul camerei
          onSave={camOff ? undefined : () => (setQuick(false), onSave())}
          cameraOff={camOff}
          onClose={() => setQuick(false)}
          onOpenMenu={() => (setQuick(false), onOpenSettings())}
          onOpenDashboard={onOpenDrive ? () => (setQuick(false), onOpenDrive()) : undefined}
          onOpenObd={onOpenObd ? () => (setQuick(false), onOpenObd()) : undefined}
          onMap={parking ? undefined : () => (setQuick(false), setWayMap(true))}
          onNav={parking ? undefined : () => (setQuick(false), setNavOpen(true))}
          wayOn={!!currentGuide() && !currentTask()}
          onWay={parking ? undefined : () => (setQuick(false), currentGuide() && !currentTask() ? stopBacktrack() : startWayBack())}
          onOpenOffroad={
            onOpenOffroad
              ? () => {
                  // deschis de aici, modul pornește singur
                  if (!settings.offroad.enabled) setOffroad(true)
                  setQuick(false)
                  onOpenOffroad()
                }
              : undefined
          }
        />
      )}
      </View>
      {flash && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff' }]} />}

      {black && (
        <Pressable style={[StyleSheet.absoluteFill, styles.black]} onPress={touch}>
          {isRecording && <View style={styles.blackDot} />}
        </Pressable>
      )}
    </View>
  )
}

/** camera din față (dual) în imaginea rotundă: jos la mijloc, unde cercul are loc pentru ea */
const lensPip = (l: LensRect) => {
  // pe tot ecranul stă în dreapta sus, ca pe ecranul camerei
  if (l.h) return { left: l.x + l.size * 0.68, top: l.y + l.h * 0.14, width: l.size * 0.28, height: Math.min(l.h * 0.22, l.size * 0.21) }
  const width = l.size * 0.3
  return { left: l.x + (l.size - width) / 2, top: l.y + l.size * 0.7, width, height: l.size * 0.22 }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  msg: { color: '#aaa', fontSize: 16 },
  topLeft: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
  badgeRec: { backgroundColor: 'rgba(255,59,48,0.9)' },
  liveWatch: { position: 'absolute', alignSelf: 'center', zIndex: 50, elevation: 50, backgroundColor: 'rgba(10,132,255,0.85)' },
  badgeSave: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(20,140,70,0.9)' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badgeText: { color: '#fff', fontWeight: '700', fontVariant: ['tabular-nums'], fontSize: 13 },
  modeChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
  modeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  speed: { position: 'absolute', alignItems: 'flex-end' },
  speedValue: { color: '#fff', fontSize: 44, fontWeight: '800', fontVariant: ['tabular-nums'], textShadowColor: '#000', textShadowRadius: 6 },
  speedUnit: { color: '#ddd', fontSize: 12, marginTop: -6, textShadowColor: '#000', textShadowRadius: 4 },
  side: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', gap: 12 },
  toast: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.8)' },
  toastText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  savingBorder: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 4, borderColor: '#34c759' },
  black: { backgroundColor: '#000' },
  camOff: { backgroundColor: '#0b0d10', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pipFrame: { position: 'absolute', overflow: 'hidden', borderWidth: 2, backgroundColor: '#111' },
  pipHandle: { position: 'absolute', backgroundColor: 'transparent' },
  pickerBackdrop: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  pickerSheet: { backgroundColor: 'rgba(18,20,24,0.97)', borderRadius: 18, padding: 16, maxWidth: '80%', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.15)' },
  pickerTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginBottom: 10 },
  overlay: { position: 'absolute', flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  blackDot: { position: 'absolute', top: 12, left: 12, width: 6, height: 6, borderRadius: 3, backgroundColor: '#5a0000' },
})
