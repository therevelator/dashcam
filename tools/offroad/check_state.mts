// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică ce rămâne din Offroad după ce aplicația e închisă: traseul oprit seara și întoarcerea de a doua zi, întoarcerea începută, telemetria,
// drumul legat de acasă. Fiecare pornire a aplicației e un proces nou, cu fișierele rămase de la cel dinainte.
// node --experimental-transform-types tools/offroad/check_state.mts
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const H = 3600_000
const T0 = Date.UTC(2026, 5, 6, 12)
const [, self, stage, file] = process.argv

if (!stage) {
  const dir = mkdtempSync(join(tmpdir(), 'offroad-'))
  const disk = join(dir, 'disk.json')
  let bad = 0
  for (const chain of [['seara', 'dimineata', 'peintoarcere', 'dupa'], ['mort', 'mort2'], ['acasa', 'zi']]) {
    writeFileSync(disk, '[]')
    for (const s of chain) {
      const out = execFileSync(process.execPath, ['--no-warnings', '--experimental-transform-types', fileURLToPath(import.meta.url), s, disk], { encoding: 'utf8' })
      process.stdout.write(out)
      bad += out.split('\n').filter((x) => x.startsWith('RĂU')).length
    }
  }
  rmSync(dir, { recursive: true })
  console.log(bad ? `${bad} probleme` : 'Offroad după repornire: în regulă')
  process.exit(bad ? 1 : 0)
}

globalThis.__disk = new Map(JSON.parse(readFileSync(file, 'utf8')))
let now = T0
Date.now = () => now
await import('../trip/app_in_node.mts')
const { updateSettings, getSettings } = await import('../../src/lib/settings.ts')
const off = await import('../../src/lib/offroad.ts')
const trip = await import('../../src/lib/trip.ts')
const journal = await import('../../src/lib/journal.ts')
const rec = await import('../../src/lib/tripRecovery.ts')
const { pushSample } = await import('../../src/lib/track.ts')
const { wholeWay } = await import('../../src/lib/wayBack.ts')
const { trailStats } = await import('../../src/lib/offroadCore.ts')

const ok = (c, what, extra = '') => console.log(c ? 'ok ' : 'RĂU', what, extra)
const near = (v, want, tol, what) => ok(Math.abs(v - want) <= tol, what, `${Math.round(v)} așteptat ${want}`)
const at = (x, y) => ({ lat: 45.6 + y / 111194.93, lon: 25.5 + x / (111194.93 * Math.cos((45.6 * Math.PI) / 180)) })
/** mașina merge cu 10 m/s din `a` în `b`, o probă pe secundă */
function go(a, b, offroad) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1])
  for (let m = 0; m <= d; m += 10) {
    now += 1000
    const p = at(a[0] + ((b[0] - a[0]) * m) / d, a[1] + ((b[1] - a[1]) * m) / d)
    const g = { latitude: p.lat, longitude: p.lon, speed: 10, accuracy: 5, altitude: 800, heading: 0 }
    pushSample(p.lat, p.lon, 10, 800, 0, 0, { t: now, accuracy: 5 })
    trip.tripSample(p.lat, p.lon, 10, 5, { altitude: 800, heading: 0, t: now })
    if (offroad) off.offroadGps(g, null)
    else off.wayGps(g)
  }
}
const launch = () => (off.resetAtLaunch(), rec.recoverOpenTrip())
const enter = () => {
  off.setOffroad(true)
  trip.setTripAside()
  journal.setJournalAside()
  off.startTrail()
  trip.startTrip(true)
  journal.journalStart(undefined, true)
}

