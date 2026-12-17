import { useEffect, useMemo, useState } from 'react'
import { Accelerometer, Barometer, Gyroscope, LightSensor, Magnetometer } from 'expo-sensors'
import { POTHOLE_THRESHOLDS } from '../hooks/useDrivingSensors'
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { dualUnsupportedReason, getBluetoothAudioDevices, live } from '../../modules/dashcam-storage/src'
import { liveKey, liveUrls, resetLiveKey } from '../hooks/useLive'
import { DETECTION_KIND } from '../hooks/useParkingDetector'
import { testBeep } from '../hooks/useSpeedAlert'
import { thermalSteps } from '../hooks/useThermalGuard'
import { selfTestSigns } from '../hooks/useSignRecognizer'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCameraDevices } from 'react-native-vision-camera'
import { ChoiceRow, colors, FieldRow, Header, Row, Section, TextButton, ToggleRow } from '../components/ui'
import { EvSlider } from '../components/ExposureControl'
import { UI_THEMES } from '../components/hud'
import { SENSITIVITY_LABELS } from '../components/Overlay'
import { useDualPair } from '../hooks/useDualCamera'
import { IMPACT_THRESHOLDS } from '../hooks/useImpact'
import { BRAKE_THRESHOLDS } from '../hooks/useHardBrake'
import { formatDuration, listTrips } from '../lib/trip'
import {
  DUAL_KEY,
  listCameraOptions,
  maxResolution,
  megapixels,
  RESOLUTION_PRESETS,
  resolutionLabel,
  resolveCameraOption,
  supportedPresets,
} from '../lib/cameras'
import {
  activeMode,
  isDayNight,
  BITRATE_LEVELS,
  type Mode,
  newMode,
  type TelegramEvent,
  updateMode,
  updateSettings,
  useSettings,
  type VideoBitrate,
  videoBitRate,
} from '../lib/settings'
import { formatBytes, listLoopClips, requestGalleryPermission, sdProblem, sdVolume } from '../lib/storage'
import { detectChatId, sendMessage } from '../lib/telegram'
import { alertAsync, clearTelegramQueue, flushTelegramQueue, onTelegramQueue, telegramQueueStatus } from '../lib/telegramQueue'
import { queueDailySummary } from '../hooks/useTelegramWatch'
import { EngineSection, ObdSection } from '../components/ObdSettings'
import { DriveSection } from '../components/DriveSettings'
import { Paths } from 'expo-file-system'
import { androidVersionLabel, DEV_TOOLS, IS_OLD_ANDROID, SIGNS_SUPPORTED } from '../lib/device'
import { useDevErrors, useDevMetrics } from '../lib/devMetrics'
import { type FrameStatus, frameStatus, onFrameStatus, requestHorizon, vehicleFrame } from '../lib/telemetry'
import { deleteSpeedMap, downloadSpeedMap, formatBuilt, type LastMatch, lookupRoad, setLastMatch, useLastMatch, useSpeedMapStatus } from '../lib/speedMap'
import { ROAD_CLASS_RO } from '../lib/speedMapCore'
import * as Location from 'expo-location'
import { checkSystem, countBad } from '../lib/systemStatus'
import { deleteSignsModel, downloadSignsModel, MODEL_VERSION, signsModelSize, useSignsModelStatus } from '../lib/signs'

const mbps = (k: VideoBitrate, width: number, height: number) =>
  Math.round((videoBitRate(k, { width, height }) ?? 0) / 1_000_000)

type SettingsCat = 'all' | 'rec' | 'drive' | 'park' | 'alerts' | 'adv'
const SETTINGS_CATS: [SettingsCat, string][] = [
  ['all', 'Toate'],
  ['rec', 'Înregistrare'],
  ['drive', 'Condus'],
  ['park', 'Parcare'],
  ['alerts', 'Alerte'],
  ['adv', 'Avansat'],
]

