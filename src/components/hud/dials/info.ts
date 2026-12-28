import { useEffect, useState } from 'react'
import { decSep, t, windName } from '../../../i18n'
import type { ObdHudItem } from '../../../lib/obd/obd'
import { getLive, type LiveTele, onLive } from '../../../lib/telemetry'
import { mgrs } from '../../../lib/mgrs'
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
  /** valori OBD: etichetele și unitățile lor rămân cum sunt */
  car?: boolean
  /** titlul panoului */
  title?: boolean
  /** cu leduri, unde tema le are */
  led?: boolean
  /** rând mai mare: distanța */
  lead?: boolean
}

export const dec = (v: number, n = 1) => v.toFixed(n).replace('.', decSep())
export const headingOf = (p: HudProps) => (p.deck?.heading == null ? null : ((Math.round(p.deck.heading) % 360) + 360) % 360)
export const windOf = windName

/** forța g pe axele mașinii, live */
export function useTele() {
  const [tele, setTele] = useState<LiveTele | null>(getLive)
  useEffect(() => onLive(setTele), [])
  return tele
}

/** cu majuscule, dar unitățile rămân cum se scriu */
const upper = (s: string) => s.toUpperCase().replace(/KM\/H|\bMPH\b|\bKM\b|\bMI\b|(\d ?)(?:G|M|H)\b/g, (x) => x.toLowerCase())

const caps = (out: Line[][]) => out.map((c) => c.map((l) => (l.car ? l : { ...l, segs: l.segs.map((x) => ({ ...x, k: x.k && x.k !== 'g' ? upper(x.k) : x.k, v: upper(x.v) })) })))

const chunk = <X>(a: readonly X[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, k) => a.slice(k * n, k * n + n))

/**
 * Informațiile de lângă cadrane, ca rânduri de text: două coloane. Ce e ascuns din meniu (forța g, coordonatele, busola, OBD) lipsește și de aici.
 */
export function useInfo(p: HudProps, look: Look, obd: readonly ObdHudItem[], tele: LiveTele | null, { chip, rpm, brief }: { chip: boolean; rpm: boolean; /** telefon în portret: doar trei rânduri pe coloană */ brief: boolean }): Line[][] {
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
  const phone: Seg[] = [{ v: t('Tel. {n}%', { n: x.phone ?? NA }), c: x.phone != null && x.phone < 15 ? look.warn : undefined }]
  const extra: Seg[] = [
    ...(x.ambient != null && !has('ambient') ? [{ v: t('Afară {c}°C', { c: Math.round(x.ambient) }) }] : []),
    ...(x.volt != null && !has('adapterVoltage') && !has('moduleVoltage') ? [{ v: `${dec(x.volt)} V`, c: x.voltLevel ? look.warn : undefined }] : []),
  ]
  const car = (n: number): Line[] =>
    chunk(obd, n).map((c) => ({
      onPress: p.onObd,
      car: true,
      segs: c.map((i) => ({ k: i.short, v: `${i.text}${i.unit ? ` ${i.unit}` : ''}`, c: i.stale ? look.soft : i.level === 2 ? '#ff6a5e' : i.level === 1 ? look.warn : look.hot })),
    }))

  const keep = (a: Line[]) => a.filter((l) => l.segs.length > 0 || l.spark)
  // două coloane, la fel în portret și în landscape; fiecare valoare apare o singură dată
  const speed = (v: number | undefined) => `${v == null ? NA : Math.round(v * (mph ? 2.23694 : 3.6))} ${p.speedUnit}`
  const impact: Seg = { v: `${t('IMPACT')} ${d?.impactOn ? t('ACTIV') : t('OPRIT')}`, c: d?.impactOn ? look.impact : '#ff7a6e' }
  const title = (s: string, on: boolean): Line[] => (on ? [{ segs: [{ k: s, v: '' }], title: true }] : [])
  const { theme } = look
  const rows = car(2)
  // Time Machine și Starship: poziția e sus, iar precizia GPS stă pe eticheta panoului
  const film = theme === 'timemachine' || theme === 'starship'
  const half = Math.ceil(rows.length / 2)
  if (brief) {
    const n = (v: number | undefined) => (v == null ? NA : Math.round(v * (mph ? 2.23694 : 3.6)))
    const sky: Seg = sat.supported ? system[0] : { ...system[0], k: 'GPS' } // i18n-ignore
    const short = [
      [{ segs: pos, led: film }, { segs: [...alt, sky] }, ...rows.slice(0, 1), { segs: d && !d.impactOn ? [impact] : rpm ? force : lean, onPress: rpm || (d && !d.impactOn) ? p.onSensitivity : undefined }],
      [{ segs: way }, { segs: [{ v: t('Medie {v}', { v: n(trip?.avgSpeed) }) }, { v: t('Max. {v}', { v: speed(trip?.maxSpeed) }) }] }, ...rows.slice(1, 2), { segs: [{ v: p.storageLabel }] }],
    ].map(keep)
    return look.upper ? caps(short) : short
  }
  // Classic: fereastră mică pe planșă, deci rândurile sunt puse în ordinea importanței; câte încap se vede
  if (theme === 'classic')
    return [
      [{ segs: pos }, { segs: [...alt, system[0]] }, ...rows.slice(0, half), { segs: lean }, { segs: [{ v: p.sensitivityLabel }], onPress: p.onSensitivity }, { segs: [impact] }, { segs: [...fix, ...(rpm ? force : [])] }],
      [{ segs: way }, { segs: [{ v: t('Medie {v}', { v: speed(trip?.avgSpeed) }) }] }, ...rows.slice(half), { segs: [{ v: t('Max. {v}', { v: speed(trip?.maxSpeed) }) }] }, { segs: [{ v: p.storageLabel }] }, { segs: [...extra, ...phone] }],
    ].map(keep)
  const out = [
    [
      ...title(theme === 'military' ? t('TELEMETRIE TACTICĂ') : t('GPS ȘI MIȘCARE'), theme === 'military' || theme === 'carbon'),
      ...(film ? [{ segs: pos, led: true }, { segs: [...alt, system[0]] }] : [{ segs: [...fix, ...alt] }, { segs: pos }]),
      ...(theme === 'military' && g ? [{ segs: [{ k: 'MGRS', v: mgrs(g.latitude, g.longitude) ?? NA }] }] : []), // i18n-ignore
      ...(film ? [] : [{ segs: [system[0]] }]),
      { segs: lean },
      // cât cadranul din dreapta arată turația, forța g trece în text
      ...(rpm ? [{ segs: force, onPress: p.onSensitivity }] : []),
      { segs: [{ v: p.sensitivityLabel }], onPress: p.onSensitivity },
      { segs: [impact] },
      ...rows.slice(0, half),
    ],
    [
      ...title(t('CĂLĂTORIE'), theme === 'military' || theme === 'carbon' || theme === 'retro' || theme === 'starship'),
      { segs: way, lead: true },
      { segs: [{ v: t('Medie {v}', { v: speed(trip?.avgSpeed) }) }] },
      { segs: [{ v: t('Max. {v}', { v: speed(trip?.maxSpeed) }) }] },
      // punctul de pe cadran arată axele; în text doar unde nu e punct sau cât se învață
      ...(rpm || !tele?.learned || theme === 'slate' || theme === 'retro' ? [{ segs: axes }] : []),
      { segs: [{ v: p.storageLabel }, ...(chip ? [] : phone)] },
      { segs: extra },
      ...rows.slice(half),
      { segs: [], spark: true },
    ],
  ].map(keep)
  return look.upper ? caps(out) : out
}

