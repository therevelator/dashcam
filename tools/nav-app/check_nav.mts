// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Navigația, pe răspunsuri adevărate ale motorului (Stoenești – vf. Leaota) și rânduri din fișierul publicat.
// node --experimental-strip-types tools/nav-app/check_nav.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as nav from '../../src/lib/nav/core.ts'

const sample = JSON.parse(readFileSync(new URL('./sample.json', import.meta.url), 'utf8'))
const from = { lat: 45.34766, lon: 25.16381 }
const near = (a: number, b: number, by: number, what: string) => assert(Math.abs(a - b) <= by, `${what}: ${a}, nu ${b}`)

// căutarea
const find = (q: string) => nav.searchPlaces(sample.places, q, from)
for (const q of ['vf Leaota', 'vf. Leaota', 'Vârful Leaota']) assert.equal(find(q)[0].ele, 2133, q)
assert.equal(find('leaota').length > 3, true)
assert.equal(find('cabana leaota')[0].kind, 'hut')
assert.equal(find('strada leaota')[0].kind, 'street')
assert.equal(find('Brașov')[0].kind, 'city')
assert.equal(find('lacul bolboci')[0].kind, 'lake')
assert.deepEqual(find('zzz'), [])
assert.deepEqual(find('l'), [])
const top = find('vf Leaota')[0]

