import type { EventSubscription } from 'expo'
import { Accelerometer, Barometer, Gyroscope, LightSensor, Magnetometer } from 'expo-sensors'
import { monoNs } from './clock'
import { SensorAligner } from './clockCore'

/**
 * Hub unic de senzori. În expo-sensors intervalul e GLOBAL pe tip de senzor: fiecare hook care
 * chema `Accelerometer.setUpdateInterval()` îl schimba pentru toți (ultimul câștiga). Live cerea
 * 100 ms, deci cât era deschisă pagina Live, detecția de impact și gropile mergeau la 10 Hz.
 *
 * Acum hub-ul ține un singur abonament nativ pe senzor, la cel mai MIC interval cerut de abonați,
 * și dă fiecărui abonat probe rărite la intervalul lui. Un abonat lent (Live, 100 ms) nu mai poate
 * încetini unul rapid (impact, 50 ms). Fiecare probă primește `t_mono_ns` din timestamp-ul nativ al
 * senzorului, aliniat la ceasul monoton (clock.ts), nu ora la care ajunge în JS.
 */

export type Stamped<M> = M & {
  /** momentul probei pe ceasul monoton, ns (din timestamp-ul nativ, nu din Date.now()) */
  t_mono_ns: number
}

/** cel mai mic interval acceptat (100 Hz); sub el Android 12+ cere permisiune specială */
const MIN_INTERVAL_MS = 10

interface Sensor<M> {
  setUpdateInterval(ms: number): void
  addListener(l: (m: M) => void): EventSubscription
}

interface Sub<M> {
  intervalMs: number
  /** t_mono_ns al ultimei probe date abonatului */
  last: number
  fn: (m: Stamped<M>) => void
}

export interface StreamStats {
  /** intervalul cerut senzorului acum, ms (0 = oprit) */
  requestedMs: number
  /** rata măsurată pe ultimele ~5 s, Hz */
  measuredHz: number
  subscribers: number
  /** offset-ul bazei de timp a senzorului față de ceasul monoton, ms (0 = aceeași bază) */
  baseOffsetMs: number
}

class SensorStream<M extends { timestamp?: number }> {
  private subs = new Set<Sub<M>>()
  private native: EventSubscription | null = null
  private intervalMs = 0
  private aligner = new SensorAligner()
  private winStart = 0
  private winCount = 0
  private hz = 0

  constructor(
    readonly name: string,
    private readonly sensor: Sensor<M>,
  ) {}

  /**
   * Abonare la `intervalMs` (ms între probe). Abonatul primește cel mult o probă pe interval;
   * senzorul merge la cel mai mic interval cerut de toți abonații.
   */
  addListener(intervalMs: number, fn: (m: Stamped<M>) => void): EventSubscription {
    const sub: Sub<M> = { intervalMs: Math.max(MIN_INTERVAL_MS, intervalMs), last: 0, fn }
    this.subs.add(sub)
    this.reconfigure()
    return {
      remove: () => {
        if (!this.subs.delete(sub)) return
        this.reconfigure()
      },
    }
  }

  stats(): StreamStats {
    return { requestedMs: this.intervalMs, measuredHz: this.hz, subscribers: this.subs.size, baseOffsetMs: this.aligner.offset / 1e6 }
  }

  private reconfigure() {
    if (!this.subs.size) {
      this.native?.remove()
      this.native = null
      this.intervalMs = 0
      return
    }
    let min = Infinity
    for (const s of this.subs) min = Math.min(min, s.intervalMs)
    if (min !== this.intervalMs) {
      this.intervalMs = min
      try {
        this.sensor.setUpdateInterval(min)
      } catch {}
    }
    if (!this.native) {
      try {
        this.native = this.sensor.addListener((m) => this.onSample(m))
      } catch {
        this.native = null
      }
    }
  }

  private onSample(m: M) {
    const now = monoNs()
    const t = this.aligner.align(m.timestamp, now)
    // rata reală (telefoanele dau des mai puțin decât li se cere)
    if (!this.winStart) this.winStart = t
    this.winCount++
    if (t - this.winStart >= 5e9) {
      this.hz = (this.winCount * 1e9) / (t - this.winStart)
      this.winStart = t
      this.winCount = 0
    }
    let stamped: Stamped<M> | null = null
    for (const s of this.subs) {
      // 0,8 × interval: o probă care vine puțin mai devreme (jitter) nu e sărită
      if (s.last && t - s.last < s.intervalMs * 0.8e6) continue
      s.last = t
      stamped ??= { ...m, t_mono_ns: t }
      try {
        s.fn(stamped)
      } catch (e) {
        console.warn(`sensorHub ${this.name}`, e)
      }
    }
  }
}

type Xyz = { x: number; y: number; z: number; timestamp?: number }

export const sensorHub = {
  /** în g, axele telefonului, gravitația inclusă (ca expo-sensors) */
  accelerometer: new SensorStream<Xyz>('accelerometer', Accelerometer as unknown as Sensor<Xyz>),
  /** rad/s */
  gyroscope: new SensorStream<Xyz>('gyroscope', Gyroscope as unknown as Sensor<Xyz>),
  /** µT */
  magnetometer: new SensorStream<Xyz>('magnetometer', Magnetometer as unknown as Sensor<Xyz>),
  /** hPa */
  barometer: new SensorStream<{ pressure: number; relativeAltitude?: number; timestamp?: number }>(
    'barometer',
    Barometer as unknown as Sensor<{ pressure: number; relativeAltitude?: number; timestamp?: number }>,
  ),
  /** lx (doar Android) */
  light: new SensorStream<{ illuminance: number; timestamp?: number }>(
    'light',
    LightSensor as unknown as Sensor<{ illuminance: number; timestamp?: number }>,
  ),
}

/** Starea fluxurilor (pentru manifestul călătoriei și panoul de dezvoltator). */
export function sensorHubStats(): Record<keyof typeof sensorHub, StreamStats> {
  return {
    accelerometer: sensorHub.accelerometer.stats(),
    gyroscope: sensorHub.gyroscope.stats(),
    magnetometer: sensorHub.magnetometer.stats(),
    barometer: sensorHub.barometer.stats(),
    light: sensorHub.light.stats(),
  }
}
