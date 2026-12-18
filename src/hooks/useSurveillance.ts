import { useEffect, useRef } from 'react'
import { onJournalEvent } from '../lib/journal'
import { getSettings } from '../lib/settings'
import { HarshBatch, SpeedWatch, ZoneWatch } from '../lib/surveillance'
import { alertAsync } from '../lib/telegramQueue'
import type { GpsFix } from './useLocation'
import { t as tr } from '../i18n'

interface Options {
  enabled: boolean
  gps: GpsFix | null
  parking: boolean
  /** linkul Live public (https), dacă e: buton „Vezi live” sub alerte */
  liveUrl: () => string | null
}

/**
 * Mod Supraveghere: alertele Telegram de la condus (viteză peste prag, ieșire din zonă, evenimente
 * bruște) + mesajele de pornire / oprire a modului. Impactul pleacă pe drumul obișnuit (cu clip),
 * raportul la final de drum îl trimite CameraScreen când se închide călătoria.
 */
export function useSurveillance(o: Options) {
  const ref = useRef(o)
  ref.current = o
  const speed = useRef(new SpeedWatch())
  const zone = useRef(new ZoneWatch())
  const harsh = useRef(new HarshBatch())
  const mph = () => getSettings().speedUnit === 'mph'
  const fmt = (kmh: number) => (mph() ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`)
  const where = () => {
    const g = ref.current.gps
    return g ? { latitude: g.latitude, longitude: g.longitude } : null
  }

  // pornire / oprire a modului: un mesaj, ca să știi că merge (linkul Live vine separat, singur)
  const was = useRef<boolean | null>(null)
  useEffect(() => {
    const prev = was.current
    was.current = o.enabled
    if (prev === null && !o.enabled) return
    if (prev === o.enabled) return
    speed.current = new SpeedWatch()
    zone.current.reset()
    alertAsync(
      o.enabled ? tr('👁 Supraveghere pornită\nAlertele de la condus, poziția live și raportul de drum pleacă aici.') : tr('👁 Supraveghere oprită'),
      undefined,
      { plain: true, silent: true, force: true },
    )
  }, [o.enabled])

  // viteză + zonă, la fiecare poziție GPS
  useEffect(() => {
    const g = o.gps
    if (!o.enabled || !g || o.parking) return
    const sv = getSettings().surveillance
    const kmh = g.speed != null && g.speed >= 0 ? g.speed * 3.6 : null
    const sp = speed.current.update(kmh, sv.speedKmh, sv.speedHoldSec)
    if (sp?.kind === 'over') {
      alertAsync(tr('🚨 Viteză: {0} (prag {1})', { 0: fmt(sp.kmh), 1: fmt(sp.limit) }), undefined, {
        location: where(),
        pin: false,
        liveUrl: ref.current.liveUrl(),
      })
    } else if (sp?.kind === 'end') {
      alertAsync(tr('Viteză: episod încheiat · maxim {0} · {1} s peste {2}', { 0: fmt(sp.maxKmh), 1: sp.durSec, 2: fmt(sp.limit) }), undefined, {
        plain: true,
        silent: true,
      })
    }
    if (sv.zoneOn && sv.zoneLat != null && sv.zoneLon != null) {
      const z = zone.current.update(g.latitude, g.longitude, g.accuracy, sv.zoneLat, sv.zoneLon, sv.zoneKm)
      const km = (x: number) => (mph() ? `${(x / 1.609).toFixed(1)} mi` : `${x.toFixed(1)} km`)
      if (z?.kind === 'exit') {
        alertAsync(tr('🚧 Mașina a ieșit din zonă ({0} de centru, raza {1})', { 0: km(z.km), 1: km(sv.zoneKm) }), undefined, {
          location: where(),
          pin: true,
          liveUrl: ref.current.liveUrl(),
        })
      } else if (z?.kind === 'back') {
        alertAsync(tr('✅ Mașina a revenit în zonă ({0} de centru)', { 0: km(z.km) }), undefined, { location: where(), pin: false, silent: true })
      }
    }
  }, [o.enabled, o.gps, o.parking])

  // frânări / accelerări / viraje bruște, din orice sursă (senzori sau GPS): toate trec prin jurnal
  useEffect(() => {
    if (!o.enabled) return
    const send = (texts: string[] | null) => {
      if (!texts?.length) return
      const [first, ...more] = texts
      alertAsync(
        more.length ? tr('⚠️ {0}\n+ {1} alte evenimente în ultimul minut: {2}', { 0: first, 1: more.length, 2: more.join('; ') }) : `⚠️ ${first}`,
        undefined,
        { location: where(), pin: false, liveUrl: ref.current.liveUrl() },
      )
    }
    const off = onJournalEvent((kind, text) => {
      if (ref.current.parking || !getSettings().surveillance.harsh) return
      if (kind !== 'brake' && kind !== 'accel' && kind !== 'turn') return
      send(harsh.current.push(text))
    })
    const id = setInterval(() => send(harsh.current.flush()), 15_000)
    return () => {
      off()
      clearInterval(id)
    }
  }, [o.enabled])
}
