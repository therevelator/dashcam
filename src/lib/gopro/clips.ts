import { File, Paths } from 'expo-file-system'
import type { OwnClip } from './card'

/** Filmările de pe cardul GoPro pornite de aplicație: doar pe ele le șterge bucla. */
const FILE = new File(Paths.document, 'gopro-clips.json')

export function loadOwn(): OwnClip[] {
  try {
    if (!FILE.exists) return []
    const x = JSON.parse(FILE.textSync()) as unknown
    return Array.isArray(x) ? (x as OwnClip[]) : []
  } catch {
    // fără evidență nu ștergem nimic singuri
    return []
  }
}

export function saveOwn(own: readonly OwnClip[]) {
  try {
    FILE.writeSync(JSON.stringify(own))
  } catch (e) {
    console.warn('GoPro: evidența filmărilor nu s-a salvat', e)
  }
}
