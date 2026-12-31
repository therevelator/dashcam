import { decSep, N_, t } from './index'

/**
 * Textele HUD-ului într-un singur loc (cheia = textul românesc, ca peste tot; traducerea în en.ts).
 * Valorile lipsă se arată „—”, niciodată 0.
 */
export const HUD = {
  impactFrom: N_('Impact ≥{g} g'),
  autoSave: N_('Salvare auto ≥{g} g'),
  autoSaveOff: N_('Salvare auto oprită'),
  gpsNoFix: N_('Fără GPS'),
  gpsAcc: N_('GPS ±{m} m'),
  saving: N_('SALVEZ {n}s'),
  impact: N_('Impact · {sev} · {g} g'),
  impactSaved: N_('Impact · {sev} · {g} g · clip salvat'),
  sev: { low: N_('Ușor'), medium: N_('Mediu'), high: N_('Sever') },
  thermalWarn: N_('Telefon încins{tc}: filmez la 1080p până se răcește'),
  thermalCritical: N_('Supraîncălzire · filmare oprită'),
  gpsLost: N_('Semnal GPS pierdut'),
} as const

/** număr cu separatorul zecimal al limbii (1,5 / 1.5) */
export const num = (v: number, digits = 1) => v.toFixed(digits).replace('.', decSep())

/** eticheta salvării automate în repaus (NU o severitate): „Salvare auto ≥1,5 g” */
/** `clip` = false: drum fără video, lovitura se notează, dar nu are ce salva */
export const autoSaveLabel = (threshold: number, clip = true) =>
  threshold > 0 ? t(clip ? HUD.autoSave : HUD.impactFrom, { g: num(threshold) }) : t(HUD.autoSaveOff)
