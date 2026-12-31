import { OFF_VIEWS } from '../components/CameraOff'
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Accelerometer, Barometer, Gyroscope, LightSensor, Magnetometer } from 'expo-sensors'
import { POTHOLE_THRESHOLDS } from '../lib/potholeDetector'
import { Alert, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native'
import { dualUnsupportedReason, live, videoEncoders } from '../../modules/dashcam-storage/src'
import { liveKey, liveUrls, linkLines, publicLinks, resetLiveKey } from '../hooks/useLive'
import { DETECTION_KIND } from '../hooks/useParkingDetector'
import { testBeep } from '../hooks/useSpeedAlert'
import { thermalSteps } from '../hooks/useThermalGuard'
import { selfTestSigns } from '../hooks/useSignRecognizer'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCameraDevices } from 'react-native-vision-camera'
import { ChoiceRow, colors, FieldRow, fold, Header, Row, SearchScope, Section, TextButton, ToggleRow, Unsearchable } from '../components/ui'
import { RoleRows } from './SetupScreen'
import type { ClipsTab } from './ClipsScreen'
import { GAUGE_THEMES } from '../components/obd/Gauges'
import { EvSlider } from '../components/ExposureControl'
import { UI_THEMES } from '../components/hud'
import { num } from '../i18n/hud'
import { useDualPair } from '../hooks/useDualCamera'
import { IMPACT_THRESHOLDS } from '../hooks/useImpact'
import { BRAKE_THRESHOLDS } from '../hooks/useHardBrake'
import {
  DUAL_KEY,
  listCameraOptions,
  maxResolution,
  megapixels,
  RESOLUTION_PRESETS,
  resolutionLabel,
  resolveCameraOption,
  resolveVideoTarget,
  supportedPresets,
} from '../lib/cameras'
import {
  activeMode,
  applyHudPreset,
  isDayNight,
  type Mode,
  DECK_OBD_OPTIONS,
  type GaugeTheme,
  AVIONICS_HUD_OPTIONS,
  TOP_BAR_OPTIONS,
  type SensorSettings,
  type TelegramEvent,
  updateMode,
  updateSettings,
  useSettings,
} from '../lib/settings'
import { CODEC_NAMES, gbPerHour, loopChoices, nightBitRate, planVideo, videoBitRate, type VideoCodecChoice, type VideoFps, type VideoMime } from '../lib/videoCodec'
import { formatBytes, galleryNeedsPermission, listLoopClips, requestGalleryPermission, sdProblem, sdVolume } from '../lib/storage'
import { TelegramClient } from '../lib/telegramClient'
import { clearTelegramQueue, flushTelegramQueue, onTelegramQueue, telegramQueueStatus } from '../lib/telegramQueue'
import { queueDailySummary } from '../hooks/useTelegramWatch'
import { ObdSection } from '../components/ObdSettings'
import { SurveillanceSection } from '../components/SurveillanceSettings'
import { IntegritySection, LivePrivacyRows, OutgoingSection, RetentionSection } from '../components/PrivacySettings'
import { MapDownloads } from '../components/map/MapDownloads'
import { Paths } from 'expo-file-system'
import { setSignsAutoOff } from '../hooks/useSignsLoad'
import { askWhoSees } from '../lib/liveAsk'
import { DASH_TILES, dashTileOn } from '../components/CameraOff'
import { useObd } from '../lib/obd/obd'
import { metricLabel, METRICS, type ObdKey } from '../lib/obd/pids'
import { APP_VERSION } from '../lib/appVersion'
import { sendDebugLog } from '../lib/debugLogSend'
import { androidVersionLabel, DEV_TOOLS, IS_OLD_ANDROID, PLAY, SIGNS_SUPPORTED } from '../lib/device'
import { useDevErrors, useDevMetrics } from '../lib/devMetrics'
import { type FrameStatus, frameStatus, onFrameStatus, requestHorizon, vehicleFrame } from '../lib/telemetry'
import { deleteSpeedMap, downloadSpeedMap, formatBuilt, type LastMatch, lookupRoad, setLastMatch, useLastMatch, useSpeedMapStatus } from '../lib/speedMap'
import { ROAD_CLASS_RO } from '../lib/speedMapCore'
import * as Location from 'expo-location'
import { checkSystem, countBad } from '../lib/systemStatus'
import { deleteSignsModel, downloadSignsModel, MODEL_VERSION, signsModelSize, useSignsModelStatus } from '../lib/signs'
import { lang, locale, N_, t as tr, useLang, LANGS } from '../i18n'
import { Ionicons, Text, TextInput } from '../components/scaled'
import { useScreenLayout } from '../hooks/useScreenLayout'

type IconName = ComponentProps<typeof Ionicons>['name']

/** O pagină din meniu: una sau mai multe secțiuni de setări, sau un salt spre alt ecran. */
type MenuPage = {
  id: string
  title: string
  icon: IconName
  /** ce găsești acolo, pe scurt (sub titlu, în listă) */
  hint: string
  render?: () => ReactNode
  /** pagina deschide alt ecran (Clipuri, Stare sistem, OBD) */
  go?: () => void
}
type MenuZone = { title: string; pages: MenuPage[] }

export type SettingsNav = {
  onBack: () => void
  onOpenStatus: () => void
  onOpenObd?: () => void
  onOpenDrive?: () => void
  /** căutarea de adrese și trasee, pe ecranul principal */
  onOpenNav?: () => void
  onOpenClips?: (tab: ClipsTab) => void
  /** App întreabă meniul la „înapoi” (butonul de sistem): true = l-a consumat meniul */
  backRef?: { current: (() => boolean) | null }
}

/** ultima pagină deschisă (rămâne la ieșire și revenire în meniu, cât trăiește aplicația) */
let lastPage: string | null = null

/**
 * Meniul (hamburger) cu toate setările, pe zone și pagini. Portret: lista, apoi pagina cu „înapoi”.
 * Landscape și tabletă: lista în stânga, pagina în dreapta. Căutarea filtrează rândurile din toate paginile.
 */
