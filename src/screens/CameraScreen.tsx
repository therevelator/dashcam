import { useKeepAwake } from 'expo-keep-awake'
import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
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
import { QuickPicker, SENSITIVITY_LABELS } from '../components/Overlay'
import { useDualCamera, useDualPair } from '../hooks/useDualCamera'
import { useGForce } from '../hooks/useGForce'
import { IMPACT_THRESHOLDS, useImpact } from '../hooks/useImpact'
import { useLocation } from '../hooks/useLocation'
import { useLoopRecorder } from '../hooks/useLoopRecorder'
import { useScreenBrightness } from '../hooks/useScreenBrightness'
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
import { formatBytes, keepFile, sdVolume } from '../lib/storage'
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
  const dualPair = useDualPair()
  // modul dual cerut, dar telefonul nu-l suportă -> rămânem pe camera principală din spate
  const isDual = mode.cameraKey === DUAL_KEY && !!dualPair
  const option = isDual ? undefined : resolveCameraOption(options, mode.cameraKey)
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
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'))
    return () => sub.remove()
  }, [])
  const configKey = `${isDual ? 'dual' : 'single'}|${device?.id}|${videoTarget.width}x${videoTarget.height}|${audio}|${settings.highResCodecs}|${settings.photoMaxResolution}`
  const configKeyRef = useRef(configKey)
  configKeyRef.current = configKey
  const [running, setRunning] = useState(false)
  const [configuredFor, setConfiguredFor] = useState('')

  const backOutputs = useMemo(() => [backPreview, videoOutput, photoOutput], [backPreview, videoOutput, photoOutput])
  const frontOutputs = useMemo(
    () => (frontVideoOutput ? [frontPreview, frontVideoOutput] : [frontPreview]),
    [frontPreview, frontVideoOutput],
  )
  const dual = useDualCamera({
    enabled: isDual,
    pair: dualPair,
    backOutputs,
    frontOutputs,
    backConstraints: [{ resolutionBias: videoOutput }, { fps: 30 }],
    frontConstraints: frontVideoOutput ? [{ resolutionBias: frontVideoOutput }, { fps: 30 }] : [{ fps: 30 }],
    isActive: appActive,
    configKey,
    onError: (e) => {
      if (!isBenignCameraError(e)) notify(`Cameră dublă: ${e.message.split('\n')[0]}`, 'error')
    },
  })
  const ready = isDual ? appActive && dual.ready : appActive && running && configuredFor === configKey

  // ---- alerte Telegram ----
  const gpsRef = useRef<{ latitude: number; longitude: number } | null>(null)
  const wantsAlert = useCallback((reason: string) => {
    const t = settings.telegram
    return reason.startsWith('Impact') ? t.onImpact : t.onManualSave
  }, [settings.telegram])
  const alertText = useCallback((reason: string) => {
    const g = gpsRef.current
    const when = new Date().toLocaleString('ro-RO')
    return `🚨 DashCam: ${reason} · ${when}${g ? `\n📍 ${mapsLink(g.latitude, g.longitude)}` : ''}`
  }, [])
  const onClipKept = useCallback(
    (label: string) => (path: string, reason: string, isEventClip: boolean) => {
      if (isEventClip && wantsAlert(reason)) alertAsync(`🎥 ${label} · ${reason}`, path)
    },
    [wantsAlert],
  )

  const loop = useLoopRecorder({
    videoOutput,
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
  const saveAll = useCallback(
    (reason: string) => {
      loop.saveEvent(reason)
      frontLoop.saveEvent(reason)
      // mesajul pleacă imediat, clipul după ce se închide segmentul
      if (wantsAlert(reason)) alertAsync(alertText(reason))
    },
    [loop, frontLoop, wantsAlert, alertText],
  )

  // pornire automată la deschidere
  const autoStarted = useRef(false)
  useEffect(() => {
    if (ready && settings.autoStartRecording && !autoStarted.current) {
      autoStarted.current = true
      startAll()
    }
  }, [ready, settings.autoStartRecording, startAll])

  // ---- senzori ----
  const gps = useLocation(settings.showSpeed || settings.showGps || settings.telegram.enabled)
  const speed = gps?.speed ?? null
  gpsRef.current = gps
  const gforce = useGForce(settings.showGForce && visible)
  useImpact(mode.impactSensitivity, loop.isRecording, (g) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    saveAll(`Impact ${g.toFixed(1)}g`)
  })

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
  useScreenBrightness(!visible ? null : black ? 0.01 : mode.brightness)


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
    setFlash(true)
    setTimeout(() => setFlash(false), 120)
    try {
      const file = await photoOutput.capturePhotoToFile({ flashMode: 'off', enableShutterSound: false }, {})
      const kept = await keepFile(file.filePath)
      notify(`Poză salvată (${file.width}×${file.height})${kept.inGallery ? ', și în galerie' : ''}`, 'save')
    } catch (e) {
      notify(`Eroare la poză: ${(e as Error).message}`, 'error')
    }
  }, [photoOutput, touch])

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
  const cycleSensitivity = useCallback(() => {
    touch()
    const next = ((mode.impactSensitivity + 1) % 4) as 0 | 1 | 2 | 3
    updateMode(mode.id, { impactSensitivity: next })
  }, [mode.id, mode.impactSensitivity, touch])

  const exposure = device?.supportsExposureBias
    ? Math.max(device.minExposureBias, Math.min(device.maxExposureBias, mode.exposure))
    : 0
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
          <NativePreviewView style={StyleSheet.absoluteFill} previewOutput={backPreview} resizeMode="contain" />
        </>
      ) : (
      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        outputs={[videoOutput, photoOutput]}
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
        pip={
          isDual ? (
            <NativePreviewView style={StyleSheet.absoluteFill} previewOutput={frontPreview} resizeMode="cover" />
          ) : undefined
        }
      />

      {picker && (
        <View style={[styles.pickerWrap, { top: insets.top + (portrait ? 104 : 58), left: insets.left + 16 }]}>
          {picker === 'mode' ? (
            <QuickPicker
              options={settings.modes.map((m) => ({ value: m.id, label: m.name }))}
              value={mode.id}
              onPick={pickMode}
            />
          ) : (
            <QuickPicker options={resolutionChoices} value={mode.videoResolution} onPick={pickResolution} />
          )}
        </View>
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
  pickerWrap: { position: 'absolute', maxWidth: '70%' },
  overlay: { position: 'absolute', flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  blackDot: { position: 'absolute', top: 12, left: 12, width: 6, height: 6, borderRadius: 3, backgroundColor: '#5a0000' },
})
