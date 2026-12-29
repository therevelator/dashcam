// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică modul Offroad: întoarcerea pe traseu, obstacolele, înclinarea mașinii, avertizarea și GPX.
// node --experimental-strip-types tools/offroad/check_offroad.mts
import {
  acceptPoint, angDiff, bearing, between, bridge, carTilt, carZero, distM, ObstacleWatch, parseGpx, RestWatch, RouteGuide, SteadyPeak, TiltAlarm, TiltGuard, TimeRing, trailGpx, trailStats, wayHome, withoutLoops, withZero,
} from '../../src/lib/offroadCore.ts'
import { registerHooks } from 'node:module'

// în aplicație importurile sunt fără extensie; Node o cere
registerHooks({ resolve: (id, ctx, next) => next(/^\.\.?\/(\w+\/)*\w+$/.test(id) ? `${id}.ts` : id, ctx) })
const { GRADE_STEPS, painted, profileAt, profileChart, summarize } = await import('../../src/lib/offroadSummary.ts')

const { aheadArrow, chevrons, turnScene } = await import('../../src/lib/wayShape.ts')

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
let clock = 0
const line = (...c) => {
  const out = []
  for (let i = 1; i < c.length; i++) {
    const n = Math.ceil(Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]) / 10)
    for (let k = i === 1 ? 0 : 1; k <= n; k++)
      out.push(at(c[i - 1][0] + ((c[i][0] - c[i - 1][0]) * k) / n, c[i - 1][1] + ((c[i][1] - c[i - 1][1]) * k) / n, c[i][2] ?? 800, (clock += 1000)))
  }
  return out
}

// graficele: ultimele valori pe coloane, golurile și maximele
{
  const r = new TimeRing(100, 90)
  for (let i = 0; i < 250; i++) r.push(i, 1000 + i * 100)
  r.push(999, 1000 + 249 * 100 + 10)
  const c = r.columns(1000, 10, 1000 + 249 * 100 + 50)
  ok(c.length === 10 && c.every((v) => v != null), 'coloane pline')
  near(c[9], 249, 0.6, 'ultima coloană (proba venită prea repede e sărită)')
  near(c[0], 240, 0.6, 'prima coloană')
  ok(r.columns(20_000, 20, 1000 + 249 * 100).filter((v) => v == null).length === 10, 'ce a ieșit din buffer lipsește')
  ok(JSON.stringify(bridge([1, null, 3, null, null, null, 9], 2)) === '[1,2,3,null,null,null,9]', 'golul scurt se leagă, cel lung rămâne')
  const p = new SteadyPeak(3)
  ;[2, 30, 2, 3, 12, 14, 13, 5].forEach((v) => p.feed(v))
  near(p.value, 12, 0.01, 'maximul ținut, nu groapa de 30°')
  ;[-20, -21, -22].forEach((v) => p.feed(v))
  near(p.value, -20, 0.01, 'maximul păstrează semnul')
}

near(distM(at(0, 0), at(300, 400)), 500, 1, 'distanța')
near(bearing(at(0, 0), at(100, 0)), 90, 0.1, 'direcția est')
near(angDiff(350, 10), 20, 0.01, 'diferența peste nord')
ok(!acceptPoint(at(0, 0), at(2, 0), 5, 1), 'tremur de 2 m: sărit')
ok(acceptPoint(at(0, 0), at(7, 0), 5, 1), 'pas de 7 m: păstrat')
ok(!acceptPoint(at(0, 0), at(50, 0), 60, 1), 'precizie 60 m: sărit')

// drum în L, întors
const L = line([0, 0], [500, 0], [500, 400])
near(trailStats(L).meters, 900, 5, 'lungimea')
let g = new RouteGuide(withoutLoops(L).reverse())
let s = g.update(at(500, 400))
near(s.bearing, 180, 1, 'la întoarcere pornești spre sud')
near(s.remaining, 900, 5, 'rămași la început')
for (let y = 390; y >= 0; y -= 10) s = g.update(at(503, y))
for (let x = 490; x >= 250; x -= 10) s = g.update(at(x, 4))
near(s.bearing, 270, 12, 'după colț, spre vest')
near(s.remaining, 250, 10, 'rămași după colț')
s = g.update(at(250, 60))
ok(s.offRoute, 'la 60 m de traseu: în afară')
near(s.bearing, 180, 5, 'săgeata spre traseu')
for (let x = 240; x >= 0; x -= 10) s = g.update(at(x, 0))
ok(s.arrived, 'ajuns la start')

