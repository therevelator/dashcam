import * as ScreenOrientation from 'expo-screen-orientation'
import { Dimensions, Platform, type ModalProps } from 'react-native'
import { interfaceOrientation } from '../../modules/dashcam-storage/src'
import type { HeldScreen } from './settings'

/**
 * Orientările pentru orice <Modal>. Pe iOS un Modal fără supportedOrientations e doar portret;
 * dacă aplicația e blocată în landscape (Setări → Ecran și temă, sau telefonul în suport), UIKit nu
 * găsește nicio orientare comună și oprește aplicația (UIApplicationInvalidInterfaceOrientation).
 * Așa crăpa „Vezi călătoria completă”. Pe Android nu contează.
 */
export const ALL_ORIENTATIONS: ModalProps['supportedOrientations'] = [
  'portrait',
  'portrait-upside-down',
  'landscape',
  'landscape-left',
  'landscape-right',
]

/**
 * Blocarea pentru Orientare → Automat.
 * Android: ALL = după senzor, chiar dacă rotirea automată din sistem e oprită (telefonul stă în suport).
 * iOS: ALL include portretul cu susul în jos, pe care expo-screen-orientation îl refuză cu eroare pe
 * iPhone-urile fără buton Home (și pe iPad-urile la fel). Rămânea orientarea dinainte, iar ecranul nu
 * se mai rotea deloc. Acolo folosim DEFAULT: portret și landscape în ambele părți.
 */
export async function autoLock(): Promise<ScreenOrientation.OrientationLock> {
  const { ALL, DEFAULT } = ScreenOrientation.OrientationLock
  if (Platform.OS !== 'ios') return ALL
  return (await ScreenOrientation.supportsOrientationLockAsync(ALL)) ? ALL : DEFAULT
}

const HELD: Partial<Record<ScreenOrientation.Orientation, HeldScreen>> = {
  [ScreenOrientation.Orientation.PORTRAIT_UP]: 'PORTRAIT_UP',
  [ScreenOrientation.Orientation.PORTRAIT_DOWN]: 'PORTRAIT_DOWN',
  [ScreenOrientation.Orientation.LANDSCAPE_LEFT]: 'LANDSCAPE_LEFT',
  [ScreenOrientation.Orientation.LANDSCAPE_RIGHT]: 'LANDSCAPE_RIGHT',
}

/**
 * Cum stă ecranul acum, ca să rămână așa. Pe iPhone întrebăm întâi modulul nostru: expo ghicește partea
 * landscape-ului după telefon (vezi useInterfaceOrientation).
 */
export async function screenNow(): Promise<HeldScreen> {
  const real = Platform.OS === 'ios' ? await interfaceOrientation().catch(() => null) : null
  if (real === 'portrait') return 'PORTRAIT_UP'
  if (real === 'portraitUpsideDown') return 'PORTRAIT_DOWN'
  if (real === 'landscapeLeft') return 'LANDSCAPE_LEFT'
  if (real === 'landscapeRight') return 'LANDSCAPE_RIGHT'
  const known = HELD[await ScreenOrientation.getOrientationAsync()]
  if (known) return known
  const { width, height } = Dimensions.get('window')
  return width > height ? 'LANDSCAPE_RIGHT' : 'PORTRAIT_UP'
}
