import * as Battery from 'expo-battery'
import { Directory, File, Paths } from 'expo-file-system'
import { useEffect, useRef } from 'react'
import { isPlugged } from '../../modules/dashcam-storage/src'
import type { GpsFix } from './useLocation'
import { THERMAL_LABELS, type ThermalLevel } from './useThermalGuard'
import { journalEvent } from '../lib/journal'
import { tripPotholes } from '../lib/potholes'
import { getSettings } from '../lib/settings'
import { formatBytes, listImpactClips, listSavedClips, sdVolume } from '../lib/storage'
import { alertAsync, telegramQueueStatus, telegramWants } from '../lib/telegramQueue'
import { formatDuration, listTrips } from '../lib/trip'
import { buildDayReport } from '../lib/dailyReport'
import { toPath, toUri } from '../lib/storage-paths'
import { locale, t as tr } from '../i18n'

/** GPS-ul pierdut atâta timp cât înregistrăm la condus = alertă (tunel scurt / parcare subterană = nu) */
const GPS_LOST_MS = 3 * 60_000
/** alimentarea trebuie să lipsească atâta ca să fie alertă (cablu mișcat, pornirea motorului = nu) */
const POWER_LOST_MS = 60_000
const LOW_SPACE_EXTRA = 1.5 * 1024 ** 3
const STORAGE_REPEAT_MS = 6 * 3600_000

const STATE_FILE = new File(Paths.document, 'telegram-state.json')
function readState(): { lastDaily?: string } {
  try {
    return STATE_FILE.exists ? JSON.parse(STATE_FILE.textSync()) : {}
  } catch {
    return {}
  }
}
function writeState(s: { lastDaily?: string }) {
  try {
    STATE_FILE.writeSync(JSON.stringify(s))
  } catch {}
}

const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

/** Rezumatul zilei: drumuri, km, timp la volan, evenimente, clipuri păstrate, spațiu, coada Telegram. */
export function dailySummaryText(now = new Date()): string {
  const s = getSettings()
  const mph = s.speedUnit === 'mph'
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const trips = listTrips().filter((t) => t.start >= from)
  const dist = trips.reduce((a, t) => a + t.distance, 0)
  const moving = trips.reduce((a, t) => a + t.movingMs, 0)
  const maxV = trips.reduce((a, t) => Math.max(a, t.maxSpeed), 0)
  const sum = (k: 'impacts' | 'brakes' | 'accels' | 'turns') => trips.reduce((a, t) => a + (t[k] ?? 0), 0)
  const holes = trips.reduce((a, t) => a + tripPotholes(t), 0)
  const today = (c: { modified: number }) => c.modified >= from
  const saved = listSavedClips().filter(today).length
  const impact = listImpactClips().filter(today).length
  const sd = s.storageLocation === 'sd' ? sdVolume() : undefined
  const free = sd ? sd.freeBytes : Paths.availableDiskSpace
  const q = telegramQueueStatus()
  const lines = [tr('📊 Rezumatul zilei · {0}', { 0: now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }) })]
  if (trips.length) {
    lines.push(
      tr('{length} {0} · {1} · la volan {2}', { length: trips.length, 0: trips.length === 1 ? tr('drum') : tr('drumuri'), 1: mph ? `${(dist / 1609.34).toFixed(1)} mi` : `${(dist / 1000).toFixed(1)} km`, 2: formatDuration(moving) }),
      tr('Viteză maximă: {0} {1}', { 0: Math.round(mph ? maxV * 2.23694 : maxV * 3.6), 1: mph ? 'mph' : 'km/h' }),
    )
    const ev = [
      sum('impacts') && tr('{0} impacturi', { 0: sum('impacts') }),
      sum('brakes') && tr('{0} frânări bruște', { 0: sum('brakes') }),
      sum('accels') && tr('{0} accelerări bruște', { 0: sum('accels') }),
      sum('turns') && tr('{0} viraje strânse', { 0: sum('turns') }),
      holes && tr('{0} gropi', { 0: holes }),
    ].filter(Boolean)
    lines.push(ev.length ? `⚠️ ${ev.join(' · ')}` : tr('Fără evenimente la condus'))
  } else lines.push(tr('Niciun drum azi'))
  lines.push(tr('Clipuri păstrate azi: {saved} salvate · {impact} impact', { saved, impact }), tr('Spațiu liber: {0}{1}', { 0: formatBytes(free), 1: sd ? ' (card)' : '' }))
  if (q.pending > 1) lines.push(tr('Alerte Telegram încă în coadă: {0}', { 0: q.pending - 1 }))
  return lines.join('\n')
}

