// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică viteza maximă, scorul și raportul unei călătorii, cu codul adevărat al aplicației și un drum
// simulat a cărui viteză o știm. Viteza maximă se verifică de două ori: față de drumul simulat și față de
// distanța dintre pozițiile salvate, împărțită la timp.
// node --experimental-transform-types tools/trip/check_trip.mts
import './app_in_node.mts'

const { FixClock, topSpeed } = await import('../../src/lib/speedCore.ts')
const { pushSample } = await import('../../src/lib/track.ts')
const { startTrip, tripSample, endTrip, tripObdLines, tripScore } = await import('../../src/lib/trip.ts')
const { journalStart, journalEnd, readJournal, listJournals } = await import('../../src/lib/journal.ts')
const { scoreJournal, summaryJournal } = await import('../../src/lib/score.ts')
const { judgedLimit } = await import('../../src/lib/speedJudge.ts')
const { harshCounts } = await import('../../src/lib/harshEvents.ts')
const { routeProfile, signsSeen, tripJams } = await import('../../src/lib/tripView.ts')
const { journalHtml, journalCsv } = await import('../../src/lib/tripReport.ts')

let bad = 0
const ok = (c, what, extra = '') => {
  if (!c) bad++
  console.log(c ? 'ok ' : 'RĂU', what, extra)
}
const kmh = (v) => v * 3.6
const near = (v, want, tol, what) => ok(Math.abs(v - want) <= tol, what, `${v?.toFixed(1)} așteptat ${want}`)

// aceleași „întâmplări” la fiecare rulare
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const noise = (s) => (rnd() + rnd() + rnd() + rnd() - 2) * s
const realNow = Date.now
let now = Date.UTC(2026, 0, 5, 9)
Date.now = () => now

const M_LAT = 111_320
/** Drum drept spre nord, o probă pe secundă; `speed(s)` = viteza adevărată, km/h. */
function fixes(secs, speed, { pos = 3, spd = 0.3 } = {}) {
  let y = 0
  const out = []
  for (let s = 0; s < secs; s++) {
    y += speed(s) / 3.6
    out.push({ t: s * 1000, lat: 45 + (y + noise(pos)) / M_LAT, lon: 25 + noise(pos) / (M_LAT * Math.SQRT1_2), spd: Math.max(0, speed(s) / 3.6 + noise(spd)), acc: 5 })
  }
  return out
}
/** Trece probele prin aplicație, exact ca ecranul camerei. `late(s)` = cu cât întârzie proba, ms. */
function record(xs, { late = () => 0, limit = 0 } = {}) {
  now += 3600_000
  const start = now
  const clock = new FixClock()
  startTrip()
  journalStart('Șosea')
  let arrived = start
  xs.forEach((x, i) => {
    // o limită fixă sau una pe secundă
    const lim = typeof limit === 'function' ? limit(i) : limit
    now = arrived = Math.max(arrived, start + x.t + 200 + late(i))
    const t = clock.time(start + x.t, now)
    pushSample(x.lat, x.lon, x.spd < 0 ? null : x.spd, 100, x.hdg ?? 0, lim, { t, accuracy: x.acc })
    tripSample(x.lat, x.lon, x.spd < 0 ? null : x.spd, x.acc, { altitude: 100, heading: x.hdg ?? 0, limitKmh: lim, judgeKmh: lim, t })
  })
  now = start + xs[xs.length - 1].t + 1000
  const s = endTrip()
  const j = journalEnd(s)
  return { s, j }
}
/** a doua verificare, separată de aplicație: cea mai mare viteză medie pe 10 s, din poziții */
function byDistance(route) {
  let best = 0
  for (let i = 0, k = 0; k < route.length; k++) {
    while (route[k][0] - route[i][0] > 10_000) i++
    const dt = (route[k][0] - route[i][0]) / 1000
    if (dt >= 9) best = Math.max(best, Math.hypot((route[k][1] - route[i][1]) * M_LAT, (route[k][2] - route[i][2]) * M_LAT * Math.SQRT1_2) / dt)
  }
  return best
}