// adrese scrise ca pe plic: numărul casei, prescurtările, sectorul și județul nu au voie să golească lista
{
  const rows = [
    ['Calea Victoriei', 'București', 44.44, 26.09], ['Piața Victoriei', 'București', 44.452, 26.086], ['Calea Victoriei', 'Turda, Cluj', 46.57, 23.78],
    ['Strada Lipscani', 'București', 44.431, 26.1], ['Bulevardul Unirii', 'București', 44.427, 26.11], ['Drumul Taberei', 'București', 44.42, 26.03], ['Strada Taberei', 'Popești-Leordeni, Ilfov', 44.38, 26.16],
    ['Strada Republicii', 'Râșnov, Brașov', 45.59, 25.46], ['Strada Republicii', 'Brașov', 45.642, 25.59], ['Strada 13 Decembrie', 'Brașov', 45.66, 25.61],
    ['Bulevardul 1 Decembrie', 'Oltenița, Călărași', 44.08, 26.63], ['Bulevardul 1 Decembrie 1918', 'București', 44.42, 26.17], ['Strada București', '1 Decembrie, Ilfov', 44.29, 26.06],
    ['Bulevardul Timișoara', 'București', 44.42888, 26.05698], ['Bulevardul Timișoara', 'Sector 6, București', 44.42823, 26.04912], ['Bulevardul Timișoara', 'Roșu, București', 44.42524, 26.01445],
    ['Strada Mihai Eminescu', 'Ploiești, Prahova', 44.94, 26.02], ['Strada Memorandumului', 'Cluj-Napoca, Cluj', 46.769, 23.585],
  ] as const
  const data = rows.map(([n, a, lat, lon]) => [nav.foldText(`${n} ${a}`), n, 'street', lat, lon, '', a].join('\t')).join('\n') + '\n'
  const first = (q: string) => {
    const [p] = nav.searchPlaces(data, q, { lat: 44.4355, lon: 26.1025 })
    return p && `${p.name}, ${p.area}`
  }
  for (const [q, want] of [
    ['Calea Victoriei 100', 'Calea Victoriei, București'], ['100 Calea Victoriei', 'Calea Victoriei, București'], ['București, Calea Victoriei nr.100', 'Calea Victoriei, București'], ['Calea Victoriei 5 Turda', 'Calea Victoriei, Turda, Cluj'],
    ['p-ța Victoriei', 'Piața Victoriei, București'], ['strada Lipscani 12A, sector 3, București', 'Strada Lipscani, București'], ['Strada Lipscani 12-14', 'Strada Lipscani, București'],
    ['Bd Timișoara 7c, București sector 6', 'Bulevardul Timișoara, Sector 6, București'], ['Bulevardul Timisoara 7 C', 'Bulevardul Timișoara, București'], ['Strada Memorandumului 28 B Cluj', 'Strada Memorandumului, Cluj-Napoca, Cluj'],
    ['bd. Unirii', 'Bulevardul Unirii, București'], ['B-dul Unirii nr. 10, bl. A3, sc. B, et. 2, ap. 12, București', 'Bulevardul Unirii, București'], ['Dr. Taberei 34', 'Drumul Taberei, București'],
    ['str. Republicii 15, Brasov', 'Strada Republicii, Brașov'], ['Strada 13 Decembrie 5 Brașov', 'Strada 13 Decembrie, Brașov'], ['Strada 1 Decembrie 1918 nr 10', 'Bulevardul 1 Decembrie 1918, București'],
    ['Str. Mihai Eminescu nr 5, Ploiești, județul Prahova, România', 'Strada Mihai Eminescu, Ploiești, Prahova'], ['Strada Memorandumului 28, Cluj-Napoca', 'Strada Memorandumului, Cluj-Napoca, Cluj'],
  ]) assert.equal(first(q), want, q)
  assert.equal(first('Strada Inexistentă 5'), undefined)
  const house = (q: string) => nav.askedHouse(q, nav.searchPlaces(data, q, null)[0])
  assert.equal(house('Strada Lipscani 12A, sector 3'), '12a')
  // numerele de casă, scrise ca în fișier: exact, vecin, din alt oraș
  const row = (area: string, lat: number, lon: number, list: string) => ({ p: { ...nav.readPlace(`x\tCalea Victoriei\tstreet\t${lat}\t${lon}\t\t${area}\t0,${list.length}`) }, list })
  const rows2 = [row('București', 44.44, 26.09, '2,100,0;14,0,50;15,0,-50;16,-10,20;'), row('Turda, Cluj', 46.57, 23.78, '7,0,0;18,1,1;')]
  assert.deepEqual(rows2[0].p.houses, [0, rows2[0].list.length])
  const at16 = nav.findHouse(rows2, '16')
  assert.equal(at16.exact[0].name, 'Calea Victoriei 16')
  near(at16.exact[0].lat, 44.4399, 1e-9, 'latitudinea casei')
  near(at16.exact[0].lon, 26.0902, 1e-9, 'longitudinea casei')
  assert.equal(nav.findHouse(rows2, '16b').near!.name, 'Calea Victoriei 16')
  assert.equal(nav.findHouse(rows2, '17').near!.name, 'Calea Victoriei 15', 'aceeași parte a străzii')
  assert.equal(nav.findHouse(rows2, '7').away[0].area, 'Turda, Cluj')
  assert.deepEqual(nav.findHouse(rows2, '200'), { exact: [], near: null, away: [] })
  // casa din alt oraș nu trece înaintea celei vecine din orașul cerut
  assert.equal(nav.findHouse(rows2, '18').near!.name, 'Calea Victoriei 16')
  assert.equal(nav.findHouse(rows2, '18').exact.length, 0)
  assert.equal(house('Bulevardul Timisoara 7 C'), '7c')
  assert.equal(house('100 Calea Victoriei'), '100')
  for (const q of ['Strada Lipscani, sector 3', 'Strada 1 Decembrie 1918', 'Strada 13 Decembrie', 'Lipscani']) assert.equal(house(q), null, q)
}

