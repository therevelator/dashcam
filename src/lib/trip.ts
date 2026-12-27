import { File, Paths } from 'expo-file-system'
import { journalEvent } from './journal'
import { tripPotholes } from './potholes'
import { SCORE_VERSION, scoreSummary } from './score'
import { getSettings } from './settings'
import { topSpeed } from './speedCore'
import { judgeSpeed, newSpeedJudge, type SpeedJudge } from './speedJudge'
import { samplesBetween } from './track'
import { locale, t as tr, decSep } from '../i18n'

/**
 * Rezumatul unei călătorii: se adună din probele GPS (1/s) cât timp înregistrăm în modul
 * de condus și se închide când se oprește înregistrarea / intri în parcare.
 * Doar adunări, fără nimic greu: merge și pe telefoane vechi.
 */
export interface TripSummary {
  start: number
  end: number
  /** metri */
  distance: number
  /** m/s, distanța împărțită la toată durata (cu opririle și aglomerația incluse) */
  avgSpeed: number
  /** m/s, media doar pe timpul în mișcare (peste ~3 km/h); lipsește la călătoriile vechi */
  movingAvgSpeed?: number
  /** m/s, numai măsurată (speedCore) */
  maxSpeed: number
  /** unde și când s-a atins; lipsește la călătoriile vechi */
  maxAt?: { t: number; lat: number; lon: number }
  /** ms în mișcare (peste ~3 km/h) */
  movingMs: number
  impacts: number
  brakes: number
  /** accelerări bruște și viraje strânse (din GPS); lipsesc la călătoriile vechi */
  accels?: number
  turns?: number
  /** ms peste limita recunoscută și depășirea maximă, km/h */
  overLimitMs?: number
  maxOverKmh?: number
  /** pentru scor: cât s-a mers peste limită cu toleranță (speedJudge.ts); lipsește la călătoriile vechi */
  speeding?: Pick<SpeedJudge, 'judgedMs' | 'overMs' | 'farOverMs' | 'at'>
  /** scorul din jurnal, 0–100, și regulile după care s-a calculat */
  score?: number
  scoreV?: number
  /** gropi simțite pe drum (accelerometru) */
  potholes?: number
  /** de unde vin accelerările / virajele: senzori (accelerometru + giroscop) sau GPS */
  motionSource?: 'sensors' | 'gps'
  /** urcare / coborâre totală, m */
  climb?: number
  descent?: number
  /** OBD-II (doar ce a raportat mașina): combustibil consumat (L), turație și temperaturi maxime */
  obd?: TripObd
  /** opririle în Parcare reluate la timp (restaurant, benzinărie) și traseele Offroad: nu intră în viteza medie */
  pauses?: TripPause[]
  /** drum cu modul Offroad pornit: are rezumatul lui, fără scor de condus și fără limite */
  offroad?: true
  /** înregistrat tot timpul cu camera oprită: nu are niciun clip */
  noVideo?: true
}

export interface TripPause {
  start: number
  end: number
  lat?: number
  lon?: number
  /** în pauza asta s-a mers pe un traseu Offroad, care are rezumatul lui */
  offroad?: true
}

export interface TripObd {
  /** litri, din PID 5E; lipsește dacă mașina nu raportează consumul */
  fuelL?: number
  maxRpm?: number
  maxCoolant?: number
  /** tensiunea minimă / maximă a bateriei 12 V citită de adaptor */
  minVolt?: number
  maxVolt?: number
  /** % baterie EV/hibrid (PID 5B) la plecare și la sosire */
  hvStart?: number
  hvEnd?: number
  car?: string
}

/** prag accelerare bruscă: +3 m/s într-o secundă (~0,3 g) */
const ACCEL_MS2 = 3
/** prag viraj strâns: accelerație laterală v·ω peste ~0,4 g */
const TURN_MS2 = 4
const EVENT_COOLDOWN_MS = 5000

/** Scorul drumului: cel din jurnal; fără jurnal sau după reguli vechi, recalculat din rezumat. null = nimic de judecat. */
export const tripScore = (t: TripSummary): number | null => (t.scoreV === SCORE_VERSION && t.score != null ? t.score : scoreSummary(t))

/**
 * Viteza medie a unei călătorii: distanța / toată durata, ca la orice calculator de drum.
 * (Înainte era distanța / timpul în mișcare: 1,6 km în 14 min de aglomerație ieșea „37 km/h”.)
 * Merge și pe călătoriile salvate deja, fiindcă refacem media din distanță, start și sfârșit.
 */