export function SettingsScreen({ onBack, onOpenStatus, onOpenObd, onOpenDrive, onOpenNav, onOpenClips, backRef }: SettingsNav) {
  useLang()
  const insets = useSafeAreaInsets()
  const { tablet, landscape, contentW } = useScreenLayout()
  const wide = contentW >= (landscape ? 700 : 740) && (landscape || tablet)
  const [page, setPage] = useState<string | null>(lastPage)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const sysIssues = useSysIssues()
  const { modes, activeModeId } = useSettings()
  const parking = !!modes.find((m) => m.id === activeModeId)?.isParking

  const open = (id: string | null) => {
    lastPage = id
    setPage(id)
  }

  /** din altă pagină: hărțile și modelele se descarcă dintr-un singur loc */
  const toDownloads = () => {
    setSearching(false)
    setQuery('')
    open('system')
  }
  const clips = (tab: ClipsTab) => () => onOpenClips?.(tab)
  const zones: MenuZone[] = [
    {
      title: N_('Înregistrări'),
      pages: [
        { id: 'c-trips', title: N_('Călătorii'), icon: 'map-outline', hint: N_('Jurnalul drumurilor, scorul și gropile'), go: clips('journal') },
        { id: 'c-clips', title: N_('Clipuri'), icon: 'film-outline', hint: N_('Toate, Salvate, Impact, Parcare'), go: clips('loop') },
      ],
    },
    {
      title: N_('Filmare'),
      pages: [
        { id: 'rec', title: N_('Filmare'), icon: 'videocam-outline', hint: N_('Pornire și reluare automată, calitate, buclă, stocare, baterie'), render: () => (<><FilmingSection /><FilmingAdvanced /></>) },
        { id: 'impact', title: N_('Impact și salvare'), icon: 'warning-outline', hint: N_('Sensibilitate, accident, atingeri pe imagine, secundele de după'), render: () => <ImpactSection /> },
        { id: 'storage', title: N_('Stocare'), icon: 'server-outline', hint: N_('Memorie internă sau card SD, cât loc, câte zile se păstrează, galerie'), render: () => (<><StorageSection /><LoopSection /><RetentionSection /></>) },
        { id: 'export', title: N_('Export și confidențialitate'), icon: 'lock-closed-outline', hint: N_('Overlay, blur pe numere, sunet, amprentele clipurilor'), render: () => (<><OverlaySection /><PlatesSection /><OutgoingSection /><IntegritySection /></>) },
        { id: 'advanced', title: N_('Filmare: avansat'), icon: 'options-outline', hint: N_('Merg singure; aici le schimbi: moduri, cameră, expunere, stabilizare'), render: () => (<><ModesSection /><RecordingSection /><ExposureSection /><MountSection /><VideoAdvancedSection /></>) },
      ],
    },
    {
      title: N_('La volan'),
      pages: [
        { id: 'speed', title: N_('Viteză, limite și semne'), icon: 'speedometer-outline', hint: N_('Bip, toleranță, limita din hartă, recunoașterea semnelor'), render: () => (<><SpeedSection onDownloads={toDownloads} /><SignsSection onDownloads={toDownloads} /></>) },
        // ca în Acces rapid: în Parcare ecranul camerei nu are navigație
        ...(onOpenNav && !parking ? [{ id: 'nav', title: N_('Navigație'), icon: 'navigate-outline' as IconName, hint: N_('Caută o adresă sau un traseu marcat, fără internet'), go: onOpenNav }] : []),
        { id: 'trips', title: N_('Jurnal și scor'), icon: 'book-outline', hint: N_('Rezumat, frânare, gropi, oboseală, ce se notează'), render: () => <TripsSection /> },
        ...(onOpenDrive ? [{ id: 'dash', title: N_('Panou de bord'), icon: 'speedometer-outline' as IconName, hint: N_('Călătoria live, viteza, forța g, pe tot ecranul'), go: onOpenDrive }] : []),
      ],
    },
    {
      title: N_('Parcare'),
      pages: [
        { id: 'parking', title: N_('Parcare'), icon: 'shield-checkmark-outline', hint: N_('Pornire automată, detecție, alerte, ore liniștite'), render: () => <ParkingSection /> },
      ],
    },
    {
      title: N_('Conexiuni'),
      pages: [
        { id: 'obd', title: N_('OBD-II'), icon: 'hardware-chip-outline', hint: N_('Adaptorul, erorile motorului, valorile de pe ecran'), render: () => (<><ObdSection onOpenObd={onOpenObd} /><ObdLayoutSection /></>) },
        ...(onOpenObd ? [{ id: 'obdscreen', title: N_('Ecranul OBD'), icon: 'stats-chart-outline' as IconName, hint: N_('Grafice live, alegerea valorilor de pe ecranul camerei'), go: onOpenObd }] : []),
        { id: 'telegram', title: N_('Telegram'), icon: 'paper-plane-outline', hint: N_('Conectarea botului, ce mesaje pleacă'), render: () => <TelegramSection /> },
        { id: 'live', title: PLAY ? N_('Live') : N_('Live și Supraveghere'), icon: 'radio-outline', hint: PLAY ? N_('Linkul, când merge, cine vede') : N_('Linkul, când merge, cine vede, mașina dată altcuiva'), render: () => (<><LiveSection />{!PLAY && <SurveillanceSection />}</>) },
      ],
    },
    {
      title: N_('Aplicație'),
      pages: [
        { id: 'screen', title: N_('Ecran și temă'), icon: 'color-palette-outline', hint: N_('Temă, cât se vede, orientare, luminozitate, camera oprită'), render: () => (<><ScreenSection /><BatterySection /><CameraOffSection /></>) },
        { id: 'system', title: N_('Sistem'), icon: 'settings-outline', hint: N_('Limbă, rolul telefonului, unități, descărcări, căldură, camere, versiune'), render: () => (<><LanguageSection /><Section title={tr('Telefonul ăsta')}><RoleRows /></Section><DownloadsSection /><ThermalSection /><OldAndroidSection /><CameraInfo /><PhoneSensorsSection /><AboutSection />{DEV_TOOLS && <DevSection />}</>) },
        {
          id: 'status',
          title: N_('Stare sistem'),
          icon: 'pulse-outline',
          hint: !sysIssues
            ? N_('Permisiuni, baterie, GPS, spațiu')
            : sysIssues.bad
              ? tr('{bad} {0} de rezolvat', { bad: sysIssues.bad, 0: sysIssues.bad === 1 ? tr('problemă') : tr('probleme') })
              : sysIssues.warn
                ? tr('Totul funcționează, {warn} {0}', { warn: sysIssues.warn, 0: sysIssues.warn === 1 ? tr('recomandare') : tr('recomandări') })
                : N_('Totul este în regulă'),
          go: onOpenStatus,
        },
        { id: 'log', title: N_('Trimite logul'), icon: 'bug-outline', hint: N_('Mail cu ce a făcut aplicația în ultimele 7 zile, ca să putem găsi o problemă'), go: () => void sendDebugLog() },
      ],
    },
  ]
  const pages = zones.flatMap((z) => z.pages)
  const current = pages.find((p) => p.id === page && p.render) ?? null
  // cu două coloane o pagină e mereu deschisă în dreapta
  const shown = current ?? (wide ? pages.find((p) => p.render) ?? null : null)

  const pick = (p: MenuPage) => {
    if (p.go) p.go()
    else open(p.id)
  }

  // „înapoi” de sistem: întâi închide căutarea, apoi pagina (în portret), abia apoi meniul
  useEffect(() => {
    if (!backRef) return
    backRef.current = () => {
      if (searching) {
        setSearching(false)
        setQuery('')
        return true
      }
      if (!wide && current) {
        open(null)
        return true
      }
      return false
    }
    return () => {
      backRef.current = null
    }
  })

  const searchBar = (
    <View style={styles.searchBar}>
      <Ionicons name="search" size={18} color={colors.muted} />
      <TextInput
        style={styles.searchInput}
        placeholder={tr('Caută în setări')}
        placeholderTextColor={colors.muted}
        value={query}
        onChangeText={setQuery}
        autoFocus
        autoCorrect={false}
        returnKeyType="search"
      />
      {query ? (
        <Pressable hitSlop={10} onPress={() => setQuery('')}>
          <Ionicons name="close-circle" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  )

  const searchBtn = (
    <Pressable hitSlop={12} onPress={() => setSearching(true)} style={styles.headerBtn} accessibilityLabel={tr('Caută în setări')}>
      <Ionicons name="search" size={22} color={colors.text} />
    </Pressable>
  )

  const menuItem = (p: MenuPage, i: number) => {
    const active = wide && shown?.id === p.id
    const alarm = p.id === 'status' && sysIssues ? (sysIssues.bad ? colors.red : sysIssues.warn ? colors.orange : colors.green) : null
    return (
      <Pressable
        key={p.id}
        onPress={() => pick(p)}
        style={({ pressed }) => [styles.item, i > 0 && styles.itemSep, active && styles.itemOn, pressed && { opacity: 0.7 }]}
      >
        <Ionicons name={p.icon} size={20} color={alarm ?? (active ? colors.text : colors.muted)} style={styles.itemIcon} />
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>{tr(p.title)}</Text>
          <Text style={[styles.itemHint, alarm && alarm !== colors.green ? { color: alarm } : null]} numberOfLines={wide ? 1 : 2}>
            {tr(p.hint)}
          </Text>
        </View>
        <Ionicons name={p.go ? 'open-outline' : 'chevron-forward'} size={16} color={colors.muted} />
      </Pressable>
    )
  }

  const menuList = (
    <ScrollView contentContainerStyle={[styles.menu, { paddingBottom: insets.bottom + 40 }]}>
      {zones.map((z) => (
        <View key={z.title} style={styles.zone}>
          <Text style={styles.zoneTitle}>{tr(z.title)}</Text>
          <View style={styles.zoneCard}>
            {z.pages.map(menuItem)}
          </View>
        </View>
      ))}
    </ScrollView>
  )

  const pageBody = (p: MenuPage) => (
    <ScrollView key={p.id} contentContainerStyle={[styles.content, tablet && styles.readable, { paddingBottom: insets.bottom + 40 }]}>
      {p.render?.()}
    </ScrollView>
  )

  /** paginile care deschid alt ecran n-au rânduri de filtrat: se caută după nume și descriere */
  const q = fold(query.trim())
  const screens = pages.filter((p) => p.go && [p.title, tr(p.title), p.hint, tr(p.hint)].some((x) => fold(x).includes(q)))

  // căutare: ecranele potrivite, apoi toate paginile, cu rândurile filtrate; o pagină fără rezultate dispare
  if (searching)
    return (
      <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
        <Header
          title=""
          onBack={() => {
            setSearching(false)
            setQuery('')
          }}
          right={searchBar}
        />
        {query.trim().length < 2 ? (
          <Text style={styles.searchHint}>{tr('Scrie cel puțin două litere: de ex. „buclă”, „Telegram”, „bitrate”, „temă”.')}</Text>
        ) : (
          <ScrollView contentContainerStyle={[styles.content, tablet && styles.readable, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
            {screens.length > 0 && <View style={[styles.zoneCard, { marginBottom: 20 }]}>{screens.map(menuItem)}</View>}
            <SearchScope query={query}>
              {zones.map((z) =>
                z.pages
                  .filter((p) => p.render)
                  .map((p) => (
                    <View key={p.id}>{p.render?.()}</View>
                  )),
              )}
            </SearchScope>
            <Text style={styles.searchHint}>{tr('Nu e ce căutai? Răsfoiește meniul pe zone.')}</Text>
          </ScrollView>
        )}
      </View>
    )

  if (wide)
    return (
      <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
        <Header title={tr('Meniu')} onBack={onBack} right={searchBtn} />
        <View style={styles.split}>
          <View style={[styles.side, tablet && { width: Math.min(400, contentW * 0.42) }]}>{menuList}</View>
          <View style={{ flex: 1 }}>{shown && pageBody(shown)}</View>
        </View>
      </View>
    )

  return (
    <View style={[styles.fill, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      {current ? (
        <>
          <Header title={tr(current.title)} onBack={() => open(null)} right={searchBtn} />
          {pageBody(current)}
        </>
      ) : (
        <>
          <Header title={tr('Meniu')} onBack={onBack} right={searchBtn} />
          {menuList}
        </>
      )}
    </View>
  )
}

/** câte verificări din Stare sistem sunt roșii / portocalii (null = încă se verifică) */
function useSysIssues() {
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
  return sysIssues
}

/** Cu ce se filmează la condus la setările de acum, pe telefonul rece (gbh = GB pe oră). */
function useFilming(mode: Mode | undefined) {
  const s = useSettings()
  const encoders = useMemo(() => videoEncoders(), [])
  const devices = useCameraDevices()
  const pair = useDualPair()
  const isDual = mode?.cameraKey === DUAL_KEY && !!pair
  const device = isDual ? pair!.back : resolveCameraOption(listCameraOptions(devices), mode?.cameraKey ?? '')?.device
  if (!mode || !device) return null
  const size = resolveVideoTarget(device, mode.videoResolution)
  const can60 = !isDual && device.supportsFPS(60) && !(IS_OLD_ANDROID && Math.min(size.width, size.height) > 1080)
  const plan = planVideo(
    s.videoCodec,
    size,
    s.videoFps === 60 && can60 ? 60 : 30,
    { ios: Platform.OS === 'ios', encoders, hdr: s.exposureCtl.hdrVideo, broken: s.codecsBroken },
    supportedPresets(device).map((p) => p.size as typeof size),
  )
  const bps = videoBitRate(s.videoQuality, plan, s.videoMbps)
  // cu două camere telefonul poate coborî rezoluția la pornire: nu dăm o cifră pe care n-o știm
  return { plan, bps, encoders, gbh: isDual ? null : gbPerHour(bps) }
}
const drivingMode = (modes: Mode[], activeId: string) => modes.find((m) => m.id === activeId && !m.isParking) ?? modes.find((m) => !m.isParking)

/** cât ține bucla și cât loc cer 30 de zile, la o oră de condus pe zi */
function loopHint(gbh: number | null | undefined, loopGb: number): string {
  if (!gbh) return ''
  const h = loopGb / gbh
  return ' ' + tr('La calitatea de acum, o oră de filmat ocupă cam {gb} GB, deci limita ține cam {h} ore. Pentru 30 de zile cu câte o oră de condus îți trebuie cam {need} GB, iar noaptea cu până la jumătate mai mult.', {
    gb: num(gbh, 1),
    h: h < 10 ? num(h, 1) : Math.round(h),
    need: Math.ceil((gbh * 30) / 10) * 10,
  })
}

/** Tot ce trebuie știut ca să filmeze: restul merge singur (Filmare: avansat, pentru cine vrea altfel). */
function FilmingSection() {
  useLang()
  const s = useSettings()
  const a = s.autoRecord
  const mode = drivingMode(s.modes, s.activeModeId)
  const filming = useFilming(mode)
  const totalBytes = useMemo(() => Math.max(Paths.totalDiskSpace, s.storageLocation === 'sd' ? sdVolume()?.totalBytes ?? 0 : 0), [s.storageLocation])
  const loopUsed = useMemo(() => listLoopClips().reduce((x, c) => x + c.size, 0), [])
  const android = Platform.OS === 'android'
  return (
    <Section title={tr('Filmare')}>
      <ToggleRow
        label={tr('Auto-record')}
        hint={
          android
            ? tr('Filmarea pornește singură când pleacă mașina. Aplicația trebuie să fie deschisă: Android nu lasă nicio aplicație închisă să pornească singură camera.')
            : tr('Filmarea pornește singură când pleacă mașina, cu aplicația deschisă pe ecran.')
        }
        value={a.start}
        onChange={(start) => updateSettings((x) => ({ ...x, autoRecord: { ...x.autoRecord, start } }))}
      />
      <ToggleRow
        label={tr('Auto-resume')}
        hint={
          android
            ? tr('După o oprire, filmarea reia singură la plecare, în cel mult 30 de minute, și cu altă aplicație deschisă sau cu ecranul stins.')
            : tr('După o oprire, filmarea reia singură la plecare, în cel mult 30 de minute, cu aplicația deschisă pe ecran.')
        }
        value={a.resume}
        onChange={(resume) => updateSettings((x) => ({ ...x, autoRecord: { ...x.autoRecord, resume } }))}
      />
      <ChoiceRow
        label={tr('Calitatea filmării')}
        hint={
          tr('Merge la fel la orice rezoluție. Mai mare = numere și detalii mai curate în mișcare și noaptea, dar bucla ține mai puțin.') +
          (filming && s.videoMbps ? ' ' + tr('Acum contează bitrate-ul pus de mână la Avansat: {0} Mbps.', { 0: s.videoMbps }) : '')
        }
        value={s.videoQuality}
        options={(['low', 'medium', 'high'] as const).map((q, i) => ({
          value: q,
          label: [tr('Mică'), tr('Medie'), tr('Mare')][i],
          detail: filming ? `${num(videoBitRate(q, filming.plan) / 1e6, 1)} Mbps` : undefined,
        }))}
        onChange={(videoQuality) => updateSettings((x) => ({ ...x, videoQuality, videoMbps: 0 }))}
      />
      {mode && <QualityRow mode={mode} label={tr('Rezoluție video')} />}
      {mode && <LoopLengthRow mode={mode} label={tr('Durata unui clip din buclă')} />}
      <ChoiceRow
        label={tr('Limita de stocare')}
        hint={tr('Folosit acum: {0}. Cele mai vechi clipuri se șterg automat.', { 0: formatBytes(loopUsed) }) + loopHint(filming?.gbh, s.loopGb4k)}
        value={s.loopGb4k}
        options={loopChoices([4, 8, 16, 32, 64, 128], totalBytes, s.loopGb4k).map((v) => ({ value: v, label: `${v} GB` }))}
        onChange={(v) => updateSettings((x) => ({ ...x, loopGb4k: v, loopGb1080: v }))}
      />
      <ChoiceRow
        label={tr('Baterie minimă')}
        hint={tr('Filmarea merge până apeși Oprește sau până scade bateria la atât, cu telefonul scos din priză. Sub prag filmarea nu pornește.')}
        value={s.minBatteryPct}
        options={[5, 10, 15, 20].map((v) => ({ value: v, label: `${v}%` }))}
        onChange={(minBatteryPct) => updateSettings((x) => ({ ...x, minBatteryPct }))}
      />
    </Section>
  )
}

/** Codecul, cadrele și bitrate-ul: cine nu le atinge filmează H.265, 30 de cadre, după treapta de calitate. */
function FilmingAdvanced() {
  useLang()
  const s = useSettings()
  const filming = useFilming(drivingMode(s.modes, s.activeModeId))
  const plan = filming?.plan
  const codecs: { value: VideoCodecChoice; label: string; detail: string }[] = [
    { value: 'hevc', label: 'H.265 (HEVC)', detail: tr('recomandat') },
    { value: 'h264', label: 'H.264', detail: tr('merge oriunde') },
    // apare doar unde îl face cipul (sau dacă era deja ales)
    ...(s.videoCodec === 'av1' || filming?.encoders.some((e) => e.mime === 'video/av01') ? [{ value: 'av1' as const, label: 'AV1', detail: tr('cel mai mic') }] : []),
  ]
  const now = plan
    ? ' ' +
      tr('Acum: {0}.', {
        0: `${plan.mime ? CODEC_NAMES[plan.mime] : tr('codecul ales de telefon')}, ${resolutionLabel(plan.size)}, ${plan.fps} fps, ${num(filming!.bps / 1e6, 1)} Mbps`,
      })
    : ''
  return (
    <Section title={tr('Avansat')} folded>
      <ChoiceRow
        label={tr('Codec video')}
        hint={
          tr('H.265 ține aceeași imagine ca H.264 în mult mai puțin loc. Se folosește doar encoderul din cip: dacă nu duce rezoluția și cadrele alese, se trece singur pe H.264, apoi pe ce duce telefonul. Pe Android, ce trimiți iese tot H.264. Schimbarea repornește înregistrarea.') +
          now +
          (s.codecsBroken?.length ? ' ' + tr('Nu a pornit pe telefonul ăsta: {0}. Alege-l din nou ca să mai încerci.', { 0: s.codecsBroken.map((m) => CODEC_NAMES[m as VideoMime] ?? m).join(', ') }) : '')
        }
        value={s.videoCodec}
        options={codecs}
        onChange={(videoCodec) => updateSettings((x) => ({ ...x, videoCodec, codecsBroken: undefined }))}
      />
      <ChoiceRow
        label={tr('Cadre pe secundă')}
        hint={
          tr('60 arată mișcarea mai fin, dar ocupă cam cu 70% mai mult și încălzește telefonul. Parcarea, Spate + Față și telefonul fierbinte rămân la 30.') +
          (s.videoFps === 60 && plan?.fps === 30 ? ' ' + tr('La rezoluția aleasă telefonul ăsta filmează doar la 30.') : '')
        }
        value={s.videoFps}
        options={([30, 60] as VideoFps[]).map((v) => ({ value: v, label: `${v} fps` }))}
        onChange={(videoFps) => updateSettings((x) => ({ ...x, videoFps }))}
      />
      <ChoiceRow
        label={tr('Bitrate pus de mână')}
        hint={tr('Exact atât, la orice rezoluție și codec. „După calitate” folosește treapta de mai sus.')}
        value={s.videoMbps}
        options={[0, 6, 8, 10, 12, 16, 20, 30, 40, 50].map((v) => ({ value: v, label: v ? `${v} Mbps` : tr('După calitate') }))}
        onChange={(videoMbps) => updateSettings((x) => ({ ...x, videoMbps }))}
      />
      <ToggleRow
        label={tr('Mai clar noaptea')}
        hint={
          tr('Pe întuneric imaginea are zgomot și numerele se fac pătrățele. Clipurile de noapte primesc singure cu 50% mai mulți biți, deci ocupă cu 50% mai mult. Se schimbă de la clipul următor, fără să se oprească filmarea. Bitrate-ul pus de mână rămâne exact.') +
          (filming && s.videoNightBoost && !s.videoMbps ? ' ' + tr('Noaptea: {0} Mbps.', { 0: num(nightBitRate(filming.bps) / 1e6, 1) }) : '')
        }
        value={s.videoNightBoost}
        onChange={(videoNightBoost) => updateSettings((x) => ({ ...x, videoNightBoost }))}
      />
    </Section>
  )
}

function ModesSection() {
  useLang()
  const s = useSettings()
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <Section title={tr('Moduri')}>
      {s.modes.map((m) => (
        <View key={m.id}>
          <Pressable style={styles.modeRow} onPress={() => (updateSettings((x) => ({ ...x, activeModeId: m.id })))}>
            <View style={[styles.radio, s.activeModeId === m.id && styles.radioOn]} />
            <Text style={styles.modeName}>{tr(m.name)}</Text>
            <View style={{ flex: 1 }} />
            <TextButton title={editing === m.id ? tr('Închide') : tr('Editează')} onPress={() => setEditing(editing === m.id ? null : m.id)} />
          </Pressable>
          {editing === m.id && <ModeEditor mode={m} />}
        </View>
      ))}
      <ToggleRow
        label={tr('Mod noapte automat')}
        hint={
          Platform.OS === 'android'
            ? tr('Comută automat între modurile Zi și Noapte după senzorul de lumină (sau după soare, din GPS, dacă telefonul nu are senzor). Un mod ales manual rămâne activ până la următoarea schimbare de lumină.')
            : tr('Comută automat între modurile Zi și Noapte după apus / răsărit (din GPS și oră). Un mod ales manual rămâne activ până la următoarea schimbare.')
        }
        value={s.autoNight}
        onChange={(autoNight) => updateSettings((x) => ({ ...x, autoNight }))}
      />
    </Section>
  )
}

function RecordingSection() {
  useLang()
  const s = useSettings()
  const n = s.sensors
  const set = setSensors
  return (
    <Section title={tr('Imagine')}>
      <ToggleRow
        label={tr('Stabilizare video')}
        hint={tr('Stabilizarea telefonului (giroscop + decupare): imaginea tremură mai puțin pe drum prost, dar cadrul se strânge puțin. Doar cu o cameră (nu Spate+Față, nu Parcare); dacă nu e compatibilă cu rezoluția aleasă, se dezactivează automat.{0}', { 0: IS_OLD_ANDROID ? tr(' Pe acest telefon (Android vechi) e dezactivată implicit: la 4K imaginea poate sacada.') : '' })}
        value={n.stabilization}
        onChange={(stabilization) => set({ stabilization })}
      />
      <ToggleRow
        label={tr('Poze la rezoluția maximă a senzorului')}
        hint={tr('Altfel folosește 4K, mai rapid')}
        value={s.photoMaxResolution}
        onChange={(v) => updateSettings((x) => ({ ...x, photoMaxResolution: v }))}
      />
    </Section>
  )
}

function LoopSection() {
  useLang()
  const s = useSettings()
  return (
    <Section title={tr('Cât loc ocupă')}>
      <ChoiceRow
        label={tr('Loc pentru clipurile din parcare')}
        hint={tr('Când nu mai încap, cele mai vechi se șterg singure. Clipurile din parcare salvate de tine (semnul de carte) rămân.')}
        value={s.parking.maxGb}
        options={[2, 5, 10, 20, 50].map((v) => ({ value: v, label: `${v} GB` }))}
        onChange={(maxGb) => updateSettings((x) => ({ ...x, parking: { ...x.parking, maxGb } }))}
      />
      <ChoiceRow
        label={tr('Spațiu liber minim pe telefon / card')}
        hint={tr('Când spațiul liber scade sub limită, se șterg cele mai vechi clipuri din buclă. Clipurile salvate și cele din Impact nu sunt afectate.')}
        value={s.minFreeGb}
        options={[1, 2, 5, 10, 20].map((v) => ({ value: v, label: `${v} GB` }))}
        onChange={(v) => updateSettings((x) => ({ ...x, minFreeGb: v }))}
      />
    </Section>
  )
}

function LanguageSection() {
  useLang()
  const s = useSettings()
  return (
    <Section title={tr('Limbă și unități')}>
      <ChoiceRow
        label={tr('Limbă')}
        value={s.language ?? 'en'}
        options={LANGS.map((l) => ({ value: l.id, label: l.label }))}
        onChange={(language) => updateSettings((x) => ({ ...x, language }))}
      />
      <ChoiceRow
        label={tr('Unități')}
        value={s.speedUnit}
        options={[
          { value: 'kmh', label: 'km, km/h' },
          { value: 'mph', label: 'mi, mph' },
        ]}
        onChange={(v) => updateSettings((x) => ({ ...x, speedUnit: v }))}
      />
    </Section>
  )
}

function ScreenSection() {
  useLang()
  const s = useSettings()
  const n = s.sensors
  const { missing } = usePhoneSensors()
  const shown = s.hudTextOnly ? 'text' : s.hudPreset
  return (
    <Section title={tr('Ecran și temă')}>
      <ChoiceRow
        label={tr('Temă')}
        hint={tr('Toate au aceleași valori și butoane: viteza, forța g sau turația (OBD), busola, GPS-ul și călătoria. Se schimbă doar cum arată.')}
        value={s.uiTheme}
        options={UI_THEMES}
        onChange={(uiTheme) => updateSettings((x) => ({ ...x, uiTheme }))}
      />
      {s.uiTheme === 'avionics' && !s.hudTextOnly && (
        <ChoiceRow
          label={tr('Overlay HUD verde')}
          hint={tr('Orizontul și scara de tangaj, viteza, altitudinea și direcția, desenate peste imagine ca într-un avion. Fundalul rămâne transparent; alegi doar cât de tare se văd liniile.')}
          value={s.avionicsHud}
          options={AVIONICS_HUD_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) }))}
          onChange={(avionicsHud) => updateSettings((x) => ({ ...x, avionicsHud }))}
        />
      )}
      <ChoiceRow
        label={tr('Cât se vede pe ecranul camerei')}
        hint={tr('Puțin: viteza, limita și zoom-ul · Tot: și forța g, coordonatele, busola · Doar text: fără panouri și cadrane · Ales de mine: pornești tu fiecare valoare. Puțin și Tot sunt HUD-urile Drive și Telemetry din Acces rapid.')}
        value={shown}
        options={[
          { value: 'drive' as const, label: tr('Puțin') },
          { value: 'telemetry' as const, label: tr('Tot') },
          { value: 'text' as const, label: tr('Doar text') },
          { value: 'custom' as const, label: tr('Ales de mine') },
        ]}
        onChange={(v) => {
          updateSettings((x) => ({ ...x, hudTextOnly: v === 'text', ...(v === 'telemetry' ? { sensors: { ...x.sensors, compass: true } } : {}) }))
          if (v !== 'text') applyHudPreset(v)
        }}
      />
      {shown === 'custom' && (
        <>
          <ToggleRow label={tr('Viteza GPS pe ecran')} value={s.showSpeed} onChange={(v) => updateSettings((x) => ({ ...x, showSpeed: v }))} />
          <ToggleRow
            label={tr('Coordonate GPS pe ecran')}
            hint={tr('Latitudine, longitudine și precizia semnalului')}
            value={s.showGps}
            onChange={(v) => updateSettings((x) => ({ ...x, showGps: v }))}
          />
          <ToggleRow
            label={tr('Accelerometru (g) pe ecran')}
            hint={tr('Forța g live, maximul din ultimele 5 secunde și pragul de impact. Atingerea lui schimbă sensibilitatea.')}
            value={s.showGForce}
            onChange={(v) => updateSettings((x) => ({ ...x, showGForce: v }))}
          />
          <ToggleRow
            label={tr('Busolă pe ecran')}
            hint={tr('Direcția de mers, pantă și altitudine, pe marginea din stânga. În mers din GPS; pe loc din magnetometru, corectat după GPS. Pe loc direcția intră și în traseul clipului.{0}', { 0: missing('mag') ? tr(' Fără magnetometru: doar din GPS, în mers.') : '' })}
            value={n.compass}
            onChange={(compass) => setSensors({ compass })}
          />
          <ToggleRow
            label={tr('Butoane de zoom pe ecran')}
            hint={tr('O pastilă în dreapta, care se deschide în treptele 0,6x / 1x / 2x… Doar pe camerele care au zoom. Zoom-ul cu două degete merge oricum și nu oprește înregistrarea.')}
            value={s.zoomButtons}
            onChange={(v) => updateSettings((x) => ({ ...x, zoomButtons: v }))}
          />
        </>
      )}
      <ChoiceRow
        label={tr('Banda de sus')}
        hint={tr('Collapsed: REC, camera și pictogramele de stare; atingerea desface tot pentru câteva secunde, iar ce nu e în regulă apare singur · Permanent: toate butoanele rămân pe ecran')}
        value={s.topBar}
        options={TOP_BAR_OPTIONS.map((o) => ({ value: o.value, label: tr(o.label) }))}
        onChange={(topBar) => updateSettings((x) => ({ ...x, topBar }))}
      />
      <ChoiceRow
        label={tr('Orientare')}
        hint={tr('Clipurile se înregistrează în aceeași orientare ca ecranul')}
        value={s.orientation}
        options={[
          { value: 'auto' as const, label: tr('Automat') },
          { value: 'landscape' as const, label: tr('Landscape') },
          { value: 'portrait' as const, label: tr('Portret') },
        ]}
        onChange={(orientation) => updateSettings((x) => ({ ...x, orientation }))}
      />
      <Row
        label={tr('Poziția camerei din față (Spate + Față)')}
        hint={s.pipPos?.portrait || s.pipPos?.landscape ? tr('Mutată de tine, salvată separat pentru portret și landscape') : tr('Locul implicit al temei. O muți trăgând de ea pe ecran.')}
      >
        {s.pipPos?.portrait || s.pipPos?.landscape ? (
          <TextButton title={tr('Resetează')} onPress={() => updateSettings((x) => ({ ...x, pipPos: undefined }))} />
        ) : null}
      </Row>
      <Row label={tr('Poziția hărții mici')} hint={s.miniMapPos ? tr('Mutată de tine, salvată separat pentru portret și landscape') : tr('Locul implicit al temei. O muți ținând apăsat pe ea.')}>
        {s.miniMapPos ? <TextButton title={tr('Resetează')} onPress={() => updateSettings((x) => ({ ...x, miniMapPos: undefined }))} /> : null}
      </Row>
    </Section>
  )
}

/** Ce ia locul imaginii cât camera e oprită, în orice mod. */
function CameraOffSection() {
  useLang()
  const s = useSettings()
  const c = s.cameraOff
  const obd = useObd()
  const set = (patch: Partial<typeof c>) => updateSettings((x) => ({ ...x, cameraOff: { ...x.cameraOff, ...patch } }))
  // conectată, mașina spune singură ce valori are; altfel, cele obișnuite și ce era deja ales
  const metrics = METRICS.filter((m) => (obd.status === 'ready' ? m.key === 'adapterVoltage' || obd.supported.includes(m.pid) : COMMON_OBD.includes(m.key)) || c.obdKeys.includes(m.key))
  return (
    <>
      <Section title={tr('Când camera e oprită')}>
        <ChoiceRow
          label={tr('Pe ecran, în locul imaginii')}
          hint={tr('Fără hartă descărcată și fără internet, apare singur panoul. Ecranul OBD apare cât mașina e conectată, altfel harta. Se alege și din Acces rapid.')}
          value={c.view}
          options={OFF_VIEWS.map((o) => ({ value: o.value, label: tr(o.label) }))}
          onChange={(view) => set({ view })}
        />
      </Section>
      <Section title={tr('Ce arată panoul cu senzori')} folded>
        <Row
          label={tr('Ordinea casetelor')}
          hint={tr('Pe panou, ține apăsat pe o casetă și trage-o unde vrei. Viteza se mută sus sau jos, iar cu telefonul în lat, la stânga sau la dreapta.')}
        >
          {(c.order.length > 0 || c.speedEnd) && <TextButton title={tr('Ordinea inițială')} onPress={() => set({ order: [], speedEnd: false })} />}
        </Row>
        {DASH_TILES.map((x) => (
          <ToggleRow
            key={x.id}
            label={tr(x.label)}
            value={dashTileOn(c.tiles, x.id)}
            onChange={(v) => set({ tiles: { ...c.tiles, [x.id]: v } })}
          />
        ))}
      </Section>
      {s.obd.enabled && (
        <Section title={tr('Valorile mașinii cu camera oprită')} folded>
          {metrics.map((m) => (
            <ToggleRow key={m.key} label={metricLabel(m)} value={c.obdKeys.includes(m.key)} onChange={(v) => set({ obdKeys: v ? [...c.obdKeys, m.key] : c.obdKeys.filter((k) => k !== m.key) })} />
          ))}
        </Section>
      )}
    </>
  )
}
const COMMON_OBD: ObdKey[] = ['rpm', 'speed', 'coolant', 'load', 'throttle', 'fuelLevel', 'fuelRate', 'intake', 'ambient', 'oilTemp', 'map', 'maf', 'moduleVoltage', 'adapterVoltage', 'hybridBattery']

/** Valorile OBD de pe ecranul camerei: un comutator, un număr, cum arată. */
function ObdLayoutSection() {
  useLang()
  const s = useSettings()
  const o = s.obd
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, obd: { ...x.obd, ...patch } }))
  if (!o.enabled) return null
  return (
    <Section title={tr('Pe ecranul camerei')}>
      <ToggleRow
        label={tr('Valorile OBD pe ecranul camerei')}
        hint={tr('Valorile afișate se aleg pe ecranul OBD (pioneza de pe fiecare grafic). Butonul OBD de pe ecranul camerei le ascunde sau le arată.')}
        value={o.showInHud}
        onChange={(showInHud) => set({ showInHud })}
      />
      <ChoiceRow
        label={tr('Zona de jos cu OBD conectat')}
        hint={tr('Cât vin date de la mașină, valorile OBD iau locul busolei, călătoriei și sistemului. Butonul INFO / OBD din panou le schimbă pe loc. La temele cu ceasuri, turația trece pe ceasul din dreapta, iar restul valorilor apar pe rânduri în plus.')}
        value={o.deck}
        options={DECK_OBD_OPTIONS.map((x) => ({ value: x.value, label: tr(x.label) }))}
        onChange={(deck) => set({ deck })}
      />
      <ChoiceRow
        label={tr('Câte valori OBD')}
        hint={tr('Întâi cele alese pe ecranul OBD, apoi cele uzuale pe care le are mașina')}
        value={o.deckCount}
        options={([4, 6, 8] as const).map((v) => ({ value: v, label: String(v) }))}
        onChange={(deckCount) => set({ deckCount })}
      />
      <ChoiceRow
        label={tr('Aspect')}
        value={o.widgetStyle ?? 'gauges'}
        options={[
          { value: 'gauges' as const, label: tr('Indicatoare') },
          { value: 'bars' as const, label: tr('Bare') },
          { value: 'numbers' as const, label: tr('Cifre') },
        ]}
        onChange={(widgetStyle) => set({ widgetStyle })}
      />
      <ChoiceRow
        label={tr('Temă indicatoare')}
        value={o.gaugeTheme}
        options={(Object.keys(GAUGE_THEMES) as GaugeTheme[]).map((id) => ({ value: id, label: tr(GAUGE_THEMES[id].label) }))}
        onChange={(gaugeTheme) => set({ gaugeTheme })}
      />
    </Section>
  )
}