// mers în direcția greșită: distanța rămasă crește
g = new RouteGuide(withoutLoops(L).reverse())
for (let y = 400; y >= 200; y -= 10) s = g.update(at(500, y))
const r0 = s.remaining
for (let y = 200; y <= 260; y += 10) s = g.update(at(500, y))
near(s.remaining - r0, 60, 5, 'mers invers: rămân mai mulți metri')

// fundătură de 300 m din care te-ai întors: nu te mai trimite în ea
const spur = [...line([0, 0], [500, 0]), ...line([500, 0], [500, 300]), ...line([500, 300], [503, 0]), ...line([503, 0], [900, 0])]
near(trailStats(withoutLoops(spur)).meters, 900, 25, 'fundătura iese din întoarcere')
// serpentine la 6 m pe hartă, dar la 12 m diferență de nivel: rămân
const hair = [...line([0, 0], [300, 0]), ...line([300, 0, 812], [300, 6, 812]), ...line([300, 6, 812], [0, 6, 812])]
near(trailStats(withoutLoops(hair)).meters, 606, 25, 'serpentinele nu se leagă')
const t0 = Date.now()
clock = 0
const big = line([0, 0], [50_000, 0], [50_000, 50_000], [0, 50_000])
const w = withoutLoops(big)
new RouteGuide(w).update(at(0, 0))
ok(Date.now() - t0 < 1500, `traseu de 150 km (${big.length} puncte)`, `${Date.now() - t0} ms`)

// obstacole
const rock = { id: 'a', kind: 'rock', t: 0, ...at(0, 200) }
const ow = new ObstacleWatch()
ok(ow.update(at(0, 0), 0, [rock], 100) === null, 'obstacol la 200 m: tace')
ok(ow.update(at(0, 110), 180, [rock], 100) === null, 'obstacol în spate: tace')
ok(ow.update(at(0, 110), 0, [rock], 100)?.o.id === 'a', 'obstacol la 90 m în față: anunță')
ok(ow.update(at(0, 150), 0, [rock], 100) === null, 'nu repetă')
ow.update(at(0, 0), 0, [rock], 100)
ok(ow.update(at(0, 120), 0, [rock], 100) !== null, 'după ce te-ai îndepărtat: anunță iar')

// înclinarea: telefonul în suport, camera spre drum, 10° în jos și întors 25° spre șofer
const R = Math.PI / 180
const rot = (v, k, a) => {
  const c = Math.cos(a * R), n = Math.sin(a * R), d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2]
  const x = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]
  return v.map((q, i) => q * c + x[i] * n + k[i] * d * (1 - c))
}
for (const [mx, my, learnt] of [[0, 0, false], [-10, 0, false], [-10, 25, true]]) {
  // axele mașinii văzute din telefon: dreapta, sus, înainte (telefon portret, camera spre înainte)
  const mount = (v) => rot(rot(v, [0, 1, 0], my), [1, 0, 0], mx)
  const right = mount([1, 0, 0]), up = mount([0, 1, 0]), fwd = mount([0, 0, -1])
  const zero = carZero(up, learnt ? fwd : null)
  for (const [p, r] of [[0, 0], [20, 0], [0, 30], [-25, 0], [0, -35], [10, 20]]) {
    // mașina urcă cu p și se lasă pe dreapta cu r: verticala lumii în axele mașinii
    const f = Math.sin(p * R), rr = -Math.sin(r * R)
    const v = Math.sqrt(Math.max(0, 1 - f * f - rr * rr))
    const u = [0, 1, 2].map((i) => right[i] * rr + up[i] * v + fwd[i] * f)
    const t = carTilt(u, zero)
    ok(Math.abs(t.pitch - p) < 0.2 && Math.abs(t.roll - r) < 0.2, `suport ${mx}/${my}: tangaj ${p}, ruliu ${r}`, `${t.pitch.toFixed(1)} ${t.roll.toFixed(1)}`)
  }
}

