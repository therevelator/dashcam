import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'

import { nativeShareAvailable, nativeShareFile } from '../../modules/dashcam-storage/src'
import { t } from '../i18n'
import { toPath } from './storage-paths'

export interface ShareOptions {
  mimeType?: string
  UTI?: string
  dialogTitle?: string
}

/**
 * Mesajul util dintr-o eroare de modul nativ. Expo le împachetează ca
 * „Call to function 'X.y' has been rejected.\n→ Caused by: <cauza>”, iar în toast
 * se vedea doar începutul; păstrăm doar cauza.
 */
export function errorText(e: unknown): string {
  const raw = String((e as Error)?.message ?? e ?? '')
  const caused = raw.match(/Caused by:\s*([\s\S]+)/)
  // în build-urile de release numele clasei e scurtat („za2: Camera is closed.”) și nu spune nimic
  const msg = (caused ? caused[1] : raw).split('\n')[0].trim().replace(/^[a-z]{1,3}\d{0,3}: /, '')
  return msg || raw.trim() || t('eroare necunoscută')
}

/**
 * Deschide foaia de partajare pentru un fișier local.
 * Android: modulul nostru (FileProvider propriu, merge și cu clipuri de pe cardul SD, fără copie,
 * fără blocajul „Another share request is being processed” din expo-sharing). iOS: expo-sharing.
 */
export async function shareFile(uri: string, opts: ShareOptions = {}): Promise<void> {
  if (Platform.OS === 'android' && nativeShareAvailable()) {
    try {
      await nativeShareFile(toPath(uri), opts.mimeType ?? null, opts.dialogTitle ?? null)
    } catch (e) {
      throw new Error(errorText(e))
    }
    return
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error(t('Partajarea nu e disponibilă pe telefon'))
  try {
    await Sharing.shareAsync(uri, opts)
  } catch (e) {
    throw new Error(errorText(e))
  }
}
