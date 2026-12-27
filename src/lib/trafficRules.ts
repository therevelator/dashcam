import { N_ } from '../i18n'
/**
 * Regulile de circulație pentru limita de viteză, pe țări (autoturisme, fără remorcă, categoria B).
 *
 * Ce se aplică (vezi și explicația din Setări → Viteză, limite și semne):
 * 1. Limita de pe un indicator (sau din hartă, dacă e pusă acolo) are prioritate.
 * 2. Fără indicator, se aplică limita generală a țării după tipul drumului:
 *    localitate / în afara localității / drum expres / autostradă / zonă rezidențială.
 * 3. Tipul drumului îl schimbă panourile: intrare / ieșire din localitate, autostradă / sfârșit
 *    de autostradă, drum expres, zonă rezidențială. Orice astfel de panou anulează și limita
 *    de pe indicatorul de dinainte.
 * 4. O limită de pe indicator se încheie la: altă limită, „sfârșitul limitării / tuturor
 *    restricțiilor”, schimbarea tipului de drum. În majoritatea țărilor UE se încheie și la prima
 *    intersecție; aplicația nu vede intersecțiile, așa că o consideră încheiată după o distanță
 *    fără să mai fie văzută (APROXIMATIV: 1 km în localitate, 2 km în afara ei, vezi limitDecider.ts)
 *    sau când harta arată că drumul s-a schimbat.
 * Ce NU se aplică: limitele pe vreme (ploaie, ceață), pe oră sau pe anotimp, cele pentru alte
 * vehicule (camioane, remorci) și panourile adiționale de sub semn.
 */

export type RoadType = 'urban' | 'rural' | 'expressway' | 'motorway' | 'living'

export interface CountryRules {
  name: string
  urban: number
  rural: number
  /** drum expres; null = nu există o limită generală (se merge după indicatoare) */
  expressway: number | null
  /** autostradă; null = fără limită generală (Germania: 130 doar recomandat) */
  motorway: number | null
  living: number
  /** drum european în afara localității (România: 100) */
  ruralEuropean?: number
  /** true = valorile sunt sigure; false = depind de regiune / anotimp / semnalizare */
  sure: boolean
  note?: string
}

