import * as Battery from 'expo-battery'
import { Paths } from 'expo-file-system'
import * as Location from 'expo-location'
import { Linking, PermissionsAndroid, Platform } from 'react-native'
import { VisionCamera } from 'react-native-vision-camera'
import { openSystemSetting, systemStatus } from '../../modules/dashcam-storage/src'
import { getSettings } from './settings'
import { formatBytes, sdProblem, sdVolume } from './storage'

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
      title: 'Cameră',
      why: 'Fără acces la cameră nu se poate înregistra nimic.',
      status: cam.granted ? 'Acces permis' : 'Acces refuzat',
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
      title: 'Microfon',
      why: 'Sunetul din mașină în clipuri (setat pe fiecare mod).',
      status: mic.granted ? 'Acces permis' : wantsAudio ? 'Acces refuzat: clipurile se salvează fără sunet' : 'Acces refuzat (niciun mod nu înregistrează sunet)',
      level: mic.granted ? 'ok' : wantsAudio ? 'warn' : 'info',
      fix: mic.granted ? undefined : mic.fix,
    })
  } catch {}

  // ---- locație ----
  try {
    const p = await Location.getForegroundPermissionsAsync()
    const granted = p.granted
    out.push({
      id: 'location',
      title: 'Locație',
      why: 'Viteza, traseul călătoriei, limitele de viteză și ștampila de pe video.',
      status: granted
        ? Platform.OS === 'ios' && p.ios?.accuracy === 'reduced'
          ? 'Permisă, dar cu locație aproximativă: viteza și traseul nu sunt exacte'
          : 'Acces permis'
        : 'Acces refuzat',
      level: granted ? (p.ios?.accuracy === 'reduced' ? 'warn' : 'ok') : 'bad',
      hint: Platform.OS === 'ios' && granted && p.ios?.accuracy === 'reduced' ? 'Setări → DashCam → Localizare → Locație precisă' : undefined,
      fix:
        granted && p.ios?.accuracy !== 'reduced'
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
      title: 'GPS',
      why: 'Fără GPS pornit nu există viteză, traseu sau ștampilă cu poziția.',
      status: on ? 'Pornit' : 'Oprit',
      level: on ? 'ok' : 'bad',
      hint: !on && !isAndroid ? 'Setări → Confidențialitate și securitate → Servicii de localizare' : undefined,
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
      title: 'Optimizarea bateriei',
      why: 'Cu optimizarea pornită, Android poate opri camera, GPS-ul sau Live-ul când ecranul se stinge sau aplicația trece în fundal.',
      status: restricted
        ? 'Aplicația e „Restricționată” în fundal'
        : optimized
          ? 'Pornită pentru DashCam'
          : 'Exclusă (nu se optimizează)',
      level: restricted || optimized ? 'bad' : 'ok',
      hint: restricted
        ? 'Informații aplicație → Baterie → Nerestricționat'
        : samsung
          ? 'Pe Samsung, și: Setări → Îngrijire dispozitiv → Baterie → Limite utilizare în fundal → DashCam la „Aplicații care nu intră niciodată în repaus”.'
          : undefined,
      fix: restricted ? () => openAndroid('app') : optimized ? () => openAndroid('battery') : undefined,
    })
  }

  // ---- economisirea energiei ----
  try {
    const low = sys ? !!sys.powerSaveMode : await Battery.isLowPowerModeEnabledAsync()
    out.push({
      id: 'powerSave',
      title: isAndroid ? 'Economisire energie' : 'Mod consum redus',
      why: isAndroid
        ? 'Când e pornită, sistemul rărește GPS-ul în fundal și poate limita procesorul (cadre pierdute).'
        : 'Când e pornit, iOS poate limita procesorul și actualizările în fundal.',
      status: low ? 'Pornită' : 'Oprită',
      level: low ? 'warn' : 'ok',
      hint: low && !isAndroid ? 'Setări → Baterie → Mod consum redus (sau din Centrul de control)' : undefined,
      fix: low && isAndroid ? () => openAndroid('powerSave') : undefined,
    })
  } catch {}

  // ---- Android: afișare peste alte aplicații ----
  if (sys && sys.canDrawOverlays !== null) {
    const ok = !!sys.canDrawOverlays
    out.push({
      id: 'overlay',
      title: 'Afișare peste alte aplicații',
      why: 'Permite aplicației să revină singură în prim-plan (pornire automată, widget) și ajută la stabilitatea înregistrării continue în fundal.',
      status: ok ? 'Permisă' : 'Nepermisă',
      level: ok ? 'ok' : 'warn',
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
        title: 'Notificări',
        why: 'Notificarea de prim-plan ține Live-ul pornit în fundal și arată că aplicația rulează.',
        status: ok ? 'Permise' : 'Oprite',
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
      title: 'Spațiu liber',
      why: 'Cu spațiu puțin, bucla șterge des clipurile vechi și salvările pot eșua.',
      status: `${formatBytes(free)} liber${sd ? ' pe card' : ' în telefon'}${level === 'ok' ? '' : ' (minim setat: ' + formatBytes(min) + ')'}`,
      level,
      hint: level === 'ok' ? undefined : 'Clipuri → ștergerea clipurilor vechi, sau Setări → Stocare → card SD',
      fix: level !== 'ok' && isAndroid ? () => openAndroid('storage') : undefined,
    })
  } catch {}

  // ---- Android: card SD (doar dacă există sau e ales) ----
  if (isAndroid) {
    try {
      const sd = sdVolume()
      const problem = sdProblem()
      const chosen = s.storageLocation === 'sd'
      if (sd || problem || chosen) {
        out.push({
          id: 'sd',
          title: 'Card SD',
          why: 'Clipurile pe card nu ocupă memoria telefonului.',
          status: chosen
            ? sd
              ? `Clipurile se scriu pe card (${formatBytes(sd.freeBytes)} liber)`
              : `Cardul ales lipsește${problem ? ` (${problem})` : ''}: clipurile se scriu în telefon`
            : problem
              ? `Card detectat, dar nu se poate scrie: ${problem}`
              : `Card disponibil (${formatBytes(sd!.freeBytes)} liber); clipurile se scriu în telefon`,
          level: chosen ? (sd ? 'ok' : 'bad') : problem ? 'warn' : 'info',
          hint: chosen ? undefined : sd ? 'Se poate alege în Setări → Stocare' : undefined,
        })
      }
    } catch {}
  }

  return out
}

/** Câte verificări afectează înregistrarea (roșii). */
export const countBad = (list: SystemCheck[]) => list.filter((c) => c.level === 'bad').length
