// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică drumul urmat pe hartă și peste cameră: ruta, virajele, săgețile și lipirea liniei de drum.
// node --experimental-strip-types tools/map/check_guide.mts
import { registerHooks } from 'node:module'

// în aplicație importurile sunt fără extensie; Node o cere
registerHooks({ resolve: (id, ctx, next) => next(/^\.\.?\/(\w+\/)*\w+$/.test(id) ? `${id}.ts` : id, ctx) })
const { acceptPoint, angDiff, distM, RouteGuide } = await import('../../src/lib/nav/guideCore.ts')
const { aheadArrow, chevrons, turnScene } = await import('../../src/lib/nav/wayShape.ts')

let bad = 0
const ok = (c, what, extra = '') => {
  if (!c) bad++
  console.log(c ? 'ok ' : 'RĂU', what, extra)
}
const near = (v, want, tol, what) => ok(Math.abs(v - want) <= tol, what, `${v?.toFixed(2)} așteptat ${want}`)

// metri est / nord -> puncte
const O = { lat: 45.6, lon: 25.5 }
const K = 111194.93
const at = (x, y, alt = 800, t = 0) => ({ lat: O.lat + y / K, lon: O.lon + x / (K * Math.cos((O.lat * Math.PI) / 180)), alt, t })
near(distM(at(0, 0), at(300, 400)), 500, 1, 'distanța')
near(angDiff(350, 10), 20, 0.01, 'diferența peste nord')
ok(!acceptPoint(at(0, 0), at(2, 0), 5, 1), 'tremur de 2 m: sărit')
ok(acceptPoint(at(0, 0), at(7, 0), 5, 1), 'pas de 7 m: păstrat')
ok(!acceptPoint(at(0, 0), at(50, 0), 60, 1), 'precizie 60 m: sărit')

// o rută în L, urmată până la capăt
{
  const g = new RouteGuide([at(500, 400), at(500, 0), at(0, 0)])
  let s = g.update(at(500, 400))
  near(s.bearing, 180, 1, 'pornești spre sud')
  near(s.remaining, 900, 5, 'rămași la început')
  for (let y = 390; y >= 0; y -= 10) s = g.update(at(503, y))
  for (let x = 490; x >= 250; x -= 10) s = g.update(at(x, 4))
  near(s.bearing, 270, 12, 'după colț, spre vest')
  near(s.remaining, 250, 10, 'rămași după colț')
  s = g.update(at(250, 60))
  ok(s.offRoute, 'la 60 m de rută: în afară')
  near(s.bearing, 180, 5, 'săgeata spre rută')
  for (let x = 240; x >= 0; x -= 10) s = g.update(at(x, 0))
  ok(s.arrived, 'ajuns la capăt')
}

// drumul din față, pentru săgeți, și virajul care urmează
{
  // 200 m spre nord, apoi la dreapta 200 m
  const r = new RouteGuide([at(0, 0), at(0, 200), at(200, 200)])
  r.update(at(0, 0))
  const s = r.sample([10, 100, 250, 900])
  ok(s.length === 3, 'dincolo de capăt nu mai sunt săgeți')
  near(s[1].n, 100, 1, 'săgeata de la 100 m')
  near(s[2].e, 50, 1, 'săgeata de după viraj')
  near(s[2].dir, 90, 1, 'direcția de după viraj')
  const turn = r.nextTurn()
  near(turn.m, 200, 6, 'virajul e la 200 m')
  near(turn.deg, 90, 8, 'virajul e la dreapta')
  r.update(at(60, 200))
  ok(r.nextTurn() === null, 'după viraj drumul e drept')
  const east = new RouteGuide([at(0, 0), at(900, 0)])
  east.update(at(0, 0))
  ok(east.nextTurn() === null, 'un drum drept spre est nu e viraj')
  const v = chevrons(400, 800, 0, r.sample([7, 15, 30]))
  ok(v.length === 0, 'drumul în lateral nu se desenează ca șir')
  const c = chevrons(400, 800, 90, r.sample([7, 15, 30]))
  ok(c.length === 3 && !c.some((x) => /NaN/.test(x.front + x.shadow + x.faces.map((f) => f.d).join())), 'șirul de săgeți')
  const xs = (sc) => sc.front.match(/-?[\d.]+(?=,)/g).map(Number)
  const [R, L] = [xs(turnScene(400, 800, 90, 50)), xs(turnScene(400, 800, -90, 50))]
  ok(R.every((x, i) => Math.abs(x + L[i] - 400) < 0.3), 'stânga e oglinda dreptei')
  // săgeata mare încape între textul de sus și panourile de jos, în ambele orientări, oriunde ar arăta
  const inside = (a, h, roof, floor) => {
    const ys = (a.front + a.faces.map((f) => f.d).join('')).match(/,-?[\d.]+/g).map((y) => +y.slice(1))
    return Math.min(...ys) > h * roof - 12 && Math.max(...ys) < h * floor + 12
  }
  for (const [w, h, roof, floor] of [[390, 844, 0.4, 0.66], [844, 390, 0.41, 0.66]])
    for (const deg of [0, 45, 90, 135, 180, -90]) ok(inside(aheadArrow(w, h, deg, floor, roof), h, roof, floor), `săgeata ${deg}° încape pe ${w}×${h}`)
}

