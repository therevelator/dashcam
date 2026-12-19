import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { clockSource } from './clock'
import { clockJumpMs, type ClockAnchor } from './clockCore'
import { obdManifest } from './obd/obd'
import { obdRowsBetween } from './obd/obdLog'
import { eventRecord, gnssCsv, jsonl, manifest, monoOf, tripId, vehicleCsv, type EventRecord, type EventType, type StreamInfo } from './schema'
import { sensorHubStats } from './sensorHub'
import type { ClipTrack } from './track'

/**
 * Fișierele contractului de date (docs/schema.md) pentru un clip: folderul `data/` din pachetul
 * de probă, lângă exporturile „pentru oameni” (date.csv, semne.csv), care rămân la fel.
 */

/** tipul evenimentului de salvare, după numele clipului */
function saveEventType(fileName: string): EventType {
  if (/^IMPACT_/i.test(fileName)) return 'impact'
  return 'manual_save'
}

export function clipDataFiles(track: ClipTrack, clipFile: string): { name: string; body: string }[] {
  const anchors: ClockAnchor[] = track.clock ?? []
  const files: { name: string; body: string }[] = []
  const add = (name: string, body: string) => files.push({ name: `data/${name}`, body })

  if (track.samples.length) add('gnss.csv', gnssCsv(track.start, track.samples, anchors))
  if (track.tele?.length) add('vehicle.csv', vehicleCsv(track.start, track.tele, anchors))
  // obd.csv (raw/obd.csv din schemă) îl scrie deja pachetul de probă, în rădăcina arhivei
  const obdRows = track.end > track.start ? obdRowsBetween(track.start, track.end).length : 0

  const events: EventRecord[] = []
  let seq = 0
  const first = track.samples[0]
  events.push(
    eventRecord(
      saveEventType(clipFile),
      {
        t_wall_ms: track.start,
        t_mono_ns: monoOf(anchors, track.start),
        t_start_mono_ns: monoOf(anchors, track.start),
        t_end_mono_ns: monoOf(anchors, track.end),
        pos: first ? { lat: first[1], lon: first[2], h_acc_m: null } : null,
        speed_mps: first && first[3] >= 0 ? first[3] : null,
        clip: { file: clipFile, offset_s: 0 },
      },
      seq++,
    ),
  )
  for (let i = 1; i < anchors.length; i++) {
    const jump = clockJumpMs(anchors[i - 1], anchors[i])
    if (!jump) continue
    events.push(
      eventRecord('clock_jump', { t_wall_ms: anchors[i].t_wall_ms, t_mono_ns: anchors[i].t_mono_ns, values: { jump_ms: jump } }, seq++),
    )
  }
  add('events.jsonl', jsonl(events))

  const hub = sensorHubStats()
  const stream = (requestedMs: number, hz: number, present: boolean, extra: Record<string, unknown> = {}): StreamInfo => ({
    requested_hz: requestedMs ? +(1000 / requestedMs).toFixed(1) : null,
    measured_hz: hz ? +hz.toFixed(1) : null,
    present,
    ...extra,
  })
  const m = manifest({
    trip_id: tripId(track.start),
    app: {
      version: `${Constants.expoConfig?.version ?? ''}${Constants.expoConfig?.android?.versionCode ? `+${Constants.expoConfig.android.versionCode}` : ''}`,
      platform: Platform.OS,
      build: __DEV__ ? 'debug' : 'release',
    },
    device: { model: null, os: `${Platform.OS} ${String(Platform.Version)}` },
    clock: { source: clockSource(), anchors },
    streams: {
      imu: stream(hub.accelerometer.requestedMs, hub.accelerometer.measuredHz, true, { frame: 'phone', base_offset_ms: hub.accelerometer.baseOffsetMs }),
      gyro: stream(hub.gyroscope.requestedMs, hub.gyroscope.measuredHz, hub.gyroscope.subscribers > 0),
      gnss: stream(1000, 0, track.samples.length > 0),
      vehicle: stream(200, 0, !!track.tele?.length, { frame: 'FRU', unit: 'm/s2' }),
      obd: { requested_hz: null, measured_hz: null, present: obdRows > 0, rows: obdRows, file: obdRows ? '../obd.csv' : null, ...(obdManifest() ?? {}) },
    },
    algorithms: { vehicle_frame: 'vf/1.0' },
    files: [...files.map((f) => f.name.replace(/^data\//, '')), 'manifest.json'],
  })
  add('manifest.json', JSON.stringify(m, null, 2))
  return files
}
