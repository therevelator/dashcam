import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import {
  type CameraController,
  type CameraDevice,
  type CameraOutput,
  type CameraSession,
  type Constraint,
  type MirrorMode,
  useOrientation,
  VisionCamera,
} from 'react-native-vision-camera'

export interface EngineConnection {
  device: CameraDevice
  /** primul output e preview-ul conexiunii */
  outputs: CameraOutput[]
  mirrorMode: MirrorMode
  constraints: Constraint[]
}

interface Options {
  /** [camera principală] sau [spate, față] în modul dual */
  connections: EngineConnection[]
  /**
   * Identitatea configurației (device-uri, output-uri, rezoluție...). Doar când se schimbă
   * reconfigurăm sesiunea. Orientarea NU intră aici: rotirea nu trebuie să atingă recorderul.
   */
  configKey: string
  /** aplicația e în față */
  isActive: boolean
  /** zoom / expunere / low light boost pentru prima conexiune (camera principală / spate) */
  zoom: number
  exposure: number
  lowLightBoost?: boolean
  onLowLightBoostError?: (e: Error) => void
  onError: (e: Error, wasReady: boolean) => void
  /** sesiunea se reface de la zero (pentru Jurnal) */
  onReset?: (why: string) => void
}

/** CameraX: comenzi trimise cât camera încă se deschide; se aplică oricum la (re)pornire */
const isBenign = (e: Error) => /camera is not active|operation ?cancel|not yet ready/i.test(e.message)

/** cât așteptăm să pornească fluxul după start() înainte să reconfigurăm de la zero */
const START_WATCHDOG_MS = 6000
const MAX_CONFIGURE_TRIES = 4
/**
 * Nicio comandă nativă (configure / start / stop) nu are voie să țină coada la nesfârșit. Înainte,
 * o promisiune care nu se mai întorcea (CameraX blocat după o eroare a camerei) bloca toată coada:
 * nicio reconfigurare nu mai ajungea la cameră, iar aplicația rămânea cu înregistrarea moartă până
 * la repornirea telefonului (serviciul Live ține procesul viu, deci nici închiderea aplicației nu ajuta).
 */
const OP_TIMEOUT_MS = 12_000
/** cel mult atâtea refaceri complete ale sesiunii în RESET_WINDOW_MS; apoi spunem că nu merge */
const MAX_RESETS = 6
const RESET_WINDOW_MS = 10 * 60_000

class OpTimeout extends Error {}
const timed = <T,>(p: Promise<T>, what: string, ms = OP_TIMEOUT_MS) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new OpTimeout(`Camera nu răspunde (${what})`)), ms)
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
 * O singură sesiune de cameră pentru tot ecranul, pentru camera simplă și pentru față + spate.
 *
 * De ce: pe Android toate sesiunile VisionCamera folosesc același ProcessCameraProvider, iar
 * configure() / dispose() fac unbindAll(). Cu o sesiune pentru <Camera> și alta pentru modul
 * dual, închiderea uneia o dezlega pe cealaltă (preview negru, schimbarea camerei fără efect).
 * Aici toate operațiile (configure, start, stop) trec printr-o coadă serială, iar orientarea se
 * trimite direct pe output-uri, fără reconfigurare (deci fără să oprească înregistrarea).
 * Pe iOS sesiunea multi-cam e alt tip de obiect, deci acolo o recreăm doar la intrarea / ieșirea
 * din modul dual.
 */