export function tripAvg(t: { distance: number; start: number; end: number; pauses?: TripPause[] }): number {
  const paused = (t.pauses ?? []).reduce((a, p) => a + Math.max(0, p.end - p.start), 0)
  const sec = (t.end - t.start - paused) / 1000
  return sec > 1 ? t.distance / sec : 0
}

const MOVING_MS = 3 / 3.6
/** salt GPS mai mare de atât între două probe = eroare, nu drum (≈ 250 km/h) */
const MAX_JUMP_SPEED = 70

/** accelerări / viraje din senzori: atunci detecția din GPS (1/s, mai grosieră) tace */
let sensorAccels = false
let sensorTurns = false
export function setTripSensorEvents(accels: boolean, turns: boolean) {
  sensorAccels = accels
  sensorTurns = turns
}

type Running = TripSummary & {
  lastLat?: number
  lastLon?: number
  lastT?: number
  lastSpd?: number
  lastHdg?: number
  altRef?: number
  altWin: number[]
  lastAccelAt: number
  lastTurnAt: number
  /** episodul curent peste limită: de când și dacă l-am trecut deja în jurnal */
  overSince: number
  overLogged: boolean
  judge: SpeedJudge
  /** momentele evenimentelor bruște (frânări, accelerări, viraje), pentru „condus mai agitat” */
  harsh: number[]
  /** pauza în curs (butonul Parcare) */
  pausedAt?: number
  pausePos?: { lat: number; lon: number }
  /** de când conducem fără pauză (start sau finalul ultimei pauze) */
  drivingSince: number
}
let cur: Running | null = null
/** drumul normal, ținut deoparte cât e pornit Offroad */
let aside: Running | null = null

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

export function tripActive() {
  return !!cur
}

export function startTrip(offroad = false, video = true) {
  if (cur) return
  const now = Date.now()
  cur = {
    start: now,
    end: now,
    distance: 0,
    avgSpeed: 0,
    maxSpeed: 0,
    movingMs: 0,
    impacts: 0,
    brakes: 0,
    accels: 0,
    turns: 0,
    potholes: 0,
    overLimitMs: 0,
    maxOverKmh: 0,
    climb: 0,
    descent: 0,
    altWin: [],
    lastAccelAt: 0,
    lastTurnAt: 0,
    overSince: 0,
    overLogged: false,
    judge: newSpeedJudge(),
    harsh: [],
    drivingSince: now,
    ...(offroad && { offroad }),
    ...(!offroad && !video && { noVideo: true as const }),
  }
}

/** Camera a filmat măcar o parte din drum. */
export function tripFilmed() {
  if (cur) delete cur.noVideo
}

const harshMark = (t = Date.now()) => {
  if (!cur) return
  cur.harsh.push(t)
  if (cur.harsh.length > 400) cur.harsh.shift()
}

/** Parcare: călătoria rămâne deschisă, dar nu mai adună nimic până la reluare. `at` = de când stă mașina. */
export function pauseTrip(at = Date.now()) {
  if (!cur || cur.pausedAt) return
  cur.pausedAt = Math.max(cur.start, at)
  cur.pausePos = cur.lastLat != null && cur.lastLon != null ? { lat: cur.lastLat, lon: cur.lastLon } : undefined
}

/** Reluare la timp: oprirea rămâne în traseu ca pauză, iar condusul continuu se numără de la zero. */
export function resumeTrip() {
  if (!cur || !cur.pausedAt) return
  const now = Date.now()
  const p: TripPause = { start: cur.pausedAt, end: now }
  if (cur.pausePos) {
    p.lat = +cur.pausePos.lat.toFixed(6)
    p.lon = +cur.pausePos.lon.toFixed(6)
  }
  ;(cur.pauses ??= []).push(p)
  cur.pausedAt = undefined
  cur.pausePos = undefined
  cur.drivingSince = now
  // proba următoare nu se leagă de ultima dinainte de pauză (fără salt de distanță / viteză)
  cur.lastLat = cur.lastLon = cur.lastT = cur.lastSpd = cur.lastHdg = undefined
  cur.altWin = []
  cur.altRef = undefined
}

