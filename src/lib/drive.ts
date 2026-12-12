import { Platform } from 'react-native'
import { localServerAvailable, shareToDrive } from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { toPath } from './storage'

/**
 * Urcare în Google Drive prin aplicația Drive de pe telefon: utilizatorul alege contul și folderul
 * și confirmă. Fără OAuth / proiect Google Cloud și fără nimic automat în fundal.
 */
export const driveAvailable = () => Platform.OS === 'android' && localServerAvailable()

/** true = s-a deschis Drive; false = nu se poate (atunci cine cheamă cade pe partajarea obișnuită) */
export async function uploadToDrive(uris: string[], mime: string): Promise<boolean> {
  const err = shareToDrive(uris.map(toPath), mime)
  if (err === undefined) return false
  if (err) {
    notify(`Drive: ${err}. Deschid partajarea obișnuită.`, 'error')
    return false
  }
  return true
}