// ---- viteza maximă ----
// 26 km cu 25 s la 134 km/h, frânare și plecare liniștite
const profile = (s) => (s < 20 ? s * 3 : s < 600 ? 60 : s < 660 ? 60 + ((s - 600) * 74) / 60 : s < 685 ? 134 : s < 745 ? 134 - ((s - 685) * 74) / 60 : s < 1440 ? 62 : Math.max(0, 62 - (s - 1440) * 3))
const base = fixes(1462, profile)
const a = record(base)
near(kmh(a.s.maxSpeed), 134, 2.5, 'vârful de 134 km/h rămâne în raport')
near(kmh(byDistance(a.j.route)), 134, 4, 'a doua verificare: distanța pe 10 s din pozițiile salvate')
ok(a.s.maxSpeed === a.j.summary.maxSpeed && Math.abs(routeProfile(a.j).maxAt.v - a.s.maxSpeed) < 1e-9, 'aceeași cifră în antet, pe grafic și pe hartă')
ok(a.s.maxAt.t - a.s.start > 655_000 && a.s.maxAt.t - a.s.start < 690_000, 'momentul vitezei maxime')
near(a.s.distance / 1000, base.length && 26.4, 1, 'distanța, km')

// telefon ocupat: probele vin grămadă, cu până la 12 s întârziere
const b = record(base, { late: (i) => (i % 13 === 0 ? 12_000 : 0) })
near(kmh(b.s.maxSpeed), 134, 2.5, 'probele venite grămadă nu pierd vârful')
ok(b.j.route.length > base.length * 0.95, 'probele venite grămadă rămân în traseu', `${b.j.route.length} din ${base.length}`)

// poziția sare 900 m pentru 3 s, fără viteză de la GPS
const jump = base.map((x, i) => (i >= 300 && i < 303 ? { ...x, lat: x.lat + 900 / M_LAT, spd: -1 } : x)).filter((_, i) => i < 590 || i > 760)
near(kmh(record(jump).s.maxSpeed), 62, 3, 'un salt de poziție nu devine viteză maximă')
// o singură probă greșită a GPS-ului
near(kmh(record(base.slice(0, 590).map((x, i) => (i === 300 ? { ...x, spd: 55 } : x))).s.maxSpeed), 60, 2, 'o probă singură de 198 km/h nu e crezută')
// GPS care nu dă viteza deloc: cel puțin cât arată distanța, niciodată mai mult
const c = record(base.map((x) => ({ ...x, spd: -1 })))
ok(kmh(c.s.maxSpeed) > 120 && kmh(c.s.maxSpeed) <= 136, 'fără viteză de la GPS: din distanță, nu peste adevăr', kmh(c.s.maxSpeed).toFixed(1))
// GPS care rămâne pe 60 cât mașina merge cu 134
const stuck = record(base.map((x) => ({ ...x, spd: Math.min(x.spd, 60 / 3.6) })))
ok(kmh(stuck.s.maxSpeed) > 120 && kmh(stuck.s.maxSpeed) <= 136, 'viteza GPS rămasă în urmă e corectată din distanță', kmh(stuck.s.maxSpeed).toFixed(1))
// telefon pe loc, poziție care tremură
ok(kmh(topSpeed(fixes(300, () => 0, { pos: 8, spd: 0 }))?.v ?? 0) < 2, 'pe loc nu apare viteză')

// ---- drumuri salvate de versiunile vechi ----
const id = listJournals()[0].id
const file = [...globalThis.__disk.keys()].find((k) => k.endsWith(`${id}.json`))
const old = JSON.parse(globalThis.__disk.get(file))
delete old.speeds
old.summary = { ...old.summary, maxSpeed: 60 / 3.6 }
delete old.summary.maxAt
old.route = a.j.route
old.start = a.j.start
old.obd = { keys: ['adapterVoltage'], rows: [[0, 12.4], [2000, 12.4]] }
globalThis.__disk.set(file, JSON.stringify(old))
const back = readJournal(id)
near(kmh(back.summary.maxSpeed), 134, 2.5, 'drum vechi: maximul se ia din traseu, nu din cifra salvată')
ok(!back.obd, 'drum vechi: 12,4 V de la adaptor, fără mașină, nu mai apare')

