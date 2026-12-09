import { File, Paths } from 'expo-file-system'
import { stampAvailable, stampVideo } from '../../modules/dashcam-storage/src'
import { notify } from './events'
import { getSettings } from './settings'
import { registerStamper } from './storage'
import { toPath, toUri } from './storage-paths'
import { readTrack } from './track'

/**
 * Ștampila arsă în clip: dată, oră, viteză și coordonate, câte o linie pe secundă, din traseul
 * GPS salvat lângă clip. VisionCamera nu poate desena peste înregistrare în timp real, așa că
 * re-encodăm clipul imediat după ce e salvat (Media3 pe Android, AVFoundation pe iOS).
 * Clipul original e înlocuit doar dacă re-encodarea a reușit.
 */
async function stampClip(path: string, label: string): Promise<boolean> {
  if (!stampAvailable()) return false
  const track = readTrack(path)
  if (!track) return false
  const start = track.start
  const signs = getSettings().signs.inStamp ? track.signs ?? [] : []
  const opts = {
    startMs: start,
    times: track.samples.map((s) => start + s[0]),
    lats: track.samples.map((s) => s[1]),
    lons: track.samples.map((s) => s[2]),
    speeds: track.samples.map((s) => s[3]),
    mph: getSettings().speedUnit === 'mph',
    label,
    signTimes: signs.map((x) => start + x[0]),
    signLabels: signs.map((x) => x[1]),
  }
  const name = path.split('/').pop() ?? 'clip.mp4'
  const tmp = new File(Paths.cache, `stamp_${Date.now()}_${name.replace(/\.(mov)$/i, '.mp4')}`)
  try {
    await stampVideo(path, toPath(tmp.uri), opts)
    if (!tmp.exists || (tmp.size ?? 0) < 1024) throw new Error('fișier gol')
    const dest = new File(toUri(path))
    try {
      await tmp.move(dest, { overwrite: true })
    } catch {
      // cache-ul e pe intern, clipul poate fi pe card: copiem peste și ștergem temporarul
      await tmp.copy(dest, { overwrite: true })
      try {
        tmp.delete()
      } catch {}
    }
    return true
  } catch (e) {
    try {
      if (tmp.exists) tmp.delete()
    } catch {}
    notify(`Ștampila nu a mers pe ${name}: ${(e as Error).message}`, 'error')
    return false
  }
}

registerStamper(stampClip)