const al = new TiltAlarm()
ok(al.feed({ roll: 10, pitch: 0 }, 30, 35, 0) === 0, '10° din 30°: liniște')
ok(al.feed({ roll: 33, pitch: 0 }, 30, 35, 1000) === 0 && al.feed({ roll: 5, pitch: 0 }, 30, 35, 1200) === 0, 'hopă de 0,2 s: liniște')
al.feed({ roll: -32, pitch: 0 }, 30, 35, 2000)
ok(al.feed({ roll: -32, pitch: 0 }, 30, 35, 2500) === 2, 'ținut peste limită: pericol')
ok(al.feed({ roll: -32, pitch: 0 }, 30, 35, 3000) === 0, 'nu sună la fiecare probă')
ok(al.feed({ roll: -32, pitch: 0 }, 30, 35, 6600) === 2, 'se repetă la 4 s')
let rings = 0
for (let t = 6700; t < 90_000; t += 100) if (al.feed({ roll: -32, pitch: 0 }, 30, 35, t)) rings++
ok(rings === 3, 'parcat pe pantă: tace după 5 avertizări', String(rings))
al.feed({ roll: -28, pitch: 0 }, 30, 35, 91_000)
ok(al.level === 2, '28° după 32°: încă pericol')
al.feed({ roll: -25, pitch: 0 }, 30, 35, 91_100)
ok(al.level === 1, '25°: atenție')

// telefonul zero în landscape, apoi ținut în mână în portret: nu e o mașină răsturnată
{
  const upOf = (turn, back) => rot(rot([0, 1, 0], [1, 0, 0], back), [0, 0, 1], turn)
  const land = carZero(upOf(90, 10), null)
  const zeros = [land]
  const g = new TiltGuard()
  /** ce s-ar auzi în 10 s cu telefonul ținut așa */
  const heard = (up) => {
    const a = new TiltAlarm()
    let n = 0
    for (let t = 0; t < 10_000; t += 100) {
      const z = g.pick(up, zeros)
      if (z && g.armed && a.feed(carTilt(up, z), 30, 35, t)) n++
    }
    return n
  }
  for (const back of [0, 20, 40, 60]) ok(!heard(upOf(0, back)) && !g.zero, `intrare în portret, lăsat pe spate ${back}°: tace`)
  ok(!heard(upOf(90, 45)), 'intrare în landscape, în mână: tace până pleacă mașina')
  g.pick(upOf(90, 10), zeros)
  for (let t = 1; t < 5000; t += 1000) g.gps(5, 5, t)
  ok(g.armed && heard(upOf(90 + 33, 10)) > 0, 'în suport, din mers, 33° pe o parte: sună')
  ok(!heard(upOf(0, 40)) && !g.armed, 'rotit apoi în portret: tace')
  const both = withZero(zeros, carZero(upOf(0, 10), null))
  ok(both.length === 2 && withZero(both, carZero(upOf(0, 15), null)).length === 2, 'portret și landscape se țin minte separat')
  g.reset()
  const p = g.pick(upOf(0, 12), both), l = new TiltGuard().pick(upOf(90, 12), both)
  ok(p === both[0] && l === land && Math.abs(carTilt(upOf(0, 10), p).roll) < 0.1, 'fiecare poziție cu zero-ul ei')
  g.set(both[0])
  ok(g.pick(upOf(35, 10), both) === both[0] && Math.abs(carTilt(upOf(35, 10), both[0]).roll) > 30, 'pus la zero: 35° se măsoară în continuare')

  // suportul mișcat cu mâna, față de o mașină care chiar se înclină
  const z0 = both[0]
  const run = (path, speed, gp = new TiltGuard()) => {
    const a = new TiltAlarm()
    let n = 0
    gp.set(z0)
    for (let t = 0; t < 60_000; t += 100) {
      if (t % 1000 === 0) gp.gps(speed, 5, 1e6 + t)
      const up = upOf(path(t), 10)
      gp.watch(up, 1e6 + t)
      const z = gp.pick(up, both, 1e6 + t)
      if (!gp.armed) a.reset()
      else if (z && a.feed(carTilt(up, z), 30, 35, t)) n++
    }
    return [n, gp]
  }
  ok(run((t) => (t < 5000 ? 0 : 40), 0)[0] === 0, 'telefonul întors brusc în suport cu 40°: tace')
  const swap = run((t) => (t < 5000 || t > 8000 ? 0 : 60), 0)
  ok(swap[0] === 0 && swap[1].armed && swap[1].zero === z0, 'scos și pus la loc: tace, apoi măsoară ca înainte')
  ok(run((t) => Math.min(40, Math.max(0, (t - 5000) / 50)), 1)[0] > 0, 'mașina se înclină încet până la 40°: sună')
  ok(run((t) => Math.min(35, Math.max(0, (t - 5000) / 33)), 1)[0] > 0, 'mașina se înclină cu 30° pe secundă: sună')
  const slow = run((t) => Math.min(18, Math.max(0, (t - 5000) / 500)), 10)
  ok(slow[0] === 0 && !slow[1].zero, 'suport lăsat pe o parte tot drumul: cere punerea la zero')
  ok(new TiltGuard().pick(upOf(20, 10), both) === null, 'suport pus altfel decât data trecută, cu 20°: nu se folosește zero-ul vechi')
}