function OldAndroidSection() {
  useLang()
  if (!IS_OLD_ANDROID) return null
  return (
    <Section title={tr('Telefon cu {0}', { 0: androidVersionLabel() })}>
      <Row
        label={tr('Toate funcțiile sunt disponibile, unele mai lente')}
        hint={tr('Semnele de circulație se analizează mai rar (aproximativ o dată pe secundă), blur-ul și overlay-ul la export durează mai mult, iar protecția termică se ia după temperatura bateriei (Android sub 10 nu raportează starea termică). Modul Spate + Față necesită Android 11 și nu este disponibil.')}
      />
    </Section>
  )
}

function AboutSection() {
  useLang()
  return (
    <Section title={tr('Despre')}>
      <Row label={tr('Versiune')} hint={`IronGate Drive ${APP_VERSION}`} />
      <Row label={tr('Sistem')} hint={Platform.OS === 'android' ? androidVersionLabel() : `iOS ${Platform.Version}`} />
      <Pressable onPress={() => Linking.openURL(lang() === 'ro' ? 'https://irongate.ie/dashcam/ro/privacy-policy' : 'https://irongate.ie/dashcam/privacy-policy').catch(() => {})}>
        <Row label={tr('Politica de confidențialitate')} hint="irongate.ie" />
      </Pressable>
    </Section>
  )
}

