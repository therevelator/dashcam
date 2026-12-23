import { clipStats } from './clipinfo'
import { isOffroadName } from './storage'
import { type Journal, type JournalBase, routeFacts } from './journal'
import type { ObdTripLog } from './obd/history'
import type { ObdKey } from './obd/pids'
import { cleanRoute } from './routeStats'
import type { TeleTuple } from './telemetry'
import type { ClipTrack } from './track'
import type { TripObd } from './trip'
import { t as tr } from '../i18n'

/** Telemetria clipului (5/s) la o probă pe secundă, ca în jurnal: vârful cu semn pe axe, media unghiurilor. */
export function telePerSecond(tele: readonly TeleTuple[]): TeleTuple[] {
  const by = new Map<number, TeleTuple[]>()
  for (const p of tele) {
    const s = Math.floor(p[0] / 1000) * 1000
    const xs = by.get(s)
    if (xs) xs.push(p)
    else by.set(s, [p])
  }
  const peak = (xs: TeleTuple[], i: 1 | 2 | 3 | 4) => xs.reduce((a, p) => (Math.abs(p[i] ?? 0) > Math.abs(a) ? (p[i] ?? 0) : a), 0)
  const mean = (xs: TeleTuple[], i: 5 | 6) => {
    const v = xs.map((p) => p[i]).filter((x): x is number => x != null)
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null
  }
  return [...by].map(([s, xs]) => [s, peak(xs, 1), peak(xs, 2), peak(xs, 3), peak(xs, 4), mean(xs, 5), mean(xs, 6)])
}

/** Doar coloanele OBD care au valori în interval. */
function compactObd(log: ObdTripLog): ObdTripLog | null {
  const used = log.keys.map((_, i) => i).filter((i) => log.rows.some((r) => r[i + 1] != null))
  // doar tensiunea adaptorului = mașina n-a răspuns, deci OBD-ul nu era conectat
  return used.some((i) => log.keys[i] !== 'adapterVoltage') ? { keys: used.map((i) => log.keys[i]), rows: log.rows.map((r) => [r[0], ...used.map((i) => r[i + 1])]) } : null
}

function obdSummary(log: ObdTripLog | null, car: string | undefined): TripObd | undefined {
  if (!log) return undefined
  const values = (k: ObdKey) => {
    const i = log.keys.indexOf(k)
    return i < 0 ? [] : log.rows.map((r) => r[i + 1]).filter((v): v is number => v != null)
  }
  const o: TripObd = car ? { car } : {}
  const rpm = values('rpm')
  const coolant = values('coolant')
  const volt = values('adapterVoltage')
  const hv = values('hybridBattery')
  if (rpm.length) o.maxRpm = Math.max(...rpm)
  if (coolant.length) o.maxCoolant = Math.max(...coolant)
  if (volt.length) {
    o.minVolt = Math.min(...volt)
    o.maxVolt = Math.max(...volt)
  }
  if (hv.length) {
    o.hvStart = hv[0]
    o.hvEnd = hv[hv.length - 1]
  }
  return o
}

/**
 * Bucata de drum dintr-un clip, ca jurnal de sine stătător: aceleași date ca în „Detalii călătorie”,
 * dar numai cele dintre începutul și sfârșitul clipului, cu toate cifrele recalculate pe interval.
 *
 * `base` = drumul din care face parte (null: jurnal oprit sau șters, rămâne ce e în fișierul clipului);
 * `obd` = valorile OBD încă în memorie; `clipNames` = fișierele clipului, care apar la clipuri păstrate
 * chiar dacă au fost salvate după ce s-au terminat.
 */
