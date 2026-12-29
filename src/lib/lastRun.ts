import { File, Paths } from 'expo-file-system'
import { nativeExitReasons, systemStatus } from '../../modules/dashcam-storage/src'
import { N_, t } from '../i18n'
import { debugLog } from './debugLog'
import { type ExitCause, exitCause } from './exitCause'

/**
 * Semnul de viață: cât aplicația filmează sau păzește, scrie la 30 s ce face. O oprire normală îl șterge;
 * dacă la pornire încă e acolo, a fost întreruptă, iar Android spune de obicei și de ce.
 */
export type Work = 'drive' | 'parking' | 'offroad'
export interface CutRun {
  work: Work
  /** ultimul semn de viață */
  at: number
  cause: ExitCause
}

const file = new File(Paths.document, 'working.json')

export function markWorking(work: Work) {
  try {
    file.writeSync(JSON.stringify({ work, at: Date.now() }))
  } catch {}
}
export function markIdle() {
  try {
    if (file.exists) file.delete()
  } catch {}
}

const EXIT_TEXT: Record<ExitCause, string> = {
  reboot: N_('telefonul s-a oprit sau a repornit'),
  memory: N_('telefonul a rămas fără memorie și a închis aplicația'),
  crash: N_('aplicația s-a oprit dintr-o eroare a ei; trimite-ne logul din Setări'),
  killed: N_('telefonul a închis aplicația, de obicei din economisirea bateriei'),
  user: N_('aplicația a fost închisă din recente sau cu Oprire forțată'),
  permission: N_('s-a schimbat o permisiune a aplicației'),
  update: N_('aplicația s-a actualizat'),
  unknown: N_('nu știm de ce; trimite-ne logul din Setări'),
}
export const exitText = (c: ExitCause) => t(EXIT_TEXT[c])

/** ce făcea aplicația când a fost întreruptă ultima dată; null = s-a oprit normal */
let cut: CutRun | null | undefined
export function cutRun(): CutRun | null {
  if (cut !== undefined) return cut
  cut = null
  try {
    if (file.exists) {
      const { work, at } = JSON.parse(file.textSync())
      const up = systemStatus()?.uptimeMs
      if (typeof at === 'number') cut = { work, at, cause: exitCause(nativeExitReasons(), at, up ? Date.now() - up : null) }
      debugLog('W', 'închideri', `întreruptă în ${work}, ultimul semn ${new Date(at).toString()}: ${cut?.cause}`)
    }
  } catch {}
  markIdle()
  return cut
}