/** Începe Offroad: drumul normal intră în pauză și face loc traseului. */
export function setTripAside() {
  if (!cur) return
  pauseTrip()
  aside = cur
  cur = null
}

/** S-a terminat Offroad: drumul normal e iar cel curent, tot în pauză, ca să fie încheiat la momentul ei. */
export function takeTripBack(): boolean {
  if (cur || !aside) return false
  cur = aside
  aside = null
  return true
}

/** momentul în care a început pauza în curs, sau null */
export function tripPausedAt(): number | null {
  return cur?.pausedAt ?? null
}

/** ms de condus fără pauză (0 dacă nu e călătorie sau e în pauză) */
export function tripDrivingFor(now = Date.now()): number {
  return cur && !cur.pausedAt ? now - cur.drivingSince : 0
}

/**
 * Condus mai agitat decât la începutul drumului: evenimentele bruște din ultimele 30 min față de
 * primele 30 min. Doar după cel puțin o oră de drum, cu minimum 4 evenimente recente și de 2× mai multe.
 */
export function tripAgitated(now = Date.now()): boolean {
  const c = cur
  if (!c || c.pausedAt) return false
  const W = 30 * 60_000
  if (now - c.start < 2 * W) return false
  const early = c.harsh.filter((t) => t < c.start + W).length
  const recent = c.harsh.filter((t) => t >= now - W).length
  return recent >= 4 && recent >= 2 * Math.max(1, early)
}

/** o probă GPS; `speed` în m/s (null/negativ = necunoscută) */
export function tripSample(
  lat: number,
  lon: number,
  speed: number | null,
  accuracy?: number | null,
  extra: { altitude?: number | null; heading?: number | null; limitKmh?: number; judgeKmh?: number; t?: number } = {},
) {
  if (!cur || cur.pausedAt) return
  const t = extra.t ?? Date.now()
  // poziție prea imprecisă: o sărim, altfel distanța „crește” cu omul pe loc
  if (accuracy != null && accuracy > 50) return
  if (cur.lastT != null && t - cur.lastT < 800) return
  if (cur.lastLat != null && cur.lastLon != null && cur.lastT != null) {
    const dt = (t - cur.lastT) / 1000
    const d = hav(cur.lastLat, cur.lastLon, lat, lon)
    const v = speed != null && speed >= 0 ? speed : d / dt
    if (d / dt < MAX_JUMP_SPEED && dt < 30) {
      if (v >= MOVING_MS) {
        cur.distance += d
        cur.movingMs += dt * 1000
      }
    }
    // pentru ecran, cât mergem: doar viteza GPS, susținută de proba dinainte. La final, endTrip o ia din tot traseul
    if (speed != null && speed >= 0 && cur.lastSpd != null && dt < 5 && Math.abs(speed - cur.lastSpd) <= 8 * dt + 1)
      cur.maxSpeed = Math.max(cur.maxSpeed, Math.min(speed, cur.lastSpd + 8 * dt))
    if (dt < 3 && v < MAX_JUMP_SPEED) {
      // accelerare bruscă: din viteza GPS
      if (!sensorAccels && cur.lastSpd != null && speed != null && speed > 2 && (speed - cur.lastSpd) / dt >= ACCEL_MS2) {
        if (t - cur.lastAccelAt > EVENT_COOLDOWN_MS) {
          cur.accels = (cur.accels ?? 0) + 1
          harshMark(t)
          journalEvent('accel', tr('Accelerare bruscă: {0} → {1} km/h', { 0: Math.round(cur.lastSpd * 3.6), 1: Math.round(speed * 3.6) }), 1)
        }
        cur.lastAccelAt = t
      }
      // viraj strâns: accelerația laterală = viteză × viteza de rotire a direcției
      const h = extra.heading
      if (!sensorTurns && h != null && cur.lastHdg != null && speed != null && speed > 5) {
        let dh = Math.abs(h - cur.lastHdg) % 360
        if (dh > 180) dh = 360 - dh
        if ((speed * ((dh * Math.PI) / 180)) / dt >= TURN_MS2) {
          if (t - cur.lastTurnAt > EVENT_COOLDOWN_MS) {
            cur.turns = (cur.turns ?? 0) + 1
            harshMark(t)
            journalEvent('turn', tr('Viraj strâns la {0} km/h', { 0: Math.round(speed * 3.6) }), 1)
          }
          cur.lastTurnAt = t
        }
      }
      // peste limita recunoscută
      const lim = extra.limitKmh ?? 0
      if (speed != null && speed >= MOVING_MS) judgeSpeed(cur.judge, t, dt * 1000, speed * 3.6, extra.judgeKmh ?? 0)
      if (lim > 0 && speed != null && speed * 3.6 > lim) {
        cur.overLimitMs = (cur.overLimitMs ?? 0) + dt * 1000
        cur.maxOverKmh = Math.max(cur.maxOverKmh ?? 0, speed * 3.6 - lim)
        if (!cur.overSince) cur.overSince = t
        // în jurnal intră doar episoadele de peste 3 s
        if (!cur.overLogged && t - cur.overSince >= 3000) {
          cur.overLogged = true
          journalEvent('overLimit', tr('Peste limită: {0} km/h la limita {lim}', { 0: Math.round(speed * 3.6), lim }), 1)
        }
      } else {
        cur.overSince = 0
        cur.overLogged = false
      }
    }
  }
  cur.lastSpd = speed ?? undefined
  cur.lastHdg = extra.heading ?? undefined
  // urcare / coborâre: altitudine netezită pe 5 probe, prag 3 m contra zgomotului
  if (extra.altitude != null) {
    cur.altWin.push(extra.altitude)
    if (cur.altWin.length > 5) cur.altWin.shift()
    if (cur.altWin.length === 5) {
      const a = cur.altWin.reduce((x, y) => x + y, 0) / 5
      if (cur.altRef == null) cur.altRef = a
      else if (a - cur.altRef >= 3) {
        cur.climb = (cur.climb ?? 0) + a - cur.altRef
        cur.altRef = a
      } else if (cur.altRef - a >= 3) {
        cur.descent = (cur.descent ?? 0) + cur.altRef - a
        cur.altRef = a
      }
    }
  }
  cur.lastLat = lat
  cur.lastLon = lon
  cur.lastT = t
}

