import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import type { CameraVideoOutput, Recorder } from 'react-native-vision-camera'
import { debugLog } from '../lib/debugLog'
import { notify } from '../lib/events'
import { adoptRecording, type ClipPlace, enforceLoopLimit, enforceParkingLimit, finishProtected, isParkingName, keepFile, markActive, newLoopFilePath, noSpace, unmarkActive } from '../lib/storage'
import { claimClip, isProtected, protectClip, releaseClip, unprotectClip } from '../lib/protect'
import { writeTrack } from '../lib/track'
import { devSegmentClosed } from '../lib/devMetrics'
import { frameStats, probeVideo } from '../../modules/dashcam-storage/src'
import { toPath, toUri } from '../lib/storage-paths'
import { whenHashed } from '../lib/integrity'
import { File } from 'expo-file-system'
import { t as tr } from '../i18n'

interface Segment {
  id: number
  recorder: Recorder
  /** calea din buclă (LOOP_…), unde trebuie să ajungă clipul */
  path: string
  /** unde scrie recorderul de fapt (pe iOS putea fi tmp/) */
  recPath: string
  locked: boolean
  /** momentul în care a pornit înregistrarea (pentru traseu și ștampilă) */
  startedAt: number
  configKey: string
  bitRate?: number
}

interface Options {
  /** null = recorder-ul stă degeaba (ex. camera din față când nu suntem în modul dual) */
  videoOutput: CameraVideoOutput | null
  /** sufix în numele fișierului, ca două recordere pornite în aceeași secundă să nu se calce */
  fileTag?: string
  /** unde se filmează: intră în numele segmentelor care încep de acum */
  place?: ClipPlace
  /** eticheta din ștampila arsă în clip (ex. „FAȚĂ”) */
  label?: string
  /** fără toast-uri (pentru recorderul secundar din modul dual) */
  silent?: boolean
  /** un clip a fost păstrat (mutat în Salvate); `reason` = motivul evenimentului */
  onClipKept?: (path: string, reason: string, isEventClip: boolean) => void
  /**
   * Suprapunere între segmente, în secunde: următorul segment pornește înainte să se
   * închidă cel curent. Merge doar dacă output-ul acceptă două recordere deodată
   * (iOS cu enablePersistentRecorder; Android cu LoopRecording.kt din patch-ul VisionCamera).
   */
  overlapSec?: number
  /** se schimbă când se schimbă camera/rezoluția: segmentul curent se închide și pornim altul */
  configKey: string
  /** bitrate-ul clipurilor care încep de acum; schimbarea lui nu oprește filmarea */
  bitRate?: number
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
  /** mai multe refaceri la rând n-au ajutat; se încearcă mai departe, din ce în ce mai rar */
  onStillStuck?: (why: string) => void
  /** camera e oprită cu voia sistemului (aplicația nu e pe ecran): nu e o defecțiune, așteptăm */
  paused?: boolean
  /** s-a cerut filmarea, dar de la `since` nu se mai scrie nimic */
  onGap?: (since: number, why: string) => void
  /** se scrie din nou; `quiet` = camera fusese oprită cu voia sistemului */
  onGapEnd?: (since: number, why: string, quiet: boolean) => void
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
/**
 * Android: fișierul apare abia la primul cadru codat. Dacă după atât tot nu există sau e gol, camera nu
 * trimite imagine la înregistrare, deși ceasul „REC” merge; altfel aflam abia la sfârșitul segmentului.
 */
const NO_DATA_MS = 15_000
/** după atâtea refaceri fără niciun segment bun (≈ 2 min) spunem că nu merge; încercările continuă la un minut */
const TELL_STUCK_ROUNDS = 6
/** paznicul: cât de des se uită dacă se scrie, cât poate să nu se scrie și cât lasă camera să pornească */
const GUARD_MS = 2_000
const SILENT_MS = 10_000
const NOT_READY_MS = 20_000

/** configurația al cărei clip a fost deja verificat */
let codecLogged = ''
/** ce a ieșit de fapt din encoder, o dată pe configurație: codecul cerut și cel scris pot fi diferite */
function logCodec(path: string, ms: number, configKey: string, asked?: number) {
  if (codecLogged === configKey || ms < HEALTHY_SEGMENT_MS) return
  codecLogged = configKey
  try {
    const p = probeVideo(toPath(path))
    const mbps = ((new File(toUri(path)).size ?? 0) * 8) / ms / 1000
    // cadrele reale: camera poate da mai puține decât i s-au cerut
    void frameStats(path)
      .catch(() => null)
      .then((f) => debugLog('I', 'codec', `scris: ${p ? `${p.mime} ${p.width}×${p.height}${p.hdr ? ' HDR' : ''}` : '?'}, ${mbps.toFixed(1)} Mbps (cerut ${asked ? (asked / 1e6).toFixed(1) : '?'}), ${f?.fps ? f.fps.toFixed(1) : '?'} fps`))
  } catch {}
}

const hasNoData = (path: string) => {
  try {
    const f = new File(toUri(path))
    return !f.exists || !f.size
  } catch {
    return false
  }
}

const isStuckError = (e: Error) => /START_TIMEOUT|already|in progress/i.test(e.message)

const isParkingReason = (reason: string) => /^(Parcare|Parking)/.test(reason)
/** motive care duc clipul în Impact; restul (salvare manuală, frânare bruscă) merg în Salvate */
const isImpactReason = (reason: string) => /^(Impact|Parcare|Parking)/.test(reason)
/** cât de des se verifică, în timpul unui segment, dacă altceva a umplut telefonul */
const SPACE_MS = 30_000

/** clipul e de păstrat: scris pe disc acum, ca o închidere bruscă să nu-l lase în buclă */
function guard(path: string, reason: string, label?: string) {
  const parked = isParkingName(path.split('/').pop() ?? '')
  // ultimul clip de pe drum nu e un eveniment din parcare: rămâne în buclă
  if (!parked && isParkingReason(reason)) return
  const impact = isImpactReason(reason)
  protectClip(path, { impact, prefix: impact && !parked ? 'IMPACT' : undefined, label: label ?? (/_FATA\.(mp4|mov)$/i.test(path) ? tr('FAȚĂ') : undefined) })
}

/**
 * Înregistrare în buclă: segmente de `segmentSec` secunde, fiecare într-un fișier separat.
 * La un eveniment (tap, buton, impact) salvăm segmentul anterior imediat, iar cel curent
 * îl închidem după `postEventSec` secunde și îl salvăm și pe el.
 */
export function useLoopRecorder(opts: Options) {
  const [isRecording, setIsRecording] = useState(false)
  /** s-a cerut filmarea, chiar dacă acum camera se reface și nu se scrie nimic */
  const [wanted, setWanted] = useState(false)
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
  /** paznicul: ultima dată când clipul chiar a crescut, de unde e golul de acum și cât era scris */
  const wroteAt = useRef(0)
  /** ultima clipă în care camera era oprită cu voia sistemului */
  const pausedAt = useRef(0)
  const gap = useRef<{ since: number; why: string; quiet: boolean } | null>(null)
  const progress = useRef({ id: 0, sec: -1 })
  const lastWhy = useRef('')
  const spaceAt = useRef(0)
  /** următoarea încercare programată (ms); până atunci paznicul nu se bagă */
  const retryAt = useRef(0)
  /** segmentul oprit de noi (stop / tăiere după eveniment / schimbare de cameră): nu e „scurt” */
  const stoppedByUs = useRef(new Set<number>())

  const exportClip = useCallback(async (rawPath: string, isEventClip = false) => {
    // callback-ul nativ dă uneori file://…, alteori calea simplă: normalizăm, altfel același clip
    // se exporta de două ori și a doua oară fișierul nu mai era în buclă (NoSuchFileException)
    const path = toPath(rawPath)
    if (exported.current.has(path)) return
    exported.current.add(path)
    // motivul de acum: cât așteptăm amprenta poate veni alt eveniment, pentru alt clip
    const reason = lastReason.current
    if (!new File(toUri(path)).exists) {
      // segmentul n-a apucat să scrie nimic (ex. camera din față a pornit și s-a oprit imediat)
      console.warn('Clipul nu există, nu se poate salva:', path)
      if (previousPath.current && toPath(previousPath.current) === path) previousPath.current = null
      unprotectClip(path)
      return
    }
    const parked = isParkingName(path.split('/').pop() ?? '')
    // ultimul clip de pe drum nu e un eveniment din parcare: rămâne în buclă
    if (!parked && isParkingReason(reason)) return
    // îl mută deja reîncercarea (finishProtected)
    if (!claimClip(path)) return
    try {
      // întâi amprenta din lanț (clipul original), apoi mutarea / ștampila
      await whenHashed(path)
      const impact = isImpactReason(reason)
      const kept = await keepFile(path, {
        impact,
        label: optsRef.current.label ?? (/_FATA\.(mp4|mov)$/i.test(path) ? tr('FAȚĂ') : undefined),
        prefix: impact && !parked ? 'IMPACT' : undefined,
      })
      if (previousPath.current && toPath(previousPath.current) === path) previousPath.current = null
      if (!optsRef.current.silent) notify(parked && impact ? tr('Clip salvat în Clipuri → Parcare') : impact ? tr('Clip blocat în Impact') : tr('Clip salvat în Clipuri'), 'save')
      optsRef.current.onClipKept?.(kept.path, reason, isEventClip)
    } catch (e) {
      exported.current.delete(path)
      // rămâne pe lista clipurilor de păstrat: nu se șterge și se încearcă din nou la următorul segment
      notify(tr('Clipul nu s-a putut muta la păstrare ({message}). Nu se șterge; încerc din nou.', { message: (e as Error).message }), 'error')
    } finally {
      releaseClip(path)
    }
  }, [])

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
      // întâi eliberează loc clipurile de același fel cu cel care începe
      if (o.place === 'parking') enforceParkingLimit()
      enforceLoopLimit(o.maxLoopBytes, previousPath.current ? [previousPath.current] : [])
      if (o.place !== 'parking') enforceParkingLimit()
      const path = newLoopFilePath('mp4', o.fileTag, o.place)
      // și crearea are limită: o promisiune fără răspuns ar ține `starting` pornit și nimic n-ar mai reporni
      const recorder = await withTimeout(o.videoOutput.createRecorder({ filePath: path, maxDuration: o.segmentSec, targetBitRate: o.bitRate }), START_TIMEOUT_MS)
      const seg: Segment = {
        id: ++counter.current,
        recorder,
        path,
        recPath: recorder.filePath || path,
        locked: Date.now() < lockUntil.current,
        startedAt: Date.now(),
        configKey: o.configKey,
        bitRate: o.bitRate,
      }
      markActive(seg.path)
      markActive(seg.recPath)
      if (seg.locked) guard(seg.path, lastReason.current, o.label)
      if (!o.silent) void finishProtected()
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
        unmarkActive(seg.recPath)
        recorder.cancelRecording().catch(() => {})
        throw e
      }
      if (!want.current) {
        // s-a apăsat stop cât porneam: nu lăsăm o înregistrare „fantomă” pornită
        if (old && current.current?.id === old.id) retiring.current = old
        current.current = seg
        stoppedByUs.current.add(seg.id)
        recorder.stopRecording().catch(() => {})
        return
      }
      // Android: segmentul alăturat începe de la ultimul cadru-cheie, deci puțin înainte de cerere
      const head = Platform.OS === 'android' ? recorder.recordedDuration * 1000 : 0
      if (head > 0 && head < 5000) seg.startedAt = Date.now() - head
      // cel vechi se putea închide cât pornea ăsta: atunci nu mai e nimic de retras
      if (old && current.current?.id === old.id) retiring.current = old
      current.current = seg
      debugLog('D', 'filmare', `segment ${seg.id} pornit${old ? ` (suprapus, cu ${Math.round(head)} ms în urmă)` : ''}`, seg.path.split('/').pop())
      setSegmentStartedAt(Date.now())
      // Android: „REC” apare abia când fișierul chiar crește (vezi check)
      if (Platform.OS !== 'android') wrote()
      else for (const ms of [300, 800, 1500, 3000]) setTimeout(() => check(), ms)
      if (Platform.OS === 'android')
        setTimeout(() => {
          if (!want.current || current.current?.id !== seg.id || !hasNoData(seg.recPath)) return
          current.current = null
          unmarkActive(seg.path)
          unmarkActive(seg.recPath)
          recorder.cancelRecording().catch(() => {})
          recoverStuck(tr('camera nu trimite imagine la înregistrare'))
        }, NO_DATA_MS)
      const overlap = o.overlapSec ?? 0
      clearHandoff()
      if (overlap > 0 && o.segmentSec > overlap * 2) {
        // următorul segment pornește cu `overlap` secunde înainte ca maxDuration să-l închidă pe ăsta
        handoffTimer.current = setTimeout(() => void startSegment(true), (o.segmentSec - overlap) * 1000)
      }
    } catch (e) {
      if (handoff) {
        // n-a mers în paralel: lăsăm segmentul vechi să se închidă normal și pornim după el
        console.warn('Segmentul următor nu a pornit în paralel', e)
        starting.current = false
        // s-a închis deja, cât așteptam: el nu mai are cum să-l pornească pe următorul
        if (want.current && !current.current) void startSegment()
        return
      }
      current.current = null
      failures.current++
      lastWhy.current = tr('nu pornește: {0}', { 0: (e as Error).message.split('\n')[0] })
      if (!want.current) return
      // recorder nou + reconfigurare; reluăm când camera e iar gata
      if (isStuckError(e as Error) || failures.current >= 3) {
        failures.current = 0
        recoverStuck(lastWhy.current)
      } else retry(800 * failures.current)
    } finally {
      starting.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onFinished = useCallback(
    (seg: Segment, filePath: string) => {
      unmarkActive(seg.path)
      unmarkActive(seg.recPath)
      const path = adoptRecording(filePath || seg.recPath, seg.path)
      writeTrack(path, seg.startedAt, Date.now())
      devSegmentClosed(path, seg.startedAt, frameStats)
      previousPath.current = path
      if (seg.locked || isProtected(path)) void exportClip(path, seg.id === eventSegId.current)
      const ranMs = Date.now() - seg.startedAt
      debugLog('D', 'filmare', `segment ${seg.id} închis după ${Math.round(ranMs / 1000)} s`, path.split('/').pop())
      logCodec(path, ranMs, `${seg.configKey}|${seg.bitRate ?? ''}`, seg.bitRate)
      const ours = stoppedByUs.current.delete(seg.id)
      if (ranMs >= HEALTHY_SEGMENT_MS) {
        failures.current = 0
        shortRuns.current = 0
        stuckRounds.current = 0
      }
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
          recoverStuck(tr('segmente de sub 3 s la rând (camera nu dă cadre)'))
          return
        }
        void startSegment()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exportClip, startSegment],
  )

  const retry = (ms: number) => {
    retryAt.current = Date.now() + ms
    setTimeout(() => {
      if (want.current && !current.current) void startSegment()
    }, ms)
  }

  /**
   * Recorder blocat: refacem output-ul (ecranul decide cât de adânc: output nou / sesiune nouă) și
   * reluăm după o pauză care crește (2, 4, 8 … 60 s), ca să nu ardem camera într-o buclă. Nu renunțăm
   * niciodată: cât vrei să filmezi, se încearcă mai departe.
   */
  const recoverStuck = (why: string) => {
    const round = ++stuckRounds.current
    lastWhy.current = why
    console.warn('Recorder blocat:', why)
    // camera secundară nu are voie să tot refacă sesiunea în care cealaltă filmează bine
    if (!optsRef.current.silent || round <= TELL_STUCK_ROUNDS) optsRef.current.onStuck?.(why, round)
    if (round === TELL_STUCK_ROUNDS) optsRef.current.onStillStuck?.(why)
    retry(Math.min(60_000, 2000 * 2 ** Math.min(round - 1, 6)))
  }

  /** clipul crește: „REC” e adevărat, iar un gol, dacă era, s-a terminat */
  const wrote = () => {
    wroteAt.current = Date.now()
    if (!want.current) return
    setIsRecording(true)
    const g = gap.current
    gap.current = null
    lastWhy.current = ''
    if (g) optsRef.current.onGapEnd?.(g.since, g.why, g.quiet)
  }

  /** Paznicul: nu întreabă recorderul dacă merge, ci se uită dacă în clip mai intră imagine. */
  const check = () => {
    const o = optsRef.current
    if (!want.current || !o.videoOutput) return
    const now = Date.now()
    const seg = current.current
    // altă aplicație a umplut telefonul în mijlocul segmentului: facem loc acum, nu la următorul
    if (!o.silent && now - spaceAt.current > SPACE_MS) {
      spaceAt.current = now
      if (noSpace()) {
        if (o.place === 'parking') enforceParkingLimit()
        enforceLoopLimit(o.maxLoopBytes, previousPath.current ? [previousPath.current] : [])
      }
    }
    if (seg) {
      let sec = -1
      try {
        sec = seg.recorder.recordedDuration
      } catch {}
      const p = progress.current
      if ((p.id !== seg.id ? sec > 0 : sec > p.sec) && (Platform.OS !== 'android' || !hasNoData(seg.recPath))) {
        progress.current = { id: seg.id, sec }
        return wrote()
      }
    }
    if (o.paused) {
      pausedAt.current = now
      if (now - wroteAt.current > SILENT_MS) gap.current ??= { since: wroteAt.current, why: tr('aplicația nu era pe ecran'), quiet: true }
      return
    }
    // la întoarcerea pe ecran, camera are și ea câteva secunde să pornească
    const silent = now - Math.max(wroteAt.current, pausedAt.current)
    if (silent < SILENT_MS) return
    // un gol început cu aplicația în fundal devine unul adevărat dacă nici acum nu se scrie
    if (!gap.current || gap.current.quiet) {
      const why = lastWhy.current || (o.ready ? tr('camera nu trimite imagine la înregistrare') : tr('camera nu răspunde'))
      gap.current = gap.current ? { since: gap.current.since, why: `${gap.current.why}, ${why}`, quiet: false } : { since: wroteAt.current, why, quiet: false }
      setIsRecording(false)
      o.onGap?.(gap.current.since, gap.current.why)
    }
    if (starting.current || now < retryAt.current + 1000) return
    if (seg) {
      // pornit, dar mut: îl închidem (ce a apucat să scrie rămâne) și luăm un recorder nou
      current.current = null
      clearHandoff()
      stoppedByUs.current.add(seg.id)
      unmarkActive(seg.path)
      unmarkActive(seg.recPath)
      const end = hasNoData(seg.recPath) ? seg.recorder.cancelRecording() : seg.recorder.stopRecording()
      end.catch(() => {})
      recoverStuck(tr('camera nu trimite imagine la înregistrare'))
    } else if (o.ready) void startSegment()
    else if (silent > NOT_READY_MS) recoverStuck(tr('camera nu răspunde'))
  }
  const checkRef = useRef(check)
  checkRef.current = check
  useEffect(() => {
    const id = setInterval(() => checkRef.current(), GUARD_MS)
    return () => clearInterval(id)
  }, [])

  const onError = useCallback(
    (seg: Segment, error: Error) => {
      console.warn('Eroare înregistrare', error)
      unmarkActive(seg.path)
      unmarkActive(seg.recPath)
      writeTrack(adoptRecording(seg.recPath, seg.path), seg.startedAt, Date.now())
      if (retiring.current?.id === seg.id) {
        retiring.current = null
        return
      }
      if (current.current?.id === seg.id) {
        current.current = null
        if (want.current) {
          // o eroare după un segment lung nu se adună cu erorile vechi
          if (Date.now() - seg.startedAt >= HEALTHY_SEGMENT_MS) failures.current = 0
          failures.current++
          // erori la rând (nu se mai golesc la fiecare pornire reușită): după 3, refacem camera
          if (failures.current >= 3) {
            failures.current = 0
            recoverStuck(tr('erori de înregistrare la rând: {0}', { 0: error.message.split('\n')[0] }))
          } else retry(1000 * failures.current)
        } else setIsRecording(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [startSegment],
  )

  const start = useCallback(() => {
    if (!want.current) {
      wroteAt.current = Date.now()
      gap.current = null
      lastWhy.current = ''
      retryAt.current = 0
    }
    want.current = true
    setWanted(true)
    failures.current = 0
    shortRuns.current = 0
    stuckRounds.current = 0
    void startSegment()
  }, [startSegment])

  const stop = useCallback(() => {
    want.current = false
    setWanted(false)
    const g = gap.current
    gap.current = null
    if (g) optsRef.current.onGapEnd?.(g.since, g.why, g.quiet)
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
          unmarkActive(seg.recPath)
          setIsRecording(false)
        }
      }, 6000)
    } else setIsRecording(false)
  }, [])

  /** Închide segmentul curent și pornește altul, fără gol în filmare. */
  const cut = useCallback(() => {
    const overlap = optsRef.current.overlapSec ?? 0
    const cur = current.current
    if (!cur) return
    stoppedByUs.current.add(cur.id)
    if (overlap > 0) {
      // pornim segmentul nou, iar pe cel vechi îl oprim după suprapunere
      void startSegment(true).then(() => {
        setTimeout(() => cur.recorder.stopRecording().catch(() => {}), overlap * 1000)
      })
    } else cur.recorder.stopRecording().catch(() => {})
  }, [startSegment])

  /** Salvează evenimentul: clipul anterior acum, cel curent după postEventSec. */
  const saveEvent = useCallback(
    (reason: string, quiet = false) => {
      const { postEventSec } = optsRef.current
      const seg = current.current
      // o frânare sau o salvare manuală imediat după impact nu scoate clipul din Impact
      const pendingImpact = (seg?.locked || retiring.current?.locked) && isImpactReason(lastReason.current)
      if (!pendingImpact || isImpactReason(reason)) lastReason.current = reason
      // în fereastra de suprapunere, segmentul anterior încă scrie: îl marcăm și se salvează când se închide
      const old = retiring.current
      const why = lastReason.current
      const label = optsRef.current.label
      if (old) {
        old.locked = true
        guard(old.path, why, label)
      }
      const prev = old ? null : previousPath.current
      if (prev) {
        guard(prev, why, label)
        void exportClip(prev, !seg)
      }
      if (!seg) {
        if (optsRef.current.silent) return
        notify(prev ? tr('{reason}: ultimul clip a fost salvat', { reason }) : tr('Înregistrarea e oprită: nu există clip de salvat'), prev ? 'save' : 'error')
        return
      }
      seg.locked = true
      guard(seg.path, why, label)
      eventSegId.current = seg.id
      lockUntil.current = Date.now() + postEventSec * 1000
      setSavingUntil(lockUntil.current)
      if (cutTimer.current) clearTimeout(cutTimer.current)
      cutTimer.current = setTimeout(() => {
        cutTimer.current = null
        cut()
      }, postEventSec * 1000)
      if (!optsRef.current.silent && !quiet) notify(tr('{reason}: se salvează clipul (+{postEventSec}s)', { reason, postEventSec }), 'save')
    },
    [exportClip, cut],
  )

  // Schimbare de cameră / rezoluție / stare: închidem segmentul vechi și pornim altul.
  useEffect(() => {
    if (!opts.ready) {
      clearHandoff()
      retiring.current?.recorder.stopRecording().catch(() => {})
      const seg = current.current
      current.current = null
      // oprită chiar când se reconfigurează camera: segmentul nu mai anunță el sfârșitul
      if (!want.current) setIsRecording(false)
      if (seg) {
        seg.recorder
          .stopRecording()
          .then(() => {
            unmarkActive(seg.path)
            unmarkActive(seg.recPath)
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

  return { isRecording, wanted, segmentStartedAt, savingUntil, start, stop, cut, saveEvent, wantsRecording: want }
}