// ruta citită are lungimea spusă de motor, iar bucata pe jos ajunge la vârf
const cars = nav.readRoutes(sample.route, 'auto').map((x) => x.leg)
const [walk] = nav.readRoutes(sample.walk, 'pedestrian').map((x) => x.leg)
assert(cars.length >= 2)
const along = (l: nav.Leg) => l.pts.reduce((d, p, i) => (i ? [...d, d[i - 1] + nav.metres(l.pts[i - 1], p)] : [0]), [] as number[])
const at = along(cars[0])
near(at[at.length - 1], cars[0].m, 100, 'lungimea')
near(nav.metres(walk.pts[walk.pts.length - 1], top), 0, nav.NEAR_M, 'capătul potecii')
assert(cars.flatMap((l) => l.maneuvers).every((x) => !/sprestânga|spredreapta|Îndreaptă-te (stânga|dreapta)/.test(x.text + x.say + x.early)))
assert.throws(() => nav.readRoutes('{"error_code":442,"error":"No path could be found for input"}', 'auto'), nav.NoRoute)
assert.throws(() => nav.readRoutes('{"code":171,"message":"No suitable edges near location"}', 'auto'), nav.NoRoute)
// o defecțiune a motorului nu are voie să se vadă ca „nu există drum” (așa s-a ascuns lipsa fusurilor orare pe iPhone)
assert.throws(() => nav.readRoutes('{"code":-1,"message":"Timezone database not found"}', 'auto'), (e) => !(e instanceof nav.NoRoute) && /Timezone/.test((e as Error).message))
const ground = nav.readGround(sample.ground)
assert(ground.track! > 1000 && ground.track! < cars[0].m)
assert.deepEqual(nav.readGround('{}'), { track: null, path: null, sac: null })

// recomandarea
const plan = (kind: nav.PlanKind, ...m: number[]) => ({ id: kind, kind, gap: 0, legs: m.map((x) => ({ ...walk, m: x })) })
const best = (...p: nav.Plan[]) => nav.rankPlans(p)[0].kind
assert.equal(best(plan('foot', 14000), plan('carfoot', 31000, 450)), 'carfoot')
assert.equal(best(plan('carfoot', 31000, 9000), plan('car', 40000)), 'car')
assert.equal(best(plan('car', 1100), plan('foot', 900)), 'foot')

// ce se spune pe drum: fiecare viraj chiar înainte, cel mult o dată din timp, niciodată după
for (const speed of [4, 14, 25]) {
  const list = cars[0].maneuvers.filter((x) => x.type < 4 || x.type > 6)
  const p = new nav.Prompter(list, list.map((x) => at[x.i]), 'auto')
  const now: string[] = []
  let early = 0
  for (let m = 0; m < at[at.length - 1]; m += speed) {
    const s = p.say(m, speed)
    if (!s) continue
    const n = p.next(m)!
    if (s.within == null) now.push(s.text)
    else {
      early++
      near(s.within, n.m, 60, 'distanța rostită')
    }
  }
  assert(now.length >= list.length - 3 && now.length < list.length, `${speed} m/s: ${now.length} din ${list.length}`)
  assert(early > 2 && early < list.length)
}
assert.equal(nav.turnDeg(15), -90)
assert.equal(nav.turnDeg(10), 90)
assert.equal(nav.turnDeg(26), null)

// locurile peste imagine: telefon în landscape, cu camera la orizont, spre est
const places = sample.places.split('\n').filter(Boolean).map(nav.readPlace)
const sights = nav.sightsAround(places, from, 700)
const peak = sights.find((s) => s.p.ele === 2133)!
near(peak.bearing, 103, 3, 'direcția vârfului')
near(peak.up, 6.5, 0.6, 'înălțimea vârfului')
assert(!sights.some((s) => s.p.kind === 'street'))
for (const [w, h, up] of [[900, 400, [1, 0, 0]], [900, 400, [-1, 0, 0]], [400, 900, [0, 1, 0]]] as const) {
  const p = nav.projector(up, 90, w, h, 66)!
  const [mid, right, high] = [p(90, 0)!, p(100, 0)!, p(90, 10)!]
  near(mid.x, w / 2, 0.01, 'mijloc x')
  near(mid.y, h / 2, 0.01, 'mijloc y')
  assert(right.x > mid.x + 50 && Math.abs(right.y - mid.y) < 0.01, 'estul e la dreapta')
  assert(high.y < mid.y - 50 && Math.abs(high.x - mid.x) < 0.01, 'sus e sus')
  assert.equal(p(270, 0), null)
}
assert.equal(nav.projector([0, 0, 1], 90, 400, 900, 66), null, 'telefon culcat')
const tags = nav.placeTags(sights, nav.projector([1, 0, 0], 100, 900, 400, 66)!, { x: 0, y: 0, w: 900, h: 400 }, { w: 132, h: 38 })
assert(tags.some((t) => t.s === peak))
for (const a of tags) for (const b of tags) assert(a === b || Math.abs(a.left - b.left) >= 132 || Math.abs(a.top - b.top) >= 38, 'etichete suprapuse')