/** O probă OBD (managerul OBD o trimite după fiecare ciclu de citiri). */
export function tripObd(o: { litersDelta?: number; rpm?: number; coolant?: number; volt?: number; hv?: number; car?: string }) {
  if (!cur) return
  const x = (cur.obd ??= {})
  if (o.litersDelta != null && o.litersDelta > 0 && o.litersDelta < 0.05) x.fuelL = (x.fuelL ?? 0) + o.litersDelta
  if (o.rpm != null) x.maxRpm = Math.max(x.maxRpm ?? 0, o.rpm)
  if (o.coolant != null) x.maxCoolant = Math.max(x.maxCoolant ?? -40, o.coolant)
  if (o.volt != null) {
    x.minVolt = Math.min(x.minVolt ?? 99, o.volt)
    x.maxVolt = Math.max(x.maxVolt ?? 0, o.volt)
  }
  if (o.hv != null) {
    x.hvStart ??= o.hv
    x.hvEnd = o.hv
  }
  if (o.car) x.car = o.car
}

export function tripEvent(kind: 'impact' | 'brake' | 'accel' | 'turn' | 'pothole') {
  if (!cur || cur.pausedAt) return
  if (kind === 'brake' || kind === 'accel' || kind === 'turn') harshMark()
  if (kind === 'impact') cur.impacts++
  else if (kind === 'brake') cur.brakes++
  else if (kind === 'accel') cur.accels = (cur.accels ?? 0) + 1
  else if (kind === 'turn') cur.turns = (cur.turns ?? 0) + 1
  else cur.potholes = (cur.potholes ?? 0) + 1
}

/** Drumul normal în curs, pentru copia de siguranță (lib/tripRecovery.ts); null = niciunul sau Offroad. */
export const tripSnapshot = () => (cur && !cur.offroad ? cur : null)
/** Pune la loc un drum rămas neîncheiat când aplicația a fost închisă, ca să poată fi salvat. */
export function tripRestore(t: NonNullable<ReturnType<typeof tripSnapshot>>) {
  if (!cur) cur = t
}

/** Călătoria în desfășurare (pentru ecran), sau null. */
export function liveTrip(): (Pick<TripSummary, 'start' | 'distance' | 'movingMs' | 'maxSpeed' | 'brakes' | 'impacts'> & { avgSpeed: number }) | null {
  const c = cur
  if (!c) return null
  const now = Date.now()
  return {
    start: c.start,
    distance: c.distance,
    movingMs: c.movingMs,
    maxSpeed: c.maxSpeed,
    brakes: c.brakes,
    impacts: c.impacts,
    avgSpeed: tripAvg({ distance: c.distance, start: c.start, end: now, pauses: c.pauses }),
  }
}

