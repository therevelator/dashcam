import { File, Paths } from 'expo-file-system'
import { useSyncExternalStore } from 'react'

/**
 * Developer mode: jurnalul segmentelor din buclă, ca să vedem dacă se pierd cadre între ele.
 *
 * Pe Android, recorderul nativ (patch VisionCamera, HybridVideoRecorder) scrie la închiderea
 * fiecărui segment cache/seg-timing/<fișier>.json cu:
 *  - anchorNs: momentul primului cadru, în ceasul elapsedRealtime (min(acum − durata) pe evenimentele
 *    Status, care vin la fiecare cadru scris; latența encoderului e aceeași la toate segmentele)
 *  - durNs: PTS ultimul cadru − PTS primul cadru; frames: câte cadre au intrat în fișier
 * Golul dintre segmentul n și n+1 = anchor(n+1) − (anchor(n) + dur(n)), adică distanța dintre
 * ultimul cadru al lui n și primul al lui n+1. La 30 fps, normal e ~33 ms (un interval de cadru);
 * tot ce trece peste e cadre pierdute. Negativ = suprapunere.
 * Fără fișierul nativ (iOS, sau patch-ul n-a prins) avem doar orele din JS, aproximative.
 */
export interface SegEntry {
  path: string
  name: string
  /** '' = spate / camera unică, 'FATA' = fața în Spate+Față */
  tag: string
  /** cum s-a făcut trecerea spre segmentul ăsta: coadă (Android), suprapunere (iOS), clasic */
  handoff: 'queue' | 'overlap' | 'classic' | 'first'
  jsStart: number
  jsEnd: number
  anchorNs?: number
  durNs?: number
  frames?: number
  /** de la cererea de stop până la închiderea fișierului (Android) */
  finalizeMs?: number
}

export interface SegGap {
  from: SegEntry
  to: SegEntry
  /** ms între ultimul cadru din `from` și primul din `to` (negativ = suprapunere) */
  gapMs: number
  /** din ceasul nativ (precis) sau doar din JS (±100 ms) */
  precise: boolean
  /** intervalul unui cadru în `from`, ms */
  frameMs: number
  /** cadre pierdute estimate: gol / interval − 1 (0 dacă e lipit sau suprapus) */
  lostFrames: number
}

const MAX = 60
let entries: SegEntry[] = []
let version = 0
const listeners = new Set<() => void>()
const emit = () => {
  version++
  listeners.forEach((l) => l())
}

const baseName = (p: string) => p.replace(/^file:\/\//, '').split('/').pop() ?? p

function readNative(name: string): Partial<SegEntry> {
  try {
    const f = new File(Paths.cache, 'seg-timing', `${name}.json`)
    if (!f.exists) return {}
    const j = JSON.parse(f.textSync()) as {
      anchorNs: number
      durNs: number
      frames: number
      stopAskedNs: number
      finalizedNs: number
    }
    f.delete()
    if (!(j.anchorNs > 0)) return {}
    return {
      anchorNs: j.anchorNs,
      durNs: j.durNs,
      frames: j.frames,
      finalizeMs: j.stopAskedNs > 0 ? (j.finalizedNs - j.stopAskedNs) / 1e6 : undefined,
    }
  } catch {
    return {}
  }
}

/** Un segment s-a închis (apelat de bucla de înregistrare, mereu; costă un fișier mic citit). */
export function logSegment(e: Pick<SegEntry, 'path' | 'tag' | 'handoff' | 'jsStart' | 'jsEnd'>) {
  const name = baseName(e.path)
  const entry: SegEntry = { ...e, name, ...readNative(name) }
  entries = [...entries.filter((x) => x.path !== e.path), entry].slice(-MAX)
  emit()
}

export function clearSegLog() {
  entries = []
  emit()
}

export function segGaps(list: SegEntry[] = entries): SegGap[] {
  const out: SegGap[] = []
  const byTag = new Map<string, SegEntry[]>()
  for (const e of list) byTag.set(e.tag, [...(byTag.get(e.tag) ?? []), e])
  for (const segs of byTag.values()) {
    const sorted = [...segs].sort((a, b) => (a.anchorNs ?? a.jsStart * 1e6) - (b.anchorNs ?? b.jsStart * 1e6))
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1]
      const b = sorted[i]
      // pornire nouă (stop manual, schimbare de mod): nu e o trecere de segment
      if (b.handoff === 'first') continue
      const precise = a.anchorNs != null && b.anchorNs != null && a.durNs != null
      const gapMs = precise ? (b.anchorNs! - (a.anchorNs! + a.durNs!)) / 1e6 : b.jsStart - a.jsEnd
      const frameMs = a.frames && a.frames > 1 && a.durNs ? a.durNs / 1e6 / (a.frames - 1) : 1000 / 30
      out.push({
        from: a,
        to: b,
        gapMs,
        precise,
        frameMs,
        lostFrames: Math.max(0, Math.round(gapMs / frameMs) - 1),
      })
    }
  }
  return out.sort((x, y) => x.to.jsStart - y.to.jsStart)
}

export function useSegLog(): SegEntry[] {
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => version,
  )
  return entries
}

/** Text pentru Share / copiat (îl trimiți ca să ne uităm împreună). */
export function segLogText(): string {
  const lines = entries.map((e) => {
    const dur = e.durNs != null ? `${(e.durNs / 1e9).toFixed(2)} s` : `≈${((e.jsEnd - e.jsStart) / 1000).toFixed(1)} s`
    const fps = e.frames && e.durNs ? ` ${e.frames} cadre (${((e.frames - 1) / (e.durNs / 1e9)).toFixed(1)} fps)` : ''
    const fin = e.finalizeMs != null ? ` închidere ${e.finalizeMs.toFixed(0)} ms` : ''
    return `${e.name} [${e.tag || 'spate'}, ${e.handoff}] ${dur}${fps}${fin}`
  })
  const gaps = segGaps().map(
    (g) =>
      `${g.from.name} → ${g.to.name}: ${g.gapMs >= 0 ? 'gol' : 'suprapunere'} ${Math.abs(g.gapMs).toFixed(0)} ms` +
      `${g.precise ? '' : ' (≈ din JS)'}, cadre pierdute ≈ ${g.lostFrames}`,
  )
  return ['Segmente:', ...lines, '', 'Treceri:', ...gaps].join('\n')
}
