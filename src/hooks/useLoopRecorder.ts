import { useCallback, useEffect, useRef, useState } from 'react'
import type { CameraVideoOutput, Recorder } from 'react-native-vision-camera'
import { notify } from '../lib/events'
import { enforceLoopLimit, newLoopFilePath, saveToGallery } from '../lib/storage'

interface Segment {
  id: number
  recorder: Recorder
  path: string
  locked: boolean
}

interface Options {
  /** null = recorder-ul stă degeaba (ex. camera din față când nu suntem în modul dual) */
  videoOutput: CameraVideoOutput | null
  /** sufix în numele fișierului, ca două recordere pornite în aceeași secundă să nu se calce */
  fileTag?: string
  /** fără toast-uri (pentru recorderul secundar din modul dual) */
  silent?: boolean
  /** se schimbă când se schimbă camera/rezoluția: segmentul curent se închide și pornim altul */
  configKey: string
  /** camera e pornită și configurată */
  ready: boolean
  segmentSec: number
  postEventSec: number
  maxLoopBytes: number
}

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
  const previousPath = useRef<string | null>(null)
  const exported = useRef(new Set<string>())
  const lockUntil = useRef(0)
  const cutTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const counter = useRef(0)
  const failures = useRef(0)
  const starting = useRef(false)

  const exportClip = useCallback(async (path: string) => {
    if (exported.current.has(path)) return
    exported.current.add(path)
    try {
      await saveToGallery(path)
      if (!optsRef.current.silent) notify('Clip salvat în galerie', 'save')
    } catch (e) {
      exported.current.delete(path)
      notify(`Nu am putut salva clipul: ${(e as Error).message}`, 'error')
    }
  }, [])

  const startSegment = useCallback(async (): Promise<void> => {
    const o = optsRef.current
    if (!want.current || current.current || starting.current || !o.ready || !o.videoOutput) return
    starting.current = true
    try {
      enforceLoopLimit(o.maxLoopBytes, previousPath.current ? [previousPath.current] : [])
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
      }
      current.current = seg
      await recorder.startRecording(
        (filePath) => onFinished(seg, filePath),
        (error) => onError(seg, error),
      )
      failures.current = 0
      setSegmentStartedAt(Date.now())
      setIsRecording(true)
    } catch (e) {
      current.current = null
      failures.current++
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
      previousPath.current = path
      if (seg.locked) void exportClip(path)
      if (current.current?.id === seg.id) {
        current.current = null
        if (want.current) void startSegment()
        else setIsRecording(false)
      }
    },
    [exportClip, startSegment],
  )

  const onError = useCallback(
    (seg: Segment, error: Error) => {
      console.warn('Eroare înregistrare', error)
      if (current.current?.id === seg.id) {
        current.current = null
        if (want.current) {
          failures.current++
          setTimeout(() => void startSegment(), 1000)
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
    const seg = current.current
    if (seg) seg.recorder.stopRecording().catch(() => {})
    else setIsRecording(false)
  }, [])

  /** Salvează evenimentul: clipul anterior acum, cel curent după postEventSec. */
  const saveEvent = useCallback(
    (reason: string) => {
      const { postEventSec } = optsRef.current
      const prev = previousPath.current
      if (prev) void exportClip(prev)
      const seg = current.current
      if (!seg) {
        if (optsRef.current.silent) return
        notify(prev ? `${reason}: am salvat ultimul clip` : 'Nu înregistrează, nimic de salvat', prev ? 'save' : 'error')
        return
      }
      seg.locked = true
      lockUntil.current = Date.now() + postEventSec * 1000
      setSavingUntil(lockUntil.current)
      if (cutTimer.current) clearTimeout(cutTimer.current)
      cutTimer.current = setTimeout(() => {
        cutTimer.current = null
        current.current?.recorder.stopRecording().catch(() => {})
      }, postEventSec * 1000)
      if (!optsRef.current.silent) notify(`${reason}: salvez clipul (+${postEventSec}s)`, 'save')
    },
    [exportClip],
  )

  // Schimbare de cameră / rezoluție / stare: închidem segmentul vechi și pornim altul.
  useEffect(() => {
    if (!opts.ready) {
      const seg = current.current
      current.current = null
      if (seg) {
        seg.recorder
          .stopRecording()
          .then(() => {
            previousPath.current = seg.path
            if (seg.locked) void exportClip(seg.path)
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
      current.current?.recorder.stopRecording().catch(() => {})
    },
    [],
  )

  return { isRecording, segmentStartedAt, savingUntil, start, stop, saveEvent, wantsRecording: want }
}
