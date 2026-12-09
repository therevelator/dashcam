import { useKeepAwake } from 'expo-keep-awake'
import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Paths } from 'expo-file-system'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  Camera,
  CommonResolutions,
  NativePreviewView,
  useCameraDevices,
  useMicrophonePermission,
  usePhotoOutput,
  VisionCamera,
} from 'react-native-vision-camera'
import { HudLayer } from '../components/hud'
import { TripCard, WarningBanner } from '../components/TripCard'
import { useAutoNight } from '../hooks/useAutoNight'
import { useHardBrake } from '../hooks/useHardBrake'
import { useStartupCheck } from '../hooks/useStartupCheck'
import { endTrip, startTrip, tripActive, tripEvent, tripSample, type TripSummary } from '../lib/trip'
import { QuickPicker, SENSITIVITY_LABELS } from '../components/Overlay'
import { useDualCamera, useDualPair } from '../hooks/useDualCamera'
import { useGForce } from '../hooks/useGForce'
import { useGLog } from '../hooks/useGLog'
import { IMPACT_THRESHOLDS, useImpact } from '../hooks/useImpact'
import { useLocation } from '../hooks/useLocation'
import { useLoopRecorder } from '../hooks/useLoopRecorder'
import { useScreenBrightness } from '../hooks/useScreenBrightness'
import { useAutoRecord } from '../hooks/useAutoRecord'
import { DETECTION_KIND, useParkingDetector } from '../hooks/useParkingDetector'
import { useSpeedAlert } from '../hooks/useSpeedAlert'
import { useSignRecognizer } from '../hooks/useSignRecognizer'
import { SignBadge } from '../components/SignBadge'
import { SIGNS_SUPPORTED } from '../lib/device'
import { onQuickAction, setWidgetRecording, takePendingAction } from '../../modules/dashcam-storage/src'
import { pushSample } from '../lib/track'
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
import { activeMode, updateMode, updateSettings, useSettings } from '../lib/settings'
import { formatBytes, keepFile, sdVolume, whenProcessed } from '../lib/storage'
import { alertAsync, mapsLink, telegramReady } from '../lib/telegram'

interface Props {
  /** ecranul de cameră e vizibil (nu suntem în setări / clipuri) */
  visible: boolean
  onOpenSettings: () => void
  onOpenClips: () => void
}

/**
 * CameraX anulează setZoomRatio / setExposureCompensation trimise cât timp camera încă
 * se deschide ("Camera is not active"). Valorile ajung oricum prin initialZoom /
 * initialExposureBias la configurare, deci eroarea e inofensivă și nu o arătăm.
 */
const isBenignCameraError = (e: Error) => /camera is not active|operation ?cancel/i.test(e.message)

/**
 * Suprapunerea dintre segmente. Pe iOS output-ul AVAssetWriter acceptă două recordere în
 * paralel, deci următorul segment pornește cu 1 s înainte. Pe Android, CameraX permite un
 * singur recorder activ: segmentul nou pornește imediat după cel vechi (gol de sub o secundă).
 */
const OVERLAP_SEC = Platform.OS === 'ios' ? 1 : 0

/** cât durează clipul cu camera din față la un eveniment, pe telefoanele fără multi-cam */
const FRONT_SHOT_SEC = 10

/** în parcare, clipul trimis pe Telegram e o copie scurtă (720p) în jurul evenimentului */
const PARKING_TELEGRAM_SEC = 30

const fmtElapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function CameraScreen({ visible, onOpenSettings, onOpenClips }: Props) {
  useKeepAwake()
  const insets = useSafeAreaInsets()
  const { width: winW, height: winH } = useWindowDimensions()
  const portrait = winH > winW
  const settings = useSettings()
  const mode = activeMode(settings)
  const mic = useMicrophonePermission()

  // ---- cameră + rezoluție ----
  const devices = useCameraDevices()
  const options = useMemo(() => listCameraOptions(devices), [devices])
  const detectedPair = useDualPair()
  // telefonul zice că poate, dar sesiunea dublă pică la pornire (unele Android-uri vechi): renunțăm până la repornire
  const [dualFailed, setDualFailed] = useState(false)
  const dualPair = dualFailed ? null : detectedPair
  // modul dual cerut, dar telefonul nu-l suportă -> rămânem pe camera principală din spate
  const isDual = mode.cameraKey === DUAL_KEY && !!dualPair
  // Telefon fără față + spate simultan: la un eveniment (impact / parcare) facem după clipul din spate
  // un clip scurt cu camera din față. Bucla de condus rămâne pe spate, întreruptă doar pentru eveniment.
  const frontOption = useMemo(() => options.find((o) => o.device.position === 'front'), [options])
  const [frontShot, setFrontShot] = useState<string | null>(null)
  const frontFallback = mode.cameraKey === DUAL_KEY && dualPair === null && !!frontOption
  const option = isDual
    ? undefined
    : frontShot && frontOption
      ? frontOption
      : resolveCameraOption(options, mode.cameraKey)
  const device = isDual ? dualPair!.back : option?.device

  // în multi-cam hardware-ul are buget mai mic: spatele max 1080p, fața 720p
  const videoTarget = useMemo(
    () =>
      device
        ? resolveVideoTarget(device, mode.videoResolution, isDual ? RESOLUTION_PRESETS[1].size : undefined)
        : CommonResolutions.UHD_16_9,
    [device, mode.videoResolution, isDual],
  )
  const resolutionChoices = useMemo(() => {
    const ok = supportedPresets(device)
    return RESOLUTION_PRESETS.map((p): { value: string; label: string; disabled: boolean } => ({
      value: p.key as string,
      label: p.label,
      disabled: !ok.some((x) => x.key === p.key) || (isDual && p.size.width > 1080),
    })).concat(isDual ? [] : [{ value: 'max', label: 'Max', disabled: false }])
  }, [device, isDual])
  const currentResLabel =
    RESOLUTION_PRESETS.find((p) => p.size.width === videoTarget.width)?.label ?? `${videoTarget.width}p`

  const parking = mode.isParking
  const detect = parking && settings.parking.detection
  const audio = mode.recordAudio && mic.hasPermission
  // creăm output-ul direct ca să putem trimite și enableHigherResolutionCodecs (hook-ul nu-l expune)
  const videoOutput = useMemo(
    () =>
      VisionCamera.createVideoOutput({
        targetResolution: videoTarget,
        enableAudio: audio,
        enableHigherResolutionCodecs: settings.highResCodecs,
        fileType: 'mp4',
        // iOS: pipeline AVAssetWriter, care acceptă două recordere deodată -> segmente suprapuse 1 s
        enablePersistentRecorder: OVERLAP_SEC > 0,
      }),
    [videoTarget, audio, settings.highResCodecs],
  )
  const frontVideoOutput = useMemo(
    () =>
      isDual
        ? VisionCamera.createVideoOutput({
            targetResolution: RESOLUTION_PRESETS[0].size,
            enableAudio: false,
            fileType: 'mp4',
            enablePersistentRecorder: OVERLAP_SEC > 0,
          })
        : null,
    [isDual],
  )
  const backPreview = useMemo(() => VisionCamera.createPreviewOutput(), [])
  const frontPreview = useMemo(() => VisionCamera.createPreviewOutput(), [])
  const photoOutput = usePhotoOutput({
    targetResolution: settings.photoMaxResolution ? CommonResolutions.HIGHEST_4_3 : CommonResolutions.UHD_4_3,
    qualityPrioritization: settings.photoMaxResolution ? 'quality' : 'speed',
  })

  // ---- starea sesiunii ----
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  // La fiecare revenire din fundal camera simplă primește o sesiune nouă (vezi `key` pe <Camera>):
  // după altă aplicație în față sesiunea veche putea rămâne fără cameră și înregistrarea nu mai pornea.
  const [resumeTick, setResumeTick] = useState(0)
  useEffect(() => {
    let last = AppState.currentState === 'active'
    const sub = AppState.addEventListener('change', (s) => {
      const active = s === 'active'
      if (active && !last) setResumeTick((t) => t + 1)
      last = active
      setAppActive(active)
    })
    return () => sub.remove()
  }, [])
  // semnele de circulație: tot pe al treilea output, doar în mers (în parcare are prioritate detecția)
  const signs = useSignRecognizer(SIGNS_SUPPORTED && settings.signs.enabled && !parking)
  // camera simplă: o remontăm la schimbarea opțiunii de cameră (inclusiv doar zoom, ex. ultra-wide
  // pe aceeași cameră logică) și la revenirea din fundal, ca setările să se aplice sigur
  const cameraMountKey = isDual ? 'dual' : `${option?.key ?? ''}|${resumeTick}`
  const configKey = `${isDual ? 'dual' : 'single'}|${cameraMountKey}|${device?.id}|${videoTarget.width}x${videoTarget.height}|${audio}|${settings.highResCodecs}|${settings.photoMaxResolution}|${detect}|${signs.active}`
  const configKeyRef = useRef(configKey)
  configKeyRef.current = configKey
  const [running, setRunning] = useState(false)
  const [configuredFor, setConfiguredFor] = useState('')
  // sesiune nouă de cameră simplă: așteptăm onStarted-ul ei, nu ne bazăm pe starea celei vechi
  useEffect(() => setRunning(false), [cameraMountKey])

  // ---- parcare: detecția înlocuiește output-ul de poze (CameraX are buget de 3–4 output-uri) ----
  const parkingTrigger = useRef<(reason: string) => void>(() => {})
  const parkingActivity = useRef<() => void>(() => {})
  const detector = useParkingDetector({
    enabled: parking && settings.parking.detection,
    sensitivity: settings.parking.sensitivity,
    presenceSec: settings.parking.presenceSec,
    onPresence: () => parkingTrigger.current(`Parcare: ${DETECTION_KIND}`),
    onActivity: () => parkingActivity.current(),
  })
  const thirdOutput = detect ? detector.output : signs.output ?? photoOutput
  const backOutputs = useMemo(() => [backPreview, videoOutput, thirdOutput], [backPreview, videoOutput, thirdOutput])
  const frontOutputs = useMemo(
    () => (frontVideoOutput ? [frontPreview, frontVideoOutput] : [frontPreview]),
    [frontPreview, frontVideoOutput],
  )
  const exposure = device?.supportsExposureBias
    ? Math.max(device.minExposureBias, Math.min(device.maxExposureBias, mode.exposure))
    : 0
  const dual = useDualCamera({
    enabled: isDual,
    pair: dualPair,
    backOutputs,
    frontOutputs,
    backConstraints: [{ resolutionBias: videoOutput }, { fps: 30 }],
    frontConstraints: frontVideoOutput ? [{ resolutionBias: frontVideoOutput }, { fps: 30 }] : [{ fps: 30 }],
    isActive: appActive,
    configKey,
    exposure,
    lowLightBoost: device?.supportsLowLightBoost ? mode.lowLightBoost : undefined,
    onError: (e) => {
      if (isBenignCameraError(e)) return
      if (!dual.ready) {
        // n-a pornit deloc: trecem pe camera din spate în loc să rămânem cu ecran negru
        setDualFailed(true)
        notify('Telefonul nu poate folosi camera din față și din spate deodată. Merg doar cu camera din spate.', 'error')
      } else notify(`Cameră dublă: ${e.message.split('\n')[0]}`, 'error')
    },
  })
  // modul cere față + spate, dar telefonul nu suportă: spunem o dată, nu doar trecem tăcut pe spate
  const dualWarned = useRef(false)
  useEffect(() => {
    if (mode.cameraKey === DUAL_KEY && detectedPair === null && !dualWarned.current) {
      dualWarned.current = true
      notify('Telefonul nu suportă față + spate în același timp (cere Android 11+ și hardware compatibil). Bucla merge pe spate, iar la impact / parcare fac și un clip scurt cu fața.', 'info')
    }
  }, [mode.cameraKey, detectedPair])
  const ready = isDual ? appActive && dual.ready : appActive && running && configuredFor === configKey

  // ---- alerte Telegram ----
  const gpsRef = useRef<{ latitude: number; longitude: number } | null>(null)
  const wantsAlert = useCallback((reason: string) => {
    const t = settings.telegram
    return /^(Impact|Parcare)/.test(reason) ? t.onImpact : t.onManualSave
  }, [settings.telegram])
  const alertText = useCallback((reason: string) => {
    const g = gpsRef.current
    const when = new Date().toLocaleString('ro-RO')
    return `🚨 DashCam: ${reason} · ${when}${g ? `\n📍 ${mapsLink(g.latitude, g.longitude)}` : ''}`
  }, [])
  // momentul ultimului eveniment și dacă eram în parcare atunci (pentru clipul scurt de Telegram)
  const lastEventAt = useRef(0)
  const parkingRef = useRef(parking)
  parkingRef.current = parking
  const onClipKept = useCallback(
    (label: string) => (path: string, reason: string, isEventClip: boolean) => {
      // clipul pleacă după ștampilă, ca proba de pe Telegram să aibă data, viteza și poziția arse în ea
      if (!isEventClip || !wantsAlert(reason)) return
      // doar în parcare tăiem la ~30 s (720p): la condus rămâne clipul întreg, ca până acum
      const opts = parkingRef.current || reason.startsWith('Parcare')
        ? { trimToSec: PARKING_TELEGRAM_SEC, eventAt: lastEventAt.current || undefined }
        : {}
      void whenProcessed(path).then(() => alertAsync(`🎥 ${label} · ${reason}`, path, opts))
    },
    [wantsAlert],
  )

  const frontFallbackRef = useRef(frontFallback)
  frontFallbackRef.current = frontFallback
  const frontShotTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (frontShotTimer.current) clearTimeout(frontShotTimer.current)
  }, [])
  const loop = useLoopRecorder({
    videoOutput,
    fileTag: frontShot ? 'FATA' : undefined,
    configKey,
    ready,
    segmentSec: mode.segmentSec,
    postEventSec: settings.postEventSec,
    maxLoopBytes: settings.maxLoopStorageGb * 1024 ** 3,
    overlapSec: OVERLAP_SEC,
    onClipKept: onClipKept(isDual ? 'Spate' : 'Clip'),
  })
  // camera din față în modul dual: buclă separată, în paralel, salvată odată cu spatele
  const frontLoop = useLoopRecorder({
    videoOutput: frontVideoOutput,
    configKey,
    ready: isDual && ready,
    segmentSec: mode.segmentSec,
    postEventSec: settings.postEventSec,
    maxLoopBytes: settings.maxLoopStorageGb * 1024 ** 3,
    overlapSec: OVERLAP_SEC,
    fileTag: 'FATA',
    label: 'FAȚĂ',
    silent: true,
    onClipKept: onClipKept('Habitaclu'),
  })
  const startAll = useCallback(() => {
    loop.start()
    frontLoop.start()
  }, [loop, frontLoop])
  const stopAll = useCallback(() => {
    loop.stop()
    frontLoop.stop()
  }, [loop, frontLoop])
  /** re-blochează segmentele curente fără alertă nouă (parcare: cât timp e cineva acolo) */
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
      loop.saveEvent(reason)
      frontLoop.saveEvent(reason)
      // mesajul pleacă imediat, clipul după ce se închide segmentul
      if (wantsAlert(reason)) alertAsync(alertText(reason))
      // fără multi-cam: după ce se închide clipul din spate, trecem scurt pe camera din față
      if (frontFallbackRef.current && /^(Impact|Parcare)/.test(reason) && !frontShotTimer.current) {
        frontShotTimer.current = setTimeout(() => {
          frontShotTimer.current = null
          setFrontShot(reason)
        }, settings.postEventSec * 1000 + 300)
      }
    },
    [loop, frontLoop, wantsAlert, alertText, settings.postEventSec],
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

  // pornire automată la deschidere
  const autoStarted = useRef(false)
  useEffect(() => {
    if (ready && settings.autoStartRecording && !autoStarted.current) {
      autoStarted.current = true
      // în parcare camera stă la pândă: pornește singură doar la detecție / impact
      if (!parking) startAll()
    }
  }, [ready, settings.autoStartRecording, startAll, parking])

  // ---- senzori ----
  // GPS-ul merge mereu: din el se face traseul clipului și ștampila
  const gps = useLocation(true)
  const speed = gps?.speed ?? null
  gpsRef.current = gps
  const speedRef = useRef<number | null>(null)
  speedRef.current = speed
  useEffect(() => {
    if (!gps) return
    pushSample(gps.latitude, gps.longitude, gps.speed)
    tripSample(gps.latitude, gps.longitude, gps.speed, gps.accuracy)
  }, [gps])
  const gforce = useGForce(settings.showGForce && visible)
  // forța g intră în traseul clipului (pentru pachetul de probă)
  useGLog(loop.isRecording)
  // în parcare accelerometrul ascultă și cu înregistrarea oprită: un impact trezește camera
  useImpact(mode.impactSensitivity, loop.isRecording || (parking && ready), (g) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    if (parking) parkingTrigger.current(`Parcare: impact ${g.toFixed(1)}g`)
    else {
      tripEvent('impact')
      saveAll(`Impact ${g.toFixed(1)}g`)
    }
  })
  // frânare bruscă (doar la condus, cu înregistrarea pornită): clipul e tratat ca un impact
  useHardBrake(settings.hardBrakeSensitivity, loop.isRecording && !parking, speedRef, (g) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    tripEvent('brake')
    saveAll(`Impact: frână bruscă ${g.toFixed(2)}g`)
  })

  // ---- rezumat de călătorie: începe cu înregistrarea la condus, se închide la oprire / parcare ----
  const [trip, setTrip] = useState<TripSummary | null>(null)
  const tripSummaryOn = useRef(settings.tripSummary)
  tripSummaryOn.current = settings.tripSummary
  useEffect(() => {
    if (loop.isRecording && !parking) {
      startTrip()
      return
    }
    if (!tripActive()) return
    // o pauză scurtă (schimbare de cameră / rezoluție) nu închide călătoria
    const t = setTimeout(() => {
      const s = endTrip()
      if (s && tripSummaryOn.current) setTrip(s)
    }, parking ? 0 : 4000)
    return () => clearTimeout(t)
  }, [loop.isRecording, parking])

  // ---- avertizare la pornire (spațiu / baterie) + mod noapte automat ----
  const [warnings, hideWarnings] = useStartupCheck()
  useAutoNight(settings.autoNight && !parking, gpsRef)

  // ---- parcare: detecție / impact -> pornim ambele camere, blocăm clipul, alertă; oprim după recordSec ----
  const pendingParkingEvent = useRef<string | null>(null)
  const lastActivity = useRef(0)
  const incidentAt = useRef(0)
  const isRecRef = useRef(false)
  isRecRef.current = loop.isRecording
  parkingTrigger.current = (reason: string) => {
    lastActivity.current = Date.now()
    if (!parking) return
    if (isRecRef.current) {
      relock(reason)
      // alertă nouă doar dacă incidentul anterior s-a terminat de mult
      if (Date.now() - incidentAt.current > 120_000 && wantsAlert(reason)) alertAsync(alertText(reason))
      incidentAt.current = Date.now()
      return
    }
    pendingParkingEvent.current = reason
    incidentAt.current = Date.now()
    notify(`${reason}: pornesc înregistrarea`, 'save')
    startAll()
  }
  parkingActivity.current = () => {
    lastActivity.current = Date.now()
  }
  // după ce a pornit înregistrarea, blocăm segmentul și trimitem alerta
  useEffect(() => {
    if (!loop.isRecording || !pendingParkingEvent.current) return
    const reason = pendingParkingEvent.current
    pendingParkingEvent.current = null
    const t = setTimeout(() => saveAll(reason), 600)
    return () => clearTimeout(t)
  }, [loop.isRecording, saveAll])
  // cât timp e activitate, ținem clipul blocat; după recordSec de liniște oprim
  useEffect(() => {
    if (!parking || !loop.isRecording) return
    const t = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      if (idle < 5000) relock('Parcare: activitate')
      else if (idle > settings.parking.recordSec * 1000 && Date.now() > loop.savingUntil) {
        stopAll()
        notify('Parcare: liniște, am oprit înregistrarea')
      }
    }, 5000)
    return () => clearInterval(t)
  }, [parking, loop.isRecording, loop.savingUntil, relock, stopAll, settings.parking.recordSec])
  // intrare în parcare: oprim bucla de condus; ieșire din parcare: pornim normal
  const prevParking = useRef(parking)
  useEffect(() => {
    if (prevParking.current === parking) return
    prevParking.current = parking
    if (parking) {
      if (loop.isRecording) stopAll()
      notify(`Parcare: stau la pândă (${settings.parking.detection ? DETECTION_KIND + ' + ' : ''}impact)`)
    } else if (settings.autoStartRecording && ready && !loop.isRecording) startAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parking])

  // ---- pornire/oprire automată: încărcător / Bluetooth mașină ----
  useAutoRecord({
    settings: settings.autoRecord,
    ready,
    parking,
    isRecording: loop.isRecording,
    start: () => {
      notify('Pornesc înregistrarea automat')
      startAll()
    },
    stop: (reason) => {
      notify(`${reason}: opresc înregistrarea`)
      stopAll()
    },
  })

  // ---- alertă de viteză (bip) ----
  const speedOver = useSpeedAlert(speed, settings.speedAlertKmh)

  // ---- widget + scurtături: dashcam://action/<toggle|save|parking> ----
  useEffect(() => setWidgetRecording(loop.isRecording), [loop.isRecording])
  const actionRef = useRef<(a: string) => void>(() => {})
  actionRef.current = (action: string) => {
    if (action === 'toggle') {
      if (loop.isRecording) stopAll()
      else startAll()
    } else if (action === 'start') {
      if (!loop.isRecording) startAll()
    } else if (action === 'stop') {
      if (loop.isRecording) stopAll()
    } else if (action === 'save') {
      if (loop.isRecording) saveAll('Widget')
      else {
        // aplicația abia s-a deschis: pornim și salvăm imediat ce merge
        pendingParkingEvent.current = 'Widget'
        startAll()
      }
    } else if (action === 'parking') {
      const pm = settings.modes.find((m) => m.isParking)
      if (pm) updateSettings((x) => ({ ...x, activeModeId: pm.id }))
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
      if (!a || !ready) return
      pendingAction.current = null
      actionRef.current(a)
    }, 400)
    return () => clearInterval(t)
  }, [ready])

  // ---- ecran negru + luminozitate ----
  const [lastTouch, setLastTouch] = useState(Date.now())
  const [black, setBlack] = useState(false)
  const touch = useCallback(() => {
    setLastTouch(Date.now())
    setBlack(false)
  }, [])
  useEffect(() => {
    setBlack(false)
    if (!visible || mode.blackScreenAfterSec <= 0) return
    const t = setTimeout(() => setBlack(true), mode.blackScreenAfterSec * 1000)
    return () => clearTimeout(t)
  }, [lastTouch, mode.blackScreenAfterSec, visible])
  // economisire baterie: după afterSec fără atingere luminozitatea coboară la procentul setat (implicit 30%)
  const [dimmed, setDimmed] = useState(false)
  const bs = settings.batterySaver
  useEffect(() => {
    setDimmed(false)
    if (!visible || !bs.enabled || bs.afterSec <= 0) return
    const t = setTimeout(() => setDimmed(true), bs.afterSec * 1000)
    return () => clearTimeout(t)
  }, [lastTouch, visible, bs.enabled, bs.afterSec])
  const dimTarget = dimmed ? Math.min(bs.brightness, mode.brightness ?? 1) : mode.brightness
  useScreenBrightness(!visible ? null : black ? 0.01 : dimTarget)


  // ticker pentru durata segmentului
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!loop.isRecording) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [loop.isRecording])

  // ---- acțiuni ----
  const [flash, setFlash] = useState(false)
  const takePhoto = useCallback(async () => {
    touch()
    if (detect) {
      notify('În parcare camera e folosită pentru detecție, pozele nu merg', 'info')
      return
    }
    if (signs.active) {
      notify('Cât timp merge recunoașterea semnelor, camera e ocupată și pozele nu merg', 'info')
      return
    }
    setFlash(true)
    setTimeout(() => setFlash(false), 120)
    try {
      const file = await photoOutput.capturePhotoToFile({ flashMode: 'off', enableShutterSound: false }, {})
      await keepFile(file.filePath)
      notify(`Poză salvată (${file.width}×${file.height})`, 'save')
    } catch (e) {
      notify(`Eroare la poză: ${(e as Error).message}`, 'error')
    }
  }, [photoOutput, touch, detect, signs.active])

  const save = useCallback(
    (reason: string) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
      saveAll(reason)
    },
    [saveAll],
  )

  const onTapScreen = useCallback(() => {
    touch()
    if (settings.tapToSave) save('Tap')
  }, [save, settings.tapToSave, touch])

  // ---- selecție rapidă de pe ecranul principal ----
  const [picker, setPicker] = useState<'mode' | 'res' | null>(null)
  const pickMode = useCallback(
    (id: string) => {
      touch()
      setPicker(null)
      updateSettings((s) => ({ ...s, activeModeId: id }))
      notify(`Mod: ${settings.modes.find((m) => m.id === id)?.name ?? ''}`)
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
  const camLabel = isDual ? 'Spate + Față' : option?.short ?? 'Cameră'
  const cycleCamera = useCallback(() => {
    touch()
    setPicker(null)
    if (cycle.length < 2) return
    const next = cycle[(cycle.indexOf(currentCamKey) + 1) % cycle.length]
    updateMode(mode.id, { cameraKey: next })
    const label = next === DUAL_KEY ? 'Spate + Față' : options.find((o) => o.key === next)?.label ?? next
    notify(`Cameră: ${label}`)
  }, [cycle, currentCamKey, mode.id, options, touch])
  const toggleMic = useCallback(() => {
    touch()
    if (!mic.hasPermission) {
      notify('Aplicația nu are acces la microfon (din setările telefonului)', 'error')
      return
    }
    const next = !mode.recordAudio
    updateMode(mode.id, { recordAudio: next })
    notify(next ? 'Microfon pornit' : 'Fără sunet')
  }, [mic.hasPermission, mode.id, mode.recordAudio, touch])
  const cycleSensitivity = useCallback(() => {
    touch()
    const next = ((mode.impactSensitivity + 1) % 4) as 0 | 1 | 2 | 3
    updateMode(mode.id, { impactSensitivity: next })
  }, [mode.id, mode.impactSensitivity, touch])

  const zoom = device ? Math.max(device.minZoom, Math.min(device.maxZoom, option?.zoom ?? 1)) : 1
  const isRecording = loop.isRecording || frontLoop.isRecording
  // eticheta de stocare se recalculează rar (la fiecare minut / schimbare de setare)
  const minuteTick = Math.floor(now / 60000)
  const storageLabel = useMemo(() => {
    const sd = settings.storageLocation === 'sd' ? sdVolume() : undefined
    return sd ? `SD · ${formatBytes(sd.freeBytes)}` : `Intern · ${formatBytes(Paths.availableDiskSpace)}`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.storageLocation, minuteTick])
  const [llbBroken, setLlbBroken] = useState(false)
  useEffect(() => setLlbBroken(false), [device?.id])
  const saving = loop.savingUntil > now
  const speedText =
    speed == null ? '--' : String(Math.round(settings.speedUnit === 'kmh' ? speed * 3.6 : speed * 2.23694))

  if (!device) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text style={styles.msg}>Caut camerele…</Text>
      </View>
    )
  }

  return (
    <View style={styles.fill}>
      {isDual ? (
        <>
          <NativePreviewView
            key={`back|${dual.viewKey}`}
            style={StyleSheet.absoluteFill}
            previewOutput={backPreview}
            resizeMode="contain"
          />
        </>
      ) : (
      <Camera
        key={cameraMountKey}
        style={StyleSheet.absoluteFill}
        device={device}
        outputs={[videoOutput, thirdOutput]}
        constraints={[{ resolutionBias: videoOutput }, { fps: 30 }]}
        isActive={appActive}
        zoom={zoom}
        exposure={exposure}
        // CameraX aruncă „Low-light boost is not supported” și la enable(false) pe camerele
        // fără suport, deci pe acelea nu trimitem deloc proprietatea
        enableLowLightBoost={device.supportsLowLightBoost && !llbBroken ? mode.lowLightBoost : undefined}
        orientationSource="interface"
        resizeMode="contain"
        onConfigured={() => setConfiguredFor(configKeyRef.current)}
        onStarted={() => setRunning(true)}
        onStopped={() => setRunning(false)}
        onError={(e) => {
          if (/low-light boost/i.test(e.message)) {
            // camera zice că suportă, dar nu și cu configurația curentă: îl oprim pentru sesiune
            if (!llbBroken) notify('Low light boost nu merge cu setările curente, l-am oprit', 'info')
            setLlbBroken(true)
          } else if (isBenignCameraError(e)) console.warn('Cameră (ignorat):', e.message)
          else notify(`Cameră: ${e.message.split('\n')[0]}`, 'error')
        }}
      />
      )}

      {/* tap oriunde pe imagine = salvează */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onTapScreen} />

      {saving && <View pointerEvents="none" style={styles.savingBorder} />}

      <HudLayer
        theme={settings.uiTheme}
        portrait={portrait}
        insets={insets}
        isRecording={isRecording}
        elapsed={fmtElapsed(now - loop.segmentStartedAt)}
        savingLeft={saving ? Math.ceil((loop.savingUntil - now) / 1000) : null}
        modeName={mode.name}
        camLabel={camLabel}
        resLabel={currentResLabel}
        onMode={() => (touch(), setPicker(picker === 'mode' ? null : 'mode'))}
        onCamera={cycleCamera}
        onRes={() => (touch(), setPicker(picker === 'res' ? null : 'res'))}
        storageLabel={storageLabel}
        telegramOn={telegramReady(settings.telegram)}
        speed={settings.showSpeed ? speedText : null}
        speedUnit={settings.speedUnit === 'kmh' ? 'km/h' : 'mph'}
        gforce={settings.showGForce ? gforce : undefined}
        gThreshold={IMPACT_THRESHOLDS[mode.impactSensitivity] ?? 0}
        sensitivityLabel={SENSITIVITY_LABELS[mode.impactSensitivity] ?? ''}
        onSensitivity={cycleSensitivity}
        gps={settings.showGps ? gps : undefined}
        onRecord={() => {
          touch()
          if (isRecording) stopAll()
          else startAll()
        }}
        onSave={() => (touch(), save('Buton'))}
        onPhoto={takePhoto}
        onClips={() => (touch(), onOpenClips())}
        onSettings={() => (touch(), onOpenSettings())}
        micOn={audio}
        micAvailable={mic.hasPermission}
        onMic={toggleMic}
        parkingState={
          !parking
            ? null
            : isRecording
              ? 'înregistrez'
              : !settings.parking.detection
                ? 'pândă: impact'
                : detector.presentFor > 0
                  ? `${DETECTION_KIND} ${detector.presentFor}s`
                  : 'pândă'
        }
        speedLimit={
          settings.speedAlertKmh > 0
            ? Math.round(settings.speedUnit === 'kmh' ? settings.speedAlertKmh : settings.speedAlertKmh / 1.609)
            : 0
        }
        speedOver={speedOver}
        pip={
          isDual ? (
            <NativePreviewView
              key={`front|${dual.viewKey}`}
              style={StyleSheet.absoluteFill}
              previewOutput={frontPreview}
              resizeMode="cover"
            />
          ) : undefined
        }
      />

      {signs.active && <SignBadge sign={signs.current} limit={signs.limit} portrait={portrait} insets={insets} />}

      {picker && (
        <Pressable style={[StyleSheet.absoluteFill, styles.pickerBackdrop]} onPress={() => setPicker(null)}>
          <Pressable style={styles.pickerSheet} onPress={() => {}}>
            <Text style={styles.pickerTitle}>{picker === 'mode' ? 'Mod' : 'Rezoluție video'}</Text>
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

      {warnings.length > 0 && <WarningBanner lines={warnings} top={insets.top + 64} onClose={hideWarnings} />}

      {trip && (
        <TripCard
          trip={trip}
          mph={settings.speedUnit === 'mph'}
          onClose={() => {
            touch()
            setTrip(null)
          }}
        />
      )}

      {flash && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff' }]} />}

      {black && (
        <Pressable style={[StyleSheet.absoluteFill, styles.black]} onPress={touch}>
          {isRecording && <View style={styles.blackDot} />}
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  msg: { color: '#aaa', fontSize: 16 },
  topLeft: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
  badgeRec: { backgroundColor: 'rgba(255,59,48,0.9)' },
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
  pip: { position: 'absolute', width: 190, height: 107, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)', backgroundColor: '#111' },
  pickerBackdrop: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  pickerSheet: { backgroundColor: 'rgba(18,20,24,0.97)', borderRadius: 18, padding: 16, maxWidth: '80%', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.15)' },
  pickerTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginBottom: 10 },
  overlay: { position: 'absolute', flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  blackDot: { position: 'absolute', top: 12, left: 12, width: 6, height: 6, borderRadius: 3, backgroundColor: '#5a0000' },
})
