import type { LatLon } from '../map/geo'

/**
 * Calculele navigației: citirea răspunsurilor Valhalla, ce recomandăm înainte de plecare, ce urmează și când se
 * spune. Fără importuri la rulare, ca să se verifice în Node (tools/nav-app/check_nav.mts).
 */

export type Mode = 'auto' | 'pedestrian'

export interface Maneuver {
  /** tipul Valhalla: https://valhalla.github.io/valhalla/api/route/api-reference/ */
  type: number
  text: string
  /** cum se rostește chiar înainte și din timp */
  say: string
  early: string
  /** punctul din traseu unde se face */
  i: number
}
export interface Leg {
  mode: Mode
  pts: LatLon[]
  m: number
  secs: number
  maneuvers: Maneuver[]
  /** m pe drumuri de câmp și forestiere (highway=track); null = nu am putut afla */
  track: number | null
  /** m pe potecă */
  path: number | null
  /** cea mai grea porțiune de potecă marcată pe hartă, scara SAC 1–6; null = harta nu spune */
  sac: number | null
  /** traseu marcat: ieșit de pe el, te trimitem înapoi pe el, nu pe alt drum */
  fixed?: boolean
}
export type PlanKind = 'car' | 'carfoot' | 'foot'
export interface Plan {
  id: string
  kind: PlanKind
  legs: Leg[]
  /** de la capătul traseului până la locul căutat, m: ultima bucată nu e pe hartă */
  gap: number
}

const RAD = Math.PI / 180
const R = 6371000
export function metres(a: LatLon, b: LatLon): number {
  const s = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}
