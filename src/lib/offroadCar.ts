/**
 * Mașina aleasă în Offroad și desenul ei pe înclinometre. Fără importuri la rulare: se verifică în Node
 * (tools/offroad/check_car.mts).
 *
 * Desenele sunt făcute de noi din proporțiile modelului (lungime, lățime, înălțime, ampatament, roți) și din
 * câteva trăsături (formă, stopuri, roată de rezervă). Nu sunt fotografii și nu folosesc sigle. Cotele sunt
 * rotunjite, bune doar pentru desen: nu se arată nicăieri și nu se calculează nimic din ele.
 */

export type Shape = 'box' | 'suv' | 'hatch' | 'pickup'
/** stopurile: v = înalte, h = late, r = rotunde, low = mici, în bară */
type Lamps = 'v' | 'h' | 'r' | 'low'

export interface Car {
  id: string
  /** marca; '' = formă generală, cu nume tradus */
  make: string
  name: string
  shape: Shape
  /** lungime (cu roata de rezervă), lățime fără oglinzi, înălțime, ampatament, consola din față, diametrul roții; mm */
  l: number
  w: number
  h: number
  wb: number
  fo: number
  tyre: number
  /** uși laterale pe o parte */
  doors: 1 | 2
  lamps: Lamps
  spare?: boolean
  rails?: boolean
}

type Row = [id: string, make: string, name: string, shape: Shape, l: number, w: number, h: number, wb: number, fo: number, tyre: number, doors: 1 | 2, lamps: Lamps, extra?: 's' | 'r' | 'sr']

