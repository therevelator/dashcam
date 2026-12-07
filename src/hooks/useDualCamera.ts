import { useEffect, useRef, useState } from 'react'
import {
  type CameraDevice,
  type CameraOutput,
  type CameraSession,
  type Constraint,
  useOrientation,
  VisionCamera,
} from 'react-native-vision-camera'

export interface DualPair {
  back: CameraDevice
  front: CameraDevice
}

/**
 * Perechea spate + față pe care telefonul o poate folosi simultan.
 * undefined = încă verificăm, null = telefonul nu suportă multi-cam față + spate.
 */
export function useDualPair(): DualPair | null | undefined {
  const [pair, setPair] = useState<DualPair | null | undefined>(undefined)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!VisionCamera.supportsMultiCamSessions) return null
      const factory = await VisionCamera.createDeviceFactory()
      const combos = factory.supportedMultiCamDeviceCombinations
      const score = (d: CameraDevice) => (d.type === 'wide-angle' ? 0 : 1)
      let best: DualPair | null = null
      for (const combo of combos) {
        const backs = combo.filter((d) => d.position === 'back').sort((a, b) => score(a) - score(b))
        const front = combo.find((d) => d.position === 'front')
        if (!backs.length || !front) continue
        const candidate = { back: backs[0], front }
        if (!best || score(candidate.back) < score(best.back)) best = candidate
      }
      return best
    })()
      .then((p) => !cancelled && setPair(p))
      .catch(() => !cancelled && setPair(null))
    return () => {
      cancelled = true
    }
  }, [])
  return pair
}

interface Options {
  enabled: boolean
  pair: DualPair | null | undefined
  backOutputs: CameraOutput[]
  frontOutputs: CameraOutput[]
  backConstraints: Constraint[]
  frontConstraints: Constraint[]
  isActive: boolean
  /** se schimbă când trebuie reconfigurată sesiunea (rezoluție, audio etc.) */
  configKey: string
  onError: (e: Error) => void
}

/**
 * Sesiune multi-cam cu camera din spate și cea din față în același timp.
 * Hook-ul `useCamera` din VisionCamera merge doar cu o cameră, așa că aici
 * folosim API-ul imperativ: createCameraSession(true) + configure([spate, față]).
 */
export function useDualCamera(o: Options) {
  const [session, setSession] = useState<CameraSession>()
  const [configuredFor, setConfiguredFor] = useState('')
  const [running, setRunning] = useState(false)
  const onError = useRef(o.onError)
  onError.current = o.onError

  // 1. sesiunea
  useEffect(() => {
    if (!o.enabled || !o.pair) return
    let cancelled = false
    let s: CameraSession | undefined
    const subs: { remove: () => void }[] = []
    VisionCamera.createCameraSession(true)
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        s = created
        subs.push(
          created.addOnStartedListener(() => setRunning(true)),
          created.addOnStoppedListener(() => setRunning(false)),
          created.addOnErrorListener((e) => onError.current(e)),
        )
        setSession(created)
      })
      .catch((e) => onError.current(e as Error))
    return () => {
      cancelled = true
      subs.forEach((x) => x.remove())
      setSession(undefined)
      setRunning(false)
      setConfiguredFor('')
      if (s) {
        const dead = s
        dead
          .stop()
          .catch(() => {})
          .then(() => dead.configure([]))
          .catch(() => {})
          .finally(() => dead.dispose())
      }
    }
  }, [o.enabled, o.pair])

  // 2. orientarea output-urilor (aplicația e blocată pe landscape)
  const orientation = useOrientation(o.enabled ? 'interface' : undefined)
  useEffect(() => {
    if (!orientation) return
    for (const out of [...o.backOutputs, ...o.frontOutputs]) out.outputOrientation = orientation
  }, [orientation, o.backOutputs, o.frontOutputs])

  // 3. conexiunile spate + față; încercăm de câteva ori, pentru că sesiunea cu o
  //    singură cameră poate încă elibera camera când trecem în modul dual
  const latest = useRef(o)
  latest.current = o
  useEffect(() => {
    if (!session || !o.pair) return
    let cancelled = false
    const key = o.configKey
    const attempt = async (n: number): Promise<void> => {
      const cur = latest.current
      try {
        await session.configure([
          {
            input: cur.pair!.back,
            outputs: cur.backOutputs.map((output) => ({ output, mirrorMode: 'off' as const })),
            constraints: cur.backConstraints,
          },
          {
            input: cur.pair!.front,
            outputs: cur.frontOutputs.map((output) => ({ output, mirrorMode: 'auto' as const })),
            constraints: cur.frontConstraints,
          },
        ])
        if (cancelled) return
        setConfiguredFor(key)
        if (latest.current.isActive && !session.isRunning) await session.start()
      } catch (e) {
        if (cancelled) return
        if (n < 3) {
          await new Promise((r) => setTimeout(r, 1000 * (n + 1)))
          if (!cancelled) return attempt(n + 1)
        } else onError.current(e as Error)
      }
    }
    void attempt(0)
    return () => {
      cancelled = true
    }
    // backOutputs/frontOutputs/constraints sunt incluse în configKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, o.pair, o.configKey])

  // 4. pornire / oprire (aplicația în fundal)
  useEffect(() => {
    if (!session || configuredFor !== o.configKey) return
    if (o.isActive && !session.isRunning) session.start().catch((e) => onError.current(e as Error))
    if (!o.isActive && session.isRunning) session.stop().catch(() => {})
  }, [session, o.isActive, configuredFor, o.configKey])

  return { session, ready: !!session && running && configuredFor === o.configKey }
}