// ---- scorul ----
const total = (j) => scoreJournal(j).total
const part = (j, key) => scoreJournal(j).components.find((x) => x.key === key).score
ok(total(a.j) >= 95, 'drum liniștit de 26 km', total(a.j))
// gropi: vârfuri de 0,3–0,6 g la fiecare 4 s, la viteză constantă
const holes = a.j.route.map((p, i) => [p[0], i % 8 === 0 ? -0.5 : i % 4 === 0 ? 0.45 : 0.05, i % 6 === 0 ? 0.55 : 0.02, 0.6, 0.6])
ok(total({ ...a.j, tele: holes }) >= 95, 'gropile nu se numără ca frânări, accelerări și viraje', total({ ...a.j, tele: holes }))
// două frânări adevărate: 100 -> 40 km/h în 3 s (0,57 g)
const hard = (s) => (s < 30 ? s * 2 : s % 600 < 300 ? 60 : s % 600 < 340 ? 60 + (s % 600) - 300 : s % 600 < 400 ? 100 : s % 600 < 403 ? 100 - ((s % 600) - 399) * 20 : 40 + Math.min(20, (s % 600) - 403))
const d = record(fixes(1500, hard, { spd: 0.1 }))
const tele = d.j.route.map((p, i) => [p[0], (d.j.route[i + 1]?.[3] - p[3]) / 9.81 || 0, 0, 0, 0])
const brakes = part({ ...d.j, tele }, 'brakes')
ok(brakes < 100 && brakes >= 60, 'două frânări bruște adevărate scad, dar nu la zero', brakes)
ok(scoreJournal(d.j).components.length === 6 && scoreJournal(d.j).components.every((x) => x.rule && x.weight), 'toți parametrii scorului, cu regulă și pondere')
const shock = { ...a.j, events: [{ t: a.j.start + 300_000, kind: 'impact', text: 'Impact 3g' }] }
ok(part(shock, 'impacts') === 100, 'un șoc după care mașina merge la fel nu scade scorul')
const stop = a.j.route.map((p) => (p[0] > 300_000 ? [...p.slice(0, 3), 0, ...p.slice(4)] : p))
ok(part({ ...shock, route: stop }, 'impacts') === 50, 'un impact care oprește mașina scade scorul')
ok(part(a.j, 'speed') === null, 'fără limită sigură, viteza e „nemăsurat”')
// frânare obișnuită, 0,35 g: nu costă
const soft = d.j.route.map((p, i) => [p[0], tele[i][1] <= -0.5 ? -0.35 : tele[i][1], 0, 0, 0])
ok(part({ ...d.j, tele: soft }, 'brakes') === 100, 'o frânare de 0,35 g nu scade scorul', part({ ...d.j, tele: soft }, 'brakes'))
// aceleași frânări cu vârf de urgență: dublu
const severe = d.j.route.map((p, i) => [p[0], tele[i][1] <= -0.5 ? -0.7 : tele[i][1], 0, 0, 0])
ok(harshCounts(severe, d.j.route).severeBrakes === 2 && Math.abs(100 - part({ ...d.j, tele: severe }, 'brakes') - 2 * (100 - brakes)) <= 1, 'peste 0,6 g costă dublu', part({ ...d.j, tele: severe }, 'brakes'))
// viraje: 0,45 g trece, 0,5 g se numără (viteză și direcție GPS pe măsură)
const bend = (g) => {
  const route = Array.from({ length: 600 }, (_, i) => [i * 1000, 45, 25, 12, 100, Math.round((i >= 300 && i < 303 ? ((i - 299) * g * 9.81 * 180) / Math.PI / 12 : 0) % 360)])
  return harshCounts(route.map((p, i) => [p[0], 0, i === 301 ? g : 0, 0, g]), route).turns
}
ok(bend(0.45) === 0 && bend(0.5) === 1, 'viraj strâns abia de la 0,47 g')

