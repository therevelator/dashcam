import { useCallback, useEffect, useRef, useState } from 'react'
import type { CameraVideoOutput, Recorder } from 'react-native-vision-camera'
import { notify } from '../lib/events'
import { enforceLoopLimit, keepFile, markActive, newLoopFilePath, unmarkActive } from '../lib/storage'
import { writeTrack } from '../lib/track'
import { toPath, toUri } from '../lib/storage-paths'
import { File } from 'expo-file-system'
import { logSegment, type SegEntry } from '../lib/segLog'

interface Segment {
  id: number
  recorder: Recorder
  path: string
  locked: boolean
  /** momentul în care a pornit înregistrarea (pentru traseu și ștampilă) */
  startedAt: number
  /** cum am ajuns la segmentul ăsta (pentru jurnalul de continuitate din Developer mode) */
  handoff: SegEntry['handoff']
  /** fișierul s-a închis (Finalize / eroare) */
  finished?: boolean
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
  /**
   * Android (o singură înregistrare pe Recorder): la capătul segmentului oprim clipul curent și
   * pornim imediat următorul. CameraX îl ține „în așteptare” cât se închide fișierul vechi și îl
   * pornește singur după, fără drumul prin JS (Finalize -> callback -> createRecorder -> start).
   * Golul rămas e doar oprirea/repornirea encoderului. Ignorat când overlapSec > 0.
   */
  queueHandoff?: boolean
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
  onStuck?: () => void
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
const isStuckError = (e: Error) => /START_TIMEOUT|already|in progress/i.test(e.message)
/** în modul coadă tăiem noi segmentul; maxDuration rămâne doar plasă de siguranță (JS blocat) */
const QUEUE_SAFETY_SEC = 30

/**
 * Înregistrare în buclă: segmente de `segmentSec` secunde, fiecare într-un fișier separat.
 * La un eveniment (tap, buton, impact) salvăm segmentul anterior imediat, iar cel curent
 * îl închidem după `postEventSec` secunde și îl salvăm și pe el.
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

  const exportClip = useCallback(async (rawPath: string, isEventClip = false) => {
    // callback-ul nativ dă uneori file://…, alteori calea simplă: normalizăm, altfel același clip
    // se exporta de două ori și a doua oară fișierul nu mai era în buclă (NoSuchFileException)
    const path = toPath(rawPath)
    if (exported.current.has(path)) return
    exported.current.add(path)
    if (!new File(toUri(path)).exists) {
      // segmentul n-a apucat să scrie nimic (ex. camera din față a pornit și s-a oprit imediat)
      console.warn('Clipul nu există, nu am ce salva:', path)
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
      notify(`Nu am putut salva clipul: ${(e as Error).message}`, 'error')
    }
  }, [])

  const clearHandoff = () => {
    if (handoffTimer.current) clearTimeout(handoffTimer.current)
    handoffTimer.current = null
  }

  /** `handoff` = pornim următorul segment cât timp cel curent încă înregistrează */
  /** `continuation` = segmentul vechi tocmai s-a închis singur (maxDuration): e tot o trecere */
  const startSegment = useCallback(async (handoff = false, continuation = false): Promise<void> => {
    const o = optsRef.current
    if (!want.current || starting.current || !o.ready || !o.videoOutput) return
    if (current.current && !handoff) return
    starting.current = true
    const old = handoff ? current.current : null
    const overlap = o.overlapSec ?? 0
    const queue = overlap <= 0 && !!o.queueHandoff
    let queuedStop = false
    try {
      enforceLoopLimit(o.maxLoopBytes, previousPath.current ? [previousPath.current] : [])
      const path = newLoopFilePath('mp4', o.fileTag)
      const recorder = await o.videoOutput.createRecorder({
        filePath: path,
        maxDuration: queue ? o.segmentSec + QUEUE_SAFETY_SEC : o.segmentSec,
      })
      const seg: Segment = {
        id: ++counter.current,
        recorder,
        path: recorder.filePath || path,
        locked: Date.now() < lockUntil.current,
        startedAt: Date.now(),
        handoff: old ? (overlap > 0 ? 'overlap' : 'queue') : continuation ? 'classic' : 'first',
      }
      if (old && queue) {
        // oprim clipul vechi (Recorder -> STOPPING) și pornim imediat pe cel nou: CameraX îl pune
        // în așteptare și îl pornește singur când fișierul vechi e închis
        retiring.current = old
        queuedStop = true
        await old.recorder.stopRecording().catch(() => {})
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
      if (!want.current) {
        // s-a apăsat stop cât porneam: nu lăsăm o înregistrare „fantomă” pornită
        current.current = seg
        recorder.stopRecording().catch(() => {})
        return
      }
      if (old) retiring.current = old
      current.current = seg
      failures.current = 0
      setSegmentStartedAt(Date.now())
      setIsRecording(true)
      clearHandoff()
      if (overlap > 0 && o.segmentSec > overlap * 2) {
        // următorul segment pornește cu `overlap` secunde înainte ca maxDuration să-l închidă pe ăsta
        handoffTimer.current = setTimeout(() => void startSegment(true), (o.segmentSec - overlap) * 1000)
      } else if (queue) {
        handoffTimer.current = setTimeout(() => void startSegment(true), o.segmentSec * 1000)
      }
    } catch (e) {
      if (handoff && !queuedStop) {
        // n-a mers în paralel: lăsăm segmentul vechi să se închidă normal și pornim după el
        starting.current = false
        return
      }
      if (handoff && old) {
        // coada n-a mers (vechiul e deja oprit): pornim clasic, după ce se închide vechiul
        console.warn('Trecerea în coadă n-a mers, pornesc clasic', e)
        retiring.current = null
        current.current = old.finished ? null : old
        if (old.finished) setTimeout(() => void startSegment(false, true), 300)
        return
      }
      current.current = null
      failures.current++
      if (isStuckError(e as Error) && o.onStuck) {
        // recorder nou + reconfigurare; efectul de mai jos repornește când camera e iar gata
        console.warn('Recorder blocat, refac output-ul video', e)
        o.onStuck()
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
      seg.finished = true
      unmarkActive(seg.path)
      writeTrack(path, seg.startedAt, Date.now())
      logSegment({ path, tag: optsRef.current.fileTag ?? '', handoff: seg.handoff, jsStart: seg.startedAt, jsEnd: Date.now() })
      previousPath.current = path
      if (seg.locked) void exportClip(path, seg.id === eventSegId.current)
      if (retiring.current?.id === seg.id) {
        retiring.current = null
        return
      }
      if (current.current?.id === seg.id) {
        current.current = null
        if (want.current) void startSegment(false, true)
        else setIsRecording(false)
      }
    },
    [exportClip, startSegment],
  )

  const onError = useCallback(
    (seg: Segment, error: Error) => {
      console.warn('Eroare înregistrare', error)
      seg.finished = true
      unmarkActive(seg.path)
      logSegment({ path: seg.path, tag: optsRef.current.fileTag ?? '', handoff: seg.handoff, jsStart: seg.startedAt, jsEnd: Date.now() })
      writeTrack(seg.path, seg.startedAt, Date.now())
      if (retiring.current?.id === seg.id) {
        retiring.current = null
        return
      }
      if (current.current?.id === seg.id) {
        current.current = null
        if (want.current) {
          failures.current++
          setTimeout(() => void startSegment(false, true), 1000)
        } else setIsRecording(false)
      }
    },
    [startSegment],
  )

  const start = useCallback(() => {
    want.current = true
    failures.current = 0
    void startSegment()
  }, [startSegment])

  const stop = useCallback(() => {
    want.current = false
    clearHandoff()
    retiring.current?.recorder.stopRecording().catch(() => {})
    const seg = current.current
    if (seg) seg.recorder.stopRecording().catch(() => {})
    else setIsRecording(false)
  }, [])

  /** Salvează evenimentul: clipul anterior acum, cel curent după postEventSec. */
  const saveEvent = useCallback(
    (reason: string, quiet = false) => {
      const { postEventSec } = optsRef.current
      lastReason.current = reason
      const seg = current.current
      // în fereastra de suprapunere, segmentul anterior încă scrie: îl marcăm și se salvează când se închide
      const old = retiring.current
      if (old) old.locked = true
      const prev = old ? null : previousPath.current
      if (prev) void exportClip(prev, !seg)
      if (!seg) {
        if (optsRef.current.silent) return
        notify(prev ? `${reason}: am salvat ultimul clip` : 'Nu înregistrează, nimic de salvat', prev ? 'save' : 'error')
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
        if (overlap > 0) {
          // tăiem fără gol: pornim segmentul nou, iar pe cel cu evenimentul îl oprim după suprapunere
          void startSegment(true).then(() => {
            setTimeout(() => cur.recorder.stopRecording().catch(() => {}), overlap * 1000)
          })
        } else if (optsRef.current.queueHandoff) {
          // Android: oprim și punem următorul în coadă dintr-o mișcare (vezi startSegment)
          void startSegment(true)
        } else cur.recorder.stopRecording().catch(() => {})
      }, postEventSec * 1000)
      if (!optsRef.current.silent && !quiet) notify(`${reason}: salvez clipul (+${postEventSec}s)`, 'save')
    },
    [exportClip, startSegment],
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
          })
          .catch(() => {})
      }
      return
    }
    if (want.current) {
      const t = setTimeout(() => void startSegment(), 300)
      return () => clearTimeout(t)
    }
  }, [opts.ready, opts.configKey, exportClip, startSegment])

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
