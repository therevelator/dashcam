import * as Battery from 'expo-battery'
import { Paths } from 'expo-file-system'
import { useEffect, useState } from 'react'
import { formatBytes, sdVolume } from '../lib/storage'
import { getSettings } from '../lib/settings'
import { checkSystem } from '../lib/systemStatus'

/** sub atât spațiu liber (peste minimul setat) avertizăm: abia încap câteva minute la rezoluție mare */
const LOW_SPACE_EXTRA = 1.5 * 1024 ** 3
const LOW_BATTERY = 0.2

/**
 * O singură verificare la pornire: spațiu liber pe volumul curent, baterie și dacă există token Telegram.
 * Întoarce mesajele de afișat (gol = totul e ok). Nu ține nimic pornit după.
 */
export function useStartupCheck(): [string[], () => void] {
  const [lines, setLines] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const out: string[] = []
      const s = getSettings()
      try {
        const sd = s.storageLocation === 'sd' ? sdVolume() : undefined
        const free = sd ? sd.freeBytes : Paths.availableDiskSpace
        const min = Math.max(0.5, s.minFreeGb || 0) * 1024 ** 3
        if (free < min + LOW_SPACE_EXTRA) {
          out.push(
            `Spațiu puțin: ${formatBytes(free)} liber${sd ? ' pe card' : ''}. Bucla va șterge des clipurile vechi; golește Clipuri sau mută pe card.`,
          )
        }
      } catch {}
      try {
        const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
        const charging = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL
        if (level >= 0 && level < LOW_BATTERY && !charging) {
          out.push(`Baterie ${Math.round(level * 100)}% și nu e la încărcat. Pune telefonul în priză.`)
        }
      } catch {}
      // doar dacă nu s-a pus niciun token: după ce e salvat, nu mai spunem nimic despre Telegram
      if (!s.telegram.token.trim()) {
        out.push('Telegram: niciun token setat, alertele nu pleacă. Setări → Alerte Telegram (token de la @BotFather, /newbot).')
      }
      // restul verificărilor din Stare sistem (spațiul e deja mai sus); nu la prima pornire, când ecranul se deschide oricum
      if (s.systemStatusSeen) {
        try {
          const bad = (await checkSystem()).filter((c) => c.level === 'bad' && c.id !== 'space' && c.id !== 'camera')
          if (bad.length) out.push(`Stare sistem: ${bad.map((c) => c.title.toLowerCase()).join(', ')}. Setări → Stare sistem → Rezolvă.`)
        } catch {}
      }
      if (!cancelled && out.length) setLines(out)
    })()
    return () => {
      cancelled = true
    }
  }, [])
  return [lines, () => setLines([])]
}