// ---- pauza din Parcare (drumul din 29 dec: Note 8 și Z Fold 8) ----
{
  // bară la bară, parcat 7 min, iar bară la bară
  const crawl = (s) => (s < 120 ? 50 : s < 300 ? 10 : s < 720 ? 0 : s < 900 ? 10 : 50)
  const r = record(fixes(1000, crawl, { pos: 1, spd: 0.05 })).j
  const p = { start: r.start + 300_000, end: r.start + 720_000 }
  const withPause = { ...r, summary: { ...r.summary, pauses: [p] } }
  const mins = (j) => tripJams(j).reduce((x, y) => x + y.to - y.from, 0) / 60_000
  ok(tripJams(r).length === 1 && mins(r) > 12, 'fără pauză notată, statul lung rămâne în aglomerat', mins(r).toFixed(1))
  ok(tripJams(withPause).length === 2, 'pauza din Parcare rupe aglomerația în două')
  near(mins(withPause), 6, 1, 'în aglomerat fără cele 7 min de Parcare')
  const tilt = (t) => ({ t: r.start + t, kind: 'impact', text: 'Parcare: mașina s-a înclinat 3,2°' })
  // fără viteză GPS în jur, ca într-o parcare subterană
  const blind = r.route.map((x) => (x[0] > 290_000 && x[0] < 730_000 ? [...x.slice(0, 3), -1, ...x.slice(4)] : x))
  ok(part({ ...withPause, route: blind, events: [tilt(500_000)] }, 'impacts') === 100, 'o înclinare din Parcare nu scade scorul, nici fără GPS')
  ok(scoreJournal({ ...withPause, events: [tilt(500_000)] }).components.find((x) => x.key === 'impacts').why.length === 0, 'și nici nu apare ca șoc')
  ok(part({ ...r, route: blind, events: [tilt(500_000)] }, 'impacts') === 50, 'în mers, un șoc fără viteză cunoscută se numără ca înainte')
  const dark = { ...r, summary: { ...r.summary, noVideo: true } }
  ok(signsSeen(dark) === '—' && signsSeen(r) === '0', 'camera oprită: „—” la semne, nu 0')
}

// ---- viteza în scor ----
const at60 = (extra = () => 0) => fixes(1200, (s) => Math.min(60, s * 3) + extra(s), { spd: 0.05 })
const speeding = (xs, limit) => {
  const r = record(xs, { limit })
  return { ...r.s.speeding, score: part(r.j, 'speed') }
}
ok(speeding(at60(), 52).score === 100, 'până la 10 km/h peste limită nu se scade nimic')
ok(speeding(at60(), 30).score === null, 'limita de 30 nu se judecă deloc')
const by15 = speeding(at60(), 45)
ok(by15.score <= 3 && by15.farOverMs === 0, 'tot drumul cu 15 peste: −1 la 1% din timp', by15.score)
const burst = speeding(at60((s) => (s >= 600 && s < 604 ? 25 : 0)), 60)
ok(burst.score === 100, 'o depășire de 4 s nu se numără')
const far = speeding(at60((s) => (s >= 600 && s < 660 ? 30 : 0)), 60)
ok(far.score >= 72 && far.score <= 77 && far.at.length === 1, '5% din timp cu 30 peste: −25', far.score)
// ieșire de pe autostradă: limita cade brusc, mașina încetinește în 8 s
const drop = speeding(at60((s) => (s < 60 ? 0 : s < 600 ? 60 : Math.max(0, 60 - (s - 600) * 8))), (s) => (s < 600 ? 130 : 60))
ok(drop.score === 100, 'când scade limita ai 10 s să încetinești', drop.score)
const ignored = speeding(at60((s) => (s < 60 ? 0 : 60)), (s) => (s < 600 ? 130 : 60))
ok(ignored.score < 10, 'dacă nu încetinești deloc, după 10 s se scade', ignored.score)
ok(judgedLimit(50, 130, true) === 130 && judgedLimit(30, 50, true) === 50 && judgedLimit(50, 0, false) === 50 && judgedLimit(0, 90, false) === 0, 'semnul și harta se contrazic: limita mai mare; doar estimată: niciuna')

