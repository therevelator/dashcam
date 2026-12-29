import * as ScreenOrientation from 'expo-screen-orientation'
import { NavigationBar } from 'expo-navigation-bar'
import { StatusBar } from 'expo-status-bar'
import * as Location from 'expo-location'
import * as MediaLibrary from 'expo-media-library'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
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
import { getSettings, leaveParking, updateSettings, useSettings } from './src/lib/settings'
import { notify } from './src/lib/events'
import { autoLock } from './src/lib/orientations'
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

type Screen = 'camera' | 'settings' | 'clips' | 'drive' | 'obd' | 'status'

// o dată, înainte de primul ecran: nimic nu pornește singur la deschidere
leaveParking()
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
  const [screen, setScreen] = useState<Screen>('camera')
  useEffect(() => debugLog('D', 'ecran', screen), [screen])
  /** cu ce tab se deschide Clipuri (și ce călătorie, din rezumatul de la final de drum) */
  const [clipsAt, setClipsAt] = useState<{ tab?: ClipsTab; trip?: number; fromMenu?: boolean }>({})
  /** „Navigație” din meniu: ecranul camerei deschide căutarea și stinge cererea */
  const [openNav, setOpenNav] = useState(false)
  const navOpened = useCallback(() => setOpenNav(false), [])
  /** „înapoi” în meniu: închide căutarea / pagina deschisă înainte să iasă din meniu */
  const menuBack = useRef<(() => boolean) | null>(null)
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
    // datele vechi (telemetrie brută) se curăță după setările de retenție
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
  const language = useSettings().language
  // erorile din codul nativ (Kotlin/Swift) vin în limba aleasă
  useEffect(() => setNativeLanguage(lang()), [language])
  useEffect(() => {
    let stop = false
    ;(async () => {
      const { PORTRAIT_UP, LANDSCAPE } = ScreenOrientation.OrientationLock
      const lock = orientation === 'portrait' ? PORTRAIT_UP : orientation === 'landscape' ? LANDSCAPE : await autoLock()
      if (!stop) await ScreenOrientation.lockAsync(lock)
    })().catch((e) => console.warn('Orientare:', e))
    return () => {
      stop = true
    }
  }, [orientation])

  const nav = (t: NavTarget) => {
    if (t === 'trips') {
      setClipsAt({ tab: 'journal' })
      setScreen('clips')
    } else if (t === 'clips') {
      setClipsAt({ tab: 'loop' })
      setScreen('clips')
    } else setScreen(t)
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
      if (screen !== 'camera') {
        setStatusFirstRun(false)
        setScreen('camera')
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [screen, statusFirstRun, clipsAt])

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
              openNav={openNav}
              onNavOpened={navOpened}
              onOpenTrip={(start) => {
                setClipsAt({ tab: 'journal', trip: start })
                setScreen('clips')
              }}
            />
            {screen !== 'camera' && screen !== 'status' && (
              <View style={StyleSheet.absoluteFill}>
                <NavFrame at={screen === 'clips' && isTripsTab(clipsAt.tab) ? 'trips' : screen} onNav={nav}>
                  {screen === 'drive' ? (
                    <DriveScreen onNav={nav} />
                  ) : screen === 'obd' ? (
                    <ObdScreen onNav={nav} />
                  ) : screen === 'settings' ? (
                    <SettingsScreen
                      onBack={() => setScreen('camera')}
                      onOpenStatus={() => setScreen('status')}
                      onOpenObd={() => setScreen('obd')}
                      onOpenDrive={() => nav('drive')}
                      onOpenNav={() => {
                        setOpenNav(true)
                        setScreen('camera')
                      }}
                      onOpenClips={(tab) => {
                        setClipsAt({ tab, fromMenu: true })
                        setScreen('clips')
                      }}
                      backRef={menuBack}
                    />
                  ) : (
                    <ClipsScreen onBack={() => setScreen(clipsAt.fromMenu ? 'settings' : 'camera')} initialTab={clipsAt.tab} openTrip={clipsAt.trip} onTab={(tab) => setClipsAt((c) => ({ tab, fromMenu: c.fromMenu }))} />
                  )}
                </NavFrame>
              </View>
            )}
          </>
        )}
        {/* peste orice, și peste ecranul „IronGate Drive are nevoie de cameră”: de aici se poate da accesul */}
        {screen === 'status' && (
          <View style={StyleSheet.absoluteFill}>
            {statusFirstRun ? (
              <SystemStatusScreen
                firstRun
                onBack={() => {
                  setScreen('camera')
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
        {!setupDone && (
          <SetupScreen
            onDone={() => {
              setScreen('camera')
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