export function sliceJournal(track: ClipTrack, base: JournalBase | null, obd: ObdTripLog | null, clipNames: readonly string[]): Journal {
  const { start, end } = track
  const span = end - start
  const inside = (t: number) => t >= start && t <= end
  /** rândurile jurnalului încep la plecare: le mutăm la începutul clipului */
  const off = (base?.start ?? start) - start
  const shifted = <T extends readonly unknown[]>(rows: readonly T[] | undefined): T[] =>
    (rows ?? []).filter((r) => inside((r[0] as number) + start + off)).map((r) => [(r[0] as number) + off, ...r.slice(1)] as unknown as T)

  const own = track.samples.filter((p) => p[0] >= 0 && p[0] <= span)
  const route: NonNullable<Journal['route']> =
    own.length > 1 ? own.map((p) => [p[0], p[1], p[2], p[3], p[4] ?? -9999, p[5] ?? -1]) : shifted(base?.route)
  // telemetria și OBD-ul din fișierul clipului se șterg după 30 de zile; jurnalul le ține mai mult
  const tele = track.tele?.length ? telePerSecond(track.tele.filter((p) => p[0] >= 0 && p[0] <= span)) : shifted(base?.tele)
  const signs = (track.signs ?? []).filter(([ms]) => ms >= 0).map(([ms, l]): [number, string] => [start + ms, l])

  // cele mai multe valori OBD: jurnalul le are pe toate, fișierul clipului doar pe cele de pe ecran
  const log =
    [
      obd,
      base?.obd && { keys: base.obd.keys, rows: shifted(base.obd.rows) },
      track.obd && { keys: track.obd.keys, rows: track.obd.rows.map((r, s) => [s * 1000, ...r]) },
    ]
      .map((x) => (x ? compactObd(x) : null))
      .filter((x) => x != null)
      .sort((a, b) => b.keys.length - a.keys.length)[0] ?? null

  const samples = cleanRoute(route).map((p) => ({ t: start + p[0], lat: p[1], lon: p[2], spd: p[3] }))
  const facts = routeFacts(samples, signs)
  const cut = <T extends { start: number; end: number }>(xs: readonly T[] | undefined) =>
    (xs ?? []).map((x) => ({ ...x, start: Math.max(x.start, start), end: Math.min(x.end, end) })).filter((x) => x.end - x.start >= 1000)
  // o oprire începută înainte de clip se vede doar în drumul întreg
  const halts = base ? cut(base.halts) : facts.halts
  const events =
    base?.events.filter((e) => inside(e.t)) ??
    signs.map(([t, label]) => ({ t, kind: 'sign' as const, text: tr('Semn: {label}', { label: tr(label) }), sev: 0 as const }))
  const count = (kind: string) => events.filter((e) => e.kind === kind).length

  const st = clipStats({ ...track, samples: cleanRoute(own.length > 1 ? own : (route as ClipTrack['samples'])) })
  const g = (track.g ?? []).filter((x) => inside(start + x[0]))
  // fără jurnal, numele clipului spune că e din Offroad
  const from = base?.offroad?.tiltFrom
  const offroad = base ? base.offroad && (from != null ? { tiltFrom: Math.max(0, from + off) } : {}) : clipNames.some(isOffroadName) ? {} : undefined
  const temps = base?.temps?.filter((x) => inside(x[0]))
  const pauses = cut(base?.summary?.pauses)
  return {
    v: 1,
    id: String(start),
    start,
    end,
    summary:
      samples.length > 1
        ? {
            start,
            end,
            distance: st.distance,
            avgSpeed: st.avgSpeed,
            movingAvgSpeed: st.movingSec > 0 ? st.distance / st.movingSec : 0,
            maxSpeed: st.maxSpeed,
            movingMs: st.movingSec * 1000,
            impacts: count('impact'),
            brakes: count('brake'),
            accels: count('accel'),
            turns: count('turn'),
            overLimitMs: st.overLimitSec * 1000,
            maxOverKmh: st.maxOverKmh,
            climb: st.climb,
            descent: st.descent,
            obd: obdSummary(log, base?.summary?.obd?.car),
            ...(pauses.length ? { pauses } : {}),
          }
        : null,
    events,
    route,
    halts,
    signs,
    // verificarea se uită 20 s după semn: drumul întreg știe și ce a fost după clip
    signChecks: base ? base.signChecks.filter((c) => inside(c.t)) : facts.signChecks,
    tele,
    gPeaks: g.filter((x) => x[1] >= 0.3).map(([ms, v]) => [start + ms, v]),
    gMax: g.reduce((a, x) => Math.max(a, x[1]), 0),
    ...(temps?.length ? { temps } : {}),
    clips: (base?.clips ?? []).filter((c) => inside(c.t) || clipNames.includes(c.path.split('/').pop() ?? '')),
    nightMs: facts.nightMs,
    longestStintMs: facts.longestStintMs,
    mode: base?.mode,
    ...(offroad && { offroad }),
    ...(log ? { obd: log } : {}),
  }
}