const ROWS: Row[] = [
  ['aro-244', 'ARO', '244', 'box', 4030, 1780, 1880, 2350, 720, 740, 2, 'v'],
  ['bmw-x3', 'BMW', 'X3', 'suv', 4650, 1880, 1670, 2810, 830, 720, 2, 'h', 'r'],
  ['bmw-x5', 'BMW', 'X5', 'suv', 4890, 1940, 1760, 2930, 880, 760, 2, 'h', 'r'],
  ['dacia-duster-1', 'Dacia', 'Duster (2010–2017)', 'suv', 4315, 1820, 1690, 2670, 820, 690, 2, 'v', 'r'],
  ['dacia-duster-2', 'Dacia', 'Duster (2018–2023)', 'suv', 4340, 1800, 1690, 2670, 840, 700, 2, 'v', 'r'],
  ['dacia-duster-3', 'Dacia', 'Duster (2024+)', 'suv', 4340, 1810, 1660, 2660, 850, 710, 2, 'h', 'r'],
  ['ford-kuga', 'Ford', 'Kuga', 'suv', 4530, 1840, 1690, 2690, 880, 700, 2, 'h', 'r'],
  ['ford-ranger', 'Ford', 'Ranger', 'pickup', 5360, 1860, 1820, 3220, 910, 780, 2, 'v'],
  ['honda-crv', 'Honda', 'CR-V', 'suv', 4570, 1820, 1680, 2630, 900, 700, 2, 'v'],
  ['hyundai-santa-fe', 'Hyundai', 'Santa Fe', 'suv', 4700, 1880, 1680, 2700, 930, 730, 2, 'h', 'r'],
  ['hyundai-tucson', 'Hyundai', 'Tucson', 'suv', 4480, 1850, 1650, 2670, 900, 710, 2, 'h', 'r'],
  ['isuzu-d-max', 'Isuzu', 'D-Max', 'pickup', 5290, 1860, 1790, 3110, 910, 770, 2, 'v'],
  ['jeep-cherokee-xj', 'Jeep', 'Cherokee XJ', 'box', 4240, 1720, 1620, 2580, 700, 710, 2, 'v', 'r'],
  ['jeep-grand-cherokee', 'Jeep', 'Grand Cherokee', 'suv', 4820, 1940, 1760, 2920, 870, 760, 2, 'h', 'r'],
  ['jeep-renegade', 'Jeep', 'Renegade', 'box', 4240, 1800, 1690, 2570, 830, 690, 2, 'v', 'r'],
  ['jeep-wrangler-2', 'Jeep', 'Wrangler', 'box', 4240, 1875, 1840, 2460, 700, 810, 1, 'v', 's'],
  ['jeep-wrangler-4', 'Jeep', 'Wrangler Unlimited', 'box', 4785, 1875, 1840, 3010, 700, 810, 2, 'v', 's'],
  ['kia-sorento', 'Kia', 'Sorento', 'suv', 4780, 1890, 1690, 2780, 940, 730, 2, 'v', 'r'],
  ['kia-sportage', 'Kia', 'Sportage', 'suv', 4480, 1860, 1640, 2670, 910, 710, 2, 'h', 'r'],
  ['lada-niva', 'Lada', 'Niva', 'box', 3740, 1680, 1640, 2200, 720, 690, 1, 'v'],
  ['lr-defender-90', 'Land Rover', 'Defender 90', 'box', 3880, 1790, 1960, 2360, 640, 780, 1, 'r', 's'],
  ['lr-defender-110', 'Land Rover', 'Defender 110', 'box', 4600, 1790, 2020, 2794, 640, 780, 2, 'r', 's'],
  ['lr-defender-new', 'Land Rover', 'Defender (2020+)', 'box', 5018, 2000, 1970, 3020, 850, 820, 2, 'v', 's'],
  ['lr-discovery', 'Land Rover', 'Discovery', 'box', 4830, 1915, 1890, 2885, 840, 780, 2, 'v', 'r'],
  ['lr-freelander', 'Land Rover', 'Freelander', 'suv', 4500, 1910, 1740, 2660, 890, 730, 2, 'v', 'r'],
  ['mercedes-g', 'Mercedes', 'G', 'box', 4680, 1860, 1950, 2850, 740, 780, 2, 'low', 's'],
  ['mitsubishi-l200', 'Mitsubishi', 'L200', 'pickup', 5290, 1810, 1780, 3000, 840, 750, 2, 'v'],
  ['mitsubishi-outlander', 'Mitsubishi', 'Outlander', 'suv', 4690, 1800, 1680, 2670, 960, 710, 2, 'h', 'r'],
  ['mitsubishi-pajero', 'Mitsubishi', 'Pajero', 'box', 4900, 1875, 1870, 2780, 770, 780, 2, 'v', 'sr'],
  ['nissan-navara', 'Nissan', 'Navara', 'pickup', 5330, 1850, 1800, 3150, 900, 770, 2, 'v'],
  ['nissan-patrol', 'Nissan', 'Patrol', 'box', 5050, 1930, 1860, 2970, 800, 790, 2, 'v', 'sr'],
  ['nissan-qashqai', 'Nissan', 'Qashqai', 'suv', 4390, 1810, 1590, 2650, 900, 690, 2, 'h', 'r'],
  ['nissan-xtrail', 'Nissan', 'X-Trail', 'suv', 4640, 1820, 1710, 2700, 930, 710, 2, 'h', 'r'],
  ['skoda-kodiaq', 'Škoda', 'Kodiaq', 'suv', 4700, 1880, 1670, 2790, 900, 720, 2, 'h', 'r'],
  ['skoda-yeti', 'Škoda', 'Yeti', 'suv', 4220, 1790, 1690, 2580, 880, 680, 2, 'h', 'r'],
  ['ssangyong-rexton', 'SsangYong', 'Rexton', 'suv', 4850, 1960, 1820, 2865, 880, 770, 2, 'h', 'r'],
  ['subaru-forester', 'Subaru', 'Forester', 'suv', 4620, 1810, 1730, 2670, 930, 710, 2, 'h', 'r'],
  ['suzuki-grand-vitara', 'Suzuki', 'Grand Vitara', 'suv', 4500, 1810, 1690, 2640, 830, 720, 2, 'v', 'sr'],
  ['suzuki-jimny', 'Suzuki', 'Jimny (2018+)', 'box', 3645, 1645, 1725, 2250, 660, 690, 1, 'low', 's'],
  ['suzuki-jimny-old', 'Suzuki', 'Jimny (1998–2018)', 'suv', 3645, 1600, 1705, 2250, 670, 680, 1, 'low', 's'],
  ['suzuki-samurai', 'Suzuki', 'Samurai', 'box', 3430, 1530, 1660, 2030, 640, 690, 1, 'low', 's'],
  ['suzuki-vitara', 'Suzuki', 'Vitara (2015+)', 'suv', 4175, 1775, 1610, 2500, 880, 670, 2, 'h', 'r'],
  ['toyota-hilux', 'Toyota', 'Hilux', 'pickup', 5330, 1855, 1815, 3085, 990, 770, 2, 'v'],
  ['toyota-lc-prado', 'Toyota', 'Land Cruiser Prado', 'box', 4840, 1885, 1880, 2790, 890, 780, 2, 'v', 'r'],
  ['toyota-lc-200', 'Toyota', 'Land Cruiser 100 / 200', 'box', 4950, 1970, 1880, 2850, 900, 800, 2, 'h', 'r'],
  ['toyota-rav4', 'Toyota', 'RAV4', 'suv', 4600, 1855, 1685, 2690, 920, 710, 2, 'h', 'r'],
  ['uaz-hunter', 'UAZ', 'Hunter', 'box', 4100, 1730, 2025, 2380, 720, 760, 2, 'r', 's'],
  ['vw-amarok', 'Volkswagen', 'Amarok', 'pickup', 5250, 1950, 1830, 3100, 900, 770, 2, 'v'],
  ['vw-tiguan', 'Volkswagen', 'Tiguan', 'suv', 4490, 1840, 1670, 2680, 880, 710, 2, 'h', 'r'],
  ['vw-touareg', 'Volkswagen', 'Touareg', 'suv', 4800, 1940, 1730, 2890, 890, 760, 2, 'h', 'r'],
  ['volvo-xc60', 'Volvo', 'XC60', 'suv', 4690, 1900, 1660, 2860, 870, 740, 2, 'v', 'r'],
  // forme generale, pentru orice altă mașină
  ['any-suv', '', 'SUV', 'suv', 4500, 1840, 1680, 2670, 880, 710, 2, 'h', 'r'], // i18n-ignore: tradus la afișare
  ['any-4x4-short', '', 'Mașină de teren scurtă', 'box', 3850, 1750, 1850, 2350, 680, 760, 1, 'v', 's'], // i18n-ignore: tradus la afișare
  ['any-4x4-long', '', 'Mașină de teren lungă', 'box', 4750, 1850, 1880, 2820, 760, 780, 2, 'v', 'sr'], // i18n-ignore: tradus la afișare
  ['any-pickup', '', 'Pickup', 'pickup', 5300, 1850, 1800, 3100, 900, 770, 2, 'v'], // i18n-ignore: tradus la afișare
  ['any-hatch', '', 'Mașină mică', 'hatch', 4080, 1760, 1480, 2550, 820, 620, 2, 'v'], // i18n-ignore: tradus la afișare
  ['any-wagon', '', 'Break', 'hatch', 4650, 1820, 1490, 2700, 890, 640, 2, 'h', 'r'], // i18n-ignore: tradus la afișare
]

