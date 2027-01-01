import * as Battery from 'expo-battery'
import { Paths } from 'expo-file-system'
import * as Location from 'expo-location'
import { Linking, PermissionsAndroid, Platform } from 'react-native'
import { VisionCamera } from 'react-native-vision-camera'
import { openSystemSetting, systemStatus } from '../../modules/dashcam-storage/src'
import { getSettings } from './settings'
import { cutRun, exitText } from './lastRun'
import { formatBytes, keptTooMuch, sdProblem, sdVolume } from './storage'
import { t } from '../i18n'

/**
 * Ecranul „Stare sistem”: verificările care pot opri sau strica înregistrarea, fiecare cu
 * acțiunea care deschide direct setarea potrivită. Pe iOS apar doar cele care se aplică.
 */

/** ok = verde; warn = recomandat; bad = afectează înregistrarea; info = doar de știut */
export type CheckLevel = 'ok' | 'warn' | 'bad' | 'info'

export interface SystemCheck {
  id: string
  title: string
  /** de ce contează */
  why: string
  /** starea de acum, pe scurt */
  status: string
  level: CheckLevel
  /** pașii manuali, când nu există o pagină de sistem care să se deschidă direct */
  hint?: string
  /** butonul „Rezolvă”; lipsește când nu e nimic de făcut */
  fix?: () => Promise<unknown> | unknown
}

/** sub atât peste minimul setat, bucla șterge des clipurile vechi (la fel ca avertizarea de la pornire) */
const LOW_SPACE_EXTRA = 1.5 * 1024 ** 3

const isAndroid = Platform.OS === 'android'
const openAppSettings = () => Linking.openSettings().catch(() => {})
/** pagina de sistem pe Android; dacă telefonul nu o are, setările aplicației */
const openAndroid = (kind: Parameters<typeof openSystemSetting>[0]) => {
  if (!openSystemSetting(kind)) openAppSettings()
}

async function permissionCheck(
  get: () => string,
  request: () => Promise<boolean>,
): Promise<{ granted: boolean; fix: () => Promise<unknown> }> {
  const st = get()
  return {
    granted: st === 'authorized',
    // „not-determined” = dialogul de sistem mai poate apărea; altfel doar din setările aplicației
    fix: st === 'not-determined' ? () => request().catch(() => false) : openAppSettings,
  }
}