export function bearingTo(a: LatLon, b: LatLon): number {
  const d = (b.lon - a.lon) * RAD
  const y = Math.sin(d) * Math.cos(b.lat * RAD)
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(d)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

/** polyline Google; Valhalla are 6 zecimale, traseele noastre 5 */
export function decodeLine(s: string, digits = 6): LatLon[] {
  const k = 10 ** -digits
  const out: LatLon[] = []
  let [i, lat, lon] = [0, 0, 0]
  const next = () => {
    let [r, shift, b] = [0, 0, 0]
    do {
      b = s.charCodeAt(i++) - 63
      r |= (b & 31) << shift
      shift += 5
    } while (b >= 32)
    return r & 1 ? ~(r >> 1) : r >> 1
  }
  while (i < s.length) {
    lat += next()
    lon += next()
    out.push({ lat: lat * k, lon: lon * k })
  }
  return out
}

interface RawTrip {
  legs: { shape: string; summary: { length: number; time: number }; maneuvers: { type: number; instruction: string; verbal_pre_transition_instruction?: string; verbal_transition_alert_instruction?: string; begin_shape_index: number }[] }[]
}
interface RawRoute {
  trip?: RawTrip
  alternates?: { trip: RawTrip }[]
  code?: number
  message?: string
  error?: string
  error_code?: number
}
/** motorul a răspuns că nu are drum; codul lui, pentru jurnal */
export class NoRoute extends Error {}
/** prea departe, bucăți de hartă nelegate, niciun drum în apropiere, nicio cale. Orice alt cod e o defecțiune, nu un răspuns. */
const NO_ROUTE = new Set([154, 170, 171, 442])

/** traducerea românească a motorului scrie „Îndreaptă-te sprestânga” și „Îndreaptă-te stânga spre…” */
const tidy = (s: string) => s.replace(/Îndreaptă-te (?:spre)?(stânga|dreapta)( spre)?/g, (_, side, to) => `Ia-o spre ${side}${to ? ', spre' : ''}`)

export function readRoutes(json: string, mode: Mode): { leg: Leg; shape: string }[] {
  const r = JSON.parse(json) as RawRoute
  if (!r.trip) {
    const code = r.error_code ?? r.code
    const text = `${code ?? ''} ${r.error ?? r.message ?? ''}`.trim()
    throw code != null && NO_ROUTE.has(code) ? new NoRoute(text) : new Error(text)
  }
  return [r.trip, ...(r.alternates ?? []).map((a) => a.trip)].map((t) => {
    const l = t.legs[0]
    return {
      shape: l.shape,
      leg: {
        mode,
        pts: decodeLine(l.shape),
        m: l.summary.length * 1000,
        secs: l.summary.time,
        maneuvers: l.maneuvers.map((x) => ({ type: x.type, text: tidy(x.instruction), say: tidy(x.verbal_pre_transition_instruction ?? x.instruction), early: tidy(x.verbal_transition_alert_instruction ?? x.instruction), i: x.begin_shape_index })),
        track: null,
        path: null,
        sac: null,
      },
    }
  })
}

const PATHS = new Set(['path', 'footway', 'steps', 'mountain_bike', 'bridleway', 'pedestrian', 'pedestrian_crossing', 'sidewalk'])
/** Pe ce mergi, după harta OpenStreetMap: doar ce scrie acolo. */
export function readGround(json: string): Pick<Leg, 'track' | 'path' | 'sac'> {
  const r = JSON.parse(json) as { edges?: { length: number; use?: string; sac_scale?: number }[] }
  if (!r.edges?.length) return { track: null, path: null, sac: null }
  let [track, path, sac] = [0, 0, 0]
  for (const e of r.edges) {
    if (e.use === 'track') track += e.length * 1000
    if (e.use && PATHS.has(e.use)) path += e.length * 1000
    sac = Math.max(sac, e.sac_scale ?? 0)
  }
  return { track, path, sac: sac || null }
}

/** peste atât, capătul drumului nu mai e „la destinație” */
export const NEAR_M = 80
/** pe jos direct, fără mașină */
const WALK_M = 1500

export const planM = (p: Plan) => p.legs.reduce((s, l) => s + l.m, 0)
export const planSecs = (p: Plan) => p.legs.reduce((s, l) => s + l.secs, 0)

/**
 * Ce recomandăm înainte de plecare: aproape = pe jos; drum până acolo = cu mașina; altfel cu mașina până unde se
 * termină drumul de pe hartă, apoi pe jos. Prima din listă e recomandarea.
 */
export function rankPlans(plans: Plan[]): Plan[] {
  const foot = plans.find((p) => p.kind === 'foot')
  const near = foot && planM(foot) <= WALK_M
  const rank = (p: Plan) => (p.kind === 'foot' ? (near ? 0 : 3) : p.kind === 'car' ? 1 : 2)
  return [...plans].sort((a, b) => rank(a) - rank(b))
}

/** semnul de pe rândul cu ce urmează: grade, plus = dreapta; null = înainte sau altceva decât un viraj */
export function turnDeg(type: number): number | null {
  if (type === 9 || type === 18 || type === 20 || type === 23 || type === 37) return 35
  if (type === 10) return 90
  if (type === 11) return 120
  if (type === 12) return 180
  if (type === 13) return -180
  if (type === 14) return -120
  if (type === 15) return -90
  if (type === 16 || type === 19 || type === 21 || type === 24 || type === 38) return -35
  return null
}
export const isRoundabout = (type: number) => type === 26 || type === 27

export interface Prompt {
  text: string
  /** m până acolo, spuși înaintea textului; null = acum */
  within: number | null
}

/**
 * Ce urmează și când se spune: o dată din timp și o dată chiar înainte. `at` = metri de la început pentru fiecare
 * manevră, măsurați pe același traseu ca progresul.
 */
export class Prompter {
  private far = 0
  private close = 0
  private list: readonly Maneuver[]
  private at: readonly number[]
  private mode: Mode
  constructor(list: readonly Maneuver[], at: readonly number[], mode: Mode) {
    this.list = list
    this.at = at
    this.mode = mode
  }

  /** manevra care urmează și cât mai e până la ea */
  next(progress: number): { x: Maneuver; m: number } | null {
    const i = this.index(progress)
    return i < 0 ? null : { x: this.list[i], m: Math.max(0, this.at[i] - progress) }
  }
  private index(progress: number) {
    // prima e plecarea
    for (let i = 1; i < this.list.length; i++) if (this.at[i] > progress - 5) return i
    return -1
  }

  say(progress: number, speed: number | null): Prompt | null {
    const i = this.index(progress)
    if (i < 0) return null
    const m = this.at[i] - progress
    const v = Math.max(this.mode === 'auto' ? 6 : 1.2, speed ?? 0)
    const now = Math.max(this.mode === 'auto' ? 35 : 15, v * 5)
    if (m <= now) {
      if (this.close >= i) return null
      this.close = this.far = i
      return { text: this.list[i].say, within: null }
    }
    if (this.far >= i || m > Math.max(this.mode === 'auto' ? 250 : 60, v * 25) || m < now * 1.8) return null
    this.far = i
    return { text: this.list[i].early, within: m < 100 ? Math.round(m / 10) * 10 : m < 1000 ? Math.round(m / 50) * 50 : Math.round(m / 100) * 100 }
  }
}

// ---------------------------------------------------------------- locurile

/** tipurile din tools/nav/places.py */
export type PlaceKind = 'city' | 'town' | 'village' | 'hamlet' | 'peak' | 'hill' | 'pass' | 'lake' | 'refuge' | 'hut' | 'waterfall' | 'cave' | 'castle' | 'monastery' | 'view' | 'camp' | 'spring' | 'fuel' | 'hospital' | 'street' | 'house'
export interface Place extends LatLon {
  kind: PlaceKind
  /** gol la un refugiu sau izvor fără nume pe hartă */
  name: string
  /** m, dacă harta spune */
  ele: number | null
  area: string
  /** la o stradă: unde îi stau numerele în textul lor (octet, lungime) */
  houses?: [number, number]
}

export function readPlace(line: string): Place {
  const [, name, kind, lat, lon, ele, area, houses] = line.split('\t')
  const [at, n] = houses ? houses.split(',').map(Number) : []
  return { name, kind: kind as PlaceKind, lat: +lat, lon: +lon, ele: ele ? +ele : null, area, ...(n > 0 && { houses: [at, n] as [number, number] }) }
}

export const foldText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** cum se scrie prescurtat, ca „vf Leaota”; pe hartă numele e fără el */
const HINTS: Record<string, PlaceKind[]> = {
  vf: ['peak', 'hill'], varf: ['peak', 'hill'], varful: ['peak', 'hill'], muntele: ['peak', 'hill'], peak: ['peak', 'hill'],
  lac: ['lake'], lacul: ['lake'], lake: ['lake'], cabana: ['hut', 'refuge'], hut: ['hut', 'refuge'], refugiu: ['refuge', 'hut'], refugiul: ['refuge', 'hut'], refuge: ['refuge', 'hut'],
  cascada: ['waterfall'], pestera: ['cave'], manastirea: ['monastery'], pasul: ['pass'],
}
/** felul străzii, cum îl scrie lumea și cum e pe hartă */
const STREET: Record<string, string> = {
  str: 'strada', strada: 'strada', street: 'strada', bd: 'bulevardul', bdul: 'bulevardul', blvd: 'bulevardul', bulevard: 'bulevardul', bulevardul: 'bulevardul', // i18n-ignore: cuvinte de pe hartă
  sos: 'soseaua', sosea: 'soseaua', soseaua: 'soseaua', calea: 'calea', aleea: 'aleea', pta: 'piata', piata: 'piata', splai: 'splaiul', splaiul: 'splaiul', // i18n-ignore: cuvinte de pe hartă
  intr: 'intrarea', intrarea: 'intrarea', prel: 'prelungirea', prelungirea: 'prelungirea', // i18n-ignore: cuvinte de pe hartă
}
/** cuvinte din adresă care nu sunt scrise la fel pe hartă: ajută la ordine, dar nu resping un loc */
const LOOSE = new Set(['jud', 'judet', 'judetul', 'com', 'comuna', 'sat', 'satul', 'oras', 'orasul', 'mun', 'municipiul', 'loc', 'localitatea', 'romania', 'sector', 'sectorul', 'bis', 'dr', 'doctor', 'gen', 'general', 'prof', 'profesor', 'ing', 'inginer']) // i18n-ignore: cuvinte de pe hartă
const HOUSE = /^\d+[a-z]?$/
/** anul din nume, ca „1 Decembrie 1918”, nu numărul casei */
const YEAR = /^(18|19)\d\d$/

interface Address {
  /** felul locului, din cuvântul scris în față */
  kinds?: PlaceKind[]
  /** felul străzii, ca pe hartă */
  street?: string
  /** toate cuvintele, cu tot cu fel */
  words: string[]
  must: string[]
  may: string[]
}

/** Desface ce s-a scris: „bd. Unirii nr. 10, bl. A3, București” = bulevardul, [unirii, bucuresti], [10]. */
function readAddress(query: string): Address {
  const words = foldText(query)
    .replace(/\bb dul\b/g, 'bulevardul')
    .replace(/\bp ta\b/g, 'piata')
    .replace(/\bbucharest\b/g, 'bucuresti')
    // blocul, scara, etajul, apartamentul nu sunt pe hartă
    .replace(/(?<= )(bl|bloc|blocul|sc|scara|et|etaj|etajul|ap|apartament|apartamentul) ?(\d+[a-z]?|[a-z]\d*)(?= |$)/g, ' ')
    .replace(/(?<= )(nr|numar|numarul) ?(?=\d)/g, ' ')
    // „16 B” e tot un număr de casă
    .replace(/(?<=\p{L}{3} +)(\d{1,4}) ([a-h])(?= |$)/gu, '$1$2')
    .split(' ')
    .filter(Boolean)
  const kinds = words.length > 1 ? HINTS[words[0]] : undefined
  const at = kinds || words.length < 2 ? -1 : words.findIndex((w) => Object.hasOwn(STREET, w))
  const rest = words.filter((_, i) => i !== (kinds ? 0 : at))
  const must: string[] = []
  const may: string[] = []
  // numărul casei vine după numele străzii; „13 Decembrie” începe cu el
  let named = false
  rest.forEach((w, i) => {
    const sector = /^sector/.test(rest[i - 1] ?? '')
    if (LOOSE.has(w) || (HOUSE.test(w) && !YEAR.test(w) && (named || sector))) may.push(w)
    else {
      must.push(w)
      if (!HOUSE.test(w)) named = true
    }
  })
  return { kinds: kinds ?? (at < 0 ? undefined : ['street']), street: at < 0 ? undefined : STREET[words[at]], words, must: must.length ? must : rest, may: must.length ? may : [] }
}

/** Numărul casei scris de om, dacă locul găsit e o stradă fără el în nume. */
export function askedHouse(query: string, found: Place | undefined): string | null {
  if (found?.kind !== 'street') return null
  const { words } = readAddress(query)
  const name = foldText(found.name).split(' ')
  return words.find((w, i) => HOUSE.test(w) && !YEAR.test(w) && w.length < 6 && !/^sector/.test(words[i - 1] ?? '') && !name.includes(w)) ?? null
}

/** sectoarele sunt același oraș */
const townOf = (p: Place) => (p.area.endsWith('București') ? 'București' : p.area) // i18n-ignore: cum scrie în fișier
/** un număr vecin mai departe de atât nu mai ajută */
const NEAR_HOUSE = 10

/**
 * Casa cerută, pe străzile găsite. `rows` = străzile și numerele lor („16B,12,-340;”, 1e-5 grade față de stradă).
 * `exact` și `near` sunt din orașul primei străzi; `away` = același număr pe strada cu același nume din alt oraș.
 */
export function findHouse(rows: { p: Place; list: string }[], asked: string): { exact: Place[]; near: Place | null; away: Place[] } {
  const want = asked.toUpperCase()
  const n = parseInt(want, 10)
  const exact: Place[] = []
  const away: Place[] = []
  let near: Place | null = null
  let best = Infinity
  for (const { p, list } of rows) {
    const sameTown = townOf(rows[0].p) === townOf(p)
    for (const h of list.split(';')) {
      const [no, dLat, dLon] = h.split(',')
      const d = Math.abs(parseInt(no, 10) - n)
      if (!(d <= NEAR_HOUSE)) continue
      const place = (): Place => ({ kind: 'house', name: `${p.name} ${no}`, lat: p.lat + +dLat / 1e5, lon: p.lon + +dLon / 1e5, ele: null, area: p.area })
      if (no === want) {
        ;(sameTown ? exact : away).push(place())
        continue
      }
      // de cealaltă parte a străzii numerele pot fi decalate
      const score = d * 2 + (d % 2 ? 3 : 0) + (no === String(n) ? 0 : 0.5)
      if (sameTown && score < best) {
        best = score
        near = place()
      }
    }
  }
  return { exact, near, away }
}

/**
 * Caută în textul locurilor (un rând = un loc, primul câmp simplificat). Cuvintele numelui și localitatea trebuie să
 * apară; numărul casei, „județul” și altele ca ele doar urcă un loc în listă. Un nume care începe cu ce ai scris vine
 * primul, apoi ordinea din fișier (cele importante sus), apoi distanța.
 */
export function searchPlaces(data: string, query: string, from: LatLon | null, limit = 30): Place[] {
  const q = readAddress(query)
  if (q.words.join('').length < 2) return []
  const hits = scan(data, q, from)
  // numărul scris înaintea străzii: „100 Calea Victoriei”
  const names = q.must.filter((w) => !HOUSE.test(w))
  const found = hits.length || !names.length || names.length === q.must.length ? hits : scan(data, { ...q, must: names, may: [...q.may, ...q.must.filter((w) => HOUSE.test(w))] }, from)
  return found
    .sort((x, y) => x.score - y.score)
    .slice(0, limit)
    .map((h) => h.p)
}

function scan(data: string, { kinds, street, words, must, may }: Address, from: LatLon | null): { p: Place; score: number }[] {
  const probe = must.reduce((a, b) => (b.length > a.length ? b : a))
  const hits: { p: Place; score: number }[] = []
  let pos = 0
  let order = 0
  while (hits.length < 3000) {
    const at = data.indexOf(probe, pos)
    if (at < 0) break
    const a = data.lastIndexOf('\n', at) + 1
    let b = data.indexOf('\n', at)
    if (b < 0) b = data.length
    pos = b
    const tab = data.indexOf('\t', a)
    // potrivirea trebuie să fie în primul câmp, la început de cuvânt
    const key = ` ${data.slice(a, tab)}`
    if (!must.every((w) => key.includes(` ${w}`))) continue
    const p = readPlace(data.slice(a, b))
    const typed = kinds?.includes(p.kind)
    if (kinds && !typed && !words.every((w) => key.includes(` ${w}`))) continue
    const full = foldText(p.name)
    // „Dr. Taberei” poate fi Drumul Taberei
    const type = may.includes('dr') && full.startsWith('drumul ') ? 'drumul' : street // i18n-ignore
    const sameType = !!type && full.startsWith(`${type} `)
    const name = sameType ? full.slice(type.length + 1) : full
    const inName = must.filter((w) => ` ${name}`.includes(` ${w}`))
    const said = inName.join(' ')
    const fit = !said ? 3 : name === said ? 0 : name.startsWith(said) ? 1 : 2
    // „Republicii, Brașov” e întâi orașul, apoi județul; în București județul e chiar orașul
    const [town, county] = p.area.split(', ').map((x) => ` ${foldText(x)}`)
    const away = must.filter((w) => !inName.includes(w))
    const area = away.length * 150 + (away.some((w) => !town.includes(` ${w}`) && county !== ' bucuresti') ? 200 : 0)
    const extra = may.filter((w) => ` ${full} `.includes(` ${w} `)).length
    // sectorul scris, dacă harta îl știe
    const s = words.findIndex((w) => w.startsWith('sector')) + 1
    const sector = s && ` ${key}`.includes(` sector ${words[s]} `) ? 150 : 0
    const size = p.kind === 'city' ? 400 : p.kind === 'town' ? 200 : 0
    const km = from ? metres(from, p) / 1000 : 0
    const wrongType = typed && street && !sameType ? (street === 'strada' ? 50 : 600) : 0
    hits.push({ p, score: fit * 1000 + area + wrongType - extra * 500 - sector - size + (typed ? -500 : 0) + Math.min(400, km) + (p.kind === 'street' ? 300 : 0) + order++ * 0.001 })
  }
  return hits
}

// ---------------------------------------------------------------- traseele marcate

export interface Trail {
  name: string
  /** osmc:symbol, de exemplu „red:white:red_stripe” */
  symbol: string
  km: number
  ends: string
  area: string
  line: string
  /** un punct de pe el, pentru „aproape de mine” */
  lat: number
  lon: number
}
export function readTrail(row: string): Trail | null {
  const [name, symbol, , km, ends, area, line] = row.split('\t')
  if (!line) return null
  // primul punct ajunge pentru listă; linia întreagă se citește doar când îl deschizi
  const first = decodeLine(line.slice(0, 24), 5)[0]
  return { name, symbol, km: +km, ends, area, line, lat: first.lat, lon: first.lon }
}
export const trailLines = (t: Trail): LatLon[][] => t.line.split(' ').map((s) => decodeLine(s, 5))

/** cât de departe de semnele traseului mai poți porni pe el, m */
const ON_TRAIL_M = 150
/** Traseul marcat de unde ești până la capătul lui mai depărtat; null = nu ești pe el. Bucățile rupte pe hartă nu se leagă. */
export function trailFrom(lines: readonly LatLon[][], at: LatLon): Leg | null {
  let best: { m: number; pts: LatLon[]; i: number } | null = null
  for (const pts of lines)
    for (const [i, p] of pts.entries()) {
      const m = metres(at, p)
      if (m <= ON_TRAIL_M && (!best || m < best.m)) best = { m, pts, i }
    }
  if (!best) return null
  const run = (l: LatLon[]) => l.reduce((s, p, i) => (i ? s + metres(l[i - 1], p) : 0), 0)
  const [back, on] = [best.pts.slice(0, best.i + 1).reverse(), best.pts.slice(best.i)]
  const pts = run(on) >= run(back) ? on : back
  const m = run(pts)
  return m < 100 ? null : { mode: 'pedestrian', pts, m, secs: 0, maneuvers: [], track: null, path: null, sac: null, fixed: true }
}

const COLORS: Record<string, string> = { red: '#e0322b', blue: '#2b6fe0', yellow: '#f2c81e', green: '#2f9e44', white: '#ffffff', black: '#222222', orange: '#f08a1d', brown: '#8a5a2b', purple: '#8e44ad' }
/** semnul de pe copaci: forma și culoarea, cât se pot citi din osmc:symbol; null = altceva, nu ghicim */
export function blaze(symbol: string): { shape: 'stripe' | 'cross' | 'triangle' | 'dot'; color: string } | null {
  for (const part of symbol.split(':').slice(1)) {
    const m = /^(red|blue|yellow|green|black|orange|brown|purple)_(stripe|bar|cross|triangle|dot|circle)$/.exec(part)
    if (m) return { color: COLORS[m[1]], shape: m[2] === 'bar' ? 'stripe' : m[2] === 'circle' ? 'dot' : (m[2] as 'cross') }
  }
  return null
}