export function useCameraEngine(o: Options) {
  const wantsMulti = o.connections.length > 1
  // Android: flag-ul e ignorat, păstrăm aceeași sesiune tot timpul
  const sessionKind = Platform.OS === 'ios' && wantsMulti ? 'multi' : 'default'

  const [session, setSession] = useState<CameraSession>()
  /** se schimbă la o refacere completă: sesiune nouă de la zero */
  const [sessionGen, setSessionGen] = useState(0)
  const [running, setRunning] = useState(false)
  const [configuredKey, setConfiguredKey] = useState('')
  const [controllers, setControllers] = useState<CameraController[]>([])
  const latest = useRef(o)
  latest.current = o

  // starea reală a camerei, citită din coadă (state-ul React vine cu întârziere)
  const runningRef = useRef(false)
  const stoppedWaiters = useRef<(() => void)[]>([])
  const markRunning = (v: boolean) => {
    runningRef.current = v
    setRunning(v)
    if (!v) {
      stoppedWaiters.current.splice(0).forEach((w) => w())
    }
  }
  /** așteaptă onStopped (camerele închise) cel mult `ms` */
  const waitStopped = (ms: number) =>
    new Promise<void>((resolve) => {
      if (!runningRef.current) return resolve()
      const t = setTimeout(resolve, ms)
      stoppedWaiters.current.push(() => {
        clearTimeout(t)
        resolve()
      })
    })

  // ---- coadă serială: niciodată două configure/start/stop în paralel ----
  const queue = useRef<Promise<void>>(Promise.resolve())
  const enqueue = (op: () => Promise<void>) => {
    queue.current = queue.current.then(op, op).catch((e) => {
      if (e instanceof OpTimeout) hardReset(e.message)
    })
  }

  // ---- refacere completă: sesiune nouă, coadă nouă (o comandă blocată rămâne în urmă) ----
  const resetsAt = useRef<number[]>([])
  const lastReset = useRef(0)
  const hardReset = (why: string) => {
    const now = Date.now()
    if (now - lastReset.current < 4000) return
    resetsAt.current = resetsAt.current.filter((t) => now - t < RESET_WINDOW_MS)
    if (resetsAt.current.length >= MAX_RESETS) {
      latest.current.onError(new Error(`Camera nu își revine: ${why}`), false)
      return
    }
    lastReset.current = now
    resetsAt.current.push(now)
    latest.current.onReset?.(why)
    queue.current = Promise.resolve()
    tries.current = 0
    setSessionGen((g) => g + 1)
  }

  // ---- sesiunea ----
  useEffect(() => {
    let cancelled = false
    let s: CameraSession | undefined
    const subs: { remove: () => void }[] = []
    VisionCamera.createCameraSession(Platform.OS === 'android' || sessionKind === 'multi')
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        s = created
        subs.push(
          created.addOnStartedListener(() => markRunning(true)),
          created.addOnStoppedListener(() => markRunning(false)),
          created.addOnErrorListener((e) => {
            if (isBenign(e)) return
            latest.current.onError(e, true)
            // eroare din mers (camera deconectată / ocupată / HAL): nu așteptăm să se repare singură
            setTimeout(() => hardReset(e.message.split('\n')[0]), 1500)
          }),
        )
        setSession(created)
      })
      .catch((e) => latest.current.onError(e as Error, false))
    return () => {
      cancelled = true
      subs.forEach((x) => x.remove())
      setSession(undefined)
      markRunning(false)
      setConfiguredKey('')
      setControllers([])
      if (s) {
        // imediat, nu înlănțuit: unbindAll() trebuie să ajungă înaintea sesiunii următoare
        s.configure([]).catch(() => {})
        s.dispose()
      }
    }
  }, [sessionKind, sessionGen])

  // ---- orientarea: doar pe output-uri (video: pentru segmentele următoare; preview: imediat) ----
  const orientation = useOrientation('interface')
  const orientationRef = useRef(orientation)
  orientationRef.current = orientation
  const applyOrientation = () => {
    const or = orientationRef.current
    if (!or) return
    for (const c of latest.current.connections) for (const out of c.outputs) out.outputOrientation = or
  }
  useEffect(applyOrientation, [orientation, o.configKey])

  // ---- revenirea din fundal: legăm totul de la zero (camera era oprită oricum) ----
  const [resumeTick, setResumeTick] = useState(0)
  const wasActive = useRef(o.isActive)
  useEffect(() => {
    if (o.isActive && !wasActive.current) setResumeTick((t) => t + 1)
    wasActive.current = o.isActive
  }, [o.isActive])

  // reîncercări și watchdog-ul de pornire tot printr-o reconfigurare
  const [retryTick, setRetryTick] = useState(0)
  const tries = useRef(0)
  // configurație nouă (ex. rezoluție coborâtă): încercările se numără de la zero
  useEffect(() => {
    tries.current = 0
  }, [o.configKey])

  const desiredKey = `${o.configKey}#${resumeTick}#${retryTick}#${sessionGen}`
  const desiredKeyRef = useRef(desiredKey)
  desiredKeyRef.current = desiredKey

  // ---- configure ----
  useEffect(() => {
    if (!session) return
    const key = desiredKey
    enqueue(async () => {
      // între timp s-a cerut altă configurație: o lăsăm pe aceea
      if (desiredKeyRef.current !== key) return
      const cur = latest.current
      applyOrientation()
      try {
        // Niciodată nu legăm camera din nou cât rulează: pe Android configure() face unbindAll()
        // și bind imediat, iar cu camera încă deschisă (mai ales în multi-cam) preview-urile
        // rămâneau negre. Exact ca la revenirea din fundal (care mergea): oprim, așteptăm să se
        // închidă camerele, legăm, pornim.
        if (runningRef.current || session.isRunning) {
          await timed(session.stop(), 'stop')
          await waitStopped(2000)
          // CameraX mai eliberează camera câteva zeci de ms după CLOSED
          await new Promise((r) => setTimeout(r, 150))
          if (desiredKeyRef.current !== key) return
        }
        const ctrls = await timed(session.configure(
          cur.connections.map((c, i) => ({
            input: c.device,
            outputs: c.outputs.map((output) => ({ output, mirrorMode: c.mirrorMode })),
            constraints: c.constraints,
            initialZoom: i === 0 ? cur.zoom : undefined,
            initialExposureBias: i === 0 ? cur.exposure : undefined,
          })),
        ), 'configure')
        if (desiredKeyRef.current !== key) return
        setControllers(ctrls)
        setConfiguredKey(key)
        if (latest.current.isActive) await timed(session.start(), 'start')
      } catch (e) {
        if (e instanceof OpTimeout) throw e
        if (desiredKeyRef.current !== key) return
        tries.current++
        if (tries.current < MAX_CONFIGURE_TRIES) {
          // camera poate fi încă ținută de sesiunea / aplicația de dinainte
          setTimeout(() => setRetryTick((t) => t + 1), 800 * tries.current)
        } else {
          latest.current.onError(e as Error, false)
        }
      }
    })
    // connections sunt descrise de configKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, desiredKey])

  const configured = !!session && configuredKey === desiredKey

  // ---- start / stop după starea aplicației ----
  useEffect(() => {
    if (!session || !configured) return
    enqueue(async () => {
      const active = latest.current.isActive
      try {
        if (active && !session.isRunning) await timed(session.start(), 'start')
        if (!active && session.isRunning) await timed(session.stop(), 'stop')
      } catch (e) {
        if (e instanceof OpTimeout) throw e
        if (!isBenign(e as Error)) latest.current.onError(e as Error, true)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, o.isActive, configured])

  const resetForKey = useRef(new Set<string>())
  // ---- watchdog: configurată și activă, dar camera nu pornește -> reconfigurăm ----
  useEffect(() => {
    if (running) {
      tries.current = 0
      return
    }
    if (!configured || !o.isActive) return
    const t = setTimeout(() => {
      if (tries.current >= MAX_CONFIGURE_TRIES) {
        // legată, dar camera nu pornește deloc (ex. combinație de rezoluții refuzată în multi-cam)
        latest.current.onError(new Error('Camera nu pornește cu setările curente'), false)
        // o singură dată pe configurație: sesiune nouă de la zero (camera poate fi rămasă blocată)
        if (!resetForKey.current.has(o.configKey)) {
          resetForKey.current.add(o.configKey)
          hardReset('camera nu pornește')
        }
        return
      }
      tries.current++
      setRetryTick((x) => x + 1)
    }, START_WATCHDOG_MS)
    return () => clearTimeout(t)
  }, [configured, running, o.isActive])

  // ---- zoom / expunere / low light boost pe camera principală ----
  // se trimit din nou și când pornește camera: CameraX le refuză cât timp încă se deschide
  const main = controllers[0]
  useEffect(() => {
    if (!main || !running) return
    main.setZoom(o.zoom).catch(() => {})
  }, [main, running, o.zoom])
  useEffect(() => {
    if (!main || !running) return
    main.setExposureBias(o.exposure).catch(() => {})
  }, [main, running, o.exposure])
  useEffect(() => {
    if (!main || !running || o.lowLightBoost == null) return
    main.configure({ enableLowLightBoost: o.lowLightBoost }).catch((e: Error) => {
      if (!isBenign(e)) latest.current.onLowLightBoostError?.(e)
    })
  }, [main, running, o.lowLightBoost])

  // ---- zoom live (ciupire): direct pe controller, fără să treacă prin starea ecranului ----
  // Un singur setZoom în zbor; cât așteaptă, păstrăm doar ultima valoare cerută.
  const zoomBusy = useRef(false)
  const zoomNext = useRef<number | null>(null)
  const setZoomNow = useCallback((z: number) => {
    const c = controllers[0]
    if (!c || !runningRef.current) return
    zoomNext.current = z
    if (zoomBusy.current) return
    const pump = () => {
      const v = zoomNext.current
      zoomNext.current = null
      if (v == null) {
        zoomBusy.current = false
        return
      }
      zoomBusy.current = true
      c.setZoom(v).catch(() => {}).finally(pump)
    }
    pump()
  }, [controllers])

  // intervalul real de zoom al sesiunii (poate fi mai mic decât al device-ului, după output-uri)
  // și factorul de afișare: pe iPhone camera virtuală are zoom 1 = 0,5x pe ecran
  const zoomInfo = (() => {
    const c = controllers[0]
    if (!c || !running) return null
    try {
      const min = c.minZoom
      const max = c.maxZoom
      const scale = c.zoom > 0 && c.displayableZoomFactor > 0 ? c.displayableZoomFactor / c.zoom : 1
      if (!(min > 0) || !(max > 0)) return null
      return { min, max, scale: Number.isFinite(scale) && scale > 0 ? scale : 1 }
    } catch {
      return null
    }
  })()

  const setTorch = useCallback(
    (on: boolean) => {
      main?.setTorchMode(on ? 'on' : 'off').catch(() => {})
    },
    [main],
  )

  return {
    setZoomNow,
    /** null cât camera nu rulează */
    zoomInfo,
    /** sesiunea e legată exact pe configurația cerută, aplicația e în față și camera merge */
    ready: configured && running && o.isActive,
    /** configurația curentă e legată (folosit ca să știm dacă o eroare vine „din mers”) */
    configured,
    /** blițul (torța) camerei principale: pentru semnalizare / Live */
    setTorch,
    /** refacere completă a sesiunii (recorder blocat care nu-și revine din output nou) */
    reset: hardReset,
  }
}
