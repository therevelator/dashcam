import { useEffect, useState } from 'react'
import { decSep, t } from '../../../i18n'
import type { ObdHudItem } from '../../../lib/obd/obd'
import { getLive, type LiveTele, onLive } from '../../../lib/telemetry'
import { useCarExtras, useLiveTrip, useSatellites, useTilt } from '../deck/data'
import { gText, type HudProps, NA } from '../types'
import type { Look } from './art'

/** o bucată de text: eticheta estompată + valoarea */
export interface Seg {
  k?: string
  v: string
  c?: string
}
export interface Line {
  segs: Seg[]
  onPress?: () => void
  /** graficul vitezei, în ce rămâne din rând */
  spark?: boolean
}

const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SV', 'V', 'NV']
export const dec = (v: number, n = 1) => v.toFixed(n).replace('.', decSep())
export const headingOf = (p: HudProps) => (p.deck?.heading == null ? null : ((Math.round(p.deck.heading) % 360) + 360) % 360)
export const windOf = (h: number) => t(WINDS[Math.round(h / 45) % 8])

const chunk = <X>(a: readonly X[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, k) => a.slice(k * n, k * n + n))

/**
 * Toate informațiile din panourile temelor Frost / Neon, ca rânduri de text: o coloană în portret,
 * două în landscape. Ce e ascuns din meniu (forța g, coordonatele, busola, OBD) lipsește și de aici.
 */
export function useInfo(p: HudProps, look: Look, obd: readonly ObdHudItem[], compassHere: boolean): Line[][] {
  const [tele, setTele] = useState<LiveTele | null>(getLive)
  useEffect(() => onLive(setTele), [])
  const sat = useSatellites()
  const trip = useLiveTrip()
  const tilt = useTilt()
  const x = useCarExtras()
  const d = p.deck
  const mph = p.speedUnit === 'mph'
  const min = trip ? Math.floor((Date.now() - trip.start) / 60_000) : 0
  const sign = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0')
  const coord = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? pos : neg}`
  const has = (key: ObdHudItem['key']) => obd.some((i) => i.key === key)

  const g = p.gps
  const acc = g?.accuracy ?? null
  const fix: Seg[] = g === undefined ? [] : [{ k: acc != null ? t('GPS ±{m} m', { m: Math.round(acc) }) : 'GPS', v: '' }] // i18n-ignore
  const pos: Seg[] =
    g === undefined
      ? []
      : g
        ? [{ v: coord(g.latitude, 'N', 'S') }, { v: coord(g.longitude, 'E', t('V')) }]
        : [{ v: p.gpsStale ? t('Fără GPS') : NA, c: p.gpsStale ? look.warn : look.soft }]
  const alt: Seg[] = [
    {
      k: 'ALT', // i18n-ignore
      v: `${d?.altitude == null ? NA : `${Math.round(d.altitude)} m`}${d?.grade != null && Math.abs(d.grade) >= 2 ? ` ${d.grade > 0 ? '↗' : '↘'} ${Math.abs(Math.round(d.grade))}%` : ''}`,
    },
  ]
  const force: Seg[] =
    p.gforce === undefined
      ? []
      : [
          { k: 'g', v: gText(p.gforce?.g) },
          { k: 'max', v: gText(p.gforce?.peak), c: look.hot }, // i18n-ignore
        ]
  // pe axele mașinii: accelerare / frânare și viraje (după ce se învață axa)
  const axes: Seg[] =
    p.gforce === undefined
      ? []
      : [
          tele?.learned
            ? { v: `${tele.lon >= 0 ? '▲' : '▼'} ${Math.abs(tele.lon).toFixed(2)} ${tele.lat >= 0 ? '▶' : '◀'} ${Math.abs(tele.lat).toFixed(2)}` }
            : { v: t('învăț axa…'), c: look.soft },
        ]
  const save: Seg[] = [{ v: p.sensitivityLabel, c: look.ok }]
  const way: Seg[] = [
    { v: `${trip ? dec(trip.distance / (mph ? 1609.34 : 1000)) : NA} ${mph ? 'mi' : 'km'}`, c: look.hot }, // i18n-ignore: unitate
    ...(trip ? [{ v: `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` }] : []),
  ]
  const avg: Seg[] = [
    { v: t('Medie {v}', { v: `${trip ? Math.round(trip.avgSpeed * (mph ? 2.23694 : 3.6)) : NA} ${p.speedUnit}` }) },
  ]
  const system: Seg[] = [
    sat.supported
      ? { k: 'SAT', v: sat.value ? `${sat.value.used}/${sat.value.inView}` : NA, c: sat.value ? (sat.value.used >= 6 ? look.ok : look.warn) : look.soft } // i18n-ignore
      : // iPhone: sistemul nu spune câți sateliți sunt; calitatea semnalului, din precizie
        { k: t('SEMNAL GPS'), v: acc == null ? NA : acc <= 10 ? t('BUN') : acc <= 25 ? t('MEDIU') : t('SLAB'), c: acc == null ? look.soft : acc <= 10 ? look.ok : look.warn },
    { k: t('IMPACT'), v: d?.impactOn ? t('ACTIV') : t('OPRIT'), c: d?.impactOn ? look.ok : look.warn },
  ]
  const lean: Seg[] = [{ v: tilt ? t('Tangaj {p}° · Ruliu {r}°', { p: sign(tilt.pitch), r: tilt.roll == null ? NA : sign(tilt.roll) }) : NA }]
  const h = headingOf(p)
  const compass: Seg[] = compassHere && h != null ? [{ v: `${h}° ${windOf(h)}`, c: look.hot }] : []
  const phone: Seg[] = [{ v: t('Tel. {n}%', { n: x.phone ?? NA }), c: x.phone != null && x.phone < 15 ? look.warn : undefined }]
  const extra: Seg[] = [
    ...(x.ambient != null && !has('ambient') ? [{ v: t('Afară {c}°C', { c: Math.round(x.ambient) }) }] : []),
    ...(x.volt != null && !has('adapterVoltage') && !has('moduleVoltage') ? [{ v: `${dec(x.volt)} V`, c: x.voltLevel ? look.warn : undefined }] : []),
  ]
  const car = (n: number): Line[] =>
    chunk(obd, n).map((c) => ({
      onPress: p.onObd,
      segs: c.map((i) => ({ k: i.short, v: `${i.text}${i.unit ? ` ${i.unit}` : ''}`, c: i.stale ? look.soft : i.level === 2 ? '#ff6a5e' : i.level === 1 ? look.warn : look.hot })),
    }))

  const keep = (a: Line[]) => a.filter((l) => l.segs.length > 0 || l.spark)
  if (p.portrait)
    return [
      keep([
        { segs: [...fix, ...pos, ...alt] },
        { segs: [...way, ...avg, ...system] },
        { segs: [...force, ...axes, ...save], onPress: p.onSensitivity },
        ...car(4),
        { segs: [...compass, ...lean, ...phone, ...extra], spark: true },
      ]),
    ]
  const rows = car(2)
  const half = Math.ceil(rows.length / 2)
  return [
    keep([{ segs: [...fix, ...alt] }, { segs: pos }, { segs: force, onPress: p.onSensitivity }, { segs: axes, onPress: p.onSensitivity }, { segs: save, onPress: p.onSensitivity }, { segs: lean }, ...rows.slice(0, half)]),
    keep([{ segs: way }, { segs: [...avg, ...phone] }, { segs: system }, ...rows.slice(half), { segs: extra }, { segs: [], spark: true }]),
  ]
}