/**
 * Rezumatul zilei pe Telegram: textul scurt + raportul PDF atașat (hartă, evenimente, gropi,
 * aglomerat, clipuri). Dacă PDF-ul nu iese, pleacă doar textul.
 */
export async function queueDailySummary(d = new Date(), event?: 'daily', force = false) {
  let document: { path: string; mime: string } | undefined
  try {
    const rep = await buildDayReport(d)
    // copie în Documente: coada poate trimite și după ore fără internet, iar cache-ul se poate goli
    const dir = new Directory(Paths.document, 'reports')
    dir.create({ intermediates: true, idempotent: true })
    const dest = new File(dir, rep.name)
    if (dest.exists) dest.delete()
    new File(toUri(rep.path)).copySync(dest)
    const old = dir
      .list()
      .filter((f): f is File => f instanceof File && /\.pdf$/i.test(f.name))
      .sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0))
      .slice(14)
    for (const f of old) {
      try {
        f.delete()
      } catch {}
    }
    document = { path: toPath(dest.uri), mime: 'application/pdf' }
  } catch (e) {
    console.warn('Raportul PDF al zilei nu a ieșit', e)
  }
  return alertAsync(dailySummaryText(d), undefined, { event, plain: true, document, force })
}

/**
 * Urmărește lucrurile care merită o notificare pe Telegram și nu vin din altă parte:
 * GPS pierdut, spațiu puțin, alimentarea picată, baterie descărcată, temperatură critică,
 * pornirea aplicației, rezumatul zilnic. Doar citiri ieftine, o dată la câteva secunde.
 */
