import type { ModalProps } from 'react-native'

/**
 * Orientările pentru orice <Modal>. Pe iOS un Modal fără supportedOrientations e doar portret;
 * dacă aplicația e blocată în landscape (Setări → Orientare, sau telefonul în suport), UIKit nu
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