for (const t of tags) assert(t.top >= 0, 'în imagine')
// telefonul în picioare, ridicat cu 12° spre vârfuri: orizontul coboară sub locul etichetelor, dar vârful rămâne arătat
{
  const room = { x: 6, y: 98, w: 388, h: 360 }
  const lift = (12 * Math.PI) / 180
  const up = [0, Math.cos(lift), -Math.sin(lift)] as const
  const high = nav.placeTags(sights, nav.projector(up, peak.bearing, 400, 800, 66)!, room, { w: 132, h: 38 })
  const t = high.find((x) => x.s === peak)
  assert(t && t.y > room.y + 0.7 * room.h, 'vârful se vede și cu telefonul ridicat')
  for (const x of high) assert(x.top >= room.y && x.top + 38 <= room.y + room.h + 0.01, 'eticheta stă în locul ei')
}
// harta 3D: vârful spre care privește harta stă la mijloc, cel din dreapta la dreapta, toate pe orizont, fără suprapuneri
for (const below of [true, false]) {
  const view = { bearing: peak.bearing, pitch: 74, focal: 1.5 * 395, w: 624, horizon: 180 }
  const box = { w: 132, h: 38 }
  const h = nav.horizonTags(sights, view, { left: 6, right: 6 }, box, below)
  near(h.find((t) => t.s === peak)!.x, 312, 0.01, 'vârful din față, la mijloc')
  assert(h.every((t) => t.y === 180 && (below ? t.top > 180 : t.top + 38 < 180) && t.left >= 6 && t.left + 132 <= 618))
  for (const a of h) for (const b of h) assert(a === b || Math.abs(a.left - b.left) >= 132 || Math.abs(a.top - b.top) >= 38, 'etichete suprapuse la orizont')
  const turned = nav.horizonTags(sights, { ...view, bearing: peak.bearing - 10 }, { left: 6, right: 6 }, box, below).find((t) => t.s === peak)!
  assert(turned.x > 400, 'harta întoarsă la stânga mută vârful la dreapta')
}
// de ce nu se vede nimic, în ordinea în care se rezolvă
const fine = { engine: true, file: true, cameraOff: false, front: false, pos: true, heading: true, broken: false, loaded: true, around: 3, upright: true, shown: 2 }
assert.equal(nav.sightsWhy(fine), null)
for (const [patch, why] of [[{ file: false, pos: false }, 'file'], [{ engine: false, file: false }, 'build'], [{ cameraOff: true }, 'camera'], [{ front: true }, 'front'], [{ pos: false, heading: false }, 'gps'], [{ heading: false }, 'heading'], [{ broken: true, loaded: false }, 'broken'], [{ loaded: false }, 'loading'], [{ around: 0, shown: 0 }, 'none'], [{ upright: false, shown: 0 }, 'tilt'], [{ shown: 0 }, 'view']] as const)
  assert.equal(nav.sightsWhy({ ...fine, ...patch }), why)

// traseele marcate
const trails = sample.trails.map(nav.readTrail)
for (const t of trails) {
  assert(nav.blaze(t.symbol))
  near(nav.trailLines(t)[0][0].lat, t.lat, 0.001, t.name)
}
const lines = nav.trailLines(trails[0])
const ride = nav.trailFrom(lines, lines[0][0])!
near(ride.m, 6400, 700, 'traseul de la capăt')
assert(nav.trailFrom(lines, lines[0][10])!.m > ride.m / 2, 'din mijloc, spre capătul depărtat')
assert.equal(nav.trailFrom(lines, from), null)
assert.equal(nav.blaze('ceva:necunoscut'), null)
console.log('OK: navigația')