export function useTelegramWatch(o: {
  gps: GpsFix | null
  recording: boolean
  parking: boolean
  thermalLevel: ThermalLevel
  thermalC: number | null
  modeName: string
}) {
  const ref = useRef(o)
  ref.current = o

  // ---- pornirea aplicației (după un crash / repornire a telefonului știi că filmează iar) ----
  useEffect(() => {
    const t = setTimeout(() => {
      if (telegramWants('appStart')) alertAsync(tr('▶️ IronGate Drive pornit\nMod {modeName}', { modeName: ref.current.modeName }), undefined, { event: 'appStart' })
    }, 8000)
    return () => clearTimeout(t)
  }, [])

  // ---- GPS pierdut în timp ce înregistrăm la condus ----
  const gpsLostAt = useRef<number | null>(null)
  const gpsAlerted = useRef(false)
  const hasFix = !!o.gps
  useEffect(() => {
    if (hasFix) {
      if (gpsAlerted.current && gpsLostAt.current) {
        const min = Math.round((Date.now() - gpsLostAt.current) / 60000)
        alertAsync(tr('📡 GPS revenit\nFără semnal {min} min', { min }), undefined, { event: 'gpsLost' })
      }
      gpsLostAt.current = null
      gpsAlerted.current = false
      return
    }
    if (gpsLostAt.current == null) gpsLostAt.current = Date.now()
  }, [hasFix])
  useEffect(() => {
    const id = setInterval(() => {
      const r = ref.current
      if (gpsLostAt.current == null || gpsAlerted.current) return
      if (!r.recording || r.parking) {
        gpsLostAt.current = Date.now()
        return
      }
      if (Date.now() - gpsLostAt.current > GPS_LOST_MS) {
        gpsAlerted.current = true
        journalEvent('info', tr('GPS pierdut de peste 3 minute'), 1)
        alertAsync(tr('📡 GPS pierdut\nPoziția lipsește de peste 3 minute: clipurile nu au viteză și traseu până la revenirea semnalului.'), undefined, {
          event: 'gpsLost',
        })
      }
    }, 15_000)
    return () => clearInterval(id)
  }, [])

  // ---- temperatură critică (urgența și oprirea au alerta lor, din ecranul camerei) ----
  const prevThermal = useRef(o.thermalLevel)
  useEffect(() => {
    const prev = prevThermal.current
    prevThermal.current = o.thermalLevel
    if (o.thermalLevel === 3 && prev < 3) {
      const t = o.thermalC != null ? ` (${o.thermalC.toFixed(1)} °C)` : ''
      alertAsync(tr('🔥 Telefonul e {0}{1}\nÎnregistrarea continuă la 1080p, fără semne. La nivelul „urgență” se oprește controlat și repornește după răcire.', { 0: tr(THERMAL_LABELS[3]), 1: t }), undefined, {
        event: 'thermal',
      })
    }
  }, [o.thermalLevel, o.thermalC])

  // ---- alimentare, baterie, spațiu, rezumat zilnic: o citire la 20 s ----
  useEffect(() => {
    let alive = true
    let unpoweredSince: number | null = null
    let powerAlerted = false
    let batteryAlerted = 1 // pragul deja anunțat (1 = niciunul)
    let storageAt = 0
    const tick = async () => {
      let level = -1
      let powered: boolean | null = null
      try {
        const [l, st] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()])
        level = l
        powered = st === Battery.BatteryState.CHARGING || st === Battery.BatteryState.FULL || isPlugged() === true
      } catch {}
      if (!alive) return
      const now = Date.now()
      const pct = level >= 0 ? `${Math.round(level * 100)}%` : '?'
      // alimentarea: telefonul stă permanent în priză (modulul de parcare), deci lipsa ei e o problemă
      if (powered === false) {
        if (unpoweredSince == null) unpoweredSince = now
        if (!powerAlerted && now - unpoweredSince > POWER_LOST_MS) {
          powerAlerted = true
          alertAsync(
            tr('🔌 Alimentarea s-a întrerupt\nTelefonul funcționează pe baterie ({pct}){0}.', { pct, 0: ref.current.parking ? tr(' în parcare: modulul de alimentare s-a oprit sau cablul a ieșit') : '' }),
            undefined,
            { event: 'power' },
          )
        }
      } else if (powered === true) {
        if (powerAlerted && unpoweredSince != null)
          alertAsync(tr('🔌 Alimentarea a revenit\nDupă {0} pe baterie ({pct})', { 0: formatDuration(now - unpoweredSince), pct }), undefined, {
            event: 'power',
            silent: true,
          })
        unpoweredSince = null
        powerAlerted = false
        batteryAlerted = 1
      }
      // bateria telefonului, doar când nu e în priză
      if (powered === false && level >= 0) {
        const step = level < 0.1 ? 0.1 : level < 0.2 ? 0.2 : 1
        if (step < batteryAlerted) {
          batteryAlerted = step
          alertAsync(
            tr('🪫 Baterie {pct}\n{0}', { pct, 0: step <= 0.1 ? tr('Telefonul se va opri curând și camera odată cu el.') : tr('Telefonul nu e în priză.') }),
            undefined,
            { event: 'battery' },
          )
        }
      }
      // spațiu: bucla șterge singură, dar sub minim nu mai are loc nici clipul curent
      if (now - storageAt > STORAGE_REPEAT_MS) {
        try {
          const s = getSettings()
          const sd = s.storageLocation === 'sd' ? sdVolume() : undefined
          const free = sd ? sd.freeBytes : Paths.availableDiskSpace
          const min = Math.max(0.5, s.minFreeGb || 0) * 1024 ** 3
          if (free < min + LOW_SPACE_EXTRA) {
            storageAt = now
            alertAsync(tr('💾 Spațiu puțin: {0} liber{1}\nBucla șterge des clipurile vechi; golește Clipuri → Salvate sau mută pe card.', { 0: formatBytes(free), 1: sd ? tr(' pe card') : '' }), undefined, {
              event: 'storage',
            })
          }
        } catch {}
      }
      // rezumatul zilei, o dată pe zi după ora aleasă
      const s = getSettings()
      const d = new Date()
      // în mers nu: rezumatul așteaptă până la oprire / parcare
      const r = ref.current
      if (telegramWants('daily') && d.getHours() >= s.telegram.dailyHour && !(r.recording && !r.parking)) {
        const st = readState()
        if (st.lastDaily !== dayKey(d)) {
          writeState({ ...st, lastDaily: dayKey(d) })
          void queueDailySummary(d, 'daily')
        }
      }
    }
    void tick()
    const id = setInterval(tick, 20_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])
}