export const COUNTRY_RULES: Record<string, CountryRules> = {
  RO: { name: N_('România'), urban: 50, rural: 90, ruralEuropean: 100, expressway: 100, motorway: 130, living: 20, sure: true },
  HU: { name: N_('Ungaria'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 20, sure: true },
  BG: { name: N_('Bulgaria'), urban: 50, rural: 90, expressway: 120, motorway: 140, living: 20, sure: true },
  RS: { name: N_('Serbia'), urban: 50, rural: 80, expressway: 100, motorway: 130, living: 10, sure: true },
  MD: { name: N_('Republica Moldova'), urban: 50, rural: 90, expressway: 110, motorway: 110, living: 20, sure: false, note: N_('limitele pe drumurile mari diferă după semnalizare') },
  UA: { name: N_('Ucraina'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 20, sure: true },
  AT: { name: N_('Austria'), urban: 50, rural: 100, expressway: 130, motorway: 130, living: 5, sure: true, note: N_('unele tronsoane au 100 noaptea sau „IG-L” variabil') },
  DE: { name: N_('Germania'), urban: 50, rural: 100, expressway: null, motorway: null, living: 7, sure: true, note: N_('pe autostradă 130 e doar recomandat; fără indicator nu bipăim') },
  IT: { name: N_('Italia'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 20, sure: true, note: N_('pe ploaie 110 pe autostradă și 90 pe drum expres (nu se aplică automat)') },
  FR: { name: N_('Franța'), urban: 50, rural: 80, expressway: 110, motorway: 130, living: 20, sure: false, note: N_('unele departamente au revenit la 90; pe ploaie 110/100/80 (nu se aplică automat)') },
  ES: { name: N_('Spania'), urban: 50, rural: 90, expressway: 120, motorway: 120, living: 20, sure: false, note: N_('în oraș 30 pe străzile cu o bandă pe sens') },
  PT: { name: N_('Portugalia'), urban: 50, rural: 90, expressway: 100, motorway: 120, living: 20, sure: true },
  PL: { name: N_('Polonia'), urban: 50, rural: 90, expressway: 120, motorway: 140, living: 20, sure: true, note: N_('drum expres cu o singură cale: 100') },
  CZ: { name: N_('Cehia'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 20, sure: true },
  SK: { name: N_('Slovacia'), urban: 50, rural: 90, expressway: 130, motorway: 130, living: 20, sure: true },
  SI: { name: N_('Slovenia'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 10, sure: true },
  HR: { name: N_('Croația'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 10, sure: true },
  GR: { name: N_('Grecia'), urban: 50, rural: 90, expressway: 110, motorway: 130, living: 20, sure: true },
  NL: { name: N_('Țările de Jos'), urban: 50, rural: 80, expressway: 100, motorway: 100, living: 15, sure: false, note: N_('ziua 100 pe autostradă, seara uneori 120–130 (după indicator)') },
  BE: { name: N_('Belgia'), urban: 50, rural: 70, expressway: 120, motorway: 120, living: 20, sure: false, note: N_('Valonia 90 în afara localității, Bruxelles 30 în oraș') },
  LU: { name: N_('Luxemburg'), urban: 50, rural: 90, expressway: null, motorway: 130, living: 20, sure: true },
  IE: { name: N_('Irlanda'), urban: 50, rural: 80, expressway: 100, motorway: 120, living: 20, sure: false },
  DK: { name: N_('Danemarca'), urban: 50, rural: 80, expressway: 90, motorway: 130, living: 15, sure: false },
  SE: { name: N_('Suedia'), urban: 50, rural: 70, expressway: null, motorway: 110, living: 7, sure: false, note: N_('limitele se dau aproape mereu prin indicator') },
  FI: { name: N_('Finlanda'), urban: 50, rural: 80, expressway: null, motorway: 120, living: 20, sure: false, note: N_('iarna autostrada are 100') },
  EE: { name: N_('Estonia'), urban: 50, rural: 90, expressway: null, motorway: 110, living: 20, sure: false, note: N_('iarna 90 peste tot') },
  LV: { name: N_('Letonia'), urban: 50, rural: 90, expressway: null, motorway: 110, living: 20, sure: false },
  LT: { name: N_('Lituania'), urban: 50, rural: 90, expressway: 120, motorway: 130, living: 20, sure: false, note: N_('iarna 110 pe autostradă') },
  CY: { name: N_('Cipru'), urban: 50, rural: 80, expressway: null, motorway: 100, living: 20, sure: true },
  MT: { name: N_('Malta'), urban: 50, rural: 80, expressway: null, motorway: null, living: 20, sure: true },
}

export const DEFAULT_COUNTRY = 'RO'

export const rulesFor = (code: string | null | undefined): CountryRules =>
  COUNTRY_RULES[(code ?? '').toUpperCase()] ?? COUNTRY_RULES[DEFAULT_COUNTRY]

/** limita generală pentru tipul de drum; 0 = fără limită generală (nu bipăim) */
export function defaultLimit(code: string | null | undefined, road: RoadType, european = false): number {
  const r = rulesFor(code)
  switch (road) {
    case 'urban':
      return r.urban
    case 'rural':
      return european && r.ruralEuropean ? r.ruralEuropean : r.rural
    case 'expressway':
      return r.expressway ?? 0
    case 'motorway':
      return r.motorway ?? 0
    case 'living':
      return r.living
  }
}

export const ROAD_TYPE_RO: Record<RoadType, string> = {
  urban: N_('în localitate'),
  rural: N_('în afara localității'),
  expressway: N_('drum expres'),
  motorway: N_('autostradă'),
  living: N_('zonă rezidențială'),
}

/** tipul de drum din clasa OSM a hărții */
export function roadTypeOfMap(cls: string, urban: boolean): RoadType {
  if (cls === 'motorway') return 'motorway'
  // „trunk” sunt la noi și drumurile naționale mari, care trec prin sate
  if (cls === 'trunk') return urban ? 'urban' : 'expressway'
  if (cls === 'living_street') return 'living'
  return urban ? 'urban' : 'rural'
}

/** ce știe harta despre drumul pe care suntem */
export interface MapRoad {
  /** clasa OSM */
  cls: string
  urban: boolean
  /** limita pusă în hartă, km/h; 0 = harta are doar una estimată sau niciuna */
  explicitKmh: number
  /** limita din hartă, pusă sau estimată; 0 = necunoscută */
  limitKmh?: number
  /** sens unic: pe drumurile mari înseamnă sensuri despărțite */
  oneway?: boolean
}

/** de la viteza asta, fără hartă, credem că suntem pe un drum rapid */
const FAST_ROAD_KMH = 80
/** peste atât nu există limită pe indicator în localitate (în afara drumurilor rapide) */
const URBAN_MAX_KMH = 90

/**
 * Limita citită de cameră poate exista pe drumul ăsta? Modelul mai confundă cifrele: un „120” citit
 * pe un drum județean rămânea pe ecran și în overlay până la alt indicator. Peste limita generală
 * din afara localității (100 în România) trebuie autostradă / drum rapid după hartă sau după panoul
 * văzut; pe drum expres, pe bretele sau fără hartă, măcar să mergem ca pe unul.
 */
export function plausibleLimit(
  kmh: number,
  country: string | null | undefined,
  map: MapRoad | null | undefined,
  /** tipul de drum după panoul văzut */
  panel: RoadType | null,
  speedKmh: number | null,
): boolean {
  // cifrele mici se judecă înaintea hărții: „10 t” era citit „10” și trecea, fiindcă harta avea 70.
  // 5 / 10 sunt de curte, fabrică sau parcare; 20 rămâne doar unde harta arată o zonă lentă, iar pe
  // drumurile mari din afara localității deloc
  if (speedKmh != null && speedKmh > 40) {
    if (kmh <= 10) return false
    if (kmh <= 20 && map) {
      if (!map.urban && /^(motorway|trunk|primary|secondary)$/.test(map.cls)) return false
      if (map.explicitKmh > 30) return false
    }
  }
  if (map && map.explicitKmh >= kmh) return true
  const r = rulesFor(country)
  if (kmh > Math.max(r.rural, r.ruralEuropean ?? 0)) {
    if (map?.cls === 'motorway' || panel === 'motorway' || panel === 'expressway') return true
    if (map && !/^(trunk|motorway_link|trunk_link)$/.test(map.cls)) return false
    return speedKmh != null && speedKmh >= FAST_ROAD_KMH
  }
  if (map && kmh > URBAN_MAX_KMH && roadTypeOfMap(map.cls, map.urban) === 'urban') return false
  return true
}