const gap = [at(0, 0, 800, 0), at(10, 0, 801, 1000), at(900, 0, null, 900_000), at(910, 0, 802, 901_000)]
const x = trailGpx('A & B', gap, [{ ...rock, name: 'Bolovan <mare>' }])
ok((x.match(/<trkseg>/g) ?? []).length === 2 && (x.match(/<trkpt/g) ?? []).length === 4, 'GPX: gol de GPS = altă bucată')
ok(x.includes('A &amp; B') && x.includes('Bolovan &lt;mare&gt;') && x.indexOf('<wpt') < x.indexOf('<trk>'), 'GPX: texte și ordine')

// rezumatul drumului: 1 km drept, 500 m urcare de 20%, 500 m coborâre de 10%, cu altitudine zgomotoasă
{
  const pts = []
  const tilt = []
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  for (let i = 0; i <= 400; i++) {
    const x = i * 5
    const alt = 800 + (x <= 1000 ? 0 : x <= 1500 ? (x - 1000) * 0.2 : 100 - (x - 1500) * 0.1)
    pts.push({ ...at(x, 0, alt + noise(), 1.7e12 + i * 1000), spd: 5 })
    tilt.push([1.7e12 + i * 1000, 0, i === 250 ? 24 : i === 100 ? -12 : 0])
  }
  // 60 s pe loc, cu GPS-ul care tremură
  const last = pts[pts.length - 1]
  for (let i = 1; i <= 60; i++) pts.push({ ...at(2000 + noise() * 2, noise() * 2, last.alt, last.t + i * 1000), spd: 0 })
  const s = summarize(pts, tilt)
  near(s.meters, 2000, 5, 'lungimea, fără tremurul de pe loc')
  near(s.climb, 100, 8, 'urcarea')
  near(s.descent, 50, 8, 'coborârea')
  near(s.stoppedMs, 60_000, 0, 'timpul pe loc')
  near(s.steepUp.value, 20, 3, 'cea mai mare pantă la urcare')
  near(-s.steepDown.value, 10, 3, 'cea mai mare pantă la coborâre')
  near(s.high.value, 900, 4, 'cel mai înalt loc')
  near(s.gradeM.reduce((a, b) => a + b, 0), 2000, 20, 'treptele de pantă acoperă tot drumul')
  near(s.gradeM[GRADE_STEPS.indexOf(25)], 500, 70, 'metri la 15–25%')
  ok(s.climbs.length === 1 && Math.abs(s.climbs[0].gain - 100) < 6, 'o singură urcare mare', JSON.stringify(s.climbs.map((c) => Math.round(c.gain))))
  ok(s.tilt.right.value === 24 && s.tilt.left.value === 12 && !s.tilt.up, 'înclinarea maximă pe fiecare parte')
  near((s.tilt.right.lon - O.lon) * K * Math.cos((O.lat * Math.PI) / 180), 1250, 10, 'locul înclinării maxime')
  const c = profileChart(s, 300, 80)
  ok(c.areas.length >= 3 && !/NaN/.test(c.line + c.areas.map((a) => a.d).join('')), 'graficul profilului')
  near(profileAt(s, 0.5).d, 1000, 6, 'mijlocul profilului')
  ok(painted(s, 'grade').length >= 3 && painted(s, 'roll').some((x) => x.color !== painted(s, 'roll')[0].color), 'traseul colorat')
  // semnal pierdut 5 minute și 3 km: nu e drum și nu e pantă
  const far = pts.slice(0, 100).map((p, i) => ({ ...p, ...at(5000 + i * 5, 0), alt: 1400, t: last.t + 360_000 + i * 1000 }))
  const g = summarize([...pts, ...far])
  near(g.meters, 2495, 15, 'golul de semnal nu se adună')
  ok(g.steepUp.value < 30, 'golul de semnal nu e pantă', g.steepUp.value.toFixed(0))
  ok(profileChart(g, 300, 80).line.split('M').length === 3, 'linia se rupe la gol')
  ok(summarize(pts.slice(0, 1)) === null, 'un singur punct nu e drum')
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
  // mașina merge mai departe 100 m înainte să întoarcă, apoi vine înapoi
  let ext = east.from(at(-50, 0)).from(at(-100, 0))
  near(ext.update(at(-100, 0)).remaining, 1000, 1, 'drumul se lungește până unde întorci')
  near(ext.update(at(-40, 0)).remaining, 940, 1, 'și se scurtează la întoarcere')
  const v = chevrons(400, 800, 0, r.sample([7, 15, 30]))
  ok(v.length === 0, 'drumul în lateral nu se desenează ca șir')
  const c = chevrons(400, 800, 90, r.sample([7, 15, 30]))
  ok(c.length === 3 && !c.some((x) => /NaN/.test(x.front + x.shadow + x.faces.map((f) => f.d).join())), 'șirul de săgeți')
  const xs = (sc) => sc.arrow.front.match(/-?[\d.]+(?=,)/g).map(Number)
  const [R, L] = [xs(turnScene(400, 800, 90, 50)), xs(turnScene(400, 800, -90, 50))]
  ok(R.every((x, i) => Math.abs(x + L[i] - 400) < 0.3), 'stânga e oglinda dreptei')
  // săgeata mare încape între textul de sus și panourile de jos, în ambele orientări, oriunde ar arăta
  const inside = (a, h, roof, floor) => {
    const ys = (a.front + a.faces.map((f) => f.d).join('')).match(/,-?[\d.]+/g).map((y) => +y.slice(1))
    return Math.min(...ys) > h * roof - 12 && Math.max(...ys) < h * floor + 12
  }
  for (const [w, h, roof, floor] of [[390, 844, 0.4, 0.66], [844, 390, 0.41, 0.66]])
    for (const deg of [0, 45, 90, 135, 180, -90]) ok(inside(aheadArrow(w, h, deg, false, floor, roof), h, roof, floor), `săgeata ${deg}° încape pe ${w}×${h}`)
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

// 4x4 recomandat: panta drumului, nu a telefonului
{
  const { FourByFour, gripLimit, groundOf } = await import('../../src/lib/offroad4x4.ts')
  const { roadsUnder, tilePos } = await import('../../src/lib/map/roadMatch.ts')
  const track = (grade) => [{ kind: 'track', grade, unpaved: true }]
  // zgomot care se repetă la fel la fiecare rulare
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2
  /** o mașină la `kmh` pe un drum cu panta `slope(m)`, %; întoarce avertizările, cu metrul la care au venit */
  const drive = (slope, { kmh = 12, len = 400, baro = true, pitch = null, road = () => track(3), drv = null, stop = null, jump = 0 } = {}) => {
    const f = new FourByFour()
    const out = []
    let d = 0, h = 600, t = 1e6
    const v = kmh / 3.6
    const step = (speed) => {
      t += 1000
      d += speed
      h += (speed * slope(d)) / 100
      const a = f.feed({ speed: speed + rnd() * 0.2 * (speed ? 1 : 0), alt: baro ? h + rnd() * 0.15 + (stop && d >= stop ? jump : 0) : null, pitch: pitch ? pitch(d) : null }, road, t, drv)
      if (a) out.push({ d, ...a })
    }
    while (d < len) {
      const at = d
      step(v)
      if (stop && at < stop && d >= stop) for (let i = 0; i < 30; i++) step(0)
    }
    out.end = f.now
    return out
  }
  const flat = () => 0
  const climb = (p, from = 100, to = 1e9) => (d) => (d >= from && d < to ? p : 0)

  ok(gripLimit('paved') === 26 && gripLimit('gravel') === 20 && gripLimit('mixed') === 16 && gripLimit('earth') === 15 && gripLimit('soft') === 13, '4x4: pragurile pe suprafețe')
  ok(gripLimit('unknown') === gripLimit('gravel'), '4x4: fără hartă, ca pe pietriș')
  ok(gripLimit('gravel', 'rwd') < gripLimit('gravel', 'fwd'), '4x4: tracțiunea spate patinează mai devreme')
  ok(groundOf({ kind: 'secondary', grade: null, unpaved: false }) === 'paved' && groundOf({ kind: 'track', grade: null, unpaved: true }) === 'mixed', '4x4: suprafața din harta')

  const up = drive(climb(22))
  ok(up.length === 1 && up[0].d > 110 && up[0].d < 160, '4x4: urcare de 22% pe drum neasfaltat, o singură dată', JSON.stringify(up.map((x) => Math.round(x.d))))
  near(up.end?.percent ?? 0, 22, 2, '4x4: panta arătată')
  ok(drive(climb(12)).length === 0, '4x4: 12% nu ajunge')
  ok(drive(climb(22), { road: () => [{ kind: 'secondary', grade: null, unpaved: false }] }).length === 0, '4x4: 22% pe asfalt tace')
  ok(drive(climb(18), { road: () => null }).length === 0 && drive(climb(24), { road: () => null }).length === 1, '4x4: fără hartă pragul e 20%')
  ok(drive(climb(18), { road: () => [...track(3), { kind: 'tertiary', grade: null, unpaved: false }] }).length === 0, '4x4: între două drumuri lipite îl credem pe cel bun')
  ok(drive(climb(22, 100, 112)).length === 0, '4x4: o rampă de 12 m nu e urcare')
  ok(drive((d) => (Math.floor(d / 4) % 2 ? 25 : -25)).length === 0, '4x4: hopurile nu sunt pantă')
  const down = drive(climb(-20))
  ok(down.length === 1 && down[0].percent < 0, '4x4: coborârea abruptă, pentru întoarcere')
  ok(drive((d) => (d > 100 && d < 200 ? 22 : d > 230 && d < 330 ? 22 : 8)).length === 1, '4x4: o palmă de drum mai domol nu repetă mesajul')
  ok(drive((d) => (d > 100 && d < 200 ? 22 : d > 350 && d < 450 ? 22 : 0), { len: 500 }).length === 2, '4x4: a doua urcare, după drum drept, se spune din nou')
  ok(drive(flat, { stop: 200, jump: 5 }).length === 0, '4x4: presiunea sărită la ușa deschisă nu e pantă')
  ok(drive(flat, { pitch: () => 14 }).length === 0, '4x4: telefonul mișcat în suport pe drum drept tace')
  ok(drive(climb(22), { pitch: () => 0 }).length === 0, '4x4: barometrul și înclinometrul nu se potrivesc, tace')
  ok(drive(climb(22), { pitch: (d) => (d >= 100 ? 12.4 : 0) }).length === 1, '4x4: amândouă spun la fel')
  ok(drive(climb(22), { baro: false }).length === 0, '4x4: fără barometru și înclinometru tace')
  ok(drive(climb(22), { baro: false, pitch: (d) => (d >= 100 ? 12.4 : 0) }).length === 1, '4x4: fără barometru, din înclinometru')
  ok(drive(climb(22), { kmh: 60, len: 1500 }).length === 0, '4x4: la 60 km/h nu se judecă')
  ok(drive(climb(22), { kmh: 4 }).length === 1, '4x4: la pas')
  ok(drive(climb(22), { road: () => undefined }).length === 0, '4x4: cât se citește harta, așteaptă')
  let noise = 0
  for (let i = 0; i < 200; i++) noise += drive(climb(10, 50), { kmh: 8 + (i % 30) }).length
  ok(noise === 0, '4x4: 200 de drumuri de 10%, cu zgomot, fără alarmă falsă', String(noise))

  // drumul de sub mașină
  const p = tilePos(45.5, 25.5)
  const m = 1 / ((40075016.7 * Math.cos((45.5 * Math.PI) / 180)) / 2 ** 14)
  const [x, y] = [p.x % 1, p.y % 1]
  const ns = (off, kind, grade) => ({ kind, grade, unpaved: true, lines: [[{ x: x + off * m, y: y - 100 * m }, { x: x + off * m, y: y + 100 * m }]] })
  const ew = { kind: 'primary', grade: null, unpaved: false, lines: [[{ x: x - 100 * m, y }, { x: x + 100 * m, y }]] }
  const under = (r, h) => roadsUnder(r, 45.5, 25.5, h).map((q) => q.kind + (q.grade ?? '')).join()
  ok(under([ns(5, 'track', 4), ew], 10) === 'track4', 'drumul de sub mașină: cel pe direcția de mers')
  ok(under([ns(5, 'track', 4), ew], 190) === 'track4', 'drumul de sub mașină: și în sens invers')
  ok(under([ns(3, 'track', 4), ns(18, 'minor', 2)], 0) === 'track4', 'drumul de sub mașină: cel apropiat')
  ok(under([ns(3, 'track', 4), ns(-7, 'minor', 2)], 0) === 'track4,minor2', 'drumul de sub mașină: două la fel de apropiate')
  ok(under([ns(30, 'track', 4)], 0) === '', 'drumul de sub mașină: 30 m e prea departe')
}

let dice = 1
const noise = () => ((dice = (dice * 16807) % 2147483647) / 2147483647 - 0.5) * 2
// întoarcerea a doua zi: de oriunde de pe traseu, cu goluri, cu mașina stând noaptea
{
  const go = line([0, 0], [0, 3000], [2000, 3000])
  const back = (p, m) => {
    const g = new RouteGuide(withoutLoops(go).reverse())
    g.join(p, m)
    return { g, u: g.update(p) }
  }
  near(back(at(2000, 3000)).u.remaining, 5000, 30, 'de la capăt: tot drumul')
  const mid = back(at(40, 1500)).u
  near(mid.remaining, 1500, 30, 'de la jumătate, la 40 m lângă drum: doar restul')
  near(mid.off, 40, 2, 'și distanța până la el')
  near(back(at(2150, 3000)).u.remaining, 5000, 30, 'cortul la 150 m după capăt')
  // drum dus-întors pe două benzi la 10 m: după repornire rămâne pe cea pe care era
  const two = [...line([0, 0], [0, 2000]), ...line([10, 2000], [10, 0])]
  const g2 = new RouteGuide(two)
  g2.join(at(5, 1000), 1010)
  near(g2.progress, 1000, 30, 'după repornire continuă de unde era')

  // aplicația oprită pe 1,4 km, după o curbă
  const hole = [...go.slice(0, 200), ...go.slice(400).map((p) => ({ ...p, t: p.t + 3600_000 }))]
  const h = new RouteGuide(withoutLoops(hole).reverse())
  ok(h.gaps.length === 1 && h.gaps[0].to - h.gaps[0].from > 1200, 'golul din înregistrare e găsit și la întoarcere')
  ok(new RouteGuide(withoutLoops(go).reverse()).gaps.length === 0, 'un drum întreg nu are goluri')
  let inside = 0, off = 0, last
  for (const p of [...go].reverse()) {
    last = h.update(p)
    if (last.gap != null) inside++
    if (last.offRoute) off++
  }
  ok(inside > 50 && off === 0, 'prin gol nu zice că ai ieșit de pe traseu', `${inside} / ${off}`)
  ok(last.arrived, 'și ajunge la start')

  // o noapte pe loc: GPS plimbat, telefon care nu spune viteza, apoi plecare
  for (const [what, spd] of [['fără viteză', () => null], ['cu viteză falsă', () => Math.abs(noise()) * 0.3]]) {
    const w = new RestWatch()
    let e = 0, n = 0, points = 0, prev = at(0, 0, 800, 0)
    for (let i = 1; i < 36000; i++) {
      e = e * 0.995 + noise()
      n = n * 0.995 + noise()
      const p = at(e, n, 800, i * 1000)
      const v = spd()
      if (!w.feed(p, p.t, 10, v) && acceptPoint(prev, p, 10, v)) (points++, (prev = p))
    }
    ok(w.since != null && points < 20, `noaptea ${what} nu adună drum`, `${points} puncte`)
    let left = null
    for (let i = 1; i < 60 && left == null; i++) if (!w.feed(at(e + i * 3, n, 800), 36e6 + i * 1000, 10, 3)) left = i * 3
    ok(left != null && left < 40, 'la plecare pornește la loc', `${left} m`)
  }
  // la pas, 2 km/h, nu e stat pe loc
  const slow = new RestWatch()
  let stuck = 0
  for (let i = 0; i < 1800; i++) if (slow.feed(at(i * 0.55, 0), i * 1000, 8, 0.55)) stuck++
  ok(stuck === 0, 'la 2 km/h traseul nu se oprește', String(stuck))

  // înapoi la mașină, pe propriul drum
  const path = between(go, at(1500, 3010), at(5, 1000), 150, 100)
  near(trailStats(path.slice().reverse()).meters, 3500, 40, 'drumul până la mașină, invers')
  const fwd = between(go, at(0, 500), at(1000, 3000), 150, 100)
  near(trailStats(fwd).meters, 3500, 40, 'și în sensul traseului')
  ok(between(go, at(800, 1000), at(0, 500), 150, 100) === null, 'departe de traseu nu inventează drum')
}

// GPX: al nostru, dus-întors, și cum îl scriu alții
{
  const own = line([0, 0], [500, 0])
  const g = parseGpx(trailGpx('A & <B>', own, [{ lat: 45, lon: 25, t: 0, alt: null, name: 'x' }]))
  ok(g.segs.length === 1 && g.segs[0].length === own.length && Math.abs(g.segs[0][3].lon - own[3].lon) < 1e-5, 'GPX-ul nostru se citește la loc')
  const other = parseGpx(`<?xml version='1.0'?><gpx><metadata><name>fișier</name></metadata><trk><name><![CDATA[Creasta & co]]></name><trkseg><trkpt lon='25.1' lat='45.1'/><trkpt lon="25.2" lat="45.2"><ele>900</ele></trkpt></trkseg><trkseg><trkpt lat="45.3" lon="25.3"></trkpt><trkpt lat="45.4" lon="25.4"></trkpt></trkseg></trk></gpx>`)
  ok(other.name === 'Creasta & co' && other.segs.length === 2 && other.segs[0][1].alt === 900 && other.segs[0][0].lat === 45.1, 'GPX cu CDATA, ghilimele simple și puncte goale', JSON.stringify(other))
  ok(parseGpx('<gpx><rte><name>R</name><rtept lat="1" lon="2"/><rtept lat="3" lon="4"/></rte></gpx>').segs[0].length === 2, 'GPX cu rută')
  ok(!parseGpx('nu e gpx').segs.length, 'alt fișier: nimic')
}

// înapoi la început, din orice loc de pe orice fel de traseu
{
  /** merge pe drumul primit de la aplicație până la capăt; m făcuți, sau null dacă nu ajunge la început */
  const home = (pts, x, y) => {
    const path = wayHome(pts, at(x, y))
    if (path.length < 2) return null
    const guide = new RouteGuide(path)
    guide.join(at(x, y))
    const total = guide.total - guide.progress
    for (const p of guide.ahead()) if (guide.update(p).arrived) return total
    return null
  }
  const straight = line([0, 0], [0, 3000])
  for (const y of [300, 1500, 2700]) near(home(straight, 0, y), y, 5, `traseu drept, de la ${y} m`)
  near(home(straight, 2000, 1200), 1200, 5, 'de la 2 km distanță: intră în traseu unde e mai aproape')
  const square = line([0, 0], [0, 500], [500, 500], [500, 0], [0, 0])
  near(home(square, 500, 300), 1200, 10, 'traseu în cerc, de pe el: înapoi pe unde ai venit')
  near(home(square, 0, 0), 2000, 10, 'traseu în cerc, de la start: tot cercul invers')
  near(new RouteGuide(wayHome(square, null)).total, 2000, 10, 'traseu în cerc, fără semnal GPS')
  const pan = line([0, 0], [0, 500], [500, 500], [500, 1000], [0, 1000], [0, 500], [0, 0])
  near(home(pan, 500, 800), 1300, 15, 'drum cu buclă la capăt, de pe buclă')
  near(home(pan, 0, 300), 300, 15, 'drum cu buclă la capăt, de pe drum')
  const spur = line([0, 0], [0, 1000], [400, 1000], [0, 1000], [0, 2000])
  near(home(spur, 400, 1000), 1400, 15, 'din fundătura scoasă din traseu')
  near(home(spur, 0, 2000), 2000, 40, 'de la capăt, fără fundătură')
  ok(!wayHome(line([0, 0], [0, 40]), at(0, 40)).length, 'sub 80 m nu e drum înapoi')
}

if (bad) {
  console.log(`${bad} probleme`)
  process.exit(1)
}
console.log('Offroad: în regulă')
