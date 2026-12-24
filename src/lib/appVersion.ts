import Constants from 'expo-constants'

/** numărul build-ului din GitHub (build.yml); lipsește la compilările locale */
const BUILD = process.env.EXPO_PUBLIC_BUILD

/** „0.1.0 (build 135)”: fără numărul build-ului nu se știe ce APK e instalat */
export const APP_VERSION = `${Constants.expoConfig?.version ?? ''}${BUILD ? ` (build ${BUILD})` : ''}`
