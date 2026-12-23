import * as Battery from 'expo-battery'
import { Paths } from 'expo-file-system'
import { useEffect, useState } from 'react'
import { formatBytes, sdVolume } from '../lib/storage'
import { getSettings } from '../lib/settings'
import { checkSystem } from '../lib/systemStatus'
import { t } from '../i18n'

/** sub atât spațiu liber (peste minimul setat) avertizăm: abia încap câteva minute la rezoluție mare */
const LOW_SPACE_EXTRA = 1.5 * 1024 ** 3
const LOW_BATTERY = 0.2
const SHOW_MS = 20_000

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
            t('Spațiu puțin: {0} liber{1}. Bucla va șterge des clipurile vechi; golește Clipuri sau mută pe card.', { 0: formatBytes(free), 1: sd ? t(' pe card') : '' }),
          )
        }
      } catch {}
      try {
        const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
        const charging = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL
        if (level >= 0 && level < LOW_BATTERY && !charging) {
          out.push(t('Baterie {0}% și nu e la încărcat. Pune telefonul în priză.', { 0: Math.round(level * 100) }))
        }
      } catch {}
      // doar cu alertele Telegram pornite și fără token; oprite din Setări = alegerea utilizatorului, nu avertizăm
      if (s.telegram.enabled && !s.telegram.token.trim()) {
        out.push(t('Telegram: niciun token setat, alertele nu pleacă. Setări → Alerte Telegram (token de la @BotFather, /newbot).'))
      }
      // restul verificărilor din Stare sistem (spațiul e deja mai sus); nu la prima pornire, când ecranul se deschide oricum
      if (s.systemStatusSeen) {
        try {
          const bad = (await checkSystem()).filter((c) => c.level === 'bad' && c.id !== 'space' && c.id !== 'camera')
          if (bad.length) out.push(t('Stare sistem: {0}. Setări → Stare sistem → Rezolvă.', { 0: bad.map((c) => c.title.toLowerCase()).join(', ') }))
        } catch {}
      }
      if (!cancelled && out.length) setLines(out)
    })()
    return () => {
      cancelled = true
    }
  }, [])
  // stă peste imagine: pe drum nu trebuie atins ca să dispară
  useEffect(() => {
    if (!lines.length) return
    const id = setTimeout(() => setLines([]), SHOW_MS)
    return () => clearTimeout(id)
  }, [lines])
  return [lines, () => setLines([])]
}
