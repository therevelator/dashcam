import { useCallback, useEffect, useRef, useState } from 'react'
import type { CameraVideoOutput, Recorder } from 'react-native-vision-camera'
import { notify } from '../lib/events'
import { enforceLoopLimit, eventLoopFilePath, keepFile, markActive, newLoopFilePath, unmarkActive } from '../lib/storage'
import { writeTrack } from '../lib/track'
import { devSegmentClosed } from '../lib/devMetrics'
import { frameStats, joinAvailable, joinClips, type JoinPart } from '../../modules/dashcam-storage/src'
import { toPath, toUri } from '../lib/storage-paths'
import { File } from 'expo-file-system'

interface Segment {
  id: number
  recorder: Recorder
  path: string
  locked: boolean
  /** momentul în care a pornit înregistrarea (pentru traseu și ștampilă) */
  startedAt: number
}

/** segment închis: unde e și ce interval de timp acoperă */
interface DoneSegment {
  id: number
  path: string
  start: number
  end: number
}

/** fereastra unui incident: [start, end] în ms, de lipit din segmente după ce trece `end` */
interface EventWindow {
  start: number
  end: number
  reason: string
}

interface Options {
  /** null = recorder-ul stă degeaba (ex. camera din față când nu suntem în modul dual) */
  videoOutput: CameraVideoOutput | null
  /** sufix în numele fișierului, ca două recordere pornite în aceeași secundă să nu se calce */
  fileTag?: string
  /** eticheta din ștampila arsă în clip (ex. „FAȚĂ”) */
  label?: string
  /** fără toast-uri (pentru recorderul secundar din modul dual) */
  silent?: boolean
  /** un clip a fost păstrat (mutat în Salvate); `reason` = motivul evenimentului */
  onClipKept?: (path: string, reason: string, isEventClip: boolean) => void
  /**
   * Suprapunere între segmente, în secunde: următorul segment pornește înainte să se
   * închidă cel curent. Merge doar dacă output-ul acceptă două recordere deodată
   * (iOS cu enablePersistentRecorder); pe Android CameraX permite un singur recorder.
   */
  overlapSec?: number
  /** se schimbă când se schimbă camera/rezoluția: segmentul curent se închide și pornim altul */
  configKey: string
  /** camera e pornită și configurată */
  ready: boolean
  segmentSec: number
  postEventSec: number
  maxLoopBytes: number
  /**
   * Recorderul nativ nu pornește (nu vine evenimentul Start / zice că încă înregistrează):
   * ecranul trebuie să refacă output-ul video. După reconfigurare reluăm singuri.
   */
  onStuck?: (why: string, round: number) => void
  /** nici refacerile n-au ajutat: înregistrarea s-a oprit */
  onGaveUp?: (why: string) => void
}

/** CameraX trimite Start după primul cadru; dacă nu vine în atât, recorderul e blocat */
const START_TIMEOUT_MS = 8000

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('START_TIMEOUT')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
/**
 * Un segment care se închide singur în sub atât (fără stop de la noi) = camera nu mai dă cadre:
 * CameraX pornește înregistrarea și o termină imediat (sursă inactivă). Înainte, bucla repornea pe loc,
 * la nesfârșit: ceasul sărea 00:00 → 00:01, nu se filma nimic și ieșea doar din repornirea telefonului.
 */
const SHORT_SEGMENT_MS = 3000
/** atâtea segmente scurte la rând = recorder blocat */
const SHORT_RUNS_STUCK = 3
/** un segment mai lung de atât înseamnă că lucrurile merg: contoarele de eșec se golesc */
const HEALTHY_SEGMENT_MS = 10_000
/** după atâtea refaceri fără niciun segment bun, ne oprim (≈ 2 min de încercări) */
const MAX_STUCK_ROUNDS = 6

const isStuckError = (e: Error) => /START_TIMEOUT|already|in progress/i.test(e.message)

/**
 * Înregistrare în buclă: segmente de `segmentSec` secunde, fiecare într-un fișier separat.
 * La un eveniment (tap, buton, impact) salvăm segmentul anterior imediat, iar cel curent
 * îl închidem după `postEventSec` secunde și îl salvăm și pe el.
 * Cu fereastră explicită (comanda vocală „capture video”): clipul [t − pre, t + post] se lipește
 * nativ din segmentele care o acoperă, fără re-encodare; până atunci sursele sunt protejate.
 */