const stages = {
  seara() {
    launch()
    const set = (patch) => updateSettings((x) => ({ ...x, offroad: { ...x.offroad, ...patch } }))
    set({ phoneIn: 'free' })
    enter()
    ok(getSettings().offroad.phoneIn === 'mount' && !getSettings().offroad.held, 'la intrare telefonul e în suport')
    set({ held: 'LANDSCAPE_RIGHT' })
    go([0, 0], [0, 3000], true)
    off.setOffroad(true)
    ok(getSettings().offroad.held === 'LANDSCAPE_RIGHT', 'cât merge traseul ecranul rămâne blocat')
    ok(off.stopTrail(), 'Stop salvează traseul')
    off.setOffroad(false)
    ok(!getSettings().offroad.held, 'la Stop ecranul se deblochează')
  },
  dimineata() {
    now = T0 + 20 * H
    launch()
    ok(!getSettings().offroad.enabled && !off.currentTrail(), 'dimineața nimic nu e pornit')
    off.loadOffroad()
    const pts = off.readTrail(off.savedTrails()[0].start)
    // aplicația abia deschisă nu știe unde e: drumul se alege la prima poziție, la 1 km de capătul traseului
    ok(off.startBacktrack(pts), 'întoarcerea pornește pe traseul salvat, înainte de semnalul GPS')
    off.setOffroad(true)
    off.startTrail()
    go([0, 2000], [0, 1500], true)
    near(off.wayLeft(), 1500, 40, 'de la jumătatea lui')
  },
  peintoarcere() {
    now = T0 + 20 * H + 600_000
    launch()
    ok(!!off.currentGuide() && !!off.currentTrail(), 'repornire în timpul întoarcerii: merge mai departe')
    go([0, 1500], [0, 500], true)
    near(off.wayLeft(), 500, 40, 'cu distanța rămasă corectă')
    ok(off.stopTrail() && off.savedTrails().length === 2, 'și întoarcerea e un traseu salvat')
    off.setOffroad(false)
    ok(!off.currentGuide(), 'ieșirea oprește întoarcerea')
    off.markPlace('car')
    ok(off.listPlaces().length === 1, 'locul mașinii se salvează')
  },
  dupa() {
    now = T0 + 70 * H
    launch()
    ok(!off.currentGuide() && !off.currentTrail() && !getSettings().offroad.enabled, 'nimic nu pornește singur')
    off.loadOffroad()
    ok(off.listPlaces().length === 1, 'locul rămâne')
    off.setOffroad(true)
    off.startTrail()
    go([0, 2900], [0, 2800], true)
    ok(off.goToPlace(off.listPlaces()[0]), 'drum până la mașină pe traseul salvat')
    near(off.wayLeft(), 2300, 60, 'până la locul ei')
  },
  mort() {
    launch()
    enter()
    go([0, 0], [0, 3000], true)
    rec.saveOpenTrip()
    ok([...globalThis.__disk.keys()].some((k) => k.includes('offroad-open.json')), 'telemetria Offroad are copie')
  },
  mort2() {
    now = T0 + 12 * H
    launch()
    ok(!off.currentTrail() && off.savedTrails().length === 1 && !getSettings().offroad.enabled, 'aplicația moartă peste noapte: traseul e salvat')
    const j = journal.listJournals()
    ok(j.length === 1 && j[0].offroad, 'telemetria de dinainte e în istoric', JSON.stringify(j.map((x) => [x.start - T0, x.offroad])))
    ok(!trip.tripActive(), 'niciun drum nu rămâne pornit')
  },
  acasa() {
    launch()
    trip.startTrip()
    journal.journalStart('Zi')
    go([-5000, 0], [0, 0], false)
    enter()
    go([0, 0], [0, 3000], true)
    off.stopTrail()
    off.setOffroad(false)
    journal.journalEnd(trip.endTrip())
    const since = journal.takeJournalBack()
    trip.takeTripBack()
    journal.journalEnd(trip.endTrip(), undefined, since)
    ok(trip.listTrips().length === 2, 'drumul și traseul sunt salvate separat')
    near(trailStats(wholeWay()).meters, 8000, 60, 'drumul înapoi din Zi: traseul și drumul de dinainte')
  },
  zi() {
    now = T0 + 24 * H
    launch()
    const w = wholeWay()
    near(trailStats(w).meters, 8000, 60, 'la fel a doua zi, după repornire')
    ok(Math.abs(w[0].lon - at(-5000, 0).lon) < 1e-3, 'începe de acasă')
  },
}
stages[stage]()
writeFileSync(file, JSON.stringify([...globalThis.__disk]))
process.exit(0)
