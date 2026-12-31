import { Platform } from 'react-native'
import { t } from '../i18n'

/**
 * Versiunea de Android a telefonului (API level), null pe iOS.
 * Aplicația merge de la Android 7 (API 24), dar pe telefoanele vechi funcțiile grele
 * (analiză de cadre, re-encodare video) pornesc oprite implicit.
 */
export const ANDROID_API: number | null = Platform.OS === 'android' ? Number(Platform.Version) : null

/** sub Android 10: telefoane vechi, funcțiile grele sunt oprite implicit */
export const HEAVY_FEATURES_MIN_API = 29

export const IS_OLD_ANDROID = ANDROID_API !== null && ANDROID_API < HEAVY_FEATURES_MIN_API

/** Versiunea majoră de iOS (ex. 17), null pe Android. */
export const IOS_MAJOR: number | null =
  Platform.OS === 'ios' ? parseInt(String(Platform.Version).split('.')[0] ?? '0', 10) || null : null

/** Sub iOS 15 (sau dispozitive vechi fără Neural Engine / RAM suficient): funcțiile grele live sunt dezactivate */
export const HEAVY_FEATURES_MIN_IOS = 15
export const IS_OLD_IOS = IOS_MAJOR !== null && IOS_MAJOR < HEAVY_FEATURES_MIN_IOS

export const IS_LEGACY_DEVICE = IS_OLD_ANDROID || IS_OLD_IOS

/**
 * LiteRT (TFLite) din build-ul nostru cere Android 8 (API 26): libtensorflowlite_jni.so folosește
 * strtod_l din libc-ul de Android 8, iar pe Android 7 biblioteca nu se poate încărca deloc.
 * Sub Android 8: fără recunoașterea semnelor, iar blur-ul pe numere merge doar cu OCR (ML Kit).
 */
export const TFLITE_SUPPORTED = ANDROID_API === null || ANDROID_API >= 26

/**
 * Recunoașterea semnelor merge de la Android 8 (vezi TFLITE_SUPPORTED);
 * pe telefoanele sub Android 10 analizăm mai rar (vezi useSignRecognizer), ca să nu se încingă.
 */
export const SIGNS_SUPPORTED = TFLITE_SUPPORTED

const ANDROID_NAMES: Record<number, string> = {
  24: '7.0',
  25: '7.1',
  26: '8.0',
  27: '8.1',
  28: '9',
  29: '10',
  30: '11',
  31: '12',
  32: '12L',
  33: '13',
  34: '14',
  35: '15',
  36: '16',
}

/** „Android 7.1” etc. */
export const androidVersionLabel = (api: number | null = ANDROID_API) =>
  api === null ? (IOS_MAJOR ? `iOS ${IOS_MAJOR}` : 'iOS') : t('Android {0}', { 0: ANDROID_NAMES[api] ?? t('(API {api})', { api }) })

export interface DeviceCapabilities {
  platform: 'android' | 'ios'
  osLabel: string
  isLegacy: boolean
  coreRecording: { supported: true }
  liveBlur: { supported: boolean; mode: 'live-fast' | 'export-strict' | 'disabled'; reason: string | null }
  exportBlur: { supported: boolean; backend: 'litert-gpu' | 'coreml-metal' | 'ocr-fallback' | 'disabled'; reason: string | null }
  liveTsr: { supported: boolean; intervalMs: number; reason: string | null }
  multiCamera: { supported: boolean; reason: string | null }
}

/**
 * Capabilitățile dispozitivului pentru feature gating (fără blocarea aplicației).
 * Pe telefoanele vechi (ex. Note 8 / Android < 10 sau iOS < 15 / RAM mic), funcțiile grele
 * (blur live, TSR live rapid, multi-camera) sunt dezactivate sau trecute în fallback la export,
 * păstrând înregistrarea în buclă + telemetria + Telegram active.
 */
export function getDeviceCapabilities(opts?: {
  totalRamMb?: number | null
  dualUnsupportedReason?: string | null
}): DeviceCapabilities {
  const lowRam = opts?.totalRamMb != null && opts.totalRamMb > 0 && opts.totalRamMb < 3500
  const legacy = IS_LEGACY_DEVICE || lowRam

  const liveBlurReason = IS_OLD_ANDROID
    ? t('Dezactivat pe Android sub 10 pentru stabilitatea înregistrării; disponibil la export.')
    : IS_OLD_IOS || lowRam
      ? t('Dezactivat pe dispozitive vechi / RAM redus; disponibil la export.')
      : null

  const exportBlurBackend: DeviceCapabilities['exportBlur']['backend'] =
    Platform.OS === 'ios'
      ? IS_OLD_IOS
        ? 'disabled'
        : 'coreml-metal'
      : TFLITE_SUPPORTED
        ? 'litert-gpu'
        : 'ocr-fallback'

  const exportBlurReason =
    exportBlurBackend === 'disabled'
      ? t('Blur-ul video necesită iOS 15+ cu Metal / Core ML.')
      : exportBlurBackend === 'ocr-fallback'
        ? t('Pe Android 7 blur-ul folosește doar OCR (fără model TFLite).')
        : null

  const liveTsrSupported = SIGNS_SUPPORTED && !IS_OLD_IOS
  const liveTsrReason = !SIGNS_SUPPORTED
    ? t('Recunoașterea semnelor cere Android 8 sau mai nou')
    : IS_OLD_IOS
      ? t('Recunoașterea semnelor live cere iOS 15+.')
      : legacy
        ? t('Ritm redus pe dispozitiv vechi pentru protecție termică.')
        : null

  const multiReason =
    opts?.dualUnsupportedReason ??
    (IS_OLD_ANDROID ? t('Multi-camera necesită Android 10+ și suport hardware.') : null)

  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    osLabel: androidVersionLabel(),
    isLegacy: legacy,
    coreRecording: { supported: true },
    liveBlur: {
      supported: !legacy,
      mode: legacy ? 'export-strict' : 'live-fast',
      reason: liveBlurReason,
    },
    exportBlur: {
      supported: exportBlurBackend !== 'disabled',
      backend: exportBlurBackend,
      reason: exportBlurReason,
    },
    liveTsr: {
      supported: liveTsrSupported,
      intervalMs: legacy ? 600 : 330,
      reason: liveTsrReason,
    },
    multiCamera: {
      supported: !multiReason,
      reason: multiReason,
    },
  }
}

/**
 * Build de test (CI: IronGateDrive-test.apk, EXPO_PUBLIC_DEV_TOOLS=1): are Developer mode în Setări.
 * În APK-ul public variabila lipsește, deci Developer mode nu există deloc (nici ascuns).
 */
export const DEV_TOOLS = process.env.EXPO_PUBLIC_DEV_TOOLS === '1'

/**
 * Versiunea pentru Google Play (CI: IronGateDrive-play.aab, EXPO_PUBLIC_PLAY=1). Fără modul Supraveghere: Play interzice
 * urmărirea altui adult, chiar cu acordul lui (docs/play-store.md). APK-ul din GitHub îl are.
 */
export const PLAY = process.env.EXPO_PUBLIC_PLAY === '1'