function QualityRow({ mode, label }: { mode: Mode; label: string }) {
  const devices = useCameraDevices()
  const options = useMemo(() => listCameraOptions(devices), [devices])
  const dualPair = useDualPair()
  const isDual = mode.cameraKey === DUAL_KEY && !!dualPair
  const device = isDual ? dualPair!.back : resolveCameraOption(options, mode.cameraKey)?.device
  const supported = useMemo(() => supportedPresets(device), [device])
  const nativeMax = device ? maxResolution(device, 'video') : undefined
  return (
    <ChoiceRow
      label={label}
      hint={
        isDual
          ? tr('În modul Spate + Față, camera din spate funcționează la maximum 1080p')
          : nativeMax
            ? tr('Maxima nativă a camerei: {0}. Opțiunile nesuportate nu se pot alege.', { 0: resolutionLabel(nativeMax) })
            : undefined
      }
      value={mode.videoResolution}
      options={[
        ...RESOLUTION_PRESETS.filter((p) => supported.some((x) => x.key === p.key) && (!isDual || p.size.width <= 1080)).map((p) => ({ value: p.key as string, label: p.label })),
        ...(isDual ? [] : [{ value: 'max', label: tr('Maximă nativă') }]),
      ]}
      onChange={(videoResolution) => updateMode(mode.id, { videoResolution })}
    />
  )
}

function LoopLengthRow({ mode, label }: { mode: Mode; label: string }) {
  return (
    <ChoiceRow
      label={label}
      hint={tr('Clipurile se suprapun cu o secundă, ca să nu lipsească nimic între ele')}
      value={mode.segmentSec}
      options={[60, 180, 300].map((v) => ({ value: v, label: `${v / 60} min` }))}
      onChange={(segmentSec) => updateMode(mode.id, { segmentSec })}
    />
  )
}

function ModeEditor({ mode }: { mode: Mode }) {
  useLang()
  const devices = useCameraDevices()
  const options = useMemo(() => listCameraOptions(devices), [devices])
  const dualPair = useDualPair()
  const isDual = mode.cameraKey === DUAL_KEY && !!dualPair
  const selected = resolveCameraOption(options, mode.cameraKey)
  const set = (patch: Partial<Mode>) => updateMode(mode.id, patch)

  return (
    <View style={styles.editor}>
      {isDayNight(mode.id) && (
        <Text style={styles.note}>
          {tr('Zi și Noapte au aceleași setări de înregistrare (cameră, rezoluție, sunet, segment): schimbate aici, se schimbă la amândouă. Diferă doar expunerea, low light boost și ecranul.')}
        </Text>
      )}
      <ChoiceRow
        label={tr('Cameră')}
        value={isDual ? DUAL_KEY : selected?.key ?? ''}
        vertical
        options={[
          ...options.map((o) => ({ value: o.key, label: o.label, detail: o.detail })),
          ...(dualPair
            ? [
                {
                  value: DUAL_KEY,
                  label: tr('Spate + Față simultan'),
                  detail: tr('Spatele pe tot ecranul, habitaclul în colț; două clipuri separate (spate max 1080p, față 720p)'),
                },
              ]
            : []),
        ]}
        onChange={(cameraKey) => set({ cameraKey })}
      />
      {dualPair === null && (
        <Text style={styles.note}>
          {tr('Telefonul nu suportă camera din față și cea din spate în același timp, așa că opțiunea Spate + Față lipsește.')}{' '}
          {dualUnsupportedReason() ?? tr('Cere Android 11+ și hardware compatibil.')}{' '}{tr('Modurile care o aveau selectată folosesc camera din spate.')}
        </Text>
      )}
      {/* la condus se aleg din pagina Filmare */}
      {mode.isParking && <QualityRow mode={mode} label={tr('Rezoluție video')} />}
      {mode.isParking && <LoopLengthRow mode={mode} label={tr('Lungime segment')} />}
      <ChoiceRow
        label={tr('Luminozitate ecran')}
        value={mode.brightness}
        options={[
          { value: null, label: tr('Sistem') },
          ...[0.02, 0.1, 0.25, 0.5, 0.75, 1].map((v) => ({ value: v, label: `${Math.round(v * 100)}%` })),
        ]}
        onChange={(brightness) => set({ brightness })}
      />
      <ChoiceRow
        label={tr('Ecran negru după')}
        hint={tr('Imaginea dispare, dar înregistrarea continuă. Atinge ecranul ca să revină.')}
        value={mode.blackScreenAfterSec}
        options={[
          { value: 0, label: tr('Niciodată') },
          { value: 5, label: '5s' },
          { value: 15, label: '15s' },
          { value: 30, label: '30s' },
          { value: 60, label: tr('1 min') },
          { value: 300, label: tr('5 min') },
        ]}
        onChange={(blackScreenAfterSec) => set({ blackScreenAfterSec })}
      />
      <ChoiceRow
        label={tr('Compensare expunere')}
        value={mode.exposure}
        options={[-1, -0.5, 0, 0.3, 0.7, 1, 1.5].map((v) => ({ value: v, label: `${v > 0 ? '+' : ''}${v} EV` }))}
        onChange={(exposure) => set({ exposure })}
      />
      <ToggleRow label={tr('Low light boost')} hint={tr('Imagine mai luminoasă noaptea, unde e suportat')} value={mode.lowLightBoost} onChange={(lowLightBoost) => set({ lowLightBoost })} />
      <ToggleRow label={tr('Înregistrează sunet')} value={mode.recordAudio} onChange={(recordAudio) => set({ recordAudio })} />
    </View>
  )
}

function OverlaySection() {
  useLang()
  const s = useSettings()
  const o = s.overlay
  const set = (patch: Partial<typeof o>) => updateSettings((x) => ({ ...x, overlay: { ...x.overlay, ...patch } }))
  const row = (key: keyof typeof o, label: string, hint?: string) => (
    <ToggleRow key={key} label={label} hint={hint} value={o[key] !== false} onChange={(v) => set({ [key]: v } as Partial<typeof o>)} />
  )
  return (
    <Section title={tr('Overlay')}>
      <Row
        label={tr('Cum funcționează')}
        hint={tr('Elementele scrise pe clipurile și pozele trimise. Se pot schimba și din meniul de export, iar alegerea de acolo se salvează aici. Data și ora apar întotdeauna. Originalul rămâne neschimbat, overlay-ul se aplică pe o copie.')}
      />
      {row('speed', tr('Viteza'))}
      {row('speedLimit', tr('Limita de pe semn'), tr('Semn rotund lângă ștampilă; fundalul devine roșu când ești peste limită.'))}
      {row('signs', tr('Semnele de circulație'), tr('Ultimul semn văzut rămâne până apare altul.'))}
      {row('position', tr('Poziția exactă (coordonate)'))}
      {row('altitude', tr('Altitudinea'), tr('Din GPS, cu o abatere de câțiva metri.'))}
      {row('grade', tr('Panta drumului'), tr('În %, din altitudinea GPS pe ultimii 30–80 m.'))}
      {row('heading', tr('Direcția de mers (N, NE…)'))}
      {row('gforce', tr('Forța g'))}
      {row('street', tr('Strada și localitatea'), tr('Din GPS, cu geocodarea telefonului; la export cere internet.'))}
      {row('obd', tr('Datele OBD-II'), tr('Valorile bifate pe ecranul OBD (În overlay), cum au fost citite în timpul clipului. Rândurile se rup singure, ca să nu iasă din imagine.'))}
      {row('telegram', tr('Clipurile de pe Telegram cu overlay'))}
      <ToggleRow
        label={tr('Și pe poze')}
        hint={tr('Aceleași elemente, din datele din clipa pozei, pe copia trimisă. Oprit: poza se trimite simplă.')}
        value={s.overlayPhotos}
        onChange={(overlayPhotos) => updateSettings((x) => ({ ...x, overlayPhotos }))}
      />
      <ToggleRow
        label={tr('Overlay aplicat la salvare')}
        hint={tr('De obicei clipurile rămân curate și alegi overlay-ul la export (Trimite → Cu overlay). Activat: overlay-ul se aplică direct în clipul salvat, la câteva secunde după salvare (re-encodare, mai lentă pe telefoanele vechi).')}
        value={s.stampVideo}
        onChange={(v) => updateSettings((x) => ({ ...x, stampVideo: v }))}
      />
    </Section>
  )
}

function ThermalSection() {
  useLang()
  const s = useSettings()
  const t = s.thermal
  const set = (patch: Partial<typeof t>) => updateSettings((x) => ({ ...x, thermal: { ...x.thermal, ...patch } }))
  const [t1, t2, t3, t4] = thermalSteps(t.warmC)
  const android = Platform.OS === 'android'
  return (
    <>
      <Section title={tr('Protecție termică')}>
        <ToggleRow
          label={tr('Protejează telefonul la căldură')}
          hint={
            android
              ? tr('Se ia după temperatura reală a telefonului, nu după stările raportate de sistem (pe Samsung acestea apar deja de la ~39 °C). Trepte: {t1} °C cald, {t2} °C fierbinte, {t3} °C critic, {t4} °C urgență. Coboară o treaptă după ce scade cu 2 °C sub prag.', { t1, t2, t3, t4 })
              : tr('Se ia după starea termică raportată de iOS (iOS nu oferă temperatura).')
          }
          value={t.enabled}
          onChange={(enabled) => set({ enabled })}
        />
        {t.enabled && android && (
          <ChoiceRow
            label={tr('Prima treaptă (cald)')}
            value={t.warmC}
            options={[45, 47, 50].map((c) => ({ value: c, label: `${c} °C` }))}
            onChange={(warmC) => set({ warmC })}
          />
        )}
      </Section>
      {t.enabled && (
        <Section title={tr('Protecție termică: avansat')} folded>
          <ToggleRow
            label={tr('Semne: la 1/s când e cald, oprite când e fierbinte')}
            hint={tr('Recunoașterea semnelor este cea mai solicitantă funcție după înregistrare.')}
            value={t.pauseSigns}
            onChange={(pauseSigns) => set({ pauseSigns })}
          />
          <ToggleRow
            label={tr('Reduce sarcina')}
            hint={tr('Cald ({t1} °C): cel mult 1080p și fără stabilizare (filmarea se oprește, segmentul se închide și pornește din nou la 1080p; revine la rezoluția modului după răcire), ecran 30%, Live 1 cadru/s. Fierbinte ({t2} °C): ecran la minim.', { t1, t2 })}
            value={t.lowerLoad}
            onChange={(lowerLoad) => set({ lowerLoad })}
          />
          <ToggleRow
            label={tr('Urgență: oprirea înregistrării')}
            hint={tr('La {t4} °C, sau peste {t2} °C dacă sistemul raportează „urgență” (pasul dinaintea opririi forțate a camerei). Oprire curată, segmentul se salvează, avertizare pe ecran și pe Telegram.', { t4, t2 })}
            value={t.stopAtCritical}
            onChange={(stopAtCritical) => set({ stopAtCritical })}
          />
          {t.stopAtCritical && (
            <ToggleRow
              label={tr('Repornește după răcire')}
              hint={tr('Când scade sub {0} °C.', { 0: t3 - 2 })}
              value={t.resumeWhenCool}
              onChange={(resumeWhenCool) => set({ resumeWhenCool })}
            />
          )}
        </Section>
      )}
    </>
  )
}

