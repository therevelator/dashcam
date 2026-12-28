import * as ScreenOrientation from 'expo-screen-orientation'
import { NavigationBar } from 'expo-navigation-bar'
import { StatusBar } from 'expo-status-bar'
import * as Location from 'expo-location'
import * as MediaLibrary from 'expo-media-library'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Linking, Modal, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useCameraPermission, useMicrophonePermission, VisionCamera } from 'react-native-vision-camera'
import { colors } from './src/components/ui'
import { StopUndo } from './src/components/StopUndo'
import { Toasts } from './src/components/Toasts'
import { CameraScreen } from './src/screens/CameraScreen'
import { ClipsScreen, type ClipsTab, isTripsTab } from './src/screens/ClipsScreen'
import { SettingsScreen } from './src/screens/SettingsScreen'
import { SystemStatusScreen } from './src/screens/SystemStatusScreen'
import { SetupScreen, setupNeedsCamera } from './src/screens/SetupScreen'
import { LanguageScreen } from './src/screens/LanguageScreen'
import { DriveScreen } from './src/screens/DriveScreen'
import { NavFrame, type NavTarget } from './src/components/NavFrame'
import { ObdScreen } from './src/screens/ObdScreen'
import { TiltFlash } from './src/components/offroad/TiltFlash'
import { OffroadScreen } from './src/screens/OffroadScreen'
import { getSettings, updateSettings, useSettings } from './src/lib/settings'
import { closeFinished, finishedTrail, resetAtLaunch, setOffroad, startBacktrack, startFollow } from './src/lib/offroad'
import type { TrailPoint } from './src/lib/offroadCore'
import { notify } from './src/lib/events'
import { ALL_ORIENTATIONS, autoLock } from './src/lib/orientations'
import { useOffroadState } from './src/hooks/useOffroad'
import { TrailReport } from './src/components/offroad/TrailReport'
import { ensureDirs, finishProtected, healTracks } from './src/lib/storage'
import { cutRun } from './src/lib/lastRun'
import { recoverOpenTrip } from './src/lib/tripRecovery'
import { debugLog } from './src/lib/debugLog'
import { logPreviousExit } from './src/lib/debugLogSend'
import { startRetention } from './src/lib/retention'
import { lang, t as tr, useLang } from './src/i18n'
import { setAutoOpen, setNativeLanguage } from './modules/dashcam-storage/src'
// înregistrează ștampila video (re-encodarea după salvare)
import './src/lib/stamp'

type Screen = 'camera' | 'settings' | 'clips' | 'drive' | 'obd' | 'offroad' | 'status'

// o dată, înainte de primul ecran: nimic nu pornește singur la deschidere
resetAtLaunch()
// ce făcea aplicația când a fost întreruptă: citit înainte să scrie ecranul camerei un semn nou
cutRun()
// drumul rămas neîncheiat (aplicație închisă, baterie moartă) ajunge în Călătorii
recoverOpenTrip()