/** Închide călătoria. Întoarce rezumatul doar dacă a fost un drum adevărat (nu un test de 20 s). */
export function endTrip(endAt?: number): TripSummary | null {
  const c = cur
  cur = null
  if (!c) return null
  // o pauză nereluată la timp închide drumul în momentul opririi, nu acum
  const end = endAt ?? c.pausedAt ?? Date.now()
  // din aceleași probe ca traseul, deci aceeași cifră în antet, pe grafic și pe hartă
  const fixes = samplesBetween(c.start, end).filter((x) => !c.pauses?.some((p) => x.t > p.start && x.t < p.end))
  const top = topSpeed(fixes)
  const s: TripSummary = {
    start: c.start,
    end,
    distance: c.distance,
    movingMs: c.movingMs,
    avgSpeed: tripAvg({ distance: c.distance, start: c.start, end, pauses: c.pauses }),
    movingAvgSpeed: c.movingMs > 0 ? c.distance / (c.movingMs / 1000) : 0,
    maxSpeed: top?.v ?? 0,
    ...(top && { maxAt: { t: fixes[top.i].t, lat: fixes[top.i].lat, lon: fixes[top.i].lon } }),
    impacts: c.impacts,
    brakes: c.brakes,
    accels: c.accels,
    turns: c.turns,
    potholes: c.potholes,
    motionSource: sensorAccels || sensorTurns ? 'sensors' : 'gps',
    overLimitMs: c.overLimitMs,
    maxOverKmh: c.maxOverKmh,
    ...(c.judge && { speeding: { judgedMs: c.judge.judgedMs, overMs: c.judge.overMs, farOverMs: c.judge.farOverMs, at: c.judge.at } }),
    climb: c.climb,
    descent: c.descent,
    obd: c.obd,
    pauses: c.pauses?.length ? c.pauses : undefined,
    offroad: c.offroad,
    noVideo: c.noVideo,
  }
  if (s.end - s.start < 60_000 || (s.distance < 300 && s.impacts + s.brakes === 0)) return null
  saveTrip(s)
  return s
}

// ---- istoric: ultimele 50 de călătorii într-un JSON mic ----
const file = new File(Paths.document, 'trips.json')
const MAX_TRIPS = 50

export function listTrips(): TripSummary[] {
  try {
    return file.exists ? (JSON.parse(file.textSync()) as TripSummary[]) : []
  } catch {
    return []
  }
}

/** Scorul calculat din jurnal, pus pe rezumatul abia salvat. */
export function setTripScore(s: TripSummary, score: number) {
  s.score = score
  s.scoreV = SCORE_VERSION
  try {
    file.writeSync(JSON.stringify(listTrips().map((t) => (t.start === s.start ? { ...t, score, scoreV: SCORE_VERSION } : t))))
  } catch {}
}

function saveTrip(s: TripSummary) {
  try {
    const all = [s, ...listTrips()].slice(0, MAX_TRIPS)
    file.writeSync(JSON.stringify(all))
  } catch (e) {
    console.warn('Călătoria nu a putut fi salvată', e)
  }
}