export function SettingsScreen({ onBack, onOpenStatus }: { onBack: () => void; onOpenStatus: () => void }) {
  const insets = useSafeAreaInsets()
  const s = useSettings()
  const [editing, setEditing] = useState<string | null>(null)
  // categoriile doar filtrează: „Toate” arată tot, ca înainte
  const [cat, setCat] = useState<SettingsCat>('all')
  const show = (c: Exclude<SettingsCat, 'all'>) => cat === 'all' || cat === c
  const loopUsed = useMemo(() => listLoopClips().reduce((a, c) => a + c.size, 0), [])
  // câte verificări din Stare sistem sunt roșii / portocalii (null = încă se verifică)
  const [sysIssues, setSysIssues] = useState<{ bad: number; warn: number } | null>(null)
  useEffect(() => {
    let live = true
    checkSystem()
      .then((l) => live && setSysIssues({ bad: countBad(l), warn: l.filter((c) => c.level === 'warn').length }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  return (
    <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Header title="Setări" onBack={onBack} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catBar} contentContainerStyle={styles.cats}>
        {SETTINGS_CATS.map(([k, label]) => (
          <Pressable key={k} onPress={() => setCat(k)} style={[styles.cat, cat === k && styles.catOn]}>
            <Text style={[styles.catText, cat === k && styles.catTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {show('adv') && (
          <Section title="Stare sistem">
            <Pressable onPress={onOpenStatus}>
              <Row
                label={
                  !sysIssues
                    ? 'Permisiuni, baterie, GPS, spațiu'
                    : sysIssues.bad
                      ? `${sysIssues.bad} ${sysIssues.bad === 1 ? 'problemă' : 'probleme'} de rezolvat`
                      : sysIssues.warn
                        ? `Totul funcționează, ${sysIssues.warn} ${sysIssues.warn === 1 ? 'recomandare' : 'recomandări'}`
                        : 'Totul este în regulă'
                }
                hint="Optimizarea bateriei, permisiuni, GPS, economisire energie, spațiu liber, card SD"
              >
                <Text style={{ color: sysIssues?.bad ? colors.red : sysIssues?.warn ? colors.orange : colors.green, fontSize: 15, fontWeight: '700' }}>
                  Deschide ›
                </Text>
              </Row>
            </Pressable>
          </Section>
        )}

        {IS_OLD_ANDROID && show('adv') && (
          <Section title={`Telefon cu ${androidVersionLabel()}`}>
            <Row
              label="Toate funcțiile sunt disponibile, unele mai lente"
              hint="Semnele de circulație se analizează mai rar (aproximativ o dată pe secundă), blur-ul și overlay-ul la export durează mai mult, iar protecția termică se ia după temperatura bateriei (Android sub 10 nu raportează starea termică). Modul Spate + Față necesită Android 11 și nu este disponibil."
            />
          </Section>
        )}

        {show('rec') && (
        <Section title="Moduri">
          {s.modes.map((m) => (
            <View key={m.id}>
              <Pressable
                style={styles.modeRow}
                onPress={() => updateSettings((x) => ({ ...x, activeModeId: m.id }))}
              >
                <View style={[styles.radio, s.activeModeId === m.id && styles.radioOn]} />
                <Text style={styles.modeName}>{m.name}</Text>
                <View style={{ flex: 1 }} />
                <TextButton title={editing === m.id ? 'Închide' : 'Editează'} onPress={() => setEditing(editing === m.id ? null : m.id)} />
              </Pressable>
              {editing === m.id && <ModeEditor mode={m} canDelete={s.modes.length > 1} onDone={() => setEditing(null)} />}
            </View>
          ))}
          <View style={styles.modeActions}>
            <TextButton
              title="+ Mod nou"
              onPress={() => {
                const m = newMode()
                updateSettings((x) => ({ ...x, modes: [...x.modes, m] }))
                setEditing(m.id)
              }}
            />
          </View>
        </Section>
        )}

        {show('rec') && (
        <Section title="Înregistrare">
          <ToggleRow
            label="Pornește înregistrarea la deschidere"
            value={s.autoStartRecording}
            onChange={(v) => updateSettings((x) => ({ ...x, autoStartRecording: v }))}
          />
          <ToggleRow
            label="Atingerea ecranului salvează clipul"
            hint="Salvează clipul anterior și pe cel curent, inclusiv câteva secunde de după"
            value={s.tapToSave}
            onChange={(v) => updateSettings((x) => ({ ...x, tapToSave: v }))}
          />
          <ChoiceRow
            label="Durata înregistrării după eveniment"
            value={s.postEventSec}
            options={[5, 10, 15, 30, 60].map((v) => ({ value: v, label: `${v}s` }))}
            onChange={(v) => updateSettings((x) => ({ ...x, postEventSec: v }))}
          />
          <ChoiceRow
            label="Buclă la 4K (peste 1080p)"
            hint={`Folosit acum: ${formatBytes(loopUsed)}. Cele mai vechi clipuri se șterg automat.`}
            value={s.loopGb4k}
            options={[16, 32, 64, 128].map((v) => ({ value: v, label: `${v} GB` }))}
            onChange={(v) => updateSettings((x) => ({ ...x, loopGb4k: v }))}
          />
          <ChoiceRow
            label="Buclă la 1080p și mai jos"
            value={s.loopGb1080}
            options={[4, 8, 16, 32].map((v) => ({ value: v, label: `${v} GB` }))}
            onChange={(v) => updateSettings((x) => ({ ...x, loopGb1080: v }))}
          />
          <ChoiceRow
            label="Spațiu liber minim pe telefon / card"
            hint="Când spațiul liber scade sub limită, se șterg cele mai vechi clipuri din buclă. Clipurile salvate și cele din Impact nu sunt afectate."
            value={s.minFreeGb}
            options={[1, 2, 5, 10, 20].map((v) => ({ value: v, label: `${v} GB` }))}
            onChange={(v) => updateSettings((x) => ({ ...x, minFreeGb: v }))}
          />
          <ToggleRow
            label="Overlay aplicat la salvare"
            hint="De obicei clipurile rămân curate și alegi overlay-ul la export (Trimite → Cu overlay). Activat: overlay-ul se aplică direct în clipul salvat, la câteva secunde după salvare (re-encodare, mai lentă pe telefoanele vechi)."
            value={s.stampVideo}
            onChange={(v) => updateSettings((x) => ({ ...x, stampVideo: v }))}
          />
          <ChoiceRow
            label="Calitate video (bitrate)"
            hint="Mai mare = imagine mai curată (numere, detalii în mișcare), dar clipuri mai mari și bucla ține mai puține minute. Auto = cât alege telefonul. Se aplică la următorul clip (înregistrarea repornește). Pe Android 9 și mai vechi, peste 1080p, plafonul rămâne 35 Mbps."
            value={s.videoBitrate}
            options={[
              { value: 'auto' as const, label: 'Auto', detail: 'telefonul' },
              ...(Object.keys(BITRATE_LEVELS) as Exclude<VideoBitrate, 'auto'>[]).map((k) => ({
                value: k,
                label: BITRATE_LEVELS[k].label,
                detail: `4K ${mbps(k, 3840, 2160)} · 1080p ${mbps(k, 1920, 1080)} Mbps`,
              })),
            ]}
            onChange={(videoBitrate) => updateSettings((x) => ({ ...x, videoBitrate }))}
          />
          <ToggleRow
            label="Codecuri de rezoluție mare (Android)"
            hint="Deblochează rezoluții peste profilele standard (ex. 8K). Poate fi instabil pe unele telefoane."
            value={s.highResCodecs}
            onChange={(v) => updateSettings((x) => ({ ...x, highResCodecs: v }))}
          />
        </Section>
        )}

        {show('rec') && <ExposureSection />}
        {show('rec') && <StorageSection />}
        {show('rec') && <DriveSection />}
        {show('drive') && <DrivingSection />}
        {show('drive') && <SensorsSection />}
        {show('alerts') && <AlertsSection />}
        {show('drive') && <SpeedMapSection />}
        {show('drive') && <SignsSection />}
        {show('rec') && <OverlaySection />}
        {show('rec') && <PlatesSection />}
        {show('park') && <ParkingSection />}
        {show('park') && <LiveSection />}
        {show('park') && <AutoRecordSection />}
        {show('park') && <EngineSection />}
        {show('drive') && <ObdSection />}
        {show('adv') && <ThermalSection />}
        {show('drive') && <JournalSection />}
        {show('park') && <BatterySection />}
        {show('alerts') && <TelegramSection />}
        {DEV_TOOLS && show('adv') && <DevSection />}

        {show('adv') && (
        <Section title="Afișaj">
          <ChoiceRow
            label="Temă"
            hint="Drive: viteza + limita jos în stânga, călătoria live, comenzile în bara din dreapta · Glass: pastile translucide · Cluster: bandă luminoasă jos · HUD: text direct pe imagine"
            value={s.uiTheme}
            options={UI_THEMES}
            onChange={(uiTheme) => updateSettings((x) => ({ ...x, uiTheme }))}
          />
          <ChoiceRow
            label="Orientare"
            hint="Clipurile se înregistrează în aceeași orientare ca ecranul"
            value={s.orientation}
            options={[
              { value: 'auto' as const, label: 'Automat' },
              { value: 'landscape' as const, label: 'Landscape' },
              { value: 'portrait' as const, label: 'Portret' },
            ]}
            onChange={(orientation) => updateSettings((x) => ({ ...x, orientation }))}
          />
          <ToggleRow
            label="Ține ecranul aprins"
            hint="În modurile Zi și Noapte (și cele de condus făcute de tine) ecranul nu se mai înnegrește și nu mai coboară luminozitatea după o vreme fără atingere. Rămâne luminozitatea modului (Noapte: 8%) și reducerea la telefon încins. Parcarea nu e atinsă."
            value={s.keepScreenOn}
            onChange={(v) => updateSettings((x) => ({ ...x, keepScreenOn: v }))}
          />
          <ToggleRow
            label="Viteza GPS pe ecran"
            value={s.showSpeed}
            onChange={(v) => updateSettings((x) => ({ ...x, showSpeed: v }))}
          />
          <ToggleRow
            label="Coordonate GPS pe ecran"
            hint="Latitudine, longitudine și precizia semnalului"
            value={s.showGps}
            onChange={(v) => updateSettings((x) => ({ ...x, showGps: v }))}
          />
          <ToggleRow
            label="Butoane de zoom pe ecran"
            hint="Treptele 0,6x / 1x / 2x… în dreapta, doar pe camerele care au zoom. Zoom-ul cu două degete merge oricum și nu oprește înregistrarea."
            value={s.zoomButtons}
            onChange={(v) => updateSettings((x) => ({ ...x, zoomButtons: v }))}
          />
          <ToggleRow
            label="Accelerometru (g) pe ecran"
            hint="Forța g live, maximul din ultimele 5 secunde și pragul de impact. Atingerea lui schimbă sensibilitatea."
            value={s.showGForce}
            onChange={(v) => updateSettings((x) => ({ ...x, showGForce: v }))}
          />
          <ChoiceRow
            label={`Sensibilitate impact (mod ${activeMode(s).name})`}
            hint={
              activeMode(s).impactSensitivity
                ? `Salvează automat clipul peste ${IMPACT_THRESHOLDS[activeMode(s).impactSensitivity]}g`
                : 'Detecția de impact e oprită'
            }
            value={activeMode(s).impactSensitivity}
            options={([0, 1, 2, 3] as const).map((v) => ({ value: v, label: SENSITIVITY_LABELS[v] }))}
            onChange={(impactSensitivity) => updateMode(activeMode(s).id, { impactSensitivity })}
          />
          <ChoiceRow
            label="Unitate viteză"
            value={s.speedUnit}
            options={[
              { value: 'kmh', label: 'km/h' },
              { value: 'mph', label: 'mph' },
            ]}
            onChange={(v) => updateSettings((x) => ({ ...x, speedUnit: v }))}
          />
        </Section>
        )}

        {show('rec') && (
        <Section title="Poze">
          <ToggleRow
            label="Poze la rezoluția maximă a senzorului"
            hint="Altfel folosește 4K, mai rapid"
            value={s.photoMaxResolution}
            onChange={(v) => updateSettings((x) => ({ ...x, photoMaxResolution: v }))}
          />
        </Section>
        )}

        {show('adv') && <CameraInfo />}
      </ScrollView>
    </View>
  )
}

function ModeEditor({ mode, canDelete, onDone }: { mode: Mode; canDelete: boolean; onDone: () => void }) {
  const devices = useCameraDevices()
  const options = useMemo(() => listCameraOptions(devices), [devices])
  const dualPair = useDualPair()
  const isDual = mode.cameraKey === DUAL_KEY && !!dualPair
  const selected = resolveCameraOption(options, mode.cameraKey)
  const resDevice = isDual ? dualPair!.back : selected?.device
  const supported = useMemo(() => supportedPresets(resDevice), [resDevice])
  const nativeMax = resDevice ? maxResolution(resDevice, 'video') : undefined
  const set = (patch: Partial<Mode>) => updateMode(mode.id, patch)

  return (
    <View style={styles.editor}>
      <Row label="Nume">
        <TextInput
          value={mode.name}
          onChangeText={(name) => set({ name })}
          style={styles.input}
          placeholderTextColor={colors.muted}
        />
      </Row>
      {isDayNight(mode.id) && (
        <Text style={styles.note}>
          Zi și Noapte au aceleași setări de înregistrare (cameră, rezoluție, sunet, segment, impact): schimbate aici, se schimbă la amândouă. Diferă doar expunerea, low light boost și ecranul.
        </Text>
      )}
      <ChoiceRow
        label="Cameră"
        value={isDual ? DUAL_KEY : selected?.key ?? ''}
        vertical
        options={[
          ...options.map((o) => ({ value: o.key, label: o.label, detail: o.detail })),
          ...(dualPair
            ? [
                {
                  value: DUAL_KEY,
                  label: 'Spate + Față simultan',
                  detail: 'Spatele pe tot ecranul, habitaclul în colț; două clipuri separate (spate max 1080p, față 720p)',
                },
              ]
            : []),
        ]}
        onChange={(cameraKey) => set({ cameraKey })}
      />
      {dualPair === null && (
        <Text style={styles.note}>
          Telefonul nu suportă camera din față și cea din spate în același timp, așa că opțiunea Spate + Față lipsește.{' '}
          {dualUnsupportedReason() ?? 'Cere Android 11+ și hardware compatibil.'} Modurile care o aveau selectată folosesc camera din spate.
        </Text>
      )}
      <ChoiceRow
        label="Rezoluție video"
        hint={
          isDual
            ? 'În modul Spate + Față, camera din spate funcționează la maximum 1080p'
            : nativeMax
              ? `Maxima nativă a camerei: ${resolutionLabel(nativeMax)}. Opțiunile nesuportate nu se pot alege.`
              : undefined
        }
        value={mode.videoResolution}
        options={[
          ...RESOLUTION_PRESETS.filter(
            (p) => supported.some((x) => x.key === p.key) && (!isDual || p.size.width <= 1080),
          ).map((p) => ({ value: p.key as string, label: p.label })),
          ...(isDual ? [] : [{ value: 'max', label: 'Maximă nativă' }]),
        ]}
        onChange={(videoResolution) => set({ videoResolution })}
      />
      <ChoiceRow
        label="Lungime segment"
        value={mode.segmentSec}
        hint="Segmentele consecutive se suprapun ~1 s pe iPhone; pe Android trecerea durează sub o secundă"
        options={[60, 180, 300].map((v) => ({ value: v, label: `${v / 60} min` }))}
        onChange={(segmentSec) => set({ segmentSec })}
      />
      <ChoiceRow
        label="Luminozitate ecran"
        value={mode.brightness}
        options={[
          { value: null, label: 'Sistem' },
          ...[0.02, 0.1, 0.25, 0.5, 0.75, 1].map((v) => ({ value: v, label: `${Math.round(v * 100)}%` })),
        ]}
        onChange={(brightness) => set({ brightness })}
      />
      <ChoiceRow
        label="Ecran negru după"
        hint="Imaginea dispare, dar înregistrarea continuă. Atinge ecranul ca să revină."
        value={mode.blackScreenAfterSec}
        options={[
          { value: 0, label: 'Niciodată' },
          { value: 5, label: '5s' },
          { value: 15, label: '15s' },
          { value: 30, label: '30s' },
          { value: 60, label: '1 min' },
          { value: 300, label: '5 min' },
        ]}
        onChange={(blackScreenAfterSec) => set({ blackScreenAfterSec })}
      />
      <ChoiceRow
        label="Compensare expunere"
        value={mode.exposure}
        options={[-1, -0.5, 0, 0.3, 0.7, 1, 1.5].map((v) => ({ value: v, label: `${v > 0 ? '+' : ''}${v} EV` }))}
        onChange={(exposure) => set({ exposure })}
      />
      <ToggleRow label="Low light boost" hint="Imagine mai luminoasă noaptea, unde e suportat" value={mode.lowLightBoost} onChange={(lowLightBoost) => set({ lowLightBoost })} />
      <ToggleRow label="Înregistrează sunet" value={mode.recordAudio} onChange={(recordAudio) => set({ recordAudio })} />
      <ToggleRow
        label="Mod de parcare"
        hint="Camera rămâne în supraveghere și înregistrează doar la detecție sau impact; nu se oprește la deconectarea încărcătorului."
        value={mode.isParking}
        onChange={(isParking) => set({ isParking })}
      />
      <ChoiceRow
        label="Detecție impact"
        hint="La o lovitură salvează automat clipul"
        value={mode.impactSensitivity}
        options={[
          { value: 0, label: 'Oprită' },
          { value: 1, label: 'Mică' },
          { value: 2, label: 'Medie' },
          { value: 3, label: 'Mare' },
        ]}
        onChange={(impactSensitivity) => set({ impactSensitivity })}
      />
      <View style={styles.modeActions}>
        <TextButton
          title="Duplică"
          onPress={() => {
            const copy = newMode(mode)
            updateSettings((x) => ({ ...x, modes: [...x.modes, copy] }))
          }}
        />
        {canDelete && (
          <TextButton
            title="Șterge modul"
            danger
            onPress={() =>
              Alert.alert('Ștergi modul?', mode.name, [
                { text: 'Nu', style: 'cancel' },
                {
                  text: 'Șterge',
                  style: 'destructive',
                  onPress: () => {
                    updateSettings((x) => {
                      const modes = x.modes.filter((m) => m.id !== mode.id)
                      return { ...x, modes, activeModeId: x.activeModeId === mode.id ? modes[0].id : x.activeModeId }
                    })
                    onDone()
                  },
                },
              ])
            }
          />
        )}
      </View>
    </View>
  )
}

function DrivingSection() {
  const s = useSettings()
  const mph = s.speedUnit === 'mph'
  const trips = useMemo(() => listTrips().slice(0, 5), [])
  return (
    <Section title="Condus">
      <ChoiceRow
        label="Frânare bruscă"
        hint="Din accelerometru, confirmată de scăderea vitezei din GPS. Clipul se blochează în Impact, ca la un impact."
        value={s.hardBrakeSensitivity}
        options={([0, 1, 2, 3] as const).map((v) => ({
          value: v,
          label: v ? ['', 'Mică', 'Medie', 'Mare'][v] : 'Oprit',
          detail: v ? `${BRAKE_THRESHOLDS[v]}g` : undefined,
        }))}
        onChange={(hardBrakeSensitivity) => updateSettings((x) => ({ ...x, hardBrakeSensitivity }))}
      />
      <ToggleRow
        label="Mod noapte automat"
        hint={
          Platform.OS === 'android'
            ? 'Comută automat între modurile Zi și Noapte după senzorul de lumină (sau după soare, din GPS, dacă telefonul nu are senzor). Un mod ales manual rămâne activ până la următoarea schimbare de lumină.'
            : 'Comută automat între modurile Zi și Noapte după apus / răsărit (din GPS și oră). Un mod ales manual rămâne activ până la următoarea schimbare.'
        }
        value={s.autoNight}
        onChange={(autoNight) => updateSettings((x) => ({ ...x, autoNight }))}
      />
      <ToggleRow
        label="Rezumat la final de călătorie"
        hint="Distanță, durată, viteză medie și maximă, impacturi și frânări bruște, când oprești înregistrarea."
        value={s.tripSummary}
        onChange={(tripSummary) => updateSettings((x) => ({ ...x, tripSummary }))}
      />
      <ToggleRow
        label="Accelerări bruște și viraje strânse"
        hint="Din accelerometru și giroscop (Setări → Senzori); fără ei, din GPS: +0,3 g într-o secundă, respectiv accelerație laterală peste ~0,4 g."
        value={s.tripStats.drivingEvents}
        onChange={(drivingEvents) => updateSettings((x) => ({ ...x, tripStats: { ...x.tripStats, drivingEvents } }))}
      />
      <ToggleRow
        label="Timp peste limita de pe semne"
        hint="Timpul petrecut peste limita recunoscută și depășirea maximă (necesită recunoașterea semnelor)."
        value={s.tripStats.overLimit}
        onChange={(overLimit) => updateSettings((x) => ({ ...x, tripStats: { ...x.tripStats, overLimit } }))}
      />
      <ToggleRow
        label="Urcare / coborâre"
        value={s.tripStats.elevation}
        onChange={(elevation) => updateSettings((x) => ({ ...x, tripStats: { ...x.tripStats, elevation } }))}
      />
      <ToggleRow
        label="Scor de condus"
        hint="0–100: scade la impacturi, frânări și accelerări bruște, viraje strânse și timp peste limită."
        value={s.tripStats.score}
        onChange={(score) => updateSettings((x) => ({ ...x, tripStats: { ...x.tripStats, score } }))}
      />
      {trips.length > 0 && (
        <Row
          label="Ultimele călătorii"
          hint={trips
            .map((t) => {
              const d = new Date(t.start).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
              const dist = mph ? `${(t.distance / 1609.34).toFixed(1)} mi` : `${(t.distance / 1000).toFixed(1)} km`
              const max = Math.round(mph ? t.maxSpeed * 2.23694 : t.maxSpeed * 3.6)
              const ev = t.impacts + t.brakes
              return `${d} · ${dist} · ${formatDuration(t.end - t.start)} · max ${max}${ev ? ` · ⚠️ ${ev}` : ''}`
            })
            .join('\n')}
        />
      )}
    </Section>
  )
}

function AlertsSection() {
  const s = useSettings()
  const mph = s.speedUnit === 'mph'
  const values = mph ? [0, 30, 45, 55, 65, 75, 85] : [0, 50, 70, 90, 100, 110, 130, 150]
  // setarea e mereu în km/h; în mph afișăm și alegem în mph
  const current = mph ? Math.round(s.speedAlertKmh / 1.609) : s.speedAlertKmh
  return (
    <Section title="Alerte la condus">
      <ToggleRow
        label="Alerte oprite"
        hint="Același comutator ca butonul Alerte de pe ecranul principal: fără bip de viteză, fără alerta de oboseală și fără mesaje Telegram (nici din Parcare) până le repornești. Rezumatele de călătorie și ale zilei pleacă în continuare."
        value={s.alertsMuted}
        onChange={(alertsMuted) => updateSettings((x) => ({ ...x, alertsMuted }))}
      />
      <ChoiceRow
        label="Bip peste viteza"
        hint="Un bip scurt când treci de limită, repetat la câteva secunde cât timp rămâi peste. Fără voce."
        value={values.includes(current) ? current : 0}
        options={values.map((v) => ({ value: v, label: v ? `${v} ${mph ? 'mph' : 'km/h'}` : 'Oprit' }))}
        onChange={(v) => updateSettings((x) => ({ ...x, speedAlertKmh: mph ? Math.round(v * 1.609) : v }))}
      />
      <View style={styles.modeActions}>
        <TextButton title="Ascultă bipul" onPress={testBeep} />
      </View>
      <ToggleRow
        label="Alertă de oboseală"
        hint="Un mesaj pe ecran și un singur bip după perioada aleasă de condus fără pauză. Nu se repetă; după o pauză (butonul Parcare) numărătoarea o ia de la zero."
        value={s.fatigue.enabled}
        onChange={(enabled) => updateSettings((x) => ({ ...x, fatigue: { ...x.fatigue, enabled } }))}
      />
      {s.fatigue.enabled && (
        <ChoiceRow
          label="După"
          value={s.fatigue.afterMin}
          options={[90, 120, 150, 180].map((v) => ({ value: v, label: v % 60 ? `${Math.floor(v / 60)} h ${v % 60} min` : `${v / 60} h` }))}
          onChange={(afterMin) => updateSettings((x) => ({ ...x, fatigue: { ...x.fatigue, afterMin } }))}
        />
      )}
      <ToggleRow
        label="Semn de condus mai agitat"
        hint="Un semn mic pe ecran, fără sunet, când în ultima jumătate de oră apar mult mai multe frânări, accelerări sau viraje bruște decât la începutul drumului. Apare doar după o oră de condus."
        value={s.fatigue.agitation}
        onChange={(agitation) => updateSettings((x) => ({ ...x, fatigue: { ...x.fatigue, agitation } }))}
      />
    </Section>
  )
}

function OverlaySection() {
  const s = useSettings()
  const o = s.overlay
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, overlay: { ...x.overlay, ...patch } }))
  const row = (key: keyof typeof o, label: string, hint?: string) => (
    <ToggleRow key={key} label={label} hint={hint} value={o[key]} onChange={(v) => set({ [key]: v } as Partial<typeof o>)} />
  )
  return (
    <Section title="Overlay pe video">
      <Row
        label="Cum funcționează"
        hint="La trimitere poți alege „Cu overlay” sau fără. Data și ora apar întotdeauna; celelalte elemente se aleg aici. Clipul original rămâne neschimbat, overlay-ul se aplică pe o copie."
      />
      {row('speed', 'Viteza')}
      {row('speedLimit', 'Limita de pe semn', 'Semn rotund lângă ștampilă; fundalul devine roșu când ești peste limită.')}
      {row('signs', 'Semnele de circulație', 'Ultimul semn văzut rămâne până apare altul.')}
      {row('position', 'Poziția exactă (coordonate)')}
      {row('altitude', 'Altitudinea', 'Din GPS, cu o abatere de câțiva metri.')}
      {row('grade', 'Panta drumului', 'În %, din altitudinea GPS pe ultimii 30–80 m.')}
      {row('heading', 'Direcția de mers (N, NE…)')}
      {row('gforce', 'Forța g')}
      {row('street', 'Strada și localitatea', 'Din GPS, cu geocodarea telefonului; la export cere internet.')}
      {row('telegram', 'Clipurile de pe Telegram cu overlay')}
    </Section>
  )
}

function ThermalSection() {
  const s = useSettings()
  const t = s.thermal
  const set = (patch: Partial<typeof t>) => updateSettings((x) => ({ ...x, thermal: { ...x.thermal, ...patch } }))
  const [t1, t2, t3, t4] = thermalSteps(t.warmC)
  const android = Platform.OS === 'android'
  return (
    <Section title="Protecție termică">
      <ToggleRow
        label="Protejează telefonul la căldură"
        hint={
          android
            ? `Se ia după temperatura reală a telefonului, nu după stările raportate de sistem (pe Samsung acestea apar deja de la ~39 °C). Trepte: ${t1} °C cald, ${t2} °C fierbinte, ${t3} °C critic, ${t4} °C urgență. Coboară o treaptă după ce scade cu 2 °C sub prag.`
            : 'Se ia după starea termică raportată de iOS (iOS nu oferă temperatura).'
        }
        value={t.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      {t.enabled && (
        <>
          {android && (
            <ChoiceRow
              label="Prima treaptă (cald)"
              value={t.warmC}
              options={[43, 45, 47, 50].map((c) => ({ value: c, label: `${c} °C` }))}
              onChange={(warmC) => set({ warmC })}
            />
          )}
          <ToggleRow
            label="Avertizare din timp"
            hint={`Urmărește cât de repede se încălzește telefonul. Dacă în acest ritm ajunge la ${t1} °C în mai puțin de 10 minute, primești o avertizare.`}
            value={t.earlyWarning}
            onChange={(earlyWarning) => set({ earlyWarning })}
          />
          <ToggleRow
            label="Semne: la 1/s când e cald, oprite când e fierbinte"
            hint="Recunoașterea semnelor este cea mai solicitantă funcție după înregistrare."
            value={t.pauseSigns}
            onChange={(pauseSigns) => set({ pauseSigns })}
          />
          <ToggleRow
            label="Reduce sarcina"
            hint={`Cald (${t1} °C): cel mult 1080p și fără stabilizare (filmarea se oprește, segmentul se închide și pornește din nou la 1080p; revine la rezoluția modului după răcire), ecran 30%, Live 1 cadru/s. Fierbinte (${t2} °C): ecran la minim.`}
            value={t.lowerLoad}
            onChange={(lowerLoad) => set({ lowerLoad })}
          />
          <ToggleRow
            label="Urgență: oprirea înregistrării"
            hint={`La ${t4} °C, sau peste ${t2} °C dacă sistemul raportează „urgență” (pasul dinaintea opririi forțate a camerei). Oprire curată, segmentul se salvează, avertizare pe ecran și pe Telegram.`}
            value={t.stopAtCritical}
            onChange={(stopAtCritical) => set({ stopAtCritical })}
          />
          {t.stopAtCritical && (
            <ToggleRow
              label="Repornește după răcire"
              hint={`Când scade sub ${t3 - 2} °C.`}
              value={t.resumeWhenCool}
              onChange={(resumeWhenCool) => set({ resumeWhenCool })}
            />
          )}
        </>
      )}
    </Section>
  )
}

function JournalSection() {
  const s = useSettings()
  const j = s.journal
  const set = (patch: Partial<typeof j>) => updateSettings((x) => ({ ...x, journal: { ...x.journal, ...patch } }))
  return (
    <Section title="Jurnal de călătorie">
      <ToggleRow
        label="Scrie jurnalul fiecărui drum"
        hint="Toate datele drumului, în afară de video: evenimente cu ora la secundă și locul, opriri cu link Google Maps, semne, statistici, clipuri. Se găsește în Clipuri → Călătorii; pe baza lui se calculează și scorul de condus."
        value={j.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      {j.enabled && (
        <>
          <ToggleRow label="Traseul complet" hint="Punctele GPS (1/s), pentru hartă și GPX." value={j.route} onChange={(route) => set({ route })} />
          <ToggleRow label="Temperatură și baterie" value={j.temps} onChange={(temps) => set({ temps })} />
          {s.plates.save && (
            <ToggleRow label="Numere de înmatriculare" hint="Din clipurile drumului, doar local." value={j.plates} onChange={(plates) => set({ plates })} />
          )}
          <ChoiceRow
            label="Păstrează jurnalele"
            value={j.keepDays}
            options={[
              { value: 30, label: '30 zile' },
              { value: 90, label: '90 zile' },
              { value: 365, label: '1 an' },
              { value: 0, label: 'Mereu' },
            ]}
            onChange={(keepDays) => set({ keepDays })}
          />
        </>
      )}
    </Section>
  )
}

function PlatesSection() {
  const s = useSettings()
  const p = s.plates
  const set = (patch: Partial<typeof p>) => updateSettings((x) => ({ ...x, plates: { ...x.plates, ...patch } }))
  return (
    <Section title="Numere de înmatriculare">
      <ToggleRow
        label="Salvează numerele găsite"
        hint="Numerele din clip sunt citite local (OCR) și salvate lângă clip, cu momentul apariției. Rămân doar pe telefon și se văd în Clipuri → ⓘ și în pachetul de probă. Sunt date personale: folosește-le doar pentru incidente."
        value={p.save}
        onChange={(save) => set({ save, autoOnSave: save ? p.autoOnSave : false })}
      />
      {p.save && (
        <ToggleRow
          label="Caută automat la fiecare clip salvat"
          hint="Altfel, folosește „Caută numere” din detaliile clipului. Căutarea automată durează aproximativ cât clipul și consumă baterie."
          value={p.autoOnSave}
          onChange={(autoOnSave) => set({ autoOnSave })}
        />
      )}
    </Section>
  )
}

function SpeedMapSection() {
  const s = useSettings()
  const m = s.speedMap
  const status = useSpeedMapStatus()
  const [updating, setUpdating] = useState(false)
  const set = (patch: Partial<typeof m>) => updateSettings((x) => ({ ...x, speedMap: { ...x.speedMap, ...patch } }))
  const statusText =
    status.state === 'ready'
      ? `Harta e pe telefon (${formatBytes(status.size)}, ${status.ways.toLocaleString('ro-RO')} drumuri, date OSM din ${formatBuilt(status.built)}). Merge fără internet.`
      : status.state === 'downloading'
        ? 'Se descarcă harta…'
        : status.state === 'error'
          ? `Descărcarea a eșuat: ${status.message}`
          : 'Harta României se descarcă o singură dată (câteva zeci de MB, recomandat pe Wi-Fi).'
  return (
    <Section title="Limite de viteză din hartă">
      <ToggleRow
        label="Folosește limita din hartă"
        hint="Limita drumului pe care mergi, după GPS, din OpenStreetMap: nu depinde de cameră, deci funcționează și noaptea, pe orice versiune de Android. Unde harta nu are limita pusă, se folosește cea legală (localitate 50, drum național 90, drum european / expres 100, autostradă 130), afișată cu „~”. Ordinea: limita pusă în hartă, apoi semnul citit de cameră, apoi limita estimată."
        value={m.enabled}
        onChange={(enabled) => {
          set({ enabled })
          if (enabled && status.state !== 'ready') void downloadSpeedMap()
        }}
      />
      <ToggleRow
        label="Bip după limita din hartă"
        hint="Bipul de viteză folosește limita drumului (plus toleranța de la Semne de circulație), nu doar valoarea fixă."
        value={m.alert}
        onChange={(alert) => set({ alert })}
      />
      <ToggleRow
        label="Și limitele estimate"
        hint="Bip și pe drumurile unde limita e dedusă din tipul drumului (afișată cu „~”). Oprit: bip doar unde limita e pusă explicit în hartă."
        value={m.useEstimated}
        onChange={(useEstimated) => set({ useEstimated })}
      />
      <Row label="Harta" hint={statusText} />
      {status.state === 'ready' && <SpeedMapCheck />}
      <View style={styles.modeActions}>
        {status.state === 'ready' ? (
          <>
            <TextButton
              title={updating ? 'Se actualizează…' : 'Actualizează harta'}
              onPress={() => {
                if (updating) return
                setUpdating(true)
                downloadSpeedMap()
                  .catch((e) => Alert.alert('Harta limitelor', (e as Error).message))
                  .finally(() => setUpdating(false))
              }}
            />
            <TextButton title="Șterge harta" danger onPress={deleteSpeedMap} />
          </>
        ) : (
          <TextButton
            title={status.state === 'downloading' ? 'Se descarcă…' : 'Descarcă harta'}
            onPress={() => void downloadSpeedMap()}
          />
        )}
      </View>
    </Section>
  )
}

function matchText(m: LastMatch | null): string {
  if (!m) return 'Încă nicio verificare.'
  const age = Math.round((Date.now() - m.at) / 1000)
  const when = age < 5 ? 'acum' : age < 120 ? `acum ${age} s` : `acum ${Math.round(age / 60)} min`
  const acc = m.accuracy != null ? `, GPS ±${Math.round(m.accuracy)} m` : ''
  if (!m.hit) return `Niciun drum din hartă la mai puțin de 45 m (${when}${acc}).`
  const h = m.hit
  const lim = h.limit ? `${h.limit} km/h ${h.explicit ? '(din hartă)' : '(estimată)'}` : 'limită necunoscută'
  return `${ROAD_CLASS_RO[h.cls] ?? h.cls}${h.urban ? ', în localitate' : ''}: ${lim}, la ${Math.round(h.dist)} m (${when}${acc}).`
}

/** Ce limită găsește harta la poziția curentă: din camera pornită sau verificată aici, la cerere. */
function SpeedMapCheck() {
  const last = useLastMatch()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const check = async () => {
    setBusy(true)
    setErr('')
    try {
      const perm = await Location.getForegroundPermissionsAsync()
      if (perm.status !== 'granted') throw new Error('Aplicația nu are acces la locație.')
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
      const { latitude, longitude, accuracy } = pos.coords
      const maxDist = Math.max(20, Math.min(45, (accuracy ?? 15) * 1.5))
      const hit = await lookupRoad(latitude, longitude, null, maxDist)
      setLastMatch({ at: Date.now(), lat: latitude, lon: longitude, accuracy: accuracy ?? null, hit })
    } catch (e) {
      setErr((e as Error).message ?? String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Row label="Limita la poziția curentă" hint={err ? `Verificarea nu a mers: ${err}` : matchText(last)} />
      <View style={styles.modeActions}>
        <TextButton title={busy ? 'Se verifică…' : 'Verifică aici'} onPress={() => !busy && void check()} />
      </View>
    </>
  )
}

function SignsSection() {
  const s = useSettings()
  const status = useSignsModelStatus()
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (patch: Partial<typeof s.signs>) => updateSettings((x) => ({ ...x, signs: { ...x.signs, ...patch } }))
  if (!SIGNS_SUPPORTED) {
    return (
      <Section title="Semne de circulație">
        <Row
          label="Indisponibil pe acest telefon"
          hint={`Recunoașterea semnelor rulează o rețea neuronală pe fiecare cadru și cere Android 10 sau mai nou. Telefonul are ${androidVersionLabel()}.`}
        />
      </Section>
    )
  }
  const statusText =
    status.state === 'ready'
      ? `Modelul v${status.version} e pe telefon (${formatBytes(signsModelSize())}), funcționează fără internet.${
          status.updating ? ' Versiunea nouă se descarcă în fundal…' : status.version < MODEL_VERSION ? ` Versiunea ${MODEL_VERSION} (mai multe semne) se ia singură când e publicată.` : ''
        }`
      : status.state === 'downloading'
        ? 'Se descarcă modelul…'
        : status.state === 'error'
          ? `Descărcarea a eșuat: ${status.message}`
          : 'Modelul (~15 MB) se descarcă o singură dată când pornești funcția.'
  return (
    <Section title="Semne de circulație">
      <ToggleRow
        label="Recunoaște semnele"
        hint="Model local, pe telefon: limitele de viteză, stop, cedează, interzis etc. (semne europene). Apar ca pictograme mari pe ecran și rămân afișate până la următorul semn. Funcționează în mers, doar pe camera din spate (și în Spate+Față, din imaginea preview-ului), nu în parcare. Cu o singură cameră, cât timp e activă nu se pot face fotografii."
        value={s.signs.enabled}
        onChange={(enabled) => {
          set({ enabled })
          if (enabled && status.state !== 'ready') void downloadSignsModel()
        }}
      />
      <ToggleRow
        label="Limita de pe semn comparată cu viteza"
        hint="Bipul de viteză folosește limita recunoscută (nu doar valoarea fixă de la Alertă de viteză), iar semnul de pe ecran se colorează când o depășești."
        value={s.signs.limitAlert}
        onChange={(limitAlert) => set({ limitAlert })}
      />
      <ToggleRow
        label="Mod diagnostic"
        hint="Afișează peste imagine zonele detectate de model, cu scorurile (verde = semn recunoscut, galben = sub prag), plus starea (rulează / de ce nu), ritmul și erorile."
        value={!!s.signs.debug}
        onChange={(debug) => set({ debug })}
      />
      <ChoiceRow
        label="Toleranță peste limită"
        value={s.signs.limitTolerance}
        options={[0, 3, 5, 10].map((v) => ({ value: v, label: v ? `+${v} km/h` : 'Exact' }))}
        onChange={(limitTolerance) => set({ limitTolerance })}
      />
      <Row label="Model" hint={statusText} />
      {test && <Row label={test.ok ? 'Autotest: OK' : 'Autotest: nefuncțional'} hint={test.text} />}
      <View style={styles.modeActions}>
        {status.state === 'ready' ? (
          <>
            <TextButton
              title={testing ? 'Se testează…' : 'Testează modelul'}
              onPress={() => {
                if (testing) return
                setTesting(true)
                setTest(null)
                void selfTestSigns().then((r) => {
                  setTest(r)
                  setTesting(false)
                })
              }}
            />
            <TextButton title="Șterge modelul" danger onPress={deleteSignsModel} />
          </>
        ) : (
          <TextButton
            title={status.state === 'downloading' ? 'Se descarcă…' : 'Descarcă acum'}
            onPress={() => void downloadSignsModel()}
          />
        )}
      </View>
    </Section>
  )
}

function ParkingSection() {
  const s = useSettings()
  const p = s.parking
  const set = (patch: Partial<typeof p>) => updateSettings((x) => ({ ...x, parking: { ...x.parking, ...patch } }))
  return (
    <Section title="Parcare">
      <ChoiceRow
        label="Butonul Parcare: drumul continuă dacă reiei în"
        hint="Butonul Parcare de pe ecranul principal pornește supravegherea (restaurant, benzinărie). Dacă apeși Reia condusul în acest interval, călătoria continuă și oprirea apare doar ca pauză. După interval, următorul drum e o călătorie nouă."
        value={p.resumeMin}
        options={[10, 20, 30, 45, 60].map((v) => ({ value: v, label: `${v} min` }))}
        onChange={(resumeMin) => set({ resumeMin })}
      />
      <ToggleRow
        label={`Detecție ${DETECTION_KIND}`}
        hint={
          Platform.OS === 'ios'
            ? 'Pornește înregistrarea (ambele camere, dacă se poate) când o persoană stă în fața camerei.'
            : 'Pornește înregistrarea (ambele camere, dacă se poate) la mișcare continuă în fața camerei. Pe Android camera nu oferă detecție de persoane, de aceea se folosește detecția de mișcare.'
        }
        value={p.detection}
        onChange={(detection) => set({ detection })}
      />
      <ChoiceRow
        label="Alertă când cineva stă lângă mașină de cel puțin"
        value={p.presenceSec}
        options={[5, 8, 15, 30].map((v) => ({ value: v, label: `${v}s` }))}
        onChange={(presenceSec) => set({ presenceSec })}
      />
      <ChoiceRow
        label="Sensibilitate detecție"
        value={p.sensitivity}
        options={[
          { value: 1 as const, label: 'Mică' },
          { value: 2 as const, label: 'Medie' },
          { value: 3 as const, label: 'Mare' },
        ]}
        onChange={(sensitivity) => set({ sensitivity })}
      />
      <ToggleRow
        label="Mișcarea telefonului pornește înregistrarea"
        hint="Accelerometrul simte când mașina se înclină (cineva se sprijină, se deschide o ușă, o ridică cineva), se zgâlțâie sau primește un șoc. Înclinarea și șocul dau alertă; o zdruncinare scurtă (vânt, ușa mașinii de alături) doar înregistrează. Sensibilitatea de mai sus contează și aici. Funcționează și fără detecția din imagine, inclusiv pe telefoanele vechi."
        value={p.motion}
        onChange={(motion) => set({ motion })}
      />
      <ToggleRow
        label="Alertă și la mișcare la distanță"
        hint="Oprit: trecătorii și mașinile de pe stradă pornesc doar înregistrarea pe telefon, fără mesaj. Alerta vine când cineva stă lângă mașină, o înclină sau o lovește, ori când mișcarea din cadru vine împreună cu o zdruncinare a mașinii."
        value={p.alertFar}
        onChange={(alertFar) => set({ alertFar })}
      />
      <ChoiceRow
        label="Pauză între alerte"
        hint="După o alertă, ce mai apare în pauză se strânge într-un singur mesaj fără sunet, la final. Loviturile (impact, șoc) trimit alertă imediat, chiar și în pauză."
        value={p.alertCooldownMin}
        options={[2, 5, 10, 20, 30].map((v) => ({ value: v, label: `${v} min` }))}
        onChange={(alertCooldownMin) => set({ alertCooldownMin })}
      />
      <ToggleRow
        label="Ore liniștite"
        hint={`Între ${p.quietHours.from}:00 și ${p.quietHours.to}:00 alertele vin fără sunet; loviturile vin în continuare cu sunet.`}
        value={p.quietHours.enabled}
        onChange={(enabled) => set({ quietHours: { ...p.quietHours, enabled } })}
      />
      {p.quietHours.enabled && (
        <>
          <ChoiceRow
            label="De la"
            value={p.quietHours.from}
            options={[21, 22, 23, 0].map((v) => ({ value: v, label: `${v}:00` }))}
            onChange={(from) => set({ quietHours: { ...p.quietHours, from } })}
          />
          <ChoiceRow
            label="Până la"
            value={p.quietHours.to}
            options={[5, 6, 7, 8].map((v) => ({ value: v, label: `${v}:00` }))}
            onChange={(to) => set({ quietHours: { ...p.quietHours, to } })}
          />
        </>
      )}
      <ToggleRow
        label="Link Live în alerte"
        hint="Fiecare alertă din Parcare are butonul „Vezi live”. Video-ul pornește doar cât e deschisă pagina, deci nu consumă date sau baterie în rest. Merge și dacă Live e oprit pentru condus."
        value={p.liveLink}
        onChange={(liveLink) => set({ liveLink })}
      />
      <ChoiceRow
        label="Înregistrare după ultima detecție"
        value={p.recordSec}
        options={[30, 60, 120, 300].map((v) => ({ value: v, label: v < 60 ? `${v}s` : `${v / 60} min` }))}
        onChange={(recordSec) => set({ recordSec })}
      />
      <Row
        label="Cum se folosește"
        hint="Alege modul Parcare și lasă telefonul în mașină pe suport, alimentat de la o baterie externă (powerbank). Aplicația trebuie să rămână deschisă pe ecran, cu telefonul deblocat: dacă apeși butonul de pornire sau deschizi altă aplicație, Android oprește camera și senzorii (pe Telegram vine mesajul „Supraveghere întreruptă”). Ecranul se întunecă singur, fără să se blocheze. Un impact sau mașina mișcată (accelerometru) trezesc și ele camera. Orice incident se înregistrează; pe Telegram pleacă imediat o alertă doar pentru cele care contează (persoană lângă mașină, înclinare, lovitură), apoi un clip scurt; clipurile ajung în Clipuri → Impact, blocate. Pentru alerte, token-ul și Chat ID-ul trebuie puse pe telefonul din mașină (Setări → Alerte Telegram); aplicația Telegram nu trebuie instalată pe el, doar internet."
      />
    </Section>
  )
}

function LiveSection() {
  const s = useSettings()
  const l = s.live
  const set = (patch: Partial<typeof l>) => updateSettings((x) => ({ ...x, live: { ...x.live, ...patch } }))
  const [info, setInfo] = useState(() => live.info())
  useEffect(() => {
    const id = setInterval(() => setInfo(live.info()), 2000)
    return () => clearInterval(id)
  }, [])
  if (Platform.OS !== 'android' || !live.available()) return null
  const key = l.key || null
  const tun = info?.running && l.tunnel ? live.tunnelInfo() : null
  const urls = info?.running && key ? [...(tun?.url ? [`${tun.url}/?k=${key}`] : []), ...liveUrls(info.port, key, info.addresses)] : []
  return (
    <Section title="Live (video, hartă, viteză)">
      <ToggleRow
        label="Live (hartă, viteză, video)"
        hint="Cât e aplicația deschisă, telefonul servește o pagină cu harta, viteza și (în Parcare) imaginea camerei din spate. Linkul public (tunelul de mai jos) merge de pe orice telefon; cel local doar din aceeași rețea Wi-Fi / hotspot. Video se trimite doar cât se uită cineva (~3 cadre/s, 640 px). Linkul are o cheie secretă; nu-l da mai departe."
        value={l.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      <ToggleRow
        label="Video și în modurile de condus (Zi, Noapte)"
        hint="Harta și viteza merg mereu cât e aplicația deschisă. Video-ul se face doar cât se uită cineva; cu telefonul încins coboară singur la 1 cadru/s."
        value={l.videoWhileDriving}
        onChange={(videoWhileDriving) => set({ videoWhileDriving })}
      />
      <ChoiceRow label="Cadre pe secundă" value={l.fps} options={[1, 2, 3, 5].map((v) => ({ value: v, label: String(v) }))} onChange={(fps) => set({ fps })} />
      <ToggleRow
        label="Live de oriunde (tunel)"
        hint="Când telefonul din mașină e pe date mobile, nu poate fi accesat direct din internet. Cu tunelul (localhost.run, gratuit, fără cont) primești pe Telegram o adresă https care merge de oriunde. Adresa se poate schimba la reconectare; linkul nou vine singur. Consumă date doar cât se uită cineva (~0,5–1 GB/oră de video)."
        value={l.tunnel}
        onChange={(tunnel) => set({ tunnel })}
      />
      <ToggleRow
        label="Poziție live pe Telegram"
        hint="De oriunde, fără server: în chatul botului apare o hartă care se mișcă singură, actualizată la 2 s, cu viteza și ora pe butonul de sub ea (deschide Google Maps la poziția exactă), cât e pornit Live-ul (parcare sau condus). Mai des nu se poate: Telegram limitează un chat la ~1 mesaj/s. Pagina Live se actualizează la 1 s. Consumă puține date."
        value={l.telegramLocation}
        onChange={(telegramLocation) => set({ telegramLocation })}
      />
      <Row
        label={info?.running ? `Pornit${info.viewers ? ` · ${info.viewers} ${info.viewers === 1 ? 'conectat' : 'conectați'}` : ''}` : 'Oprit acum'}
        hint={
          info?.running
            ? urls.length
              ? `${urls.join('\n')}${l.tunnel && !tun?.url ? `\nTunel: ${tun?.error ? `eroare (${tun.error}), reîncearcă singur` : 'se conectează…'}` : ''}`
              : 'Telefonul nu are nicio rețea (Wi-Fi / hotspot).'
            : 'Pornește singur cât e aplicația deschisă. Linkul vine pe Telegram.'
        }
      />
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        <TextButton
          title="Trimite linkul"
          onPress={() => {
            const k = liveKey()
            const list = urls.length ? urls : k && info ? liveUrls(info.port || l.port, k, info.addresses) : []
            if (!list.length) Alert.alert('Live', 'Nicio adresă acum: conectează telefonul la Wi-Fi sau pornește hotspotul.')
            else void Share.share({ message: list[0] })
          }}
        />
        <TextButton
          title="Cheie nouă"
          danger
          onPress={() =>
            Alert.alert('Cheie nouă', 'Linkurile trimise până acum nu vor mai merge.', [
              { text: 'Anulează', style: 'cancel' },
              { text: 'Schimbă', style: 'destructive', onPress: resetLiveKey },
            ])
          }
        />
      </View>
    </Section>
  )
}

function AutoRecordSection() {
  const s = useSettings()
  const a = s.autoRecord
  const set = (patch: Partial<typeof a>) => updateSettings((x) => ({ ...x, autoRecord: { ...x.autoRecord, ...patch } }))
  const [devices, setDevices] = useState(() => getBluetoothAudioDevices())
  const options = [
    { value: '', label: 'Orice Bluetooth audio' },
    ...Array.from(new Set([...(a.btDevice ? [a.btDevice] : []), ...devices])).map((d) => ({ value: d, label: d })),
  ]
  return (
    <Section title="Pornire automată">
      <ToggleRow
        label="Pornește la conectarea încărcătorului"
        value={a.onCharger}
        onChange={(onCharger) => set({ onCharger })}
      />
      <ToggleRow
        label="Pornește când se conectează mașina (Bluetooth)"
        hint="Merge cu sistemele audio ale mașinii (și CarPlay / Android Auto pe Bluetooth)."
        value={a.onBluetooth}
        onChange={(onBluetooth) => set({ onBluetooth })}
      />
      {a.onBluetooth && (
        <ChoiceRow
          label="Mașina mea"
          hint={
            devices.length
              ? `Conectat acum: ${devices.join(', ')}`
              : 'Niciun dispozitiv Bluetooth audio conectat acum. Conectează-te la mașină și apasă Reîncarcă.'
          }
          value={a.btDevice}
          options={options}
          onChange={(btDevice) => set({ btDevice })}
        />
      )}
      {a.onBluetooth && (
        <View style={styles.modeActions}>
          <TextButton title="Reîncarcă lista" onPress={() => setDevices(getBluetoothAudioDevices())} />
        </View>
      )}
      <ToggleRow
        label="Oprește la deconectare"
        hint="Oprire grațioasă: după ce scoți încărcătorul / se deconectează Bluetooth-ul, înregistrarea continuă câteva secunde, apoi segmentul se închide corect. Nu oprește niciodată în modul Parcare."
        value={a.stopOnDisconnect}
        onChange={(stopOnDisconnect) => set({ stopOnDisconnect })}
      />
      {a.stopOnDisconnect && (
        <ChoiceRow
          label="Așteaptă înainte de oprire"
          hint="Dacă alimentarea revine în acest interval (cablu mișcat, pornirea motorului), înregistrarea continuă fără nicio pauză, iar întreruperea apare în Jurnal."
          value={a.graceSec}
          options={[5, 10, 20, 30].map((v) => ({ value: v, label: `${v} s` }))}
          onChange={(graceSec) => set({ graceSec })}
        />
      )}
      <Row
        label="De știut"
        hint="Aplicația trebuie să fie deschisă (poate sta cu ecranul întunecat): camera nu pornește din fundal. Widget-ul de pe ecranul principal o deschide și pornește înregistrarea dintr-o atingere."
      />
    </Section>
  )
}

function BatterySection() {
  const s = useSettings()
  const b = s.batterySaver
  const set = (patch: Partial<typeof b>) => updateSettings((x) => ({ ...x, batterySaver: { ...x.batterySaver, ...patch } }))
  return (
    <Section title="Economisire baterie">
      <ToggleRow
        label="Reduce luminozitatea când nu atingi ecranul"
        hint="Înregistrarea continuă; o atingere readuce luminozitatea."
        value={b.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      <ChoiceRow
        label="După"
        value={b.afterSec}
        options={[15, 30, 60, 120, 300].map((v) => ({ value: v, label: v < 60 ? `${v}s` : `${v / 60} min` }))}
        onChange={(afterSec) => set({ afterSec })}
      />
      <ChoiceRow
        label="Luminozitate în economisire"
        value={b.brightness}
        options={[0.1, 0.2, 0.3, 0.5, 0.7].map((v) => ({ value: v, label: `${Math.round(v * 100)}%` }))}
        onChange={(brightness) => set({ brightness })}
      />
    </Section>
  )
}

function StorageSection() {
  const s = useSettings()
  const [scan, setScan] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sd = useMemo(() => sdVolume(), [scan])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const problem = useMemo(() => (sd ? undefined : sdProblem()), [sd, scan])
  const internal = `Intern: ${formatBytes(Paths.availableDiskSpace)} liber.`
  const hint = sd
    ? `${sd.label || 'Card SD'}: ${formatBytes(sd.freeBytes)} liber din ${formatBytes(sd.totalBytes)}. ${internal}`
    : problem
      ? `Cardul SD a fost găsit, dar nu se poate folosi (${problem}). ${internal}`
      : Platform.OS === 'android'
        ? `Nu a fost detectat niciun card SD. ${internal}`
        : internal
  return (
    <Section title="Stocare">
      <ChoiceRow
        label="Unde se scriu clipurile"
        hint={
          s.storageLocation === 'sd' && !sd
            ? `${hint} Cardul ales lipsește: clipurile se scriu în memoria internă până apare.`
            : hint
        }
        value={s.storageLocation}
        options={[
          { value: 'internal' as const, label: 'Memorie internă' },
          ...(sd || s.storageLocation === 'sd' ? [{ value: 'sd' as const, label: 'Card SD' }] : []),
        ]}
        onChange={(storageLocation) => updateSettings((x) => ({ ...x, storageLocation }))}
      />
      {Platform.OS === 'android' && !sd ? <TextButton title="Caută din nou cardul" onPress={() => setScan((n) => n + 1)} /> : null}
      <ToggleRow
        label="Copiază clipurile salvate și în galerie"
        hint={
          Platform.OS === 'ios'
            ? 'Clipurile stau oricum în aplicație (Clipuri → Salvate) și în aplicația Fișiere → Pe iPhone → DashCam. Pornește-o doar dacă vrei și o copie în Poze.'
            : 'Clipurile salvate stau oricum în aplicație (Clipuri → Salvate). Copia în galerie se face doar dacă accesul a fost permis la prima pornire.'
        }
        value={s.copyToGallery}
        onChange={(copyToGallery) => {
          updateSettings((x) => ({ ...x, copyToGallery }))
          // pe iOS accesul la Poze nu se mai cere la prima pornire: îl cerem când pornești copia
          if (copyToGallery) void requestGalleryPermission()
        }}
      />
    </Section>
  )
}

function TelegramSection() {
  const s = useSettings()
  const t = s.telegram
  const set = (patch: Partial<typeof t>) => updateSettings((x) => ({ ...x, telegram: { ...x.telegram, ...patch } }))
  const [busy, setBusy] = useState(false)
  // toast-urile apar doar pe ecranul camerei, aici folosim un dialog simplu
  const say = (msg: string, _kind?: string) => Alert.alert('Telegram', msg)
  return (
    <Section title="Alerte Telegram">
      <ToggleRow
        label="Trimite alerte pe Telegram"
        hint="Mesajele pleacă direct prin internet (Telegram Bot API): pe telefonul din mașină nu trebuie instalată aplicația Telegram, doar date mobile sau Wi-Fi. Telegram trebuie doar pe telefonul care primește alertele. Fără internet, alertele așteaptă în coadă și pleacă singure când revine semnalul."
        value={t.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      <FieldRow label="Token bot" hint="De la @BotFather (/newbot). Stă doar pe telefon.">
        <TextInput
          value={t.token}
          onChangeText={(token) => set({ token })}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="123456:ABC…"
          placeholderTextColor={colors.muted}
          numberOfLines={1}
          style={[styles.input, styles.inputBlock]}
        />
      </FieldRow>
      <FieldRow label="Chat ID" hint="Trimite /start botului de pe telefonul care primește alertele, apoi apasă Detectează.">
        <View style={styles.fieldLine}>
          <TextInput
            value={t.chatId}
            onChangeText={(chatId) => set({ chatId })}
            keyboardType="numbers-and-punctuation"
            placeholder="ex. 123456789"
            placeholderTextColor={colors.muted}
            numberOfLines={1}
            style={[styles.input, styles.inputFull]}
          />
          <TextButton
            title={busy ? 'Se caută…' : 'Detectează'}
            onPress={async () => {
              if (!t.token.trim()) return say('Pune întâi token-ul botului', 'error')
              setBusy(true)
              try {
                const chat = await detectChatId(t.token)
                if (chat) {
                  set({ chatId: chat.id })
                  say(`Chat găsit: ${chat.name}`, 'save')
                } else say('Niciun mesaj: trimite /start botului și încearcă din nou', 'error')
              } catch (e) {
                say(`Telegram: ${(e as Error).message}`, 'error')
              } finally {
                setBusy(false)
              }
            }}
          />
        </View>
      </FieldRow>
      <ToggleRow label="Trimite și clipul" hint="Maxim 50 MB pe clip (limita Telegram); peste, trimite doar mesajul. În parcare trimite o copie de ~30 s la 720p în jurul evenimentului (clipul întreg rămâne pe telefon)." value={t.sendVideo} onChange={(sendVideo) => set({ sendVideo })} />
      <Text style={styles.note}>
        Alertele pleacă doar în modul Parcare. La condus nu pleacă nimic pe Telegram (evenimentele rămân în Jurnal), în afară de rezumatul călătoriei și al zilei.
      </Text>
      <ToggleRow label="Alertă la impact și mișcare în parcare" value={t.onImpact} onChange={(onImpact) => set({ onImpact })} />
      <ToggleRow label="Alertă și la salvare manuală" hint="Atingerea ecranului sau butonul Salvează" value={t.onManualSave} onChange={(onManualSave) => set({ onManualSave })} />
      {TELEGRAM_EVENTS.map(([key, label, hint]) => (
        <ToggleRow
          key={key}
          label={label}
          hint={hint}
          value={t.events[key] !== false}
          onChange={(v) => set({ events: { ...t.events, [key]: v } })}
        />
      ))}
      {t.events.daily !== false && (
        <ChoiceRow
          label="Ora rezumatului zilnic"
          value={t.dailyHour}
          options={[8, 12, 18, 20, 21, 22, 23].map((h) => ({ value: h, label: `${h}:00` }))}
          onChange={(dailyHour) => set({ dailyHour })}
        />
      )}
      <ToggleRow
        label="Detalii în fiecare alertă"
        hint="Adresa (stradă, număr, oraș), viteza și direcția, modul, bateria, temperatura și spațiul liber din momentul evenimentului, plus butoane Google Maps și Waze."
        value={t.richDetails}
        onChange={(richDetails) => set({ richDetails })}
      />
      <ToggleRow
        label="Informările fără sunet"
        hint="Rezumatele, GPS-ul, motorul pornit/oprit vin fără sunet. Impactul, parcarea, alimentarea, bateria și supraîncălzirea vin mereu cu sunet."
        value={t.silentInfo}
        onChange={(silentInfo) => set({ silentInfo })}
      />
      <TelegramQueueRow />
      <View style={styles.modeActions}>
        <TextButton
          title="Trimite un test"
          onPress={async () => {
            try {
              await sendMessage('<b>DashCam: test de alertă ✅</b>\nAșa arată o alertă; impactul vine și cu clipul, adresa și butoane de hartă.', t, {
                html: true,
              })
              say('Mesaj de test trimis', 'save')
            } catch (e) {
              say(`Telegram: ${(e as Error).message}`, 'error')
            }
          }}
        />
        <TextButton
          title="Rezumatul zilei acum"
          onPress={() => {
            say('Se face raportul PDF; pleacă în câteva secunde', 'save')
            void queueDailySummary(new Date(), undefined, true)
          }}
        />
      </View>
    </Section>
  )
}

const TELEGRAM_EVENTS: [TelegramEvent, string, string?][] = [
  ['parking', 'Parcare: mișcare / persoană / lovitură', 'Cu clipul scurt (~30 s) și locul; sub comutatorul „Alertă la impact”.'],
  ['recStopped', 'Înregistrarea s-a oprit', 'Oprire automată (Bluetooth / alimentare), supraîncălzire, recorder blocat.'],
  ['thermal', 'Telefonul se supraîncălzește', 'La nivelul „critic” (implicit 52 °C), înainte de oprire.'],
  ['power', 'Alimentarea s-a întrerupt / a revenit', 'Telefonul este permanent în priză (modulul de parcare): primești o alertă dacă funcționează pe baterie mai mult de 1 minut.'],
  ['battery', 'Baterie descărcată', 'Sub 20% și sub 10%, doar când nu e în priză.'],
  ['storage', 'Spațiu puțin', 'Cel mult o dată la 6 ore.'],
  ['gpsLost', 'GPS pierdut / revenit', 'Doar la condus, după 3 minute fără poziție.'],
  ['engine', 'Motor pornit / oprit, Parcare automată', 'La trecerea automată pe Parcare sau înapoi pe condus.'],
  ['obd', 'OBD: erori motor, tensiune baterie mică', 'Coduri de eroare noi (Check Engine) și bateria mașinii sub prag în parcare.'],
  ['trip', 'Rezumat la final de drum'],
  ['daily', 'Rezumatul zilei (cu raport PDF)', 'Drumuri, km, scor, evenimente, gropi, aglomerat și clipurile păstrate (miniatură, ora, ID, cod QR spre Google Drive). Dacă ești la volan la ora aleasă, pleacă după oprire.'],
  ['appStart', 'Aplicația a pornit', 'Util după o repornire a telefonului sau o închidere neașteptată.'],
]

function TelegramQueueRow() {
  const [, setRev] = useState(0)
  useEffect(() => onTelegramQueue(() => setRev((r) => r + 1)), [])
  const q = telegramQueueStatus()
  if (!q.pending && !q.lastError)
    return (
      <Row
        label="Coada de trimitere: goală"
        hint="Fără internet, alertele așteaptă aici și pleacă singure când revine conexiunea, cu ora reală a evenimentului."
      />
    )
  return (
    <>
      <Row
        label={`În așteptare: ${q.pending}${q.videos ? ` (${q.videos} cu clip)` : ''}`}
        hint={[
          q.lastError ? `Ultima eroare: ${q.lastError}` : null,
          q.nextAt ? `Următoarea încercare: ${new Date(Math.max(q.nextAt, Date.now())).toLocaleTimeString('ro-RO')}` : null,
          'Pleacă singure când revine internetul; după 36 h fără internet se renunță (evenimentele rămân în Jurnal).',
        ]
          .filter(Boolean)
          .join('\n')}
      />
      <View style={styles.modeActions}>
        <TextButton title="Încearcă acum" onPress={flushTelegramQueue} />
        <TextButton title="Golește coada" onPress={clearTelegramQueue} />
      </View>
    </>
  )
}

function CameraInfo() {
  const devices = useCameraDevices()
  return (
    <Section title="Camerele telefonului">
      {devices.map((d) => {
        const photo = maxResolution(d, 'photo')
        const video = maxResolution(d, 'video')
        return (
          <Row
            key={d.id}
            label={`${d.localizedName} (${d.position}, ${d.type})`}
            hint={[
              photo ? `Foto: ${photo.width}×${photo.height} (${megapixels(photo).toFixed(1)} MP)` : null,
              video ? `Video: ${resolutionLabel(video)}` : null,
              `Zoom ${d.minZoom.toFixed(1)}x – ${d.maxZoom.toFixed(0)}x`,
            ]
              .filter(Boolean)
              .join('\n')}
          />
        )
      })}
    </Section>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  // înălțime fixă: în ScrollView orizontal fără ea, chip-urile se tăiau pe verticală
  catBar: { flexGrow: 0, flexShrink: 0, height: 52, backgroundColor: colors.header },
  cats: { gap: 6, paddingHorizontal: 14, alignItems: 'center', height: 52, paddingBottom: 8 },
  cat: { height: 34, paddingHorizontal: 14, borderRadius: 8, backgroundColor: colors.card, justifyContent: 'center' },
  catOn: { backgroundColor: colors.text },
  catText: { color: colors.muted, fontSize: 14, lineHeight: 18, fontWeight: '600', includeFontPadding: false },
  catTextOn: { color: colors.header, fontWeight: '700' },
  content: { paddingHorizontal: 16 },
  modeRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 6, gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.muted },
  radioOn: { borderColor: colors.green, backgroundColor: colors.green },
  modeName: { color: colors.text, fontSize: 16, fontWeight: '600' },
  modeActions: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 6, paddingVertical: 4 },
  editor: { backgroundColor: '#11151a' },
  note: { color: colors.muted, fontSize: 12, paddingHorizontal: 14, paddingBottom: 8 },
  input: { color: colors.text, borderBottomWidth: 1, borderBottomColor: colors.border, minWidth: 160, paddingVertical: 4, fontSize: 15 },
  inputFull: { flex: 1, minWidth: 0 },
  inputBlock: { minWidth: 0, alignSelf: 'stretch' },
  fieldLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})

function SensorsSection() {
  const s = useSettings()
  const n = s.sensors
  const set = (patch: Partial<typeof n>) => updateSettings((x) => ({ ...x, sensors: { ...x.sensors, ...patch } }))
  const [frame, setFrame] = useState(frameStatus)
  useEffect(() => onFrameStatus(setFrame), [])
  const [has, setHas] = useState<Record<string, boolean> | null>(null)
  useEffect(() => {
    let alive = true
    void Promise.all(
      (
        [
          ['accel', Accelerometer],
          ['gyro', Gyroscope],
          ['mag', Magnetometer],
          ['baro', Barometer],
          ['light', LightSensor],
        ] as const
      ).map(async ([k, sensor]) => [k, await sensor.isAvailableAsync().catch(() => false)] as const),
    ).then((r) => alive && setHas(Object.fromEntries(r)))
    return () => {
      alive = false
    }
  }, [])
  const missing = (k: string) => has != null && !has[k]
  const no = ' Telefonul nu are senzorul, funcția stă oprită.'
  return (
    <Section title="Senzori">
      {has && (
        <Row
          label="Senzorii telefonului"
          hint={[
            ['accel', 'accelerometru'],
            ['gyro', 'giroscop'],
            ['mag', 'magnetometru (busolă)'],
            ['baro', 'barometru'],
            ['light', 'senzor de lumină'],
          ]
            .map(([k, l]) => `${has[k] ? '✓' : '✗'} ${l}`)
            .join('\n')}
        />
      )}
      <ToggleRow
        label="Accelerări și viraje din senzori"
        hint={`Accelerometru + giroscop, 20 de citiri pe secundă, cât înregistrezi la condus. Viraj strâns = cât de repede se rotește mașina × viteza, peste ~0,4 g lateral. Intră în scorul de condus.${missing('gyro') ? ' Fără giroscop, virajele rămân din GPS.' : ''}${missing('accel') ? no : ''}`}
        value={n.motionEvents}
        onChange={(motionEvents) => set({ motionEvents })}
      />
      <ToggleRow
        label="Harta gropilor"
        hint={`Șocurile verticale de la peste 15 km/h, cu locul din GPS. Le vezi în Clipuri → Gropi; aceeași groapă (15 m) adună treceri.${missing('accel') ? no : ''}`}
        value={n.potholes}
        onChange={(potholes) => set({ potholes })}
      />
      {n.potholes && (
        <ChoiceRow
          label="Sensibilitate gropi"
          value={n.potholeSensitivity}
          options={([1, 2, 3] as const).map((v) => ({
            value: v,
            label: ['', 'Mică', 'Medie', 'Mare'][v],
            detail: `${POTHOLE_THRESHOLDS[v]}g`,
          }))}
          onChange={(potholeSensitivity) => set({ potholeSensitivity })}
        />
      )}
      <ToggleRow
        label="Detecție de accident"
        hint={`Șoc peste 2,5 g la peste 25 km/h, urmat de mașina oprită 10 s: clipul se blochează în Impact cu locul, intră în jurnal și pleacă alerta pe Telegram (dacă e pornită alerta la impact).${missing('accel') ? no : ''}`}
        value={n.accident}
        onChange={(accident) => set({ accident })}
      />
      <ToggleRow
        label="Altitudine și pantă din barometru"
        hint={`Barometrul simte și 1 m de urcare; GPS-ul dă nivelul. Altitudinea intră în traseu, urcare/coborâre și overlay, panta apare pe ecran lângă busolă.${missing('baro') ? ' Telefonul nu are barometru: rămâne altitudinea din GPS.' : ''}`}
        value={n.barometer}
        onChange={(barometer) => set({ barometer })}
      />
      <ToggleRow
        label="Busolă pe ecran"
        hint={`Direcția de mers, pantă și altitudine, pe marginea din stânga. În mers din GPS; pe loc din magnetometru, corectat după GPS. Pe loc direcția intră și în traseul clipului.${missing('mag') ? ' Fără magnetometru: doar din GPS, în mers.' : ''}`}
        value={n.compass}
        onChange={(compass) => set({ compass })}
      />
      <ToggleRow
        label="Expunere după lumină"
        hint={
          Platform.OS === 'android'
            ? `Senzorul de lumină corectează puțin expunerea modului: −0,3 EV în soare puternic, +0,3 EV la amurg (ținut 20 s, ca să nu reacționeze la poduri și umbre). Trecerea Zi/Noapte e la Condus → Mod noapte automat.${missing('light') ? no : ''}`
            : 'iOS nu dă aplicațiilor senzorul de lumină.'
        }
        value={n.lightExposure}
        onChange={(lightExposure) => set({ lightExposure })}
      />
      <ToggleRow
        label="Stabilizare video"
        hint={`Stabilizarea telefonului (giroscop + decupare): imaginea tremură mai puțin pe drum prost, dar cadrul se strânge puțin. Doar cu o cameră (nu Spate+Față, nu Parcare); dacă nu e compatibilă cu rezoluția aleasă, se dezactivează automat.${IS_OLD_ANDROID ? ' Pe acest telefon (Android vechi) e dezactivată implicit: la 4K imaginea poate sacada.' : ''}`}
        value={n.stabilization}
        onChange={(stabilization) => set({ stabilization })}
      />
      <ToggleRow
        label="Telemetrie pe axele mașinii"
        hint={`Forța g despărțită în accelerare / frânare, stânga / dreapta și denivelări, de 5 ori pe secundă cât înregistrezi. Intră în clip (CSV din detaliile clipului) și în Călătorii (grafice, cercul g-g, raport PDF). Axa de mers se învață singură din GPS după câteva accelerări și frânări.${missing('accel') ? no : ''}`}
        value={n.telemetry}
        onChange={(telemetry) => set({ telemetry })}
      />
      {n.telemetry && (
        <>
          <ToggleRow
            label="Forța g live pe ecran"
            hint="Un cerc mic pe marginea din stânga: punctul arată unde trage mașina (sus accelerare, jos frânare, lateral în viraje)."
            value={n.liveTelemetry}
            onChange={(liveTelemetry) => set({ liveTelemetry })}
          />
          <Row label="Axa de mers" hint={frameHint(frame)} />
        </>
      )}
      <ChoiceRow
        label="Nivela de orizont"
        hint="O linie peste imagine arată orizontul adevărat și cât privește camera în jos, ca să pui telefonul drept în suport. Automat: apare la pornire cu mașina oprită, până salvezi nivelul o dată (sau după ce muți telefonul)."
        value={n.horizon}
        options={[
          { value: 'auto' as const, label: 'Automat' },
          { value: 'always' as const, label: 'Mereu' },
          { value: 'off' as const, label: 'Niciodată' },
        ]}
        onChange={(horizon) => set({ horizon })}
      />
      <TextButton
        title="Calibrează orizontul acum"
        onPress={() => {
          requestHorizon()
          Alert.alert(
            'Calibrare orizont',
            'Întoarce-te la cameră: apare nivela. Cu mașina oprită pe loc drept, potrivește telefonul în suport până linia e verde, apoi „Salvează nivelul”.',
          )
        }}
      />
      <TextButton
        title="Reînvață axa de mers"
        onPress={() =>
          Alert.alert('Reînveți axa de mers?', 'Se uită nivelul salvat și direcția învățată; se reînvață singure în primele minute de condus.', [
            { text: 'Nu', style: 'cancel' },
            { text: 'Da', onPress: () => vehicleFrame.reset() },
          ])
        }
      />
    </Section>
  )
}

function frameHint(f: FrameStatus) {
  const lvl = f.leveled ? 'nivel salvat' : 'nivel nesalvat (se determină automat în primele secunde)'
  if (f.learned) return `Învățată ✓ · ${lvl}`
  return `Se învață: ${Math.round(f.progress * 100)}% (accelerează și frânează normal pe drum drept) · ${lvl}`
}

/** Developer mode: există doar în build-ul de test (DashCam-test.apk), nu în APK-ul public. */
function DevSection() {
  const s = useSettings()
  const m = useDevMetrics()
  const errs = useDevErrors()
  return (
    <Section title="Developer mode (build de test)">
      <ToggleRow
        label="Panou cu cifre peste cameră"
        hint="FPS interfață, blocaje JS, memorie, termic, viteza de scriere, inferența semnelor, cadrele reale ale ultimului segment (fps, goluri, cadre pierdute) și pauza dintre clipuri."
        value={s.devOverlay}
        onChange={(devOverlay) => updateSettings((x) => ({ ...x, devOverlay }))}
      />
      {m.map(([k, v]) => (
        <Row key={k} label={k} hint={`${v.value} · acum ${Math.round((Date.now() - v.at) / 1000)} s`} />
      ))}
      <Row
        label={`Ultimele erori (${errs.length})`}
        hint={errs.length ? errs.slice(0, 15).map((e) => `${new Date(e.t).toLocaleTimeString('ro-RO')} ${e.text}`).join('\n') : 'Nicio eroare.'}
      />
    </Section>
  )
}

function ExposureSection() {
  const e = useSettings().exposureCtl
  const set = (p: Partial<typeof e>) => updateSettings((x) => ({ ...x, exposureCtl: { ...x.exposureCtl, ...p } }))
  return (
    <Section title="Expunere (cer luminos)">
      <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
        <Text style={{ color: colors.text, fontSize: 16 }}>Compensare</Text>
        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>
          Auto = camera + corecțiile aplicației (protecția cerului, senzorul de lumină). Mută rigla ca să fixezi tu
          compensarea (se adună la cea a modului, ex. Noapte +1); corecțiile automate se opresc. Și din pastila ☀ de pe
          ecranul camerei; apăsare lungă pe ea = Auto.
        </Text>
        <EvSlider value={e.comp} onChange={(comp) => set({ comp })} />
      </View>
      <ToggleRow
        label="Măsurare pe drum"
        hint="Camera calculează expunerea pe jumătatea de jos a imaginii (drum, mașini), nu pe tot cadrul, unde cerul luminos întuneca drumul. Doar la condus; în parcare se măsoară tot cadrul."
        value={e.roadMetering}
        onChange={(roadMetering) => set({ roadMetering })}
      />
      <ToggleRow
        label="Protecție cer ars"
        hint="În Auto, ziua: la 2 s aplicația verifică imaginea; dacă peste 30% din cer e alb de tot, coboară expunerea cu câte 1/3 EV (cel mult −1 EV), dar nu sub o luminozitate minimă a drumului. Revine singură când cerul e în regulă sau drumul se întunecă (tunel)."
        value={e.skyGuard}
        onChange={(skyGuard) => set({ skyGuard })}
      />
      <ToggleRow
        label="Video HDR (experimental)"
        hint="10-bit HLG, doar pe camerele care îl au, cu o singură cameră, la condus. Păstrează mai mult din cer și din umbre, dar clipurile pot arăta spălate în unele playere și conversia pentru Telegram / export durează mai mult. Schimbarea repornește înregistrarea."
        value={e.hdrVideo}
        onChange={(hdrVideo) => set({ hdrVideo })}
      />
    </Section>
  )
}
