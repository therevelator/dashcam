import { getSettings } from './settings'
import { listImpactClips, listLoopClips, listSavedClips } from './storage'
import { readTrack, rewriteTrack } from './track'
import { enforceDriveRetention } from './driveBackup'

/**
 * Retenția: datele personale nu stau pe telefon mai mult decât trebuie.
 * - telemetria brută (axe g, OBD pe secundă) iese din traseele mai vechi de N zile; rămân GPS-ul,
 *   forța g maximă, semnele și clipul (ce trebuie pentru hartă, overlay și probă);
 * - numerele de înmatriculare citite (OCR) se șterg din trasee după N zile;
 * - copiile de pe Drive mai vechi de N zile se șterg (doar dacă clipul e încă pe telefon).
 * Jurnalele au propria limită (Jurnal → Păstrează jurnalele). Clipurile nu se ating aici.
 * Rulează la pornire și o dată la câteva ore; e ieftin (citește doar JSON-urile mici).
 */
export function runRetention(now = Date.now()): { stripped: number } {
  const p = getSettings().privacy
  if (!p) return { stripped: 0 }
  const teleLimit = p.rawTelemetryDays > 0 ? now - p.rawTelemetryDays * 86_400_000 : -Infinity
  const platesLimit = p.platesDays > 0 ? now - p.platesDays * 86_400_000 : -Infinity
  let stripped = 0
  const clips = [...listLoopClips(), ...listSavedClips().filter((c) => c.isVideo), ...listImpactClips().filter((c) => c.isVideo)]
  for (const c of clips) {
    // clipurile mai noi decât ambele limite nu au ce pierde: nu le citim deloc
    if (c.modified >= teleLimit && c.modified >= platesLimit) continue
    const t = readTrack(c.uri)
    if (!t) continue
    const end = t.end || c.modified
    let changed = false
    const next = { ...t }
    if (end < teleLimit && (t.tele?.length || t.obd)) {
      delete next.tele
      delete next.obd
      changed = true
    }
    if (end < platesLimit && t.plates?.length) {
      delete next.plates
      changed = true
    }
    if (changed) {
      try {
        rewriteTrack(c.uri, next)
        stripped++
      } catch (e) {
        console.warn('Retenție: traseul nu a putut fi rescris', c.name, e)
      }
    }
  }
  if (p.driveDays > 0) void enforceDriveRetention(now - p.driveDays * 86_400_000).catch(() => {})
  return { stripped }
}

let timer: ReturnType<typeof setInterval> | null = null

/** Pornește retenția: acum (după câteva secunde, să nu încetinească pornirea) și la fiecare 6 ore. */
export function startRetention() {
  if (timer) return
  setTimeout(() => {
    try {
      runRetention()
    } catch (e) {
      console.warn('Retenție', e)
    }
  }, 15_000)
  timer = setInterval(() => {
    try {
      runRetention()
    } catch {}
  }, 6 * 3600_000)
}