export function useLoopRecorder(opts: Options) {
  const [isRecording, setIsRecording] = useState(false)
  const [segmentStartedAt, setSegmentStartedAt] = useState(0)
  const [savingUntil, setSavingUntil] = useState(0)

  const optsRef = useRef(opts)
  optsRef.current = opts

  const want = useRef(false)
  const current = useRef<Segment | null>(null)
  /** segmentul vechi care încă rulează în fereastra de suprapunere */
  const retiring = useRef<Segment | null>(null)
  const handoffTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const previousPath = useRef<string | null>(null)
  const exported = useRef(new Set<string>())
  const lockUntil = useRef(0)
  const lastReason = useRef('')
  /** segmentul în care a avut loc ultimul eveniment (clipul care merge cu alerta) */
  const eventSegId = useRef(0)
  const cutTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const counter = useRef(0)
  const failures = useRef(0)
  const starting = useRef(false)
  /** segmente închise singure foarte repede, la rând */
  const shortRuns = useRef(0)
  /** câte ori am cerut refacerea output-ului pentru segmente scurte (pentru pauza dintre încercări) */
  const stuckRounds = useRef(0)
  /** segmentul oprit de noi (stop / tăiere după eveniment / schimbare de cameră): nu e „scurt” */
  const stoppedByUs = useRef(new Set<number>())
  /** ultimele segmente închise (și toate cele din fereastra unui incident în curs) */
  const history = useRef<DoneSegment[]>([])
  const pending = useRef<EventWindow | null>(null)

  /** segmentele de care are nevoie incidentul în curs: nu le șterge bucla */
  const pendingPaths = () => {
    const w = pending.current
    return w ? history.current.filter((h) => h.end >= w.start).map((h) => h.path) : []
  }

  const exportClip = useCallback(async (rawPath: string, isEventClip = false) => {
    // callback-ul nativ dă uneori file://…, alteori calea simplă: normalizăm, altfel același clip
    // se exporta de două ori și a doua oară fișierul nu mai era în buclă (NoSuchFileException)
    const path = toPath(rawPath)
    if (exported.current.has(path)) return
    exported.current.add(path)
    if (!new File(toUri(path)).exists) {
      // segmentul n-a apucat să scrie nimic (ex. camera din față a pornit și s-a oprit imediat)
      console.warn('Clipul nu există, nu se poate salva:', path)
      if (previousPath.current && toPath(previousPath.current) === path) previousPath.current = null
      return
    }
    try {
      const reason = lastReason.current
      const impact = /^(Impact|Parcare)/.test(reason)
      const kept = await keepFile(path, {
        impact,
        label: optsRef.current.label ?? (/_FATA\.(mp4|mov)$/i.test(path) ? 'FAȚĂ' : undefined),
        prefix: impact ? (reason.startsWith('Parcare') ? 'PARCARE' : 'IMPACT') : undefined,
      })
      if (previousPath.current && toPath(previousPath.current) === path) previousPath.current = null
      if (!optsRef.current.silent) notify(impact ? 'Clip blocat în Impact' : 'Clip salvat în Clipuri', 'save')
      optsRef.current.onClipKept?.(kept.path, lastReason.current, isEventClip)
    } catch (e) {
      exported.current.delete(path)
      notify(`Salvarea clipului a eșuat: ${(e as Error).message}`, 'error')
    }
  }, [])

  /** Lipește fereastra incidentului din segmente și o salvează ca un singur clip. */
  const buildEvent = useCallback(
    async (w: EventWindow) => {
      const o = optsRef.current
      // segmentele se pot suprapune (iOS): fiecare bucată începe unde s-a terminat cea dinainte
      let cursor = w.start
      const parts: (JoinPart & { at: number })[] = []
      for (const h of [...history.current].sort((a, b) => a.start - b.start)) {
        if (h.end <= cursor || h.start >= w.end) continue
        const from = Math.max(cursor, h.start)
        const to = Math.min(w.end, h.end)
        if (to - from < 300) continue
        parts.push({ path: h.path, startMs: from - h.start, endMs: to - h.start, at: h.start })
        cursor = to
      }
      if (!parts.length) {
        if (!o.silent) notify('Camera nu înregistra în momentul acela, nimic de salvat', 'error')
        return
      }
      const firstAt = parts[0].at + parts[0].startMs
      const out = eventLoopFilePath(firstAt, o.fileTag)
      markActive(out)
      // sursele nu mai sunt în fereastra în curs: le ținem departe de ștergere cât lipim
      for (const pt of parts) markActive(pt.path)
      try {
        const r = await joinClips(
          parts.map(({ path, startMs, endMs }) => ({ path, startMs, endMs })),
          out,
        )
        const clipStart = parts[0].at + r.firstStartMs
        writeTrack(out, clipStart, clipStart + r.durationMs)
        lastReason.current = w.reason
        await exportClip(out, true)
      } catch (e) {
        // altă cameră / rezoluție la mijloc sau lipirea a picat: păstrăm segmentele întregi
        console.warn('Clipul de incident nu s-a putut lipi', e)
        try {
          new File(toUri(out)).delete()
        } catch {}
        lastReason.current = w.reason
        for (const pt of parts) await exportClip(pt.path, pt === parts[parts.length - 1])
      } finally {
        unmarkActive(out)
        for (const pt of parts) unmarkActive(pt.path)
      }
    },
    [exportClip],
  )

  /** un segment s-a închis: îl ținem minte și, dacă fereastra incidentului s-a încheiat, lipim */
  const remember = useCallback(
    (seg: Segment, path: string) => {
      if (history.current.some((h) => h.id === seg.id)) return
      history.current.push({ id: seg.id, path: toPath(path), start: seg.startedAt, end: Date.now() })
      const w = pending.current
      history.current = history.current.filter(
        (h, i, all) => (w && h.end >= w.start) || i >= all.length - 4,
      )
      if (!w) return
      // fereastra e acoperită (segmentul cu sfârșitul ei s-a închis) sau nu mai înregistrăm deloc
      const live = current.current && current.current.id !== seg.id
      if (Date.now() >= w.end - 500 || (!want.current && !live)) {
        pending.current = null
        void buildEvent(w)
      }
    },
    [buildEvent],
  )

  const clearHandoff = () => {
    if (handoffTimer.current) clearTimeout(handoffTimer.current)
    handoffTimer.current = null
  }

  /** `handoff` = pornim următorul segment cât timp cel curent încă înregistrează */
  const startSegment = useCallback(async (handoff = false): Promise<void> => {
    const o = optsRef.current
    if (!want.current || starting.current || !o.ready || !o.videoOutput) return
    if (current.current && !handoff) return
    starting.current = true
    const old = handoff ? current.current : null
    try {
      enforceLoopLimit(o.maxLoopBytes, [...(previousPath.current ? [previousPath.current] : []), ...pendingPaths()])
      const path = newLoopFilePath('mp4', o.fileTag)
      const recorder = await o.videoOutput.createRecorder({
        filePath: path,
        maxDuration: o.segmentSec,
      })
      const seg: Segment = {
        id: ++counter.current,
        recorder,
        path: recorder.filePath || path,
        locked: Date.now() < lockUntil.current,
        startedAt: Date.now(),
      }
      markActive(seg.path)
      try {
        await withTimeout(
          recorder.startRecording(
            (filePath) => onFinished(seg, filePath),
            (error) => onError(seg, error),
          ),
          START_TIMEOUT_MS,
        )
      } catch (e) {
        unmarkActive(seg.path)
        recorder.cancelRecording().catch(() => {})
        throw e
      }
      if (!want.current && !handoff) {
        // s-a apăsat stop cât porneam: nu lăsăm o înregistrare „fantomă” pornită
        current.current = seg
        recorder.stopRecording().catch(() => {})
        return
      }
      if (old) retiring.current = old
      current.current = seg
      setSegmentStartedAt(Date.now())
      setIsRecording(true)
      const overlap = o.overlapSec ?? 0
      clearHandoff()
      if (overlap > 0 && o.segmentSec > overlap * 2) {
        // următorul segment pornește cu `overlap` secunde înainte ca maxDuration să-l închidă pe ăsta
        handoffTimer.current = setTimeout(() => void startSegment(true), (o.segmentSec - overlap) * 1000)
      }
    } catch (e) {
      if (handoff) {
        // n-a mers în paralel: lăsăm segmentul vechi să se închidă normal și pornim după el
        starting.current = false
        return
      }
      current.current = null
      failures.current++
      if (isStuckError(e as Error) && o.onStuck) {
        // recorder nou + reconfigurare; efectul de mai jos repornește când camera e iar gata
        console.warn('Recorder blocat, refac output-ul video', e)
        o.onStuck(`nu pornește: ${(e as Error).message.split('\n')[0]}`, ++stuckRounds.current)
        if (failures.current < 5) return
      }
      if (failures.current >= 5) {
        want.current = false
        setIsRecording(false)
        notify(`Înregistrarea nu pornește: ${(e as Error).message}`, 'error')
      } else {
        setTimeout(() => void startSegment(), 800 * failures.current)
      }
    } finally {
      starting.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onFinished = useCallback(
    (seg: Segment, filePath: string) => {
      const path = filePath || seg.path
      unmarkActive(seg.path)
      writeTrack(path, seg.startedAt, Date.now())
      devSegmentClosed(path, seg.startedAt, frameStats)
      previousPath.current = path
      if (seg.locked) void exportClip(path, seg.id === eventSegId.current)
      const ranMs = Date.now() - seg.startedAt
      const ours = stoppedByUs.current.delete(seg.id)
      if (ranMs >= HEALTHY_SEGMENT_MS) {
        failures.current = 0
        shortRuns.current = 0
        stuckRounds.current = 0
      }
      remember(seg, path)
      if (retiring.current?.id === seg.id) {
        retiring.current = null
        return
      }
      if (current.current?.id === seg.id) {
        current.current = null
        if (!want.current) {
          setIsRecording(false)
          return
        }
        if (!ours && ranMs < SHORT_SEGMENT_MS) shortRuns.current++
        else if (ranMs >= SHORT_SEGMENT_MS) shortRuns.current = 0
        if (shortRuns.current >= SHORT_RUNS_STUCK) {
          shortRuns.current = 0
          recoverStuck('segmente de sub 3 s la rând (camera nu dă cadre)')
          return
        }
        void startSegment()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exportClip, startSegment, remember],
  )

  /**
   * Recorder blocat: refacem output-ul (ecranul decide cât de adânc: output nou / sesiune nouă) și
   * reluăm după o pauză care crește (2, 4, 8 … 60 s), ca să nu ardem camera într-o buclă.
   */
  const recoverStuck = (why: string) => {
    const round = ++stuckRounds.current
    console.warn('Recorder blocat:', why)
    if (round > MAX_STUCK_ROUNDS) {
      // nici sesiunea nouă n-a ajutat: ne oprim cinstit în loc să pară că filmează
      want.current = false
      setIsRecording(false)
      notify(`Înregistrarea s-a oprit: ${why}. Apasă REC pentru a reîncerca.`, 'error')
      optsRef.current.onGaveUp?.(why)
      return
    }
    optsRef.current.onStuck?.(why, round)
    const delay = Math.min(60_000, 2000 * 2 ** (round - 1))
    setTimeout(() => {
      if (want.current && !current.current) void startSegment()
    }, delay)
  }

  const onError = useCallback(
    (seg: Segment, error: Error) => {
      console.warn('Eroare înregistrare', error)
      unmarkActive(seg.path)
      writeTrack(seg.path, seg.startedAt, Date.now())
      const wasCurrent = current.current?.id === seg.id
      if (wasCurrent) current.current = null
      // fișierul poate fi utilizabil (ex. spațiu plin): îl încercăm la lipire; dacă nu, cade pe întreg
      if (new File(toUri(seg.path)).exists) remember(seg, seg.path)
      if (retiring.current?.id === seg.id) {
        retiring.current = null
        return
      }
      if (wasCurrent) {
        if (want.current) {
          // o eroare după un segment lung nu se adună cu erorile vechi
          if (Date.now() - seg.startedAt >= HEALTHY_SEGMENT_MS) failures.current = 0
          failures.current++
          // erori la rând (nu se mai golesc la fiecare pornire reușită): după 3, refacem camera
          if (failures.current >= 3) {
            failures.current = 0
            recoverStuck(`erori de înregistrare la rând: ${error.message.split('\n')[0]}`)
          } else setTimeout(() => void startSegment(), 1000 * failures.current)
        } else setIsRecording(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startSegment, remember],
  )

  const start = useCallback(() => {
    want.current = true
    failures.current = 0
    shortRuns.current = 0
    stuckRounds.current = 0
    void startSegment()
  }, [startSegment])

  const stop = useCallback(() => {
    want.current = false
    clearHandoff()
    retiring.current?.recorder.stopRecording().catch(() => {})
    const seg = current.current
    if (seg) {
      stoppedByUs.current.add(seg.id)
      seg.recorder.stopRecording().catch(() => {})
      // dacă Finalize nu mai vine (recorder blocat), nu lăsăm butonul în „REC” la nesfârșit
      setTimeout(() => {
        if (!want.current && current.current?.id === seg.id) {
          current.current = null
          unmarkActive(seg.path)
          setIsRecording(false)
        }
      }, 6000)
    } else setIsRecording(false)
  }, [])

  /**
   * Salvează evenimentul: segmentul anterior acum, cel curent după postEventSec (ca până acum).
   * Cu `span` (ex. comanda vocală „capture video”): un singur clip [t − pre, t + post],
   * lipit nativ din segmente; fără modul nativ cade pe comportamentul cu segmente întregi.
   */
  const saveEvent = useCallback(
    (reason: string, quiet = false, span?: { pre: number; post: number }) => {
      const postEventSec = span?.post ?? optsRef.current.postEventSec
      const preEventSec = span?.pre ?? 0
      if (span && preEventSec > 0 && joinAvailable()) {
        const now = Date.now()
        const seg = current.current
        const w = pending.current
        if (w) {
          // încă un eveniment în fereastră: același clip, prelungit
          w.end = Math.max(w.end, now + postEventSec * 1000)
          if (/^(Impact|Parcare)/.test(reason) && !/^(Impact|Parcare)/.test(w.reason)) w.reason = reason
        } else {
          pending.current = { start: now - preEventSec * 1000, end: now + postEventSec * 1000, reason }
        }
        const win = pending.current!
        if (!seg) {
          // nu înregistrăm: lipim ce avem din urmă
          pending.current = null
          if (!history.current.some((h) => h.end > win.start)) {
            if (!optsRef.current.silent) notify('Nu înregistrează, nimic de salvat', 'error')
            return
          }
          win.end = Math.min(win.end, now)
          void buildEvent(win)
          return
        }
        eventSegId.current = seg.id
        setSavingUntil(win.end)
        if (cutTimer.current) clearTimeout(cutTimer.current)
        cutTimer.current = setTimeout(() => {
          cutTimer.current = null
          const overlap = optsRef.current.overlapSec ?? 0
          const cur = current.current
          if (!cur) return
          stoppedByUs.current.add(cur.id)
          if (overlap > 0) {
            void startSegment(true).then(() => {
              setTimeout(() => cur.recorder.stopRecording().catch(() => {}), overlap * 1000)
            })
          } else cur.recorder.stopRecording().catch(() => {})
        }, Math.max(0, win.end - now))
        if (!optsRef.current.silent && !quiet) {
          notify(`${reason}: se salvează ${preEventSec} s înainte + ${postEventSec} s după`, 'save')
        }
        return
      }
      lastReason.current = reason
      const seg = current.current
      // în fereastra de suprapunere, segmentul anterior încă scrie: îl marcăm și se salvează când se închide
      const old = retiring.current
      if (old) old.locked = true
      const prev = old ? null : previousPath.current
      if (prev) void exportClip(prev, !seg)
      if (!seg) {
        if (optsRef.current.silent) return
        notify(prev ? `${reason}: ultimul clip a fost salvat` : 'Înregistrarea e oprită: nu există clip de salvat', prev ? 'save' : 'error')
        return
      }
      seg.locked = true
      eventSegId.current = seg.id
      lockUntil.current = Date.now() + postEventSec * 1000
      setSavingUntil(lockUntil.current)
      if (cutTimer.current) clearTimeout(cutTimer.current)
      cutTimer.current = setTimeout(() => {
        cutTimer.current = null
        const overlap = optsRef.current.overlapSec ?? 0
        const cur = current.current
        if (!cur) return
        stoppedByUs.current.add(cur.id)
        if (overlap > 0) {
          // tăiem fără gol: pornim segmentul nou, iar pe cel cu evenimentul îl oprim după suprapunere
          void startSegment(true).then(() => {
            setTimeout(() => cur.recorder.stopRecording().catch(() => {}), overlap * 1000)
          })
        } else cur.recorder.stopRecording().catch(() => {})
      }, postEventSec * 1000)
      if (!optsRef.current.silent && !quiet) notify(`${reason}: se salvează clipul (+${postEventSec}s)`, 'save')
    },
    [exportClip, startSegment, buildEvent],
  )

  // Schimbare de cameră / rezoluție / stare: închidem segmentul vechi și pornim altul.
  useEffect(() => {
    if (!opts.ready) {
      clearHandoff()
      retiring.current?.recorder.stopRecording().catch(() => {})
      const seg = current.current
      current.current = null
      if (seg) {
        seg.recorder
          .stopRecording()
          .then(() => {
            unmarkActive(seg.path)
            writeTrack(seg.path, seg.startedAt, Date.now())
            previousPath.current = seg.path
            if (seg.locked) void exportClip(seg.path, seg.id === eventSegId.current)
            remember(seg, seg.path)
          })
          .catch(() => {})
      }
      return
    }
    if (want.current) {
      const t = setTimeout(() => void startSegment(), 300)
      return () => clearTimeout(t)
    }
  }, [opts.ready, opts.configKey, exportClip, startSegment, remember])

  useEffect(
    () => () => {
      want.current = false
      if (cutTimer.current) clearTimeout(cutTimer.current)
      clearHandoff()
      retiring.current?.recorder.stopRecording().catch(() => {})
      current.current?.recorder.stopRecording().catch(() => {})
    },
    [],
  )

  return { isRecording, segmentStartedAt, savingUntil, start, stop, saveEvent, wantsRecording: want }
}