// traseul desenat pe drumul din hartă
{
  const { RoadSnap, SnapLine } = await import('../../src/lib/map/roadSnap.ts')
  const { TILE_Z, tileM, tilePos } = await import('../../src/lib/map/roadMatch.ts')
  // o placă în care drumul merge 300 m spre est, apoi 300 m spre nord; al doilea e paralel, la 15 m nord de primul
  const c = { x: 9300, y: 5900 }
  const n = 2 ** TILE_Z
  const geo = (x, y) => ({ lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (c.y + y)) / n))) * 180) / Math.PI, lon: ((c.x + x) / n) * 360 - 180 })
  const M = tileM(geo(0.5, 0.5).lat)
  const P = (e, no) => ({ x: 0.5 + e / M, y: 0.5 - no / M })
  const at = (e, no) => { const p = P(e, no); return geo(p.x, p.y) }
  const road = (kind, ...pts) => ({ kind, grade: null, unpaved: false, lines: [pts.map((p) => P(...p))] })
  const xy = ([lon, lat]) => { const p = tilePos(lat, lon); return [(p.x - c.x - 0.5) * M, (0.5 - (p.y - c.y)) * M] }
  const tile = [road('minor', [0, 0], [300, 0], [300, 300]), road('service', [0, 15], [280, 15])]
  const drive = (roads, pts) => { const l = new SnapLine(pts.map((p) => at(...p)), () => roads); l.run(1e9); return l.at }
  // pe drum, cu 2 m greșeală într-o parte, apoi virajul la stânga între două puncte
  const run = []
  for (let e = 0; e <= 290; e += 10) run.push([e, -2 + (e % 20 ? 1 : 0)])
  for (let k = 12; k <= 290; k += 10) run.push([302, k])
  const got = drive(tile, run)
  ok(got.length === run.length, 'fiecare punct are locul lui')
  const flat = got.slice(1).flat().map(xy)
  ok(flat.every(([e, no]) => Math.abs(no) < 0.1 || Math.abs(e - 300) < 0.1), 'linia stă pe drum, nu lângă el')
  ok(flat.some(([e, no]) => Math.abs(e - 300) < 0.1 && Math.abs(no) < 0.1), 'linia trece prin colțul drumului, nu îl taie')
  ok(flat.every(([, no]) => Math.abs(no - 15) > 0.1), 'nu sare pe drumul de alături')
  // departe de drum, de-a curmezișul lui sau pe loc: rămâne ce a măsurat GPS-ul
  const same = (a, pts) => a.every((r, i) => r.length === 1 && Math.hypot(xy(r[0])[0] - pts[i][0], xy(r[0])[1] - pts[i][1]) < 0.1)
  const field = Array.from({ length: 12 }, (_, i) => [i * 10, -40])
  ok(same(drive(tile, field), field), 'pe câmp linia rămâne cea măsurată')
  const over = Array.from({ length: 12 }, (_, i) => [100, -60 + i * 10])
  ok(same(drive([tile[0]], over), over), 'drumul traversat nu trage linia')
  const beside = Array.from({ length: 12 }, (_, i) => [i * 10, -8])
  ok(same(drive([road('path', [0, 0], [300, 0])], beside), beside), 'poteca de lângă nu trage linia')
  // două drumuri legate cap la cap
  const two = drive([road('minor', [0, 0], [100, 0]), road('track', [100, 0], [100, 200])], [[60, 2], [70, 2], [80, 2], [92, 2], [98, 14], [98, 24], [98, 34]])
  ok(two.flat().map(xy).some(([e, no]) => Math.hypot(e - 100, no) < 0.1), 'de pe un drum pe altul linia trece prin capătul lor comun')
  // placa se citește: întreabă din nou, fără să piardă nimic
  let ready = false
  const wait = new SnapLine(run.map((p) => at(...p)), () => (ready ? tile : undefined))
  ok(!wait.run(100) && !wait.at.length, 'fără placă așteaptă')
  ready = true
  ok(wait.run(1e9) && JSON.stringify(wait.at) === JSON.stringify(got), 'apoi iese la fel')
  // cu direcția busolei, primul loc al mașinii e deja pe drum
  const car = new RoadSnap(() => tile).next(at(50, -3), 90)
  near(xy([car.lon, car.lat])[1], 0, 0.1, 'mașina pe loc, pe drum')
  const t0 = performance.now()
  const big = Array.from({ length: 400 }, (_, i) => road('minor', [-700, i * 3 - 600], [-300, i * 3 - 600], [300, i * 3 - 600], [700, i * 3 - 600]))
  drive(big, Array.from({ length: 20000 }, (_, i) => [((i * 5) % 600) - 300, 1]))
  ok(performance.now() - t0 < 3000, 'traseul de 20 000 de puncte', `${Math.round(performance.now() - t0)} ms`)
}

if (bad) {
  console.log(`${bad} verificări căzute`)
  process.exit(1)
}
console.log('Drumul urmat: în regulă')
