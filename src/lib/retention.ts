import { File, Paths } from 'expo-file-system'
import { getSettings } from './settings'
import { listImpactClips, listLoopClips, listSavedClips } from './storage'
import { toUri } from './storage-paths'
import { readTrack, rewriteTrack, trackPathFor } from './track'

/**
 * Retenția: datele personale nu stau pe telefon mai mult decât trebuie.
 * - telemetria brută (axe g, OBD pe secundă) iese din traseele mai vechi de N zile; rămân GPS-ul,
 *   forța g maximă, semnele și clipul (ce trebuie pentru hartă, overlay și probă);
 * Jurnalele au propria limită (Jurnal → Păstrează jurnalele). Clipurile nu se ating aici.
 * Rulează la pornire și o dată la câteva ore; e ieftin (citește doar JSON-urile mici).
 */
export function runRetention(now = Date.now()): { stripped: number } {
  const p = getSettings().privacy
  if (!p) return { stripped: 0 }
  const teleLimit = p.rawTelemetryDays > 0 ? now - p.rawTelemetryDays * 86_400_000 : -Infinity
  let stripped = 0
  const clips = [...listLoopClips(), ...listSavedClips().filter((c) => c.isVideo), ...listImpactClips().filter((c) => c.isVideo)]
  for (const c of clips) {
    // clipurile mai noi decât limita nu au ce pierde: nu le citim deloc
    if (c.modified >= teleLimit) continue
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
    if (changed) {
      try {
        rewriteTrack(c.uri, next)
        stripped++
      } catch (e) {
        console.warn('Retenție: traseul nu a putut fi rescris', c.name, e)
      }
    }
  }
  return { stripped }
}

/**
 * Citirea numerelor de înmatriculare a fost scoasă: numerele găsite de versiunile vechi (date personale)
 * se șterg din trasee, o singură dată. Clipul și restul traseului rămân neatinse.
 */
export function purgeOldPlates() {
  const done = new File(Paths.document, 'plates-purged')
  if (done.exists) return
  let failed = 0
  const clips = [...listLoopClips(), ...listSavedClips().filter((c) => c.isVideo), ...listImpactClips().filter((c) => c.isVideo)]
  for (const c of clips) {
    try {
      const f = new File(toUri(trackPathFor(c.uri)))
      if (!f.exists || !f.textSync().includes('"plates":')) continue
      // readTrack le lasă deja deoparte
      const t = readTrack(c.uri)
      if (t) rewriteTrack(c.uri, t)
    } catch (e) {
      failed++
      console.warn('Numerele vechi nu au putut fi șterse din traseu', c.name, e)
    }
  }
  if (!failed) done.writeSync('1')
}

let timer: ReturnType<typeof setInterval> | null = null

/** Pornește retenția: acum (după câteva secunde, să nu încetinească pornirea) și la fiecare 6 ore. */
export function startRetention() {
  if (timer) return
  setTimeout(() => {
    try {
      purgeOldPlates()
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
