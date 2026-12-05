import { useKeepAwake } from 'expo-keep-awake'
import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  Camera,
  CommonResolutions,
  useCameraDevices,
  useMicrophonePermission,
  usePhotoOutput,
  VisionCamera,
} from 'react-native-vision-camera'
import { RoundButton } from '../components/ui'
import { useImpact } from '../hooks/useImpact'
import { useLoopRecorder } from '../hooks/useLoopRecorder'
import { useScreenBrightness } from '../hooks/useScreenBrightness'
import { useSpeed } from '../hooks/useSpeed'
import { listCameraOptions, maxResolution, portrait, resolveCameraOption } from '../lib/cameras'
import { notify, onNotify } from '../lib/events'
import { activeMode, updateSettings, useSettings } from '../lib/settings'
import { saveToGallery } from '../lib/storage'

interface Props {
  /** ecranul de cameră e vizibil (nu suntem în setări / clipuri) */
  visible: boolean
  onOpenSettings: () => void
  onOpenClips: () => void
}

const fmtElapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function CameraScreen({ visible, onOpenSettings, onOpenClips }: Props) {
  useKeepAwake()
  const insets = useSafeAreaInsets()
  const settings = useSettings()
  const mode = activeMode(settings)
  const mic = useMicrophonePermission()

  // ---- cameră + rezoluție ----
  const devices = useCameraDevices()
  const options = useMemo(() => listCameraOptions(devices), [devices])
  const option = resolveCameraOption(options, mode.cameraKey)
  const device = option?.device

  const videoTarget = useMemo(() => {
    if (!device) return CommonResolutions.UHD_16_9
    if (mode.videoResolution !== 'max') {
      const [w, h] = mode.videoResolution.split('x').map(Number)
      if (w && h) return { width: w, height: h }
    }
    const max = maxResolution(device, 'video')
    return max ? portrait(max) : CommonResolutions.HIGHEST_16_9
  }, [device, mode.videoResolution])

  const audio = mode.recordAudio && mic.hasPermission
  // creăm output-ul direct ca să putem trimite și enableHigherResolutionCodecs (hook-ul nu-l expune)
  const videoOutput = useMemo(
    () =>
      VisionCamera.createVideoOutput({
        targetResolution: videoTarget,
        enableAudio: audio,
        enableHigherResolutionCodecs: settings.highResCodecs,
        fileType: 'mp4',
      }),
    [videoTarget, audio, settings.highResCodecs],
  )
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
  const configKey = `${device?.id}|${videoTarget.width}x${videoTarget.height}|${audio}|${settings.highResCodecs}|${settings.photoMaxResolution}`
  const configKeyRef = useRef(configKey)
  configKeyRef.current = configKey
  const [running, setRunning] = useState(false)
  const [configuredFor, setConfiguredFor] = useState('')
  const ready = appActive && running && configuredFor === configKey

  const loop = useLoopRecorder({
    videoOutput,
    configKey,
    ready,
    segmentSec: mode.segmentSec,
    postEventSec: settings.postEventSec,
    maxLoopBytes: settings.maxLoopStorageGb * 1024 ** 3,
  })

  // pornire automată la deschidere
  const autoStarted = useRef(false)
  useEffect(() => {
    if (ready && settings.autoStartRecording && !autoStarted.current) {
      autoStarted.current = true
      loop.start()
    }
  }, [ready, settings.autoStartRecording, loop])

  // ---- senzori ----
  const speed = useSpeed(settings.showSpeed)
  useImpact(mode.impactSensitivity, loop.isRecording, (g) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    loop.saveEvent(`Impact ${g.toFixed(1)}g`)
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

  // ---- toast ----
  const [toast, setToast] = useState<{ msg: string; kind: string } | null>(null)
  useEffect(
    () =>
      onNotify((msg, kind) => {
        setToast({ msg, kind })
      }),
    [],
  )
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(t)
  }, [toast])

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
      await saveToGallery(file.filePath)
      notify(`Poză salvată (${file.width}×${file.height})`, 'save')
    } catch (e) {
      notify(`Eroare la poză: ${(e as Error).message}`, 'error')
    }
  }, [photoOutput, touch])

  const save = useCallback(
    (reason: string) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
      loop.saveEvent(reason)
    },
    [loop],
  )

  const onTapScreen = useCallback(() => {
    touch()
    if (settings.tapToSave) save('Tap')
  }, [save, settings.tapToSave, touch])

  const cycleMode = useCallback(() => {
    touch()
    const i = settings.modes.findIndex((m) => m.id === mode.id)
    const next = settings.modes[(i + 1) % settings.modes.length]
    updateSettings((s) => ({ ...s, activeModeId: next.id }))
    notify(`Mod: ${next.name}`)
  }, [mode.id, settings.modes, touch])

  const exposure = device?.supportsExposureBias
    ? Math.max(device.minExposureBias, Math.min(device.maxExposureBias, mode.exposure))
    : 0
  const zoom = device ? Math.max(device.minZoom, Math.min(device.maxZoom, option?.zoom ?? 1)) : 1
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
      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        outputs={[videoOutput, photoOutput]}
        constraints={[{ resolutionBias: videoOutput }, { fps: 30 }]}
        isActive={appActive}
        zoom={zoom}
        exposure={exposure}
        enableLowLightBoost={mode.lowLightBoost && device.supportsLowLightBoost}
        orientationSource="interface"
        resizeMode="contain"
        onConfigured={() => setConfiguredFor(configKeyRef.current)}
        onStarted={() => setRunning(true)}
        onStopped={() => setRunning(false)}
        onError={(e) => notify(`Cameră: ${e.message}`, 'error')}
      />

      {/* tap oriunde pe imagine = salvează */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onTapScreen} />

      {saving && <View pointerEvents="none" style={styles.savingBorder} />}

      <View style={[styles.topLeft, { top: insets.top + 12, left: insets.left + 16 }]} pointerEvents="box-none">
        <View style={[styles.badge, loop.isRecording ? styles.badgeRec : null]}>
          <View style={[styles.dot, { backgroundColor: loop.isRecording ? '#fff' : '#777' }]} />
          <Text style={styles.badgeText}>
            {loop.isRecording ? `REC ${fmtElapsed(now - loop.segmentStartedAt)}` : 'OPRIT'}
          </Text>
        </View>
        <Pressable onPress={cycleMode} style={styles.modeChip}>
          <Text style={styles.modeText}>{mode.name} ▸</Text>
        </Pressable>
        {saving && (
          <View style={styles.badgeSave}>
            <Text style={styles.badgeText}>SALVEZ {Math.ceil((loop.savingUntil - now) / 1000)}s</Text>
          </View>
        )}
      </View>

      {settings.showSpeed && (
        <View style={[styles.speed, { top: insets.top + 8, right: insets.right + 100 }]} pointerEvents="none">
          <Text style={styles.speedValue}>{speedText}</Text>
          <Text style={styles.speedUnit}>{settings.speedUnit === 'kmh' ? 'km/h' : 'mph'}</Text>
        </View>
      )}

      <View style={[styles.side, { right: insets.right + 16 }]}>
        <RoundButton icon="settings-outline" label="Setări" onPress={() => (touch(), onOpenSettings())} size={46} />
        <RoundButton icon="images-outline" label="Clipuri" onPress={() => (touch(), onOpenClips())} size={46} />
        <RoundButton
          icon={loop.isRecording ? 'stop' : 'radio-button-on'}
          size={70}
          color={loop.isRecording ? '#fff' : '#ff3b30'}
          iconColor={loop.isRecording ? '#ff3b30' : '#fff'}
          onPress={() => {
            touch()
            if (loop.isRecording) loop.stop()
            else loop.start()
          }}
        />
        <RoundButton icon="bookmark" label="Salvează" onPress={() => (touch(), save('Buton'))} size={52} />
        <RoundButton icon="camera" label="Poză" onPress={takePhoto} size={52} />
      </View>

      {toast && (
        <View
          pointerEvents="none"
          style={[
            styles.toast,
            { bottom: insets.bottom + 20 },
            toast.kind === 'error' ? { backgroundColor: 'rgba(180,30,30,0.9)' } : null,
            toast.kind === 'save' ? { backgroundColor: 'rgba(20,120,60,0.9)' } : null,
          ]}
        >
          <Text style={styles.toastText}>{toast.msg}</Text>
        </View>
      )}

      {flash && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff' }]} />}

      {black && (
        <Pressable style={[StyleSheet.absoluteFill, styles.black]} onPress={touch}>
          {loop.isRecording && <View style={styles.blackDot} />}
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
  blackDot: { position: 'absolute', top: 12, left: 12, width: 6, height: 6, borderRadius: 3, backgroundColor: '#5a0000' },
})
