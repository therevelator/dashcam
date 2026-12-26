import * as ScreenOrientation from 'expo-screen-orientation'
import { Platform, type ModalProps } from 'react-native'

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
