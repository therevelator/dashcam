import * as Battery from 'expo-battery'
import { Paths } from 'expo-file-system'
import { useEffect, useState } from 'react'
import { formatBytes, sdVolume } from '../lib/storage'
import { getSettings } from '../lib/settings'

/** sub atât spațiu liber (peste minimul setat) avertizăm: abia încap câteva minute la rezoluție mare */
const LOW_SPACE_EXTRA = 1.5 * 1024 ** 3
const LOW_BATTERY = 0.2

/**
 * O singură verificare la pornire: spațiu liber pe volumul curent, baterie și Telegram configurat.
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
      // fără token / Chat ID, alertele (impact, parcare) nu pleacă nicăieri și nimic nu spune asta
      const t = s.telegram
      const missing = [!t.token.trim() && 'token-ul botului', !t.chatId.trim() && 'Chat ID-ul'].filter(Boolean)
      if (missing.length) {
        out.push(
          `Telegram nu e configurat: lipsește ${missing.join(' și ')}. Alertele de impact și parcare nu pleacă. Setări → Alerte Telegram: token de la @BotFather (/newbot), apoi trimite /start botului și apasă Detectează.`,
        )
      } else if (!t.enabled) {
        out.push('Alertele Telegram sunt oprite. Pornește-le din Setări → Alerte Telegram.')
      }
      if (!cancelled && out.length) setLines(out)
    })()
    return () => {
      cancelled = true
    }
  }, [])
  return [lines, () => setLines([])]
}