export function formatDuration(ms: number) {
  const m = Math.round(ms / 60000)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

/** Rezumatul ca mesaj Telegram. */
export function tripTelegramText(t: TripSummary, mph: boolean) {
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const dist = mph ? `${(t.distance / 1609.34).toFixed(1)} mi` : `${(t.distance / 1000).toFixed(1)} km`
  const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const events = [
    t.impacts ? `${t.impacts} ${t.impacts === 1 ? tr('impact') : tr('impacturi')}` : '',
    t.brakes ? `${t.brakes} ${t.brakes === 1 ? tr('frânare bruscă') : tr('frânări bruște')}` : '',
  ].filter(Boolean)
  return [
    t.offroad
      ? tr('🏁 IronGate Drive: drum offroad încheiat ({0} – {1})', { 0: hm(t.start), 1: hm(t.end) })
      : tr('🏁 IronGate Drive: călătorie încheiată ({0} – {1})', { 0: hm(t.start), 1: hm(t.end) }),
    tr('Distanță: {dist} · Durată: {0}', { dist, 0: formatDuration(t.end - t.start) }),
    ...(t.pauses?.length ? [tripPausesText(t)] : []),
    tr('Viteză medie: {0} · maximă: {1}', { 0: spd(tripAvg(t)), 1: spd(t.maxSpeed) }),
    events.length ? `⚠️ ${events.join(' · ')}` : tr('Fără impacturi sau frânări bruște'),
    ...tripExtraLines(t, mph),
  ].join('\n')
}

/** „☕ 1 pauză · 25 min (12:40–13:05)”: opririle din Parcare reluate la timp */
export function tripPausesText(t: Pick<TripSummary, 'pauses'>): string {
  const ps = t.pauses ?? []
  const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const total = ps.reduce((a, p) => a + p.end - p.start, 0)
  const when = ps.length <= 3 ? ` (${ps.map((p) => `${hm(p.start)}–${hm(p.end)}`).join(', ')})` : ''
  return `☕ ${ps.length} ${ps.length === 1 ? tr('pauză') : tr('pauze')} · ${formatDuration(total)}${when}`
}

/** Rândurile cu date de la mașină (OBD), doar ce s-a citit efectiv. */
export function tripObdLines(t: TripSummary): string[] {
  const o = t.obd
  // tensiunea o măsoară adaptorul și fără mașină: singură nu înseamnă că mașina era conectată
  if (!o || (!o.fuelL && !o.maxRpm && o.maxCoolant == null && o.hvEnd == null)) return []
  const out: string[] = []
  if (o.fuelL != null && o.fuelL > 0.05) {
    const per100 = t.distance > 2000 ? ` · ${((o.fuelL / (t.distance / 1000)) * 100).toFixed(1).replace('.', decSep())} l/100 km` : ''
    out.push(tr('⛽ Consum: {0} L{per100}', { 0: o.fuelL.toFixed(2).replace('.', decSep()), per100 }))
  }
  const eng = [
    o.maxRpm ? tr('turație max {0} rpm', { 0: Math.round(o.maxRpm) }) : '',
    o.maxCoolant != null && o.maxCoolant > -40 ? tr('răcire max {0} °C', { 0: Math.round(o.maxCoolant) }) : '',
  ].filter(Boolean)
  if (eng.length) out.push(`🔧 ${eng.join(' · ')}`)
  if (o.minVolt != null && o.maxVolt) out.push(tr('🔋 Baterie 12 V: {0}–{1} V', { 0: o.minVolt.toFixed(1), 1: o.maxVolt.toFixed(1) }))
  if (o.hvStart != null && o.hvEnd != null) out.push(tr('⚡ Baterie EV/hibrid: {0}% → {1}%', { 0: Math.round(o.hvStart), 1: Math.round(o.hvEnd) }))
  return out
}

/** Rândurile suplimentare ale rezumatului, câte s-au măsurat. */
export function tripExtraLines(t: TripSummary, mph: boolean): string[] {
  const out: string[] = []
  if (t.noVideo) out.push(tr('Înregistrat fără video'))
  if (t.accels != null || t.turns != null)
    out.push(
      tr('Accelerări bruște: {0} · Viraje strânse: {1}{2}', { 0: t.accels ?? 0, 1: t.turns ?? 0, 2: t.motionSource === 'sensors' ? tr(' (senzori)') : '' }),
    )
  const potholes = tripPotholes(t)
  if (potholes) out.push(tr('Gropi: {potholes}', { potholes }))
  if (!t.offroad && t.overLimitMs != null) {
    const over = Math.round(t.overLimitMs / 1000)
    out.push(
      over > 0
        ? tr('Peste limită: {0}, maxim +{1} {2}', { 0: over >= 60 ? `${Math.round(over / 60)} min` : `${over} s`, 1: Math.round(mph ? (t.maxOverKmh ?? 0) / 1.609 : t.maxOverKmh ?? 0), 2: mph ? 'mph' : 'km/h' })
        : tr('Fără depășiri ale limitei recunoscute'),
    )
  }
  if (t.climb != null) out.push(tr('Urcare: {0} m · Coborâre: {1} m', { 0: Math.round(t.climb), 1: Math.round(t.descent ?? 0) }))
  const score = !t.offroad ? tripScore(t) : null
  if (score != null) out.push(tr('Scor de condus: {0}/100', { 0: score }))
  out.push(...tripObdLines(t))
  return out
}