export const CARS: Car[] = ROWS.map(([id, make, name, shape, l, w, h, wb, fo, tyre, doors, lamps, x = '']) => ({
  id, make, name, shape, l, w, h, wb, fo, tyre, doors, lamps, spare: x.includes('s'), rails: x.includes('r'),
}))

/** null și pentru un id care nu mai există: rămâne desenul de dinainte */
export const carById = (id: string | null | undefined): Car | null => CARS.find((c) => c.id === id) ?? null

export const CAR_COLORS = [
  { id: 'silver', label: 'Argintiu', hex: '#c9ced6' }, // i18n-ignore: tradus la afișare
  { id: 'white', label: 'Alb', hex: '#f1f3f5' }, // i18n-ignore: tradus la afișare
  { id: 'black', label: 'Negru', hex: '#3a3f47' }, // i18n-ignore: tradus la afișare
  { id: 'grey', label: 'Gri', hex: '#7c848f' }, // i18n-ignore: tradus la afișare
  { id: 'red', label: 'Roșu', hex: '#cf3730' }, // i18n-ignore: tradus la afișare
  { id: 'orange', label: 'Portocaliu', hex: '#e8812c' }, // i18n-ignore: tradus la afișare
  { id: 'yellow', label: 'Galben', hex: '#e6d23a' }, // i18n-ignore: tradus la afișare
  { id: 'green', label: 'Verde', hex: '#4f7a52' }, // i18n-ignore: tradus la afișare
  { id: 'blue', label: 'Albastru', hex: '#3672bd' }, // i18n-ignore: tradus la afișare
  { id: 'beige', label: 'Bej', hex: '#c7b28c' }, // i18n-ignore: tradus la afișare
  { id: 'brown', label: 'Maro', hex: '#7d5a40' }, // i18n-ignore: tradus la afișare
] as const
export type CarColor = (typeof CAR_COLORS)[number]['id']
export const carHex = (id: string) => (CAR_COLORS.find((c) => c.id === id) ?? CAR_COLORS[0]).hex