/** Ce se notează despre drum: rezumat, scor, gropi, jurnal, oboseală. */
function TripsSection() {
  useLang()
  const s = useSettings()
  const j = s.journal
  const setJ = (patch: Partial<typeof j>) => updateSettings((x) => ({ ...x, journal: { ...x.journal, ...patch } }))
  const n = s.sensors
  const set = setSensors
  const { missing, no } = usePhoneSensors()
  const [frame, setFrame] = useState(frameStatus)
  useEffect(() => onFrameStatus(setFrame), [])
  return (
    <>
      <Section title={tr('Jurnalul și rezumatul')}>
        <ToggleRow
          label={tr('Scrie jurnalul fiecărui drum')}
          hint={tr('Toate datele drumului, în afară de video: evenimente cu ora la secundă și locul, opriri cu link Google Maps, semne, statistici, clipuri. Se găsește în Înregistrări → Călătorii; pe baza lui se calculează și scorul de condus.')}
          value={j.enabled}
          onChange={(enabled) => setJ({ enabled })}
        />
        {j.enabled && (
          <>
            <ToggleRow label={tr('Traseul complet')} hint={tr('Punctele GPS (1/s), pentru hartă și GPX.')} value={j.route} onChange={(route) => setJ({ route })} />
            <ToggleRow label={tr('Temperatură și baterie')} value={j.temps} onChange={(temps) => setJ({ temps })} />
          </>
        )}
        <ToggleRow
          label={tr('Rezumat la final de călătorie')}
          hint={tr('Distanță, durată, viteză medie și maximă, impacturi, frânări, accelerări și viraje, timpul peste limită, urcare și coborâre, scorul, când oprești înregistrarea. Același text pleacă pe Telegram, dacă e pornit acolo.')}
          value={s.tripSummary}
          onChange={(tripSummary) => updateSettings((x) => ({ ...x, tripSummary }))}
        />
      </Section>
      <Section title={tr('Ce intră în scor și în jurnal')}>
        <ChoiceRow
          label={tr('Frânare bruscă')}
          hint={tr('Din accelerometru, confirmată de scăderea vitezei din GPS. Se notează în călătorie și la scor; clipul nu se salvează.')}
          value={s.hardBrakeSensitivity}
          options={([0, 1, 2, 3] as const).map((v) => ({
            value: v,
            label: v ? ['', tr('Mică'), tr('Medie'), tr('Mare')][v] : tr('Oprit'),
            detail: v ? `${BRAKE_THRESHOLDS[v]}g` : undefined,
          }))}
          onChange={(hardBrakeSensitivity) => updateSettings((x) => ({ ...x, hardBrakeSensitivity }))}
        />
        <ToggleRow
          label={tr('Accelerări și viraje din senzori')}
          hint={tr('Accelerometru + giroscop, 20 de citiri pe secundă, cât înregistrezi la condus. Viraj strâns = cât de repede se rotește mașina × viteza, peste ~0,4 g lateral. În scor intră doar cele peste 0,47 g.{0}{1}', { 0: missing('gyro') ? tr(' Fără giroscop, virajele rămân din GPS.') : '', 1: missing('accel') ? no : '' })}
          value={n.motionEvents}
          onChange={(motionEvents) => set({ motionEvents })}
        />
        <ToggleRow
          label={tr('Harta gropilor')}
          hint={tr('Șocurile verticale scurte de la peste 20 km/h, mai tari decât vibrația drumului, cu locul din GPS. Le vezi în Călătorii → Gropi; aceeași groapă (15 m) adună treceri.{0}', { 0: missing('accel') ? no : '' })}
          value={n.potholes}
          onChange={(potholes) => set({ potholes })}
        />
        {n.potholes && (
          <ChoiceRow
            label={tr('Sensibilitate gropi')}
            value={n.potholeSensitivity}
            options={([1, 2, 3] as const).map((v) => ({
              value: v,
              label: ['', tr('Mică'), tr('Medie'), tr('Mare')][v],
              detail: `${POTHOLE_THRESHOLDS[v]}g`,
            }))}
            onChange={(potholeSensitivity) => set({ potholeSensitivity })}
          />
        )}
        <ToggleRow
          label={tr('Altitudine și pantă din barometru')}
          hint={tr('Barometrul simte și 1 m de urcare; GPS-ul dă nivelul. Altitudinea intră în traseu, urcare/coborâre și overlay, panta apare pe ecran lângă busolă.{0}', { 0: missing('baro') ? tr(' Telefonul nu are barometru: rămâne altitudinea din GPS.') : '' })}
          value={n.barometer}
          onChange={(barometer) => set({ barometer })}
        />
      </Section>
      <Section title={tr('Oboseală')}>
        <ToggleRow
          label={tr('Alertă de oboseală')}
          hint={tr('Un mesaj pe ecran și un singur bip după perioada aleasă de condus fără pauză. Nu se repetă; după o pauză (butonul Parcare) numărătoarea o ia de la zero.')}
          value={s.fatigue.enabled}
          onChange={(enabled) => updateSettings((x) => ({ ...x, fatigue: { ...x.fatigue, enabled } }))}
        />
        {s.fatigue.enabled && (
          <ChoiceRow
            label={tr('După')}
            value={s.fatigue.afterMin}
            options={[90, 120, 150, 180].map((v) => ({ value: v, label: v % 60 ? `${Math.floor(v / 60)} h ${v % 60} min` : `${v / 60} h` }))}
            onChange={(afterMin) => updateSettings((x) => ({ ...x, fatigue: { ...x.fatigue, afterMin } }))}
          />
        )}
        <ToggleRow
          label={tr('Semn de condus mai agitat')}
          hint={tr('Un semn mic pe ecran, fără sunet, când în ultima jumătate de oră apar mult mai multe frânări, accelerări sau viraje bruște decât la începutul drumului. Apare doar după o oră de condus.')}
          value={s.fatigue.agitation}
          onChange={(agitation) => updateSettings((x) => ({ ...x, fatigue: { ...x.fatigue, agitation } }))}
        />
      </Section>
      <Section title={tr('Avansat')} folded>
        <ToggleRow
          label={tr('Telemetrie pe axele mașinii')}
          hint={tr('Forța g despărțită în accelerare / frânare, stânga / dreapta și denivelări, de 5 ori pe secundă cât înregistrezi. Intră în clip (CSV din detaliile clipului) și în Călătorii (grafice, cercul g-g, raport PDF). Axa de mers se învață singură din GPS după câteva accelerări și frânări.{0}', { 0: missing('accel') ? no : '' })}
          value={n.telemetry}
          onChange={(telemetry) => set({ telemetry })}
        />
        {n.telemetry && (
          <Row label={tr('Axa de mers')} hint={frameHint(frame)} />
        )}
        <TextButton
          title={tr('Reînvață axa de mers')}
          onPress={() =>
            Alert.alert(tr('Reînveți axa de mers?'), tr('Se uită nivelul salvat și direcția învățată; se reînvață singure în primele minute de condus.'), [
              { text: tr('Nu'), style: 'cancel' },
              { text: tr('Da'), onPress: () => vehicleFrame.reset() },
            ])
          }
        />
      </Section>
    </>
  )
}

function PlatesSection() {
  useLang()
  const s = useSettings()
  const p = s.plates
  const set = (patch: Partial<typeof p>) => updateSettings((x) => ({ ...x, plates: { ...x.plates, ...patch } }))
  return (
    <Section title={tr('Numere de înmatriculare')}>
      <ToggleRow
        label={tr('Blur pe numere în Live și Telegram')}
        hint={
          Platform.OS === 'android'
            ? tr('Numerele altor mașini sunt pixelate pe telefon în imaginile din pagina Live și în clipurile trimise pe Telegram. Clipurile din buclă rămân neatinse (sunt proba). Pe Android 9 și mai vechi, Live-ul nu are blur.')
            : tr('Numerele altor mașini sunt pixelate pe telefon în clipurile trimise pe Telegram. Clipurile din buclă rămân neatinse (sunt proba).')
        }
        value={p.blurOutgoing !== false}
        onChange={(blurOutgoing) => set({ blurOutgoing })}
      />
    </Section>
  )
}

function SpeedSection({ onDownloads }: { onDownloads: () => void }) {
  useLang()
  const s = useSettings()
  const mph = s.speedUnit === 'mph'
  const values = mph ? [0, 30, 45, 55, 65, 75, 85] : [0, 50, 70, 90, 100, 110, 130, 150]
  // setarea e mereu în km/h; în mph afișăm și alegem în mph
  const current = mph ? Math.round(s.speedAlertKmh / 1.609) : s.speedAlertKmh
  const m = s.speedMap
  const status = useSpeedMapStatus()
  const set = (patch: Partial<typeof m>) => updateSettings((x) => ({ ...x, speedMap: { ...x.speedMap, ...patch } }))
  return (
    <Section title={tr('Viteză și limite')}>
      <ToggleRow
        label={tr('Alerte oprite')}
        hint={tr('Același comutator ca butonul Alerte de pe ecranul principal: fără bip de viteză, fără alerta de oboseală și fără mesaje Telegram (nici din Parcare) până le repornești. Un accident probabil trimite mesaj oricum. Rezumatele de călătorie și ale zilei pleacă în continuare.')}
        value={s.alertsMuted}
        onChange={(alertsMuted) => updateSettings((x) => ({ ...x, alertsMuted }))}
      />
      <ChoiceRow
        label={tr('Bip peste viteza')}
        hint={tr('Un bip scurt când treci de limită, repetat la câteva secunde cât timp rămâi peste. Fără voce.')}
        value={values.includes(current) ? current : 0}
        options={values.map((v) => ({ value: v, label: v ? `${v} ${mph ? 'mph' : 'km/h'}` : tr('Oprit') }))}
        onChange={(v) => updateSettings((x) => ({ ...x, speedAlertKmh: mph ? Math.round(v * 1.609) : v }))}
      />
      <View style={styles.modeActions}>
        <TextButton title={tr('Ascultă bipul')} onPress={testBeep} />
      </View>
      <ChoiceRow
        label={tr('Toleranță peste limită')}
        hint={tr('Pentru limita din hartă și cea de pe semne.')}
        value={s.signs.limitTolerance}
        options={[0, 3, 5, 10].map((v) => ({ value: v, label: v ? `+${v} km/h` : tr('Exact') }))}
        onChange={(limitTolerance) => updateSettings((x) => ({ ...x, signs: { ...x.signs, limitTolerance } }))}
      />
      <ToggleRow
        label={tr('Folosește limita din hartă')}
        hint={tr('Limita drumului pe care mergi, după GPS, din OpenStreetMap: nu depinde de cameră, deci funcționează și noaptea, pe orice versiune de Android. Unde harta nu are limita pusă, se folosește cea legală (localitate 50, drum național 90, drum european / expres 100, autostradă 130), afișată cu „~”. Ordinea: semnul citit de cameră, apoi limita pusă în hartă, apoi limita estimată.')}
        value={m.enabled}
        onChange={(enabled) => {
          set({ enabled })
          if (enabled && status.state !== 'ready') void downloadSpeedMap()
        }}
      />
      <ToggleRow
        label={tr('Bip după limita din hartă')}
        hint={tr('Bipul de viteză folosește limita drumului (plus toleranța de mai sus), nu doar valoarea fixă.')}
        value={m.alert}
        onChange={(alert) => set({ alert })}
      />
      <ToggleRow
        label={tr('Și limitele estimate')}
        hint={tr('Bip și pe drumurile unde limita e dedusă din tipul drumului (afișată cu „~”). Oprit: bip doar unde limita e pusă explicit în hartă.')}
        value={m.useEstimated}
        onChange={(useEstimated) => set({ useEstimated })}
      />
      {status.state === 'ready' ? (
        <SpeedMapCheck />
      ) : (
        <Row label={tr('Harta limitelor')} hint={status.state === 'downloading' ? tr('Se descarcă harta…') : tr('Nu e pe telefon.')}>
          <TextButton title={tr('Descărcări')} onPress={onDownloads} />
        </Row>
      )}
    </Section>
  )
}

/** Harta limitelor de viteză, în Descărcări */
function SpeedMapDownload() {
  useLang()
  const status = useSpeedMapStatus()
  const [updating, setUpdating] = useState(false)
  const statusText =
    status.state === 'ready'
      ? tr('Harta e pe telefon ({0}, {1} drumuri, date OSM din {2}). Merge fără internet.', { 0: formatBytes(status.size), 1: status.ways.toLocaleString(locale()), 2: formatBuilt(status.built) })
      : status.state === 'downloading'
        ? tr('Se descarcă harta…')
        : status.state === 'error'
          ? tr('Descărcarea a eșuat: {message}', { message: status.message })
          : tr('Harta României se descarcă o singură dată (câteva zeci de MB, recomandat pe Wi-Fi).')
  return (
    <>
      <Row label={tr('Harta limitelor')} hint={`${tr('Pentru limita drumului pe care mergi.')} ${statusText}`} />
      <View style={styles.modeActions}>
        {status.state === 'ready' ? (
          <>
            <TextButton
              title={updating ? tr('Se actualizează…') : tr('Actualizează harta')}
              onPress={() => {
                if (updating) return
                setUpdating(true)
                downloadSpeedMap()
                  .catch((e) => Alert.alert(tr('Harta limitelor'), (e as Error).message))
                  .finally(() => setUpdating(false))
              }}
            />
            <TextButton title={tr('Șterge harta')} danger onPress={deleteSpeedMap} />
          </>
        ) : (
          <TextButton
            title={status.state === 'downloading' ? tr('Se descarcă…') : tr('Descarcă harta')}
            onPress={() => void downloadSpeedMap()}
          />
        )}
      </View>
    </>
  )
}

function matchText(m: LastMatch | null): string {
  if (!m) return tr('Încă nicio verificare.')
  const age = Math.round((Date.now() - m.at) / 1000)
  const when = age < 5 ? tr('acum') : age < 120 ? tr('acum {age} s', { age }) : tr('acum {0} min', { 0: Math.round(age / 60) })
  const acc = m.accuracy != null ? `, GPS ±${Math.round(m.accuracy)} m` : ''
  if (!m.hit) return tr('Niciun drum din hartă la mai puțin de 45 m ({when}{acc}).', { when, acc })
  const h = m.hit
  const lim = h.limit ? `${h.limit} km/h ${h.explicit ? tr('(din hartă)') : tr('(estimată)')}` : tr('limită necunoscută')
  return tr('{road}{urban}: {lim}, la {dist} m ({when}{acc}).', { road: tr(ROAD_CLASS_RO[h.cls] ?? h.cls), urban: h.urban ? tr(', în localitate') : '', lim, dist: Math.round(h.dist), when, acc })
}