export default function App() {
  useLang()
  const camera = useCameraPermission()
  const mic = useMicrophonePermission()
  const [asked, setAsked] = useState(false)
  // în configurare permisiunea se cere pe altă cale, iar starea din hook rămâne cea veche
  const camOk = camera.hasPermission || VisionCamera.cameraPermissionStatus === 'authorized'
  const offroad = useSettings().offroad.enabled
  /** Offroad e altă zonă: cât e pornit, ecranul lui ține locul camerei și al panoului de bord */
  const home: Screen = offroad ? 'offroad' : 'camera'
  const [screen, setScreen] = useState<Screen>(home)
  useEffect(() => debugLog('D', 'ecran', screen), [screen])
  const was = useRef(offroad)
  useEffect(() => {
    if (was.current === offroad) return
    was.current = offroad
    if (offroad) setScreen('offroad')
    else setScreen((x) => (x === 'offroad' ? 'camera' : x))
  }, [offroad])
  useOffroadState()
  const finished = finishedTrail()
  /** cu ce tab se deschide Clipuri (și ce călătorie, din rezumatul de la final de drum) */
  const [clipsAt, setClipsAt] = useState<{ tab?: ClipsTab; trip?: number; fromMenu?: boolean }>({})
  /** „Navigație” din meniu: ecranul principal (camera sau Offroad) deschide căutarea și stinge cererea */
  const [openNav, setOpenNav] = useState(false)
  const navOpened = useCallback(() => setOpenNav(false), [])
  /** „înapoi” în meniu: închide căutarea / pagina deschisă înainte să iasă din meniu */
  const menuBack = useRef<(() => boolean) | null>(null)
  /** la fel, pe ecranul Offroad: închide foaia / harta, apoi întreabă dacă închei traseul */
  const offroadBack = useRef<(() => boolean) | null>(null)
  /** configurarea de la prima pornire (sau reluată din Setări): stă peste tot, iar camera pornește sub ea abia la probă */
  const { setupDone, setupStep, autoOpen } = useSettings()
  const camMounted = useRef(!!setupDone)
  if (setupDone || setupNeedsCamera(setupStep)) camMounted.current = true
  useEffect(() => setAutoOpen(!!autoOpen), [autoOpen])
  /** Stare sistem deschisă automat (prima pornire): „Continuă” duce la cameră, nu înapoi în Setări */
  const [statusFirstRun, setStatusFirstRun] = useState(false)
  /** limba se alege o dată, la prima pornire (înaintea permisiunilor), apoi din Setări → Sistem */
  const [langChosen, setLangChosen] = useState(() => !!getSettings().language)

  useEffect(() => {
    ensureDirs()
    // clipurile rămase în buclă după o închidere bruscă: întâi traseul, cât probele sunt încă în memorie, apoi la păstrare
    const cut = cutRun()
    if (cut) healTracks(cut.at - 12 * 3600_000)
    void finishProtected().then((n) => n && notify(n === 1 ? tr('Am pus la păstrare clipul rămas de data trecută') : tr('Am pus la păstrare {n} clipuri rămase de data trecută', { n }), 'save'))
    // datele vechi (telemetrie brută, numere citite, copii Drive) se curăță după setările de retenție
    startRetention()
    void logPreviousExit()
    if (!langChosen || !setupDone) return
    ;(async () => {
      // Toate permisiunile se cer o singură dată, la prima pornire, una după alta (pe Android
      // dialogurile suprapuse se pot pierde). După asta aplicația nu mai cere nimic.
      if (!getSettings().permissionsAsked) {
        await camera.requestPermission().catch(() => false)
        await mic.requestPermission().catch(() => false)
        // iOS: galeria e opțiune (Setări), accesul la Poze se cere abia când o pornești
        if (Platform.OS !== 'ios') await MediaLibrary.requestPermissionsAsync().catch(() => null)
        await Location.requestForegroundPermissionsAsync().catch(() => null)
        updateSettings((s) => ({ ...s, permissionsAsked: true }))
      }
      // notificarea cu „Oprește” cât filmăm în fundal; sistemul întreabă cel mult de două ori, apoi tace
      if (Platform.OS === 'android' && Number(Platform.Version) >= 33) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => null)
      // după dialogurile de permisiuni: o dată, Stare sistem (optimizarea bateriei, GPS, spațiu etc.)
      if (!getSettings().systemStatusSeen) {
        updateSettings((s) => ({ ...s, systemStatusSeen: true }))
        setStatusFirstRun(true)
        setScreen('status')
      }
      setAsked(true)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [langChosen, setupDone])

  // orientarea aleasă în setări; clipurile o urmează, pentru că output-urile camerei folosesc orientarea interfeței
  const orientation = useSettings().orientation
  // pe un traseu Offroad ecranul stă cum era la pornire, orice ar face telefonul
  const { enabled: inOffroad, phoneIn, held: heldScreen } = useSettings().offroad
  const held = inOffroad && phoneIn === 'mount' ? heldScreen : null
  const language = useSettings().language
  // erorile din codul nativ (Kotlin/Swift) vin în limba aleasă
  useEffect(() => setNativeLanguage(lang()), [language])
  useEffect(() => {
    let stop = false
    ;(async () => {
      const { PORTRAIT_UP, LANDSCAPE } = ScreenOrientation.OrientationLock
      const lock = held ? ScreenOrientation.OrientationLock[held] : orientation === 'portrait' ? PORTRAIT_UP : orientation === 'landscape' ? LANDSCAPE : await autoLock()
      if (!stop) await ScreenOrientation.lockAsync(lock)
    })().catch((e) => console.warn('Orientare:', e))
    return () => {
      stop = true
    }
  }, [orientation, held])

  /** Întoarcerea sau urmarea unui traseu salvat, de oriunde: pe ecranul Offroad, cu busola și harta lui. */
  const drive = (go: (pts: readonly TrailPoint[]) => boolean) => (pts: readonly TrailPoint[]) => {
    if (!go(pts)) return notify(tr('Traseul e prea scurt ca să te întorci pe el'), 'error')
    if (!offroad) setOffroad(true)
    closeFinished()
    setScreen('offroad')
  }

  const nav = (t: NavTarget) => {
    if (t === 'trips') {
      setClipsAt({ tab: 'journal' })
      setScreen('clips')
    } else if (t === 'clips') {
      setClipsAt({ tab: 'loop' })
      setScreen('clips')
    } else setScreen(t === 'camera' || t === 'drive' ? (offroad ? 'offroad' : t) : t)
  }

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // configurarea are butonul ei de înapoi
      if (!getSettings().setupDone) return false
      if (screen === 'status' && !statusFirstRun) {
        setScreen('settings')
        return true
      }
      if (screen === 'settings' && menuBack.current?.()) return true
      if (screen === 'clips' && clipsAt.fromMenu) {
        setScreen('settings')
        return true
      }
      if (screen === 'offroad' && offroadBack.current?.()) return true
      if (screen !== home) {
        setStatusFirstRun(false)
        setScreen(home)
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [screen, statusFirstRun, clipsAt, home])

  if (!langChosen)
    return (
      <SafeAreaProvider>
        <StatusBar hidden />
        <LanguageScreen
          onDone={(language) => {
            updateSettings((s) => ({ ...s, language }))
            setLangChosen(true)
          }}
        />
      </SafeAreaProvider>
    )

  return (
    <SafeAreaProvider>
      <StatusBar hidden />
      {/* bara de sistem: transparentă cu iconițe deschise (fără fâșia gri peste conținut), ascunsă pe cameră */}
      <NavigationBar style="dark" hidden={screen === 'camera'} />
      <View style={styles.fill}>
        {!camMounted.current ? null : !camOk ? (
          <View style={styles.center}>
            <Text style={styles.title}>{tr('IronGate Drive are nevoie de cameră')}</Text>
            <Text style={styles.text}>{tr('Fără acces la cameră nu am ce înregistra.')}</Text>
            {asked && (
              <Pressable
                style={styles.btn}
                onPress={() => (camera.canRequestPermission ? camera.requestPermission() : Linking.openSettings())}
              >
                <Text style={styles.btnText}>{camera.canRequestPermission ? tr('Permite accesul') : tr('Deschide setările')}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <>
            {/* Camera rămâne montată și înregistrează și cât timp ești în setări / clipuri */}
            <CameraScreen
              visible={screen === 'camera'}
              onOpenSettings={() => setScreen('settings')}
              onOpenDrive={() => setScreen('drive')}
              onOpenObd={() => setScreen('obd')}
              onOpenOffroad={() => setScreen('offroad')}
              openNav={openNav}
              onNavOpened={navOpened}
              onOpenTrip={(start) => {
                setClipsAt({ tab: 'journal', trip: start })
                setScreen('clips')
              }}
            />
            {screen !== 'camera' && screen !== 'status' && (
              <View style={StyleSheet.absoluteFill}>
                {screen === 'offroad' ? (
                  <OffroadScreen backRef={offroadBack} openNav={openNav} onNavOpened={navOpened} onOpenObd={() => setScreen('obd')} onOpenSettings={() => setScreen('settings')} />
                ) : (
                  <NavFrame at={screen === 'clips' && isTripsTab(clipsAt.tab) ? 'trips' : screen} onNav={nav}>
                    {screen === 'drive' ? (
                      <DriveScreen onNav={nav} />
                    ) : screen === 'obd' ? (
                      <ObdScreen onNav={nav} />
                    ) : screen === 'settings' ? (
                      <SettingsScreen
                        onBack={() => setScreen(home)}
                        onOpenStatus={() => setScreen('status')}
                        onOpenObd={() => setScreen('obd')}
                        onOpenDrive={() => nav('drive')}
                        onOpenNav={() => {
                          setOpenNav(true)
                          setScreen(home)
                        }}
                        onOpenOffroad={() => setScreen('offroad')}
                        onOpenClips={(tab) => {
                          setClipsAt({ tab, fromMenu: true })
                          setScreen('clips')
                        }}
                        backRef={menuBack}
                      />
                    ) : (
                      <ClipsScreen onBack={() => setScreen(clipsAt.fromMenu ? 'settings' : home)} initialTab={clipsAt.tab} openTrip={clipsAt.trip} onTab={(tab) => setClipsAt((c) => ({ tab, fromMenu: c.fromMenu }))} onBacktrack={drive(startBacktrack)} onFollow={drive(startFollow)} />
                    )}
                  </NavFrame>
                )}
              </View>
            )}
          </>
        )}
        <TiltFlash />
        {/* peste orice, și peste ecranul „IronGate Drive are nevoie de cameră”: de aici se poate da accesul */}
        {screen === 'status' && (
          <View style={StyleSheet.absoluteFill}>
            {statusFirstRun ? (
              <SystemStatusScreen
                firstRun
                onBack={() => {
                  setScreen(home)
                  setStatusFirstRun(false)
                }}
              />
            ) : (
              <NavFrame at="settings" onNav={nav}>
                <SystemStatusScreen firstRun={false} onBack={() => setScreen('settings')} />
              </NavFrame>
            )}
          </View>
        )}
        {/* Finish: rezumatul complet al traseului, peste ce ecran urmează */}
        <Modal visible={!!finished} animationType="slide" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={closeFinished}>
          {finished && <TrailReport fresh start={finished.start} end={finished.end} onClose={closeFinished} onBack={drive(startBacktrack)} />}
        </Modal>
        {!setupDone && (
          <SetupScreen
            onDone={() => {
              setScreen(home)
              setAsked(true)
            }}
          />
        )}
        <StopUndo />
        <Toasts />
      </View>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: colors.bg },
  title: { color: colors.text, fontSize: 22, fontWeight: '700', marginBottom: 8 },
  text: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  btn: { marginTop: 20, backgroundColor: colors.accent, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
})
