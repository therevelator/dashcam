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
  api === null ? 'iOS' : t('Android {0}', { 0: ANDROID_NAMES[api] ?? t('(API {api})', { api }) })

/**
 * Build de test (CI: DashCam-test.apk, EXPO_PUBLIC_DEV_TOOLS=1): are Developer mode în Setări.
 * În APK-ul public variabila lipsește, deci Developer mode nu există deloc (nici ascuns).
 */
export const DEV_TOOLS = process.env.EXPO_PUBLIC_DEV_TOOLS === '1'