/** amestec cu alb (k > 0) sau cu negru (k < 0) */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const to = k > 0 ? 255 : 0
  const mix = (v: number) => Math.round(v + (to - v) * Math.abs(k)).toString(16).padStart(2, '0')
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`
}

/** o bucată din desen; `body` și `glass` = degradeurile date de componentă */
export interface Bit {
  d: string
  fill?: string
  stroke?: string
  sw?: number
  op?: number
  dash?: string
}

type Pt = [x: number, y: number, r?: number]
const f = (n: number) => n.toFixed(1)

/** contur închis cu colțurile rotunjite */
function poly(pts: Pt[]): string {
  const n = pts.length
  let d = ''
  pts.forEach((p, i) => {
    const a = pts[(i + n - 1) % n]
    const b = pts[(i + 1) % n]
    const cut = (q: Pt): [number, number] => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      const k = Math.min(p[2] ?? 0, len / 2) / len
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]
    }
    const [x1, y1] = cut(a)
    const [x2, y2] = cut(b)
    d += `${i ? 'L' : 'M'}${f(x1)},${f(y1)}Q${f(p[0])},${f(p[1])} ${f(x2)},${f(y2)}`
  })
  return `${d}Z`
}
const box = (x: number, y: number, w: number, h: number, r = 0) => poly([[x, y, r], [x + w, y, r], [x + w, y + h, r], [x, y + h, r]])
const ring = (x: number, y: number, r: number) => `M${f(x - r)},${f(y)}a${f(r)},${f(r)} 0 1 0 ${f(2 * r)},0a${f(r)},${f(r)} 0 1 0 ${f(-2 * r)},0Z`

const DARK = '#24282e'
const RUBBER = '#0c0d10'
const EDGE = '#3c4149'
const RED = '#ff4438'
/** linia pământului de sub roți, ca în Inclinometer.tsx */
const FLOOR = 115

/** cât urcă geamul de la bandou și unde stau stâlpii, după formă; mm */
const FORM = {
  //      parbriz: unde începe față de axa din față, cât se lasă pe spate; hayonul: cât se lasă; capota: cât din înălțime
  box: { cowl: 330, rake: 260, back: 70, belt: 0.6, hood: 0.59, nose: 0.55, r: 90, top: 0.88 },
  suv: { cowl: 250, rake: 720, back: 380, belt: 0.61, hood: 0.6, nose: 0.5, r: 200, top: 0.74 },
  hatch: { cowl: 180, rake: 850, back: 430, belt: 0.62, hood: 0.6, nose: 0.47, r: 220, top: 0.72 },
  pickup: { cowl: 330, rake: 640, back: 150, belt: 0.61, hood: 0.6, nose: 0.54, r: 130, top: 0.78 },
}

/** Din lateral, cu botul spre dreapta. Încape în cadranul de 200 × 156. */
export function sideView(c: Car): Bit[] {
  const F = FORM[c.shape]
  const s = Math.min(124 / c.l, 74 / c.h)
  const left = 100 - (c.l * s) / 2
  const X = (mm: number) => left + mm * s
  const Y = (mm: number) => FLOOR - mm * s
  const pt = (x: number, y: number, r = 0): Pt => [X(x), Y(y), r * s]
  const tail = c.spare ? 230 : 0
  const nose = c.l
  const fx = c.l - c.fo
  const rx = fx - c.wb
  const wr = c.tyre / 2
  const sill = c.tyre * 0.56
  const belt = c.h * F.belt
  const cowl = fx - F.cowl
  const roofF = cowl - F.rake
  const roof = c.h - (c.rails ? 45 : 0)
  const bits: Bit[] = []

  bits.push({ d: poly([pt(rx, sill + 60), pt(fx, sill + 60), pt(fx, sill - 60), pt(rx, sill - 60)]), fill: '#17191d' })
  if (c.spare) {
    const y = c.h * 0.51
    bits.push({ d: box(X(0), Y(y + wr * 0.94), 240 * s, c.tyre * 0.94 * s, 70 * s), fill: '#0f1114', stroke: EDGE, sw: 1 })
  }

  const cabBack = c.shape === 'pickup' ? roofF - 1330 : tail + F.back
  if (c.shape === 'pickup') {
    // cabina și bena, cu un rost între ele
    bits.push({
      d: poly([pt(tail, sill, 60), pt(tail, belt, 40), pt(cabBack - 170, belt), pt(cabBack, roof, F.r), pt(roofF, roof, F.r), pt(cowl, c.h * F.hood, 60), pt(nose - 60, c.h * F.nose, 150), pt(nose, sill + 60, 90), pt(nose - 60, sill, 60)]),
      fill: 'body', stroke: 'edge', sw: 1,
    })
    bits.push({ d: `M${f(X(cabBack - 200))},${f(Y(belt))}V${f(Y(sill))}`, stroke: '#14161a', sw: 1.4 })
    bits.push({ d: `M${f(X(tail + 30))},${f(Y(belt))}H${f(X(cabBack - 220))}`, stroke: DARK, sw: 2 })
  } else {
    bits.push({
      d: poly([pt(tail, sill, 80), pt(tail, belt, c.shape === 'box' ? 20 : 160), pt(cabBack, roof, F.r), pt(roofF, roof, F.r), pt(cowl, c.h * F.hood, 60), pt(nose - 60, c.h * F.nose, c.shape === 'box' ? 80 : 230), pt(nose, sill + 60, 90), pt(nose - 60, sill, 60)]),
      fill: 'body', stroke: 'edge', sw: 1,
    })
  }
  if (c.rails) bits.push({ d: `M${f(X(cabBack + 150))},${f(Y(c.h - 5))}H${f(X(roofF - 100))}`, stroke: '#1c1f24', sw: 2 })

  // geamurile: o bandă între stâlpi, tăiată de uși
  const gTop = roof - 110
  const gBot = belt + 20
  /** marginea stâlpului la înălțimea y */
  const front = (y: number) => cowl - 90 - ((cowl - roofF) * (y - belt)) / (roof - belt)
  const bBase = c.shape === 'pickup' ? cabBack - 170 : tail
  const back = (y: number) => bBase + 130 + ((cabBack - bBase) * (y - belt)) / (roof - belt)
  bits.push({ d: poly([[X(back(gBot)), Y(gBot), 1], [X(back(gTop)), Y(gTop), 2], [X(front(gTop)), Y(gTop), 1.5], [X(front(gBot)), Y(gBot), 1]]), fill: 'glass', stroke: '#3a4048', sw: 1 })
  const doorF = cowl - 120
  const mid = c.doors === 2 ? (c.shape === 'pickup' ? cabBack + 640 : rx + c.wb * 0.47) : 0
  const doorB = c.doors === 2 ? (c.shape === 'pickup' ? cabBack - 40 : rx + 230) : rx + c.wb * 0.3
  const posts = c.doors === 2 ? [mid, ...(c.shape === 'pickup' ? [] : [doorB])] : [doorB]
  bits.push({ d: posts.map((x) => `M${f(X(x))},${f(Y(gTop))}V${f(Y(gBot))}`).join(''), stroke: 'post', sw: 2.6 })
  // ușile, mânerele și o lumină pe lateral
  bits.push({ d: [doorF, ...(c.doors === 2 ? [mid, doorB] : [doorB])].map((x) => `M${f(X(x))},${f(Y(belt))}V${f(Y(sill + (x === doorB && c.doors === 2 ? c.tyre * 0.42 : 60)))}`).join(''), stroke: '#14161a', sw: 0.8, op: 0.6 })
  bits.push({ d: (c.doors === 2 ? [mid, doorB] : [doorB]).map((x) => `M${f(X(x + 90))},${f(Y(belt - 110))}h${f(150 * s)}`).join(''), stroke: '#22262c', sw: 1.8 })
  bits.push({ d: `M${f(X(tail + 60))},${f(Y(belt - 40))}H${f(X(nose - 330))}`, stroke: '#fff', sw: 1, op: 0.35 })

  // aripile, pragul, bara, luminile
  const arch = (x: number) => {
    const r = wr * 1.2
    return c.shape === 'box'
      ? poly([pt(x - r, sill - 20), pt(x - r * 0.72, wr + r * 0.92, 60), pt(x + r * 0.72, wr + r * 0.92, 60), pt(x + r, sill - 20)])
      : `M${f(X(x - r))},${f(Y(sill - 20))}A${f(r * s)},${f(r * s)} 0 0 1 ${f(X(x + r))},${f(Y(sill - 20))}Z`
  }
  bits.push({ d: arch(rx) + arch(fx), fill: DARK })
  bits.push({ d: box(X(rx + wr * 1.2), Y(sill + 40), (c.wb - wr * 2.4) * s, 80 * s, 1), fill: '#2a2e34' })
  bits.push({ d: box(X(nose - 190), Y(sill + 130), 210 * s, 170 * s, 1.5) + box(X(tail - 20), Y(sill + 130), 200 * s, 170 * s, 1.5), fill: '#2a2e34', stroke: '#4a5059', sw: 0.6 })
  const lampY = c.h * F.nose - 60
  bits.push({ d: c.shape === 'box' ? box(X(nose - 130), Y(lampY), 100 * s, 170 * s, 1.5) : poly([pt(nose - 420, lampY + 10, 20), pt(nose - 110, lampY - 20, 30), pt(nose - 40, lampY - 130, 30), pt(nose - 260, lampY - 110, 20)]), fill: '#ffe9a0' })
  const rl = c.lamps === 'low' ? sill + 260 : belt - 40
  bits.push({ d: box(X(tail + 5), Y(rl), (c.lamps === 'h' ? 230 : 100) * s, (c.lamps === 'v' ? 330 : 150) * s, 1), fill: RED })
  bits.push({ d: poly([pt(cowl - 210, belt + 150, 30), pt(cowl - 60, belt + 150, 30), pt(cowl - 60, belt - 10, 30), pt(cowl - 170, belt - 10, 30)]), fill: '#1c1f24' })

  for (const x of [rx, fx]) {
    const r = wr * s
    bits.push({ d: ring(X(x), Y(wr), r), fill: RUBBER, stroke: EDGE, sw: 1.2 })
    bits.push({ d: ring(X(x), Y(wr), r * 0.84), stroke: '#2b2f36', sw: 1.8, dash: '2.4 2' })
    bits.push({ d: ring(X(x), Y(wr), r * 0.6), fill: '#a7aeb8' })
    bits.push({ d: [0, 72, 144, 216, 288].map((a) => `M${f(X(x))},${f(Y(wr))}l${f(r * 0.54 * Math.sin((a * Math.PI) / 180))},${f(-r * 0.54 * Math.cos((a * Math.PI) / 180))}`).join(''), stroke: '#4a5059', sw: 2 })
    bits.push({ d: ring(X(x), Y(wr), r * 0.17), fill: DARK })
  }
  return bits
}

/** Din spate. */
export function rearView(c: Car): Bit[] {
  const F = FORM[c.shape]
  const s = Math.min(88 / c.w, 78 / c.h)
  const X = (mm: number) => 100 + mm * s
  const Y = (mm: number) => FLOOR - mm * s
  const pt = (x: number, y: number, r = 0): Pt => [X(x), Y(y), r * s]
  const half = c.w / 2
  const sill = c.tyre * 0.5
  const belt = c.h * F.belt
  const roof = c.h - (c.rails ? 45 : 0)
  const topHalf = half * F.top
  const tw = c.shape === 'box' || c.shape === 'pickup' ? 260 : 225
  const bits: Bit[] = []
  const both = (g: (k: 1 | -1) => string) => g(1) + g(-1)

  // roțile și puntea
  bits.push({ d: box(X(-half + 200), Y(c.tyre * 0.6), (c.w - 400) * s, 110 * s), fill: '#17191d' })
  if (c.shape !== 'suv' && c.shape !== 'hatch') bits.push({ d: ring(X(0), Y(c.tyre * 0.5), 105 * s), fill: '#2a2e34' })
  bits.push({ d: both((k) => box(X(k * (half - tw / 2 - 10) - tw / 2), Y(c.tyre), tw * s, c.tyre * s, 60 * s)), fill: RUBBER, stroke: EDGE, sw: 1 })
  bits.push({ d: both((k) => [0.08, 0.2, 0.32, 0.44].map((y) => `M${f(X(k * (half - tw / 2 - 10) - tw / 2 + 35))},${f(Y(c.tyre * y))}h${f((tw - 70) * s)}`).join('')), stroke: EDGE, sw: 1.3, dash: `${f((tw - 70) * s * 0.42)} ${f((tw - 70) * s * 0.16)}` })

  if (c.rails) bits.push({ d: both((k) => `M${f(X(k * (topHalf - 90)))},${f(Y(roof - 20))}V${f(Y(c.h))}`), stroke: '#1c1f24', sw: 2.4 })

  // caroseria
  const mirror = (pts: Pt[]): Pt[] => [...pts, ...[...pts].reverse().map(([x, y, r]): Pt => [200 - x, y, r])]
  const boxy = c.shape === 'box'
  if (c.shape === 'pickup') {
    // cabina, văzută peste benă
    bits.push({ d: poly(mirror([pt(topHalf, roof, F.r), pt(half * 0.92, belt)])), fill: 'body', stroke: 'edge', sw: 1 })
    bits.push({ d: poly(mirror([pt(topHalf - 110, roof - 120, 50), pt(half * 0.92 - 150, belt + 40, 30)])), fill: 'glass', stroke: '#3a4048', sw: 1 })
    bits.push({ d: poly(mirror([pt(half - 25, belt + 10, 50), pt(half, sill + 60, 60), pt(half - 40, sill, 40)])), fill: 'body', stroke: 'edge', sw: 1 })
    bits.push({ d: poly(mirror([pt(half - 230, belt - 40, 30), pt(half - 230, sill + 190, 30)])), stroke: '#14161a', sw: 0.9 })
    bits.push({ d: box(X(-130), Y(belt - 100), 260 * s, 70 * s, 1), fill: '#22262c' })
  } else {
    bits.push({
      d: poly(mirror([pt(topHalf, roof, F.r), pt(half * (boxy ? 0.95 : 0.94), belt, boxy ? 10 : 90), pt(half, belt - (boxy ? 130 : 260), boxy ? 40 : 160), pt(half, sill + 60, 70), pt(half - 40, sill, 50)])),
      fill: 'body', stroke: 'edge', sw: 1,
    })
    if (boxy) bits.push({ d: both((k) => poly([[X(k * half), Y(c.tyre * 1.12), 2], [X(k * (half - 180)), Y(c.tyre * 1.12), 2], [X(k * (half - 180)), Y(sill), 0], [X(k * half), Y(sill), 1]])), fill: DARK })
    // luneta
    const gx = topHalf - (boxy ? 130 : 110)
    bits.push({ d: poly(mirror([pt(gx, roof - 130, 60), pt(half * 0.93 - 170, belt + 30, 60)])), fill: 'glass', stroke: '#3a4048', sw: 1 })
    bits.push({ d: poly([pt(-gx + 60, roof - 160), pt(-gx + 320, roof - 160), pt(-gx + 170, belt + 60), pt(-gx - 10, belt + 60)]), fill: '#fff', op: 0.14 })
    if (!boxy) bits.push({ d: `M${f(X(-topHalf + 100))},${f(Y(roof - 95))}H${f(X(topHalf - 100))}`, stroke: DARK, sw: 1.8 })
    bits.push({ d: both((k) => `M${f(X(k * (half - 230)))},${f(Y(belt))}V${f(Y(sill + 150))}`), stroke: '#14161a', sw: 0.8, op: 0.6 })
  }

  // stopurile
  const lamp = (k: 1 | -1): string => {
    const at = (x: number, y: number, w: number, h: number) => box(k > 0 ? X(half - x - w) : X(-half + x), Y(y), w * s, h * s, 1.4)
    if (c.lamps === 'v') return at(35, belt - 30, 135, 390)
    if (c.lamps === 'h') return at(40, belt - 60, 400, 150)
    if (c.lamps === 'low') return at(90, sill + 165, 300, 100)
    return [0, 160].map((y) => ring(X(k * (half - 105)), Y(belt - 130 - y), 60 * s)).join('')
  }
  bits.push({ d: lamp(1) + lamp(-1), fill: RED })
  if (c.lamps === 'h') bits.push({ d: `M${f(X(-half + 440))},${f(Y(belt - 100))}H${f(X(half - 440))}`, stroke: RED, sw: 0.9, op: 0.55 })

  // bara, numărul, roata de rezervă
  if (c.lamps !== 'low') bits.push({ d: box(X(-half + 30), Y(sill + 160), (c.w - 60) * s, 190 * s, 2.2), fill: '#2a2e34', stroke: '#4a5059', sw: 0.7 })
  else {
    bits.push({ d: box(X(-half + 30), Y(sill + 180), (c.w - 60) * s, 210 * s, 2.2), fill: '#2a2e34', stroke: '#4a5059', sw: 0.7 })
    bits.push({ d: lamp(1) + lamp(-1), fill: RED })
  }
  const plateY = c.spare ? sill + 120 : c.shape === 'pickup' ? sill + 120 : belt - 270
  bits.push({ d: box(X(c.spare ? half - 720 : -230), Y(plateY), (c.spare ? 300 : 460) * s, 95 * s, 0.6), fill: '#e8ebef' })
  if (c.spare) {
    const r = c.tyre * 0.47 * s
    const y = Y(c.h * 0.51)
    bits.push({ d: ring(100, y, r), fill: '#0f1114', stroke: EDGE, sw: 1.4 })
    bits.push({ d: ring(100, y, r * 0.6), fill: '#8b929c' })
    bits.push({ d: [0, 72, 144, 216, 288].map((a) => `M100,${f(y)}l${f(r * 0.52 * Math.sin((a * Math.PI) / 180))},${f(-r * 0.52 * Math.cos((a * Math.PI) / 180))}`).join(''), stroke: DARK, sw: 1.8 })
    bits.push({ d: ring(100, y, r * 0.18), fill: DARK })
  }
  return bits
}