// drumuri salvate cu regulile vechi
const oldScore = { ...a.s, score: 12, scoreV: undefined, speeding: undefined }
ok(tripScore(oldScore) >= 90, 'scorul vechi din lista de drumuri se recalculează', tripScore(oldScore))
ok(part({ ...a.j, summary: oldScore }, 'speed') === null, 'drum vechi: viteza e „nemăsurat”')
const lim = record(base, { limit: 90 })
ok(part(lim.j, 'speed') < 100 && part(lim.j, 'speed') > 0, 'cu limita de 90 cunoscută, depășirea scade', part(lim.j, 'speed'))

// ---- nimic ghicit ----
const alone = summaryJournal(a.s)
ok(scoreJournal(alone).components.filter((x) => x.score == null).length >= 2, 'drum doar cu rezumat: ce nu se știe e „nemăsurat”')
ok(tripObdLines({ ...a.s, obd: { minVolt: 12.4, maxVolt: 12.4 } }).length === 0, 'doar tensiunea adaptorului = fără OBD în rezumat')

// ---- raportul ----
const html = journalHtml(a.j, false)
ok(html.includes(`${Math.round(kmh(a.s.maxSpeed))} km/h`), 'raportul PDF are viteza maximă')
ok(scoreJournal(a.j).components.every((x) => html.includes(x.label)), 'raportul PDF are toți parametrii scorului')
ok(!/OBD|12,4 V|undefined|NaN/.test(html), 'raportul PDF nu are OBD fără OBD și nici valori lipsă')
ok(!/undefined|NaN/.test(journalHtml(alone, false)), 'raportul PDF al unui drum doar cu rezumat')
ok(journalCsv(a.j).split('\n').length > 1400, 'CSV cu toate secundele')

// gropile vechi sub pragul de acum: nu se arată, dar rămân în fișier
{
  const { addPothole, listPotholes, tripPotholes } = await import('../../src/lib/potholes.ts?iar') // fără ce a citit deja raportul
  const f = 'file:///doc/potholes.json'
  const old = (g, i) => ({ lat: 46 + i / 100, lon: 25, g, n: 1, first: now + i, last: now + i })
  globalThis.__disk.set(f, JSON.stringify([old(0.45, 0), old(0.9, 1), old(0.6, 2)]))
  ok(listPotholes().length === 1, 'pe hartă doar groapa de 0,90 g')
  ok(tripPotholes({ start: now - 1, end: now + 10, potholes: 3 }) === 1, 'drumul vechi arată 1 groapă, nu 3')
  const p = addPothole(46, 25, 1.1, 50)
  ok(p.n === 1 && p.g === 1.1 && listPotholes().length === 2, 'o groapă nouă peste una ascunsă e prima trecere')
  ok(JSON.parse(globalThis.__disk.get(f)).length === 4, 'cele ascunse rămân în fișier')

  const { saveJournal } = await import('../../src/lib/journal.ts')
  const ev = (g) => ({ t: a.j.start, kind: 'pothole', text: `Pothole small (${g} g)` })
  saveJournal({ ...a.j, id: 'gropi', events: [ev('0.45'), ev('0.83')] })
  ok(readJournal('gropi').events.map((e) => e.text).join() === 'Pothole small (0.83 g)', 'cronologia drumului vechi, fără cele slabe')
}

Date.now = realNow
console.log(bad ? `Călătoria: ${bad} probleme` : 'Călătoria: în regulă')
process.exit(bad ? 1 : 0)