/** Ce limită găsește harta la poziția curentă: din camera pornită sau verificată aici, la cerere. */
function SpeedMapCheck() {
  useLang()
  const last = useLastMatch()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const check = async () => {
    setBusy(true)
    setErr('')
    try {
      const perm = await Location.getForegroundPermissionsAsync()
      if (perm.status !== 'granted') throw new Error(tr('Aplicația nu are acces la locație.'))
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
      <Row label={tr('Limita la poziția curentă')} hint={err ? tr('Verificarea nu a mers: {err}', { err }) : matchText(last)} />
      <View style={styles.modeActions}>
        <TextButton title={busy ? tr('Se verifică…') : tr('Verifică aici')} onPress={() => !busy && void check()} />
      </View>
    </>
  )
}

function SignsSection({ onDownloads }: { onDownloads: () => void }) {
  useLang()
  const s = useSettings()
  const status = useSignsModelStatus()
  const [testing, setTesting] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (patch: Partial<typeof s.signs>) => updateSettings((x) => ({ ...x, signs: { ...x.signs, ...patch } }))
  if (!SIGNS_SUPPORTED) {
    return (
      <Section title={tr('Semne de circulație')}>
        <Row
          label={tr('Indisponibil pe acest telefon')}
          hint={tr('Recunoașterea semnelor rulează o rețea neuronală pe fiecare cadru și cere Android 8 sau mai nou. Telefonul are {0}.', { 0: androidVersionLabel() })}
        />
      </Section>
    )
  }
  return (
    <>
      <Section title={tr('Semne de circulație')}>
        <ToggleRow
          label={tr('Recunoaște semnele')}
          hint={tr('Model local, pe telefon: limitele de viteză, stop, cedează, interzis etc. (semne europene). Apar ca pictograme mari pe ecran și rămân afișate până la următorul semn. Funcționează în mers, doar pe camera din spate (și în Spate+Față, din imaginea preview-ului), nu în parcare. Cu o singură cameră, cât timp e activă nu se pot face fotografii.')}
          value={s.signs.enabled}
          onChange={(enabled) => {
            setSignsAutoOff(false)
            set({ enabled })
            if (enabled && status.state !== 'ready') void downloadSignsModel()
          }}
        />
        <ToggleRow
          label={tr('Limita de pe semn comparată cu viteza')}
          hint={tr('Bipul de viteză folosește limita recunoscută (nu doar valoarea fixă de mai sus), iar semnul de pe ecran se colorează când o depășești.')}
          value={s.signs.limitAlert}
          onChange={(limitAlert) => set({ limitAlert })}
        />
        {test && <Row label={test.ok ? tr('Autotest: OK') : tr('Autotest: nefuncțional')} hint={test.text} />}
        <View style={styles.modeActions}>
          {status.state === 'ready' ? (
            <TextButton
              title={testing ? tr('Se testează…') : tr('Testează modelul')}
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
          ) : (
            <TextButton title={status.state === 'downloading' ? tr('Se descarcă…') : tr('Descărcări')} onPress={onDownloads} />
          )}
        </View>
      </Section>
      <Section title={tr('Avansat')} folded>
        <ToggleRow
          label={tr('Mod diagnostic')}
          hint={tr('Afișează peste imagine zonele detectate de model, cu scorurile (verde = semn recunoscut, galben = sub prag), plus starea (rulează / de ce nu), ritmul și erorile.')}
          value={!!s.signs.debug}
          onChange={(debug) => set({ debug })}
        />
      </Section>
    </>
  )
}

/** Modelul care citește semnele, în Descărcări */
function SignsModelDownload() {
  useLang()
  const status = useSignsModelStatus()
  const statusText =
    status.state === 'ready'
      ? tr('Modelul v{version} e pe telefon ({0}), funcționează fără internet.{1}', { version: status.version, 0: formatBytes(signsModelSize()), 1: status.updating ? tr(' Versiunea nouă se descarcă în fundal…') : status.version < MODEL_VERSION ? tr(' Versiunea {MODEL_VERSION} (mai multe semne) se ia singură când e publicată.', { MODEL_VERSION }) : tr(' La pornirea aplicației se verifică dacă a apărut unul mai nou.') })
      : status.state === 'downloading'
        ? tr('Se descarcă modelul…')
        : status.state === 'error'
          ? tr('Descărcarea a eșuat: {message}', { message: status.message })
          : tr('Modelul (~15 MB) se descarcă o singură dată când pornești funcția.')
  return (
    <>
      <Row label={tr('Modelul de semne')} hint={`${tr('Pentru recunoașterea semnelor de circulație.')} ${statusText}`} />
      <View style={styles.modeActions}>
        {status.state === 'ready' ? (
          <TextButton
            title={tr('Șterge modelul')}
            danger
            onPress={() => {
              // cu semnele pornite, aplicația l-ar descărca singură la loc
              updateSettings((x) => ({ ...x, signs: { ...x.signs, enabled: false } }))
              deleteSignsModel()
            }}
          />
        ) : (
          <TextButton title={status.state === 'downloading' ? tr('Se descarcă…') : tr('Descarcă modelul')} onPress={() => void downloadSignsModel()} />
        )}
      </View>
    </>
  )
}

/** Tot ce se ia o dată de pe net, cu mărimea și la ce folosește. */
function DownloadsSection() {
  useLang()
  return (
    <Section title={tr('Descărcări')}>
      <Row label={tr('Hărți și navigație')} hint={tr('Harta României merge fără internet, relieful e pentru harta 3D, iar navigația dă rutele și căutarea.')} />
      <Unsearchable>
        <View style={{ padding: 16 }}>
          <MapDownloads />
        </View>
      </Unsearchable>
      <SpeedMapDownload />
      {SIGNS_SUPPORTED && <SignsModelDownload />}
    </Section>
  )
}

function ParkingSection() {
  useLang()
  const s = useSettings()
  const p = s.parking
  const set = (patch: Partial<typeof p>) => updateSettings((x) => ({ ...x, parking: { ...x.parking, ...patch } }))
  return (
    <Section title={tr('Parcare')}>
      <ChoiceRow
        label={tr('Trece singură pe Parcare')}
        hint={tr('Cât se filmează la condus, dacă mașina stă pe loc atât. Doar cu aplicația pe ecran sau cu telefonul la încărcat: altfel poate e în buzunarul tău, iar filmarea continuă. Când mașina pleacă, se filmează din nou la condus. Oprită: doar din butonul Parcare.')}
        value={p.autoMin}
        options={([0, 5, 10, 15] as const).map((v) => ({ value: v, label: v ? tr('{v} min', { v }) : tr('Oprită') }))}
        onChange={(autoMin) => set({ autoMin })}
      />
      <ChoiceRow
        label={tr('Butonul Parcare: drumul continuă dacă reiei în')}
        hint={tr('Butonul Parcare de pe ecranul principal pornește supravegherea (restaurant, benzinărie). Dacă apeși Reia condusul în acest interval, călătoria continuă și oprirea apare doar ca pauză. După interval, următorul drum e o călătorie nouă.')}
        value={p.resumeMin}
        options={[10, 20, 30, 45, 60].map((v) => ({ value: v, label: `${v} min` }))}
        onChange={(resumeMin) => set({ resumeMin })}
      />
      <ToggleRow
        label={tr('Detecție {DETECTION_KIND}', { DETECTION_KIND: tr(DETECTION_KIND) })}
        hint={
          Platform.OS === 'ios'
            ? tr('Pornește înregistrarea (ambele camere, dacă se poate) când o persoană stă în fața camerei.')
            : tr('Pornește înregistrarea (ambele camere, dacă se poate) la mișcare continuă în fața camerei. Pe Android camera nu oferă detecție de persoane, de aceea se folosește detecția de mișcare.')
        }
        value={p.detection}
        onChange={(detection) => set({ detection })}
      />
      <ChoiceRow
        label={tr('Alertă când cineva stă lângă mașină de cel puțin')}
        value={p.presenceSec}
        options={[5, 8, 15, 30].map((v) => ({ value: v, label: `${v}s` }))}
        onChange={(presenceSec) => set({ presenceSec })}
      />
      <ChoiceRow
        label={tr('Sensibilitate detecție')}
        value={p.sensitivity}
        options={[
          { value: 1 as const, label: tr('Mică') },
          { value: 2 as const, label: tr('Medie') },
          { value: 3 as const, label: tr('Mare') },
        ]}
        onChange={(sensitivity) => set({ sensitivity })}
      />
      <ToggleRow
        label={tr('Mișcarea telefonului pornește înregistrarea')}
        hint={tr('Accelerometrul simte când mașina se înclină (cineva se sprijină, se deschide o ușă, o ridică cineva), se zgâlțâie sau primește un șoc. Înclinarea și șocul dau alertă; o zdruncinare scurtă (vânt, ușa mașinii de alături) doar înregistrează. Sensibilitatea de mai sus contează și aici. Funcționează și fără detecția din imagine, inclusiv pe telefoanele vechi.')}
        value={p.motion}
        onChange={(motion) => set({ motion })}
      />
      <ToggleRow
        label={tr('Alertă și la mișcare la distanță')}
        hint={tr('Oprit: trecătorii și mașinile de pe stradă pornesc doar înregistrarea pe telefon, fără mesaj. Alerta vine când cineva stă lângă mașină, o înclină sau o lovește, ori când mișcarea din cadru vine împreună cu o zdruncinare a mașinii.')}
        value={p.alertFar}
        onChange={(alertFar) => set({ alertFar })}
      />
      <ChoiceRow
        label={tr('Pauză între alerte')}
        hint={tr('După o alertă, ce mai apare în pauză se strânge într-un singur mesaj fără sunet, la final. Loviturile (impact, șoc) trimit alertă imediat, chiar și în pauză.')}
        value={p.alertCooldownMin}
        options={[2, 5, 10, 20, 30].map((v) => ({ value: v, label: `${v} min` }))}
        onChange={(alertCooldownMin) => set({ alertCooldownMin })}
      />
      <ToggleRow
        label={tr('Ore liniștite')}
        hint={tr('Între {from}:00 și {to}:00 alertele vin fără sunet; loviturile vin în continuare cu sunet.', { from: p.quietHours.from, to: p.quietHours.to })}
        value={p.quietHours.enabled}
        onChange={(enabled) => set({ quietHours: { ...p.quietHours, enabled } })}
      />
      {p.quietHours.enabled && (
        <>
          <ChoiceRow
            label={tr('De la')}
            value={p.quietHours.from}
            options={[21, 22, 23, 0].map((v) => ({ value: v, label: `${v}:00` }))}
            onChange={(from) => set({ quietHours: { ...p.quietHours, from } })}
          />
          <ChoiceRow
            label={tr('Până la')}
            value={p.quietHours.to}
            options={[5, 6, 7, 8].map((v) => ({ value: v, label: `${v}:00` }))}
            onChange={(to) => set({ quietHours: { ...p.quietHours, to } })}
          />
        </>
      )}
      <ChoiceRow
        label={tr('Înregistrare după ultima detecție')}
        value={p.recordSec}
        options={[30, 60, 120, 300].map((v) => ({ value: v, label: v < 60 ? `${v}s` : `${v / 60} min` }))}
        onChange={(recordSec) => set({ recordSec })}
      />
      <Row
        label={tr('Cum se folosește')}
        hint={tr('Alege modul Parcare și lasă telefonul în mașină pe suport, alimentat de la o baterie externă (powerbank). Pe Android supravegherea merge și cu ecranul stins sau cu altă aplicație deschisă, cu o notificare permanentă. Pe iPhone aplicația trebuie să rămână pe ecran, cu telefonul deblocat, altfel iOS oprește camera (pe Telegram vine mesajul „Supraveghere întreruptă”). Ecranul se întunecă singur, fără să se blocheze. Un impact sau mașina mișcată (accelerometru) trezesc și ele camera. Orice incident se înregistrează; pe Telegram pleacă imediat o alertă doar pentru cele care contează (persoană lângă mașină, înclinare, lovitură), apoi un clip scurt; clipurile ajung în Clipuri → Parcare, iar cele mai vechi se șterg singure când nu mai încap. Pentru alerte, Telegram trebuie conectat pe telefonul din mașină (Setări → Telegram); aplicația Telegram nu trebuie instalată pe el, doar internet.')}
      />
    </Section>
  )
}

function LiveSection() {
  useLang()
  const s = useSettings()
  const l = s.live
  const set = (patch: Partial<typeof l>) => updateSettings((x) => ({ ...x, live: { ...x.live, ...patch } }))
  const setPark = (liveLink: boolean) => updateSettings((x) => ({ ...x, parking: { ...x.parking, liveLink } }))
  const [info, setInfo] = useState(() => live.info())
  useEffect(() => {
    const id = setInterval(() => setInfo(live.info()), 2000)
    return () => clearInterval(id)
  }, [])
  if (Platform.OS !== 'android' || !live.available()) return null
  const key = l.key || null
  const pub = info?.running && key ? publicLinks(key) : null
  const urls = info?.running && key ? [...(pub?.links.map((x) => x.url) ?? []), ...liveUrls(info.port, key, info.addresses)] : []
  return (
    <Section title={tr('Live (video, hartă, viteză)')}>
      <Row
        label={tr('Când merge')}
        hint={PLAY ? tr('Telefonul servește o pagină cu harta, viteza și imaginea camerei, cât e aplicația deschisă. Video se trimite doar cât se uită cineva (640 px, mai rar cu telefonul încins). Linkul are o cheie secretă; nu-l da mai departe.') : tr('Telefonul servește o pagină cu harta, viteza și imaginea camerei, cât e aplicația deschisă. Video se trimite doar cât se uită cineva (640 px, mai rar cu telefonul încins). Linkul are o cheie secretă; nu-l da mai departe. Cu Supravegherea pornită (mai jos), merge mereu.')}
      />
      <ToggleRow
        label={tr('Live în Parcare')}
        hint={tr('Fiecare alertă din Parcare are butonul „Vezi live”. Video-ul pornește doar cât e deschisă pagina, deci nu consumă date sau baterie în rest.')}
        value={s.parking.liveLink}
        onChange={(liveLink) => (liveLink ? askWhoSees(() => setPark(liveLink)) : setPark(liveLink))}
      />
      <ToggleRow
        label={tr('Live la condus (Zi, Noapte)')}
        value={l.enabled}
        onChange={(enabled) => (enabled ? askWhoSees(() => set({ enabled })) : set({ enabled }))}
      />
      <ToggleRow
        label={tr('Și video la condus')}
        hint={tr('Oprit: la condus pagina arată doar harta, viteza și datele alese mai jos.')}
        value={l.videoWhileDriving}
        onChange={(videoWhileDriving) => set({ videoWhileDriving })}
      />
      <ToggleRow
        label={tr('Live de oriunde (tunel)')}
        hint={tr('Când telefonul din mașină e pe date mobile, nu poate fi accesat direct din internet. Cu tunelul (serveo, gratuit, fără cont) primești pe Telegram o adresă https care merge de oriunde. Adresa tunelului se poate schimba la reconectare; linkul nou vine singur. Consumă date doar cât se uită cineva (~0,5–1 GB/oră de video).')}
        value={l.tunnel}
        onChange={(tunnel) => set({ tunnel, asked: true })}
      />
      <ToggleRow
        label={tr('Poziție live pe Telegram')}
        hint={tr('De oriunde, fără server: în chatul botului apare o hartă care se mișcă singură, actualizată la 2 s, cu viteza și ora pe butonul de sub ea (deschide Google Maps la poziția exactă), cât e pornit Live-ul (parcare sau condus). Mai des nu se poate: Telegram limitează un chat la ~1 mesaj/s. Pagina Live se actualizează la 1 s. Consumă puține date.')}
        value={l.telegramLocation}
        onChange={(telegramLocation) => set({ telegramLocation })}
      />
      <LivePrivacyRows />
      <Row
        label={info?.running ? tr('Pornit') + (info.viewers ? ` · ${info.viewers} ${info.viewers === 1 ? tr('conectat') : tr('conectați')}` : '') : tr('Oprit acum')}
        hint={
          info?.running
            ? urls.length
              ? `${urls.join('\n')}${pub?.enabled && pub.pending ? tr('\nLink public: {0}', { 0: pub.error ? tr('eroare ({error}), reîncearcă singur', { error: pub.error }) : tr('se conectează…') }) : ''}`
              : tr('Telefonul nu are nicio rețea (Wi-Fi / hotspot).')
            : l.enabled || s.parking.liveLink || s.surveillance.enabled
              ? tr('Pornește singur când e nevoie. Linkul vine pe Telegram.')
              : tr('Nimeni nu poate vedea camera până nu pornești Live.')
        }
      />
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        <TextButton
          title={tr('Trimite linkul')}
          onPress={() => {
            const k = liveKey()
            const list = urls.length ? urls : k && info ? liveUrls(info.port || l.port, k, info.addresses) : []
            if (!list.length) Alert.alert('Live', tr('Nicio adresă acum: conectează telefonul la Wi-Fi sau pornește hotspotul.'))
            else void Share.share({ message: pub?.links.length ? linkLines(pub.links).join('\n') : list[0] })
          }}
        />
        <TextButton
          title={tr('Cheie nouă')}
          danger
          onPress={() =>
            Alert.alert(tr('Cheie nouă'), tr('Linkurile trimise până acum nu vor mai merge.'), [
              { text: tr('Anulează'), style: 'cancel' },
              { text: tr('Schimbă'), style: 'destructive', onPress: resetLiveKey },
            ])
          }
        />
      </View>
    </Section>
  )
}

/**
 * Ecranul în timpul călătoriei (modurile de condus): aprins tot drumul, sau se stinge / scade
 * luminozitatea după o vreme fără atingere (ecran negru al modului + economisirea bateriei).
 * Parcarea are regulile ei. Același comutator e în Acces rapid.
 */
function TripScreenRow() {
  useLang()
  const s = useSettings()
  return (
    <ChoiceRow
      label={tr('Ecranul în timpul călătoriei')}
      hint={
        s.keepScreenOn
          ? tr('Rămâne aprins tot drumul, la luminozitatea telefonului sau la cea aleasă în mod. Doar telefonul încins mai coboară luminozitatea. În Parcare se stinge ca de obicei.')
          : tr('După o vreme fără atingere scade luminozitatea (mai jos) sau se înnegrește (ecranul negru din mod). Înregistrarea continuă; o atingere îl aprinde.')
      }
      value={s.keepScreenOn}
      options={[
        { value: true, label: tr('Mereu aprins') },
        { value: false, label: tr('Se stinge singur') },
      ]}
      onChange={(keepScreenOn) => updateSettings((x) => ({ ...x, keepScreenOn }))}
    />
  )
}

function BatterySection() {
  useLang()
  const s = useSettings()
  const b = s.batterySaver
  const set = (patch: Partial<typeof b>) => updateSettings((x) => ({ ...x, batterySaver: { ...x.batterySaver, ...patch } }))
  return (
    <Section title={tr('Luminozitate și baterie')}>
      <TripScreenRow />
      <ToggleRow
        label={tr('Reduce luminozitatea când nu atingi ecranul')}
        hint={s.keepScreenOn ? tr('Cu ecranul aprins în călătorie, se aplică doar în Parcare. O atingere readuce luminozitatea.') : tr('Înregistrarea continuă; o atingere readuce luminozitatea.')}
        value={b.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      <ChoiceRow
        label={tr('După')}
        value={b.afterSec}
        options={[15, 30, 60, 120, 300].map((v) => ({ value: v, label: v < 60 ? `${v}s` : `${v / 60} min` }))}
        onChange={(afterSec) => set({ afterSec })}
      />
      <ChoiceRow
        label={tr('Luminozitate în economisire')}
        value={b.brightness}
        options={[0.1, 0.2, 0.3, 0.5, 0.7].map((v) => ({ value: v, label: `${Math.round(v * 100)}%` }))}
        onChange={(brightness) => set({ brightness })}
      />
    </Section>
  )
}

function StorageSection() {
  useLang()
  const s = useSettings()
  const [scan, setScan] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sd = useMemo(() => sdVolume(), [scan])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const problem = useMemo(() => (sd ? undefined : sdProblem()), [sd, scan])
  const internal = tr('Intern: {0} liber.', { 0: formatBytes(Paths.availableDiskSpace) })
  const hint = sd
    ? tr('{0}: {1} liber din {2}. {internal}', { 0: sd.label || tr('Card SD'), 1: formatBytes(sd.freeBytes), 2: formatBytes(sd.totalBytes), internal })
    : problem
      ? tr('Cardul SD a fost găsit, dar nu se poate folosi ({problem}). {internal}', { problem, internal })
      : Platform.OS === 'android'
        ? tr('Nu a fost detectat niciun card SD. {internal}', { internal })
        : internal
  return (
    <Section title={tr('Unde se scriu clipurile')}>
      <ChoiceRow
        label={tr('Memoria folosită')}
        hint={
          s.storageLocation === 'sd' && !sd
            ? tr('{hint} Cardul ales lipsește: clipurile se scriu în memoria internă până apare.', { hint })
            : hint
        }
        value={s.storageLocation}
        options={[
          { value: 'internal' as const, label: tr('Memorie internă') },
          ...(sd || s.storageLocation === 'sd' ? [{ value: 'sd' as const, label: tr('Card SD') }] : []),
        ]}
        onChange={(storageLocation) => updateSettings((x) => ({ ...x, storageLocation }))}
      />
      {Platform.OS === 'android' && !sd ? <TextButton title={tr('Caută din nou cardul')} onPress={() => setScan((n) => n + 1)} /> : null}
      <ToggleRow
        label={tr('Copiază clipurile salvate și în galerie')}
        hint={
          Platform.OS === 'ios'
            ? tr('Clipurile stau oricum în aplicație (Clipuri → Salvate) și în aplicația Fișiere → Pe iPhone → IronGate Drive. Pornește-o doar dacă vrei și o copie în Poze.')
            : galleryNeedsPermission
              ? tr('Clipurile salvate stau oricum în aplicație (Clipuri → Salvate). Copia în galerie se face doar dacă accesul a fost permis la prima pornire.')
              : tr('Clipurile salvate stau oricum în aplicație (Clipuri → Salvate).')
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

/** legarea botului; o folosește și configurarea de la prima pornire */
export function TelegramConnect() {
  useLang()
  const s = useSettings()
  const t = s.telegram
  const set = (patch: Partial<typeof t>) => updateSettings((x) => ({ ...x, telegram: { ...x.telegram, ...patch } }))
  const connected = !!t.token && !!t.chatId
  /** null = nescris nimic: rămâne token-ul salvat */
  const [token, setToken] = useState<string | null>(null)
  /** null = nimic în curs; '' = se verifică token-ul; altfel botul care așteaptă /start */
  const [waiting, setWaiting] = useState<string | null>(null)
  const run = useRef(0)
  // ieșit din pagină: nu mai întrebăm Telegram
  useEffect(() => () => void run.current++, [])
  // toast-urile apar doar pe ecranul camerei, aici folosim un dialog simplu
  const say = (msg: string) => Alert.alert('Telegram', msg)
  const connect = async () => {
    const key = (token ?? t.token).trim()
    if (!key) return say(tr('Pune întâi token-ul botului'))
    const mine = ++run.current
    setWaiting('')
    try {
      const r = await TelegramClient.connect(key, (bot) => run.current === mine && setWaiting(bot), () => run.current !== mine)
      if (!r) return
      setToken(null)
      say(tr('Conectat la {bot}. Alertele ajung la {chat}; ți-am trimis și un mesaj de test.', { bot: r.bot, chat: r.chat }))
    } catch (e) {
      if (run.current === mine) say(tr('Telegram: {message}', { message: (e as Error).message }))
    } finally {
      if (run.current === mine) setWaiting(null)
    }
  }
  return (
      <Section title={tr('Conectare')}>
        <ToggleRow
          label={tr('Trimite alerte pe Telegram')}
          hint={tr('Mesajele pleacă direct prin internet (Telegram Bot API): pe telefonul din mașină nu trebuie instalată aplicația Telegram, doar date mobile sau Wi-Fi. Telegram trebuie doar pe telefonul care primește alertele. Fără internet, alertele așteaptă în coadă și pleacă singure când revine semnalul.')}
          value={t.enabled}
          onChange={(enabled) => set({ enabled })}
        />
        {connected ? (
          <>
            <Row label={tr('Conectat: {0}', { 0: s.telegramStatus?.username ?? tr('botul tău') })} hint={tr('Token-ul stă doar în Keystore/Keychain. Dacă a fost compromis, folosește /revoke în @BotFather.')} />
            <View style={styles.modeActions}>
              <TextButton
                title={tr('Trimite un test')}
                onPress={() =>
                  TelegramClient.sendTestMessage()
                    .then(() => say(tr('Mesaj de test trimis')))
                    .catch((e) => say(tr('Telegram: {message}', { message: (e as Error).message })))
                }
              />
              <TextButton
                title={tr('Deconectează')}
                danger
                onPress={() => {
                  TelegramClient.disconnect()
                  say(tr('Botul a fost deconectat și token-ul șters din Keystore/Keychain.'))
                }}
              />
            </View>
          </>
        ) : (
          <>
            <FieldRow
              label={tr('Token bot')}
              hint={tr('Pe telefonul tău personal, deschide @BotFather în Telegram, trimite /newbot și copiază aici token-ul primit. Se păstrează doar în Keystore/Keychain.')}
            >
              <TextInput
                value={token ?? t.token}
                onChangeText={setToken}
                editable={waiting == null}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="123456:ABC…"
                placeholderTextColor={colors.muted}
                numberOfLines={1}
                style={[styles.input, styles.inputBlock]}
              />
            </FieldRow>
            {!!waiting && (
              <Row
                label={tr('Trimite acum /start botului {bot}', { bot: waiting })}
                hint={tr('De pe telefonul care primește alertele. Aplicația așteaptă mesajul, îl recunoaște singură și trimite un test.')}
              />
            )}
            <View style={styles.modeActions}>
              {waiting != null && (
                <TextButton
                  title={tr('Renunță')}
                  onPress={() => {
                    run.current++
                    setWaiting(null)
                  }}
                />
              )}
              <TextButton title={waiting == null ? tr('Conectează') : waiting ? tr('Se așteaptă /start…') : tr('Se verifică…')} onPress={() => waiting == null && void connect()} />
            </View>
          </>
        )}
        <TelegramQueueRow />
      </Section>
  )
}

function TelegramSection() {
  useLang()
  const s = useSettings()
  const t = s.telegram
  const set = (patch: Partial<typeof t>) => updateSettings((x) => ({ ...x, telegram: { ...x.telegram, ...patch } }))
  const say = (msg: string) => Alert.alert('Telegram', msg)
  return (
    <>
      <TelegramConnect />
      <Section title={tr('Ce mesaje pleacă')}>
        <Row label={tr('Când')} hint={PLAY ? tr('Alertele pleacă doar în Parcare. La condus pleacă numai un accident probabil, rezumatul călătoriei și al zilei; restul rămâne în Jurnal.') : tr('Alertele pleacă doar în Parcare sau cu Supravegherea pornită. La condus pleacă numai un accident probabil, rezumatul călătoriei și al zilei; restul rămâne în Jurnal.')} />
        <ToggleRow label={tr('Trimite și clipul')} hint={tr('Maxim 50 MB pe clip (limita Telegram); peste, trimite doar mesajul. Trimite o copie de 15 s la 720p în jurul evenimentului (clipul întreg rămâne pe telefon).')} value={t.sendVideo} onChange={(sendVideo) => set({ sendVideo })} />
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
            label={tr('Ora rezumatului zilnic')}
            value={t.dailyHour}
            options={[8, 12, 18, 20, 21, 22, 23].map((h) => ({ value: h, label: `${h}:00` }))}
            onChange={(dailyHour) => set({ dailyHour })}
          />
        )}
        <View style={styles.modeActions}>
          <TextButton
            title={tr('Rezumatul zilei acum')}
            onPress={() => {
              say(tr('Se face raportul PDF; pleacă în câteva secunde'))
              void queueDailySummary(new Date(), undefined, true)
            }}
          />
        </View>
      </Section>
      <Section title={tr('Avansat')} folded>
        <ToggleRow
          label={tr('Detalii în fiecare alertă')}
          hint={tr('Adresa (stradă, număr, oraș), viteza și direcția, modul, bateria, temperatura și spațiul liber din momentul evenimentului, plus butoane Google Maps și Waze.')}
          value={t.richDetails}
          onChange={(richDetails) => set({ richDetails })}
        />
        <ToggleRow
          label={tr('Informările fără sunet')}
          hint={tr('Rezumatele, GPS-ul, motorul pornit/oprit vin fără sunet. Impactul, parcarea, alimentarea, bateria și supraîncălzirea vin mereu cu sunet.')}
          value={t.silentInfo}
          onChange={(silentInfo) => set({ silentInfo })}
        />
        <FieldRow label={tr('Chat ID')} hint={tr('Se pune singur la conectare. Schimbă-l doar dacă vrei alertele în alt chat, de exemplu un grup.')}>
          <TextInput
            value={t.chatId}
            onChangeText={(chatId) => set({ chatId })}
            keyboardType="numbers-and-punctuation"
            placeholder="ex. 123456789"
            placeholderTextColor={colors.muted}
            numberOfLines={1}
            style={[styles.input, styles.inputBlock]}
          />
        </FieldRow>
      </Section>
    </>
  )
}

const TELEGRAM_EVENTS: [TelegramEvent, string, string?][] = [
  ['parking', N_('Mașina lovită în Parcare'), N_('Mesaj cu locul, apoi clipul scurt.')],
  ['recStopped', N_('Înregistrarea s-a oprit'), N_('Baterie sub minimul ales, supraîncălzire, cameră blocată.')],
  ['thermal', N_('Telefonul se supraîncălzește'), N_('La nivelul „critic” (implicit 52 °C), înainte de oprire.')],
  ['power', N_('Alimentarea s-a întrerupt / a revenit'), N_('Telefonul este permanent în priză (modulul de parcare): primești o alertă dacă funcționează pe baterie mai mult de 1 minut.')],
  ['battery', N_('Baterie descărcată'), N_('Sub 20% și sub 10%, doar când nu e în priză.')],
  ['storage', N_('Spațiu puțin'), N_('Cel mult o dată la 6 ore.')],
  ['engine', N_('Plecare din Parcare'), N_('Când mașina pornește din loc și aplicația trece singură înapoi pe condus.')],
  ['obd', N_('OBD: erori motor, tensiune baterie mică'), N_('Coduri de eroare noi (Check Engine) și bateria mașinii sub prag în parcare.')],
  ['trip', N_('Rezumat la final de drum')],
  ['daily', N_('Rezumatul zilei (cu raport PDF)'), N_('Drumuri, km, scor, evenimente, gropi, aglomerat și clipurile păstrate (miniatură, ora, ID). Dacă ești la volan la ora aleasă, pleacă după oprire.')],
  ['appStart', N_('Aplicația a pornit'), N_('Util după o repornire a telefonului sau o închidere neașteptată.')],
]

function TelegramQueueRow() {
  useLang()
  const [, setRev] = useState(0)
  useEffect(() => onTelegramQueue(() => setRev((r) => r + 1)), [])
  const q = telegramQueueStatus()
  if (!q.pending && !q.lastError)
    return (
      <Row
        label={tr('Coada de trimitere: goală')}
        hint={tr('Fără internet, alertele așteaptă aici și pleacă singure când revine conexiunea, cu ora reală a evenimentului.')}
      />
    )
  return (
    <>
      <Row
        label={tr('În așteptare: {pending}{0}', { pending: q.pending, 0: q.videos ? tr(' ({videos} cu clip)', { videos: q.videos }) : '' })}
        hint={[
          q.lastError ? tr('Ultima eroare: {lastError}', { lastError: q.lastError }) : null,
          q.nextAt ? tr('Următoarea încercare: {0}', { 0: new Date(Math.max(q.nextAt, Date.now())).toLocaleTimeString(locale()) }) : null,
          tr('Pleacă singure când revine internetul; după 36 h fără internet se renunță (evenimentele rămân în Jurnal).'),
        ]
          .filter(Boolean)
          .join('\n')}
      />
      <View style={styles.modeActions}>
        <TextButton title={tr('Încearcă acum')} onPress={flushTelegramQueue} />
        <TextButton title={tr('Golește coada')} onPress={clearTelegramQueue} />
      </View>
    </>
  )
}

function CameraInfo() {
  useLang()
  const devices = useCameraDevices()
  return (
    <Section title={tr('Camerele telefonului')} folded>
      {devices.map((d) => {
        const photo = maxResolution(d, 'photo')
        const video = maxResolution(d, 'video')
        return (
          <Row
            key={d.id}
            label={`${d.localizedName} (${d.position}, ${d.type})`}
            hint={[
              photo ? tr('Foto: {width}×{height} ({0} MP)', { width: photo.width, height: photo.height, 0: megapixels(photo).toFixed(1) }) : null,
              video ? tr('Video: {0}', { 0: resolutionLabel(video) }) : null,
              tr('Zoom {0}x – {1}x', { 0: d.minZoom.toFixed(1), 1: d.maxZoom.toFixed(0) }),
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
  split: { flex: 1, flexDirection: 'row' },
  side: { width: 330, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  menu: { paddingHorizontal: 12, paddingTop: 8 },
  zone: { marginBottom: 14 },
  zoneTitle: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6, marginLeft: 4 },
  zoneCard: { backgroundColor: colors.card, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, gap: 12 },
  itemSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  itemOn: { backgroundColor: colors.chip },
  itemIcon: { minWidth: 22, textAlign: 'center' },
  itemTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  itemHint: { color: colors.muted, fontSize: 12, marginTop: 1 },
  headerBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  searchBar: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 10, paddingHorizontal: 10, height: 40 },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 0 },
  searchHint: { color: colors.muted, fontSize: 13, textAlign: 'center', padding: 24 },
  content: { paddingHorizontal: 16, paddingTop: 12 },
  /** pe tabletă rândurile nu se întind pe tot ecranul: eticheta și comutatorul rămân aproape */
  readable: { width: '100%', maxWidth: 860, alignSelf: 'center' },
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

function frameHint(f: FrameStatus) {
  const lvl = f.leveled ? tr('nivel salvat') : tr('nivel nesalvat (se determină automat în primele secunde)')
  if (f.learned) return tr('Învățată ✓ · {lvl}', { lvl })
  return tr('Se învață: {0}% (accelerează și frânează normal pe drum drept) · {lvl}', { 0: Math.round(f.progress * 100), lvl })
}

/** Developer mode: există doar în build-ul de test (IronGateDrive-test.apk), nu în APK-ul public. */
function DevSection() {
  useLang()
  const s = useSettings()
  const m = useDevMetrics()
  const errs = useDevErrors()
  return (
    <Section title={tr('Developer mode (build de test)')}>
      <ToggleRow
        label={tr('Panou cu cifre peste cameră')}
        hint={tr('FPS interfață, blocaje JS, memorie, termic, viteza de scriere, inferența semnelor, cadrele reale ale ultimului segment (fps, goluri, cadre pierdute) și pauza dintre clipuri.')}
        value={s.devOverlay}
        onChange={(devOverlay) => updateSettings((x) => ({ ...x, devOverlay }))}
      />
      {m.map(([k, v]) => (
        <Row key={k} label={k} hint={tr('{value} · acum {0} s', { value: v.value, 0: Math.round((Date.now() - v.at) / 1000) })} />
      ))}
      <Row
        label={tr('Ultimele erori ({length})', { length: errs.length })}
        hint={errs.length ? errs.slice(0, 15).map((e) => `${new Date(e.t).toLocaleTimeString(locale())} ${e.text}`).join('\n') : tr('Nicio eroare.')}
      />
    </Section>
  )
}

function ExposureSection() {
  useLang()
  const e = useSettings().exposureCtl
  const n = useSettings().sensors
  const { missing, no } = usePhoneSensors()
  const set = (p: Partial<typeof e>) => updateSettings((x) => ({ ...x, exposureCtl: { ...x.exposureCtl, ...p } }))
  return (
    <Section title={tr('Expunere (cer luminos)')}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
        <Text style={{ color: colors.text, fontSize: 16 }}>{tr('Compensare')}</Text>
        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>
          {tr('Aplicația potrivește singură expunerea după imaginea camerei, tot timpul cât conduci: coboară la cer ars și la lumină puternică din față, urcă în tunel și pe drum întunecat. Pastila ☀ de pe ecranul camerei arată cât a pus Auto. Dacă alegi tu o valoare pe riglă, ea rămâne acolo și Auto se oprește, iar pastila e galbenă. „Înapoi la Auto” sau o apăsare lungă pe pastilă îl pornește din nou.')}
        </Text>
        <EvSlider value={e.comp} onChange={(comp) => set({ comp })} />
      </View>
      <ToggleRow
        label={tr('Măsurare pe drum')}
        hint={tr('Camera calculează expunerea pe jumătatea de jos a imaginii (drum, mașini), nu pe tot cadrul, unde cerul luminos întuneca drumul. Doar la condus; în parcare se măsoară tot cadrul.')}
        value={e.roadMetering}
        onChange={(roadMetering) => set({ roadMetering })}
      />
      <ToggleRow
        label={tr('Protecție cer ars')}
        hint={tr('De câteva ori pe secundă aplicația verifică imaginea; dacă cerul sau o lumină din față iese albă (arsă), coboară singură expunerea, dar nu sub o luminozitate minimă a drumului. Revine singură când imaginea e în regulă sau drumul se întunecă (tunel). Oprită, Auto se uită doar la drum. Noaptea, când o mașină din față are faza lungă, imaginea se întunecă imediat, ca să i se poată citi numărul, și revine după ce trece.')}
        value={e.skyGuard}
        onChange={(skyGuard) => set({ skyGuard })}
      />
      <ToggleRow
        label={tr('Expunere după lumină')}
        hint={
          Platform.OS === 'android'
            ? tr('Senzorul de lumină corectează puțin expunerea modului: −0,3 EV în soare puternic, +0,3 EV la amurg (ținut 20 s, ca să nu reacționeze la poduri și umbre). Trecerea Zi/Noapte e mai sus, la Mod noapte automat.{0}', { 0: missing('light') ? no : '' })
            : tr('iOS nu dă aplicațiilor senzorul de lumină.')
        }
        value={n.lightExposure}
        onChange={(lightExposure) => setSensors({ lightExposure })}
      />
    </Section>
  )
}

/** ce schimbă puțini: stă pliat la capătul paginii Filmare: avansat */
function VideoAdvancedSection() {
  useLang()
  const s = useSettings()
  return (
    <Section title={tr('Avansat')} folded>
      {Platform.OS === 'android' && (
        <ToggleRow
          label={tr('Codecuri de rezoluție mare')}
          hint={tr('Deblochează rezoluții peste profilele standard (ex. 8K). Poate fi instabil pe unele telefoane.')}
          value={s.highResCodecs}
          onChange={(v) => updateSettings((x) => ({ ...x, highResCodecs: v }))}
        />
      )}
      <ToggleRow
        label={tr('Video HDR (experimental)')}
        hint={tr('10-bit HLG, doar pe camerele care îl au, cu o singură cameră, la condus. Păstrează mai mult din cer și din umbre, dar clipurile pot arăta spălate în unele playere și conversia pentru Telegram / export durează mai mult. Schimbarea repornește înregistrarea.')}
        value={s.exposureCtl.hdrVideo}
        onChange={(hdrVideo) => updateSettings((x) => ({ ...x, exposureCtl: { ...x.exposureCtl, hdrVideo } }))}
      />
    </Section>
  )
}

const PARKING_ID = 'parcare' // i18n-ignore

/** nivelurile de impact, cu pragul lor */
const IMPACT_OPTIONS = () =>
  ([0, 1, 2, 3] as const).map((v) => ({ value: v, label: [tr('Oprită'), tr('Mică'), tr('Medie'), tr('Mare')][v], detail: v ? `≥${num(IMPACT_THRESHOLDS[v])} g` : undefined }))

/** Tot ce păstrează singur un clip: impactul, accidentul, atingerile pe imagine și cât se mai filmează după. */
function ImpactSection() {
  useLang()
  const s = useSettings()
  const n = s.sensors
  const set = setSensors
  const { missing, no } = usePhoneSensors()
  const level = (id: string) => s.modes.find((m) => m.id === id)?.impactSensitivity ?? 0
  return (
    <>
      <Section title={tr('Impact')}>
        <ChoiceRow
          label={tr('Sensibilitate la condus (Zi și Noapte)')}
          hint={tr('La o lovitură din față, din spate sau din lateral salvează automat clipul. Gropile, frânele și telefonul luat în mână nu contează.')}
          value={level('zi')}
          options={IMPACT_OPTIONS()}
          onChange={(impactSensitivity) => updateMode('zi', { impactSensitivity })}
        />
        <ChoiceRow
          label={tr('Sensibilitate în Parcare')}
          value={level(PARKING_ID)}
          options={IMPACT_OPTIONS()}
          onChange={(impactSensitivity) => updateMode(PARKING_ID, { impactSensitivity })}
        />
        <ToggleRow
          label={tr('Detecție de accident')}
          hint={tr('Șoc peste 2,5 g la peste 25 km/h, urmat de mașina oprită 10 s: clipul se blochează în Impact cu locul, intră în jurnal și, dacă ai conectat Telegram, alerta pleacă mereu, și la condus, și cu alertele oprite.{0}', { 0: missing('accel') ? no : '' })}
          value={n.accident}
          onChange={(accident) => set({ accident })}
        />
      </Section>
      <Section title={tr('Salvare')}>
        <ToggleRow
          label={tr('Triplu tap pe imagine salvează clipul')}
          hint={tr('Salvează clipul anterior și pe cel curent, inclusiv câteva secunde de după. O singură atingere nu mai salvează nimic.')}
          value={s.tapToSave}
          onChange={(v) => updateSettings((x) => ({ ...x, tapToSave: v }))}
        />
        <ToggleRow
          label={tr('Dublu tap pe imagine face captură de ecran')}
          hint={tr('Imaginea camerei cu tot ce se vede peste ea (viteză, semne, OBD), salvată la Clipuri, ca poză.')}
          value={s.doubleTapShot}
          onChange={(v) => updateSettings((x) => ({ ...x, doubleTapShot: v }))}
        />
        {(s.tapToSave || s.doubleTapShot) && (
          <ChoiceRow
            label={tr('Timp între atingeri')}
            hint={tr('Cât poate dura pauza dintre atingerile unui dublu / triplu tap.')}
            value={s.tapWindowMs}
            options={[
              { value: 250, label: tr('Rapid') },
              { value: 350, label: tr('Normal') },
              { value: 500, label: tr('Lent') },
            ]}
            onChange={(v) => updateSettings((x) => ({ ...x, tapWindowMs: v }))}
          />
        )}
        <ChoiceRow
          label={tr('Durata înregistrării după eveniment')}
          value={s.postEventSec}
          options={[5, 10, 15, 30, 60].map((v) => ({ value: v, label: `${v}s` }))}
          onChange={(v) => updateSettings((x) => ({ ...x, postEventSec: v }))}
        />
      </Section>
    </>
  )
}

const setSensors = (patch: Partial<SensorSettings>) => updateSettings((x) => ({ ...x, sensors: { ...x.sensors, ...patch } }))

/** ce senzori are telefonul; null = încă se verifică */
function usePhoneSensors() {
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
  const no = tr(' Telefonul nu are senzorul, funcția stă oprită.')
  return { has, missing, no }
}

function PhoneSensorsSection() {
  useLang()
  const { has } = usePhoneSensors()
  if (!has) return null
  return (
    <Section title={tr('Senzorii telefonului')} folded>
      <Row
        label={tr('Ce are telefonul')}
        hint={[
          ['accel', tr('accelerometru')],
          ['gyro', tr('giroscop')],
          ['mag', tr('magnetometru (busolă)')],
          ['baro', tr('barometru')],
          ['light', tr('senzor de lumină')],
        ]
          .map(([k, l]) => `${has[k] ? '✓' : '✗'} ${l}`)
          .join('\n')}
      />
    </Section>
  )
}

/** Potrivirea telefonului în suport, după orizont. */
function MountSection() {
  useLang()
  const n = useSettings().sensors
  const set = setSensors
  return (
    <Section title={tr('Telefonul în suport')}>
      <ChoiceRow
        label={tr('Nivela de orizont')}
        hint={tr('O linie peste imagine arată orizontul adevărat și cât privește camera în jos, ca să pui telefonul drept în suport. Automat: apare la pornire cu mașina oprită, până salvezi nivelul o dată (sau după ce muți telefonul).')}
        value={n.horizon}
        options={[
          { value: 'auto' as const, label: tr('Automat') },
          { value: 'always' as const, label: tr('Mereu') },
          { value: 'off' as const, label: tr('Niciodată') },
        ]}
        onChange={(horizon) => set({ horizon })}
      />
      <TextButton
        title={tr('Calibrează orizontul acum')}
        onPress={() => {
          requestHorizon()
          Alert.alert(
            tr('Calibrare orizont'),
            tr('Întoarce-te la cameră: apare nivela. Cu mașina oprită pe loc drept, potrivește telefonul în suport până linia e verde, apoi „Salvează nivelul”.'),
          )
        }}
      />
    </Section>
  )
}
