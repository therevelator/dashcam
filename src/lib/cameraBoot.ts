import { File, Paths } from 'expo-file-system'
import { getSettings, updateMode } from './settings'

/**
 * Pază la pornirea camerei. Înainte să legăm o cameră aleasă de mână (lentilă anume, față, față +
 * spate), scriem aici ce încercăm; ștergem fișierul după ce camera a mers câteva secunde sau când
 * aplicația trece în fundal. Dacă la pornirea aplicației fișierul e încă acolo, data trecută
 * aplicația a murit chiar pe camera asta (crash nativ, pe care JS nu-l poate prinde), așa că o
 * dată revenim la camera implicită din spate, în loc să crăpăm la fiecare pornire.
 */
const file = new File(Paths.document, 'camera-boot.json')

interface Marker {
  modeId: string
  cameraKey: string
  at: number
}

let recovered: string | null = null

try {
  if (file.exists) {
    const m = JSON.parse(file.textSync()) as Marker
    try {
      file.delete()
    } catch {}
    const mode = getSettings().modes.find((x) => x.id === m.modeId)
    if (mode && m.cameraKey && mode.cameraKey === m.cameraKey) {
      updateMode(m.modeId, { cameraKey: '' })
      recovered = m.cameraKey
    }
  }
} catch {
  try {
    file.delete()
  } catch {}
}

/** cheia camerei la care am renunțat la pornire (o singură dată), pentru mesajul de pe ecran */
export function takeRecoveredCamera(): string | null {
  const r = recovered
  recovered = null
  return r
}

export function armCameraBoot(modeId: string, cameraKey: string) {
  // camera implicită nu are la ce reveni
  if (!cameraKey) return clearCameraBoot()
  try {
    file.writeSync(JSON.stringify({ modeId, cameraKey, at: Date.now() } satisfies Marker))
  } catch {}
}

export function clearCameraBoot() {
  try {
    if (file.exists) file.delete()
  } catch {}
}
