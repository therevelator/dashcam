import * as Battery from 'expo-battery'
import { Paths } from 'expo-file-system'
import { useEffect, useState } from 'react'
import { isPlugged } from '../../modules/dashcam-storage/src'
import { cutRun, exitText } from '../lib/lastRun'
import { formatBytes, keptTooMuch, sdVolume } from '../lib/storage'
import { getSettings } from '../lib/settings'
import { checkSystem } from '../lib/systemStatus'
import { telegramTokenMissing } from '../lib/telegramQueue'
import { t } from '../i18n'

/** sub atât spațiu liber (peste minimul setat) avertizăm: abia încap câteva minute la rezoluție mare */
const LOW_SPACE_EXTRA = 1.5 * 1024 ** 3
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
      const cut = cutRun()
      if (cut) {
        const at = new Date(cut.at)
        const when = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
        const why = exitText(cut.cause)
        out.push(cut.work === 'parking' ? t('Parcarea s-a întrerupt la {when}: {why}.', { when, why }) : t('Filmarea s-a întrerupt la {when}: {why}.', { when, why }))
      }
      try {
        const kept = keptTooMuch()
        if (kept) out.push(t('Clipurile din Impact și Salvate ocupă {0}, peste jumătate din loc. Ele nu se șterg singure: păstrează în Clipuri doar ce îți trebuie.', { 0: formatBytes(kept) }))
      } catch {}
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
        const charging = isPlugged() ?? (state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL)
        if (level >= 0 && Math.round(level * 100) < Math.max(20, s.minBatteryPct + 5) && !charging) {
          out.push(t('Baterie {0}% și nu e la încărcat. Pune telefonul în priză.', { 0: Math.round(level * 100) }))
        }
      } catch {}
      // doar cu alertele Telegram pornite și fără token; oprite din Setări = alegerea utilizatorului, nu avertizăm
      if (telegramTokenMissing()) {
        out.push(t('Telegram: niciun token setat, alertele nu pleacă. Setări → Telegram (token de la @BotFather, /newbot).'))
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