export async function checkSystem(): Promise<SystemCheck[]> {
  const out: SystemCheck[] = []
  const s = getSettings()
  const sys = isAndroid ? systemStatus() : null

  // ---- cameră ----
  try {
    const cam = await permissionCheck(
      () => VisionCamera.cameraPermissionStatus,
      () => VisionCamera.requestCameraPermission(),
    )
    out.push({
      id: 'camera',
      title: t('Cameră'),
      why: t('Fără acces la cameră nu se poate înregistra nimic.'),
      status: cam.granted ? t('Acces permis') : t('Acces refuzat'),
      level: cam.granted ? 'ok' : 'bad',
      fix: cam.granted ? undefined : cam.fix,
    })
  } catch {}

  // ---- microfon (contează doar dacă un mod înregistrează sunet) ----
  try {
    const wantsAudio = s.modes.some((m) => m.recordAudio)
    const mic = await permissionCheck(
      () => VisionCamera.microphonePermissionStatus,
      () => VisionCamera.requestMicrophonePermission(),
    )
    out.push({
      id: 'mic',
      title: t('Microfon'),
      why: t('Sunetul din mașină în clipuri (setat pe fiecare mod).'),
      status: mic.granted ? t('Acces permis') : wantsAudio ? t('Acces refuzat: clipurile se salvează fără sunet') : t('Acces refuzat (niciun mod nu înregistrează sunet)'),
      level: mic.granted ? 'ok' : wantsAudio ? 'warn' : 'info',
      fix: mic.granted ? undefined : mic.fix,
    })
  } catch {}

  // ---- locație ----
  try {
    const p = await Location.getForegroundPermissionsAsync()
    const granted = p.granted
    const rough = p.ios?.accuracy === 'reduced' || p.android?.accuracy === 'coarse'
    out.push({
      id: 'location',
      title: t('Locație'),
      why: t('Viteza, traseul călătoriei, limitele de viteză și ștampila de pe video.'),
      status: granted
        ? rough
          ? t('Permisă, dar cu locație aproximativă: viteza și traseul nu sunt exacte')
          : t('Acces permis')
        : t('Acces refuzat'),
      level: granted ? (rough ? 'warn' : 'ok') : 'bad',
      hint: !granted || !rough ? undefined : isAndroid ? t('Informații aplicație → Permisiuni → Locație → Folosește locația exactă') : t('Setări → IronGate Drive → Localizare → Locație precisă'),
      fix:
        granted && !rough
          ? undefined
          : p.canAskAgain && !granted
            ? () => Location.requestForegroundPermissionsAsync().catch(() => null)
            : openAppSettings,
    })
  } catch {}

  // ---- GPS pornit ----
  try {
    const on = sys?.gpsEnabled ?? (await Location.hasServicesEnabledAsync())
    out.push({
      id: 'gps',
      title: t('GPS'),
      why: t('Fără GPS pornit nu există viteză, traseu sau ștampilă cu poziția.'),
      status: on ? t('Pornit') : t('Oprit'),
      level: on ? 'ok' : 'bad',
      hint: !on && !isAndroid ? t('Setări → Confidențialitate și securitate → Servicii de localizare') : undefined,
      fix: on
        ? undefined
        : isAndroid
          ? // dialogul Google „Porniți locația?”; dacă nu există pe telefon, pagina de locație
            () => Location.enableNetworkProviderAsync().catch(() => openAndroid('location'))
          : undefined,
    })
  } catch {}

  // ---- Android: optimizarea bateriei + restricția din fundal ----
  if (sys) {
    const restricted = !!sys.backgroundRestricted
    const optimized = sys.ignoringBatteryOptimizations === false
    const samsung = /samsung/i.test(sys.manufacturer || '')
    out.push({
      id: 'battery',
      title: t('Optimizarea bateriei'),
      why: t('Cu optimizarea pornită, Android poate opri camera, GPS-ul sau Live-ul când ecranul se stinge sau aplicația trece în fundal.'),
      status: restricted
        ? t('Aplicația e „Restricționată” în fundal')
        : optimized
          ? t('Pornită pentru IronGate Drive')
          : t('Exclusă (nu se optimizează)'),
      level: restricted || optimized ? 'bad' : 'ok',
      hint: restricted
        ? t('Informații aplicație → Baterie → Nerestricționat')
        : [
            optimized && t('În lista care se deschide alege „Toate aplicațiile”, caută IronGate Drive, apoi „Nu se optimizează”.'),
            samsung &&
              t('Pe Samsung, și: Setări → Îngrijire dispozitiv → Baterie → Limite utilizare în fundal → IronGate Drive la „Aplicații care nu intră niciodată în repaus”.'),
          ]
            .filter(Boolean)
            .join('\n') || undefined,
      fix: restricted ? () => openAndroid('app') : optimized ? () => openAndroid('battery') : undefined,
    })
  }

  // ---- economisirea energiei ----
  try {
    const low = sys ? !!sys.powerSaveMode : await Battery.isLowPowerModeEnabledAsync()
    out.push({
      id: 'powerSave',
      title: isAndroid ? t('Economisire energie') : t('Mod consum redus'),
      why: isAndroid
        ? t('Când e pornită, sistemul rărește GPS-ul în fundal și poate limita procesorul (cadre pierdute).')
        : t('Când e pornit, iOS poate limita procesorul și actualizările în fundal.'),
      status: low ? t('Pornită') : t('Oprită'),
      level: low ? 'warn' : 'ok',
      hint: low && !isAndroid ? t('Setări → Baterie → Mod consum redus (sau din Centrul de control)') : undefined,
      fix: low && isAndroid ? () => openAndroid('powerSave') : undefined,
    })
  } catch {}

  // ---- Android: afișare peste alte aplicații ----
  if (sys && sys.canDrawOverlays !== null) {
    const ok = !!sys.canDrawOverlays
    out.push({
      id: 'overlay',
      title: t('Afișare peste alte aplicații'),
      why: t('Lasă aplicația să se deschidă singură la încărcător sau după repornirea telefonului (Setări → Sistem).'),
      status: ok ? t('Permisă') : t('Nepermisă'),
      // fără deschiderea la încărcător nimeni n-are nevoie de ea
      level: ok ? 'ok' : s.autoOpen ? 'warn' : 'info',
      fix: ok ? undefined : () => openAndroid('overlay'),
    })
  }

  // ---- Android 13+: notificări ----
  if (isAndroid && (sys?.sdk ?? (Platform.Version as number)) >= 33) {
    try {
      const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      const ok = await PermissionsAndroid.check(perm)
      out.push({
        id: 'notifications',
        title: t('Notificări'),
        why: t('Notificarea permanentă arată că filmarea, Parcarea sau Live-ul merg în fundal și are butonul de oprire.'),
        status: ok ? t('Permise') : t('Oprite'),
        level: ok ? 'ok' : 'warn',
        fix: ok
          ? undefined
          : async () => {
              const r = await PermissionsAndroid.request(perm).catch(() => null)
              if (r !== PermissionsAndroid.RESULTS.GRANTED) openAndroid('notifications')
            },
      })
    } catch {}
  }

  // ---- spațiu liber ----
  try {
    const sd = s.storageLocation === 'sd' ? sdVolume() : undefined
    const free = sd ? sd.freeBytes : Paths.availableDiskSpace
    const min = Math.max(0.5, s.minFreeGb || 0) * 1024 ** 3
    const level: CheckLevel = free < min ? 'bad' : free < min + LOW_SPACE_EXTRA ? 'warn' : 'ok'
    out.push({
      id: 'space',
      title: t('Spațiu liber'),
      why: t('Cu spațiu puțin, bucla șterge des clipurile vechi și salvările pot eșua.'),
      status: t('{0} liber{1}{2}', { 0: formatBytes(free), 1: sd ? t(' pe card') : t(' în telefon'), 2: level === 'ok' ? '' : t(' (minim setat: ') + formatBytes(min) + ')' }),
      level,
      hint: level === 'ok' ? undefined : t('Clipuri → ștergerea clipurilor vechi, sau Setări → Stocare → card SD'),
      fix: level !== 'ok' && isAndroid ? () => openAndroid('storage') : undefined,
    })
  } catch {}

  // ---- clipurile care nu se șterg singure ----
  try {
    const kept = keptTooMuch()
    if (kept)
      out.push({
        id: 'kept',
        title: t('Impact și Salvate'),
        why: t('Nu se șterg niciodată singure, iar bucla rămâne cu tot mai puțin loc.'),
        status: t('Ocupă {0}, peste jumătate din loc', { 0: formatBytes(kept) }),
        level: 'warn',
        hint: t('Clipuri → Impact și Salvate: șterge ce nu îți mai trebuie'),
      })
  } catch {}

  // ---- ultima întrerupere ----
  const cut = cutRun()
  if (cut)
    out.push({
      id: 'cut',
      title: t('Ultima întrerupere'),
      why: t('Aplicația s-a închis cât lucra, nu ai oprit-o tu.'),
      status: `${new Date(cut.at).toLocaleString()}: ${exitText(cut.cause)}`,
      level: 'warn',
      fix: isAndroid && cut.cause === 'killed' ? () => openAndroid('battery') : undefined,
    })

  // ---- Android: card SD (doar dacă există sau e ales) ----
  if (isAndroid) {
    try {
      const sd = sdVolume()
      const problem = sdProblem()
      const chosen = s.storageLocation === 'sd'
      if (sd || problem || chosen) {
        out.push({
          id: 'sd',
          title: t('Card SD'),
          why: t('Clipurile pe card nu ocupă memoria telefonului.'),
          status: chosen
            ? sd
              ? t('Clipurile se scriu pe card ({0} liber)', { 0: formatBytes(sd.freeBytes) })
              : t('Cardul ales lipsește{0}: clipurile se scriu în telefon', { 0: problem ? ` (${problem})` : '' })
            : problem
              ? t('Card detectat, dar nu se poate scrie: {problem}', { problem })
              : t('Card disponibil ({0} liber); clipurile se scriu în telefon', { 0: formatBytes(sd!.freeBytes) }),
          level: chosen ? (sd ? 'ok' : 'bad') : problem ? 'warn' : 'info',
          hint: chosen ? undefined : sd ? t('Se poate alege în Setări → Stocare') : undefined,
        })
      }
    } catch {}
  }

  return out
}

/** Câte verificări afectează înregistrarea (roșii). */
export const countBad = (list: SystemCheck[]) => list.filter((c) => c.level === 'bad').length
