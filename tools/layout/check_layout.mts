// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică alegerea modului telefon / tabletă pe dispozitive reale, în ambele orientări.
// node --experimental-strip-types tools/layout/check_layout.mts
import { fromSpot, keepInside, toSpot } from '../../src/lib/miniPlace.ts'
import { screenLayout, SIDE_NAV } from '../../src/lib/screenLayout.ts'

let bad = 0
const check = (ok: boolean, what: string) => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what)
}
// nume, latura mică, latura mare, tabletă, două coloane în landscape, două coloane în portret
const devices = [
  ['Samsung S6 Edge+', 411, 731, false, false, false],
  ['Galaxy Note 8', 411, 846, false, false, false],
  ['iPhone 12', 390, 844, false, false, false],
  ['iPhone 15 Pro Max', 430, 932, false, false, false],
  ['Z Fold pliat', 344, 882, false, false, false],
  ['Z Fold depliat', 760, 830, true, false, false],
  ['tabletă Android 7"', 600, 960, true, false, false],
  ['tabletă Android 10"', 800, 1280, true, true, false],
  ['iPad mini', 744, 1133, true, true, false],
  ['iPad 11"', 834, 1194, true, true, false],
  ['iPad Pro 12,9"', 1024, 1366, true, true, true],
]
for (const [name, a, b, tablet, splitL, splitP] of devices) {
  const p = screenLayout(a, b)
  const l = screenLayout(b, a)
  check(p.tablet === tablet && l.tablet === tablet, `${name}: ${tablet ? 'tabletă' : 'telefon'} în ambele orientări`)
  check(p.k === l.k && (tablet ? p.k > 1 && p.k <= 1.3 : p.k === 1), `${name}: scrisul ×${p.k}, la fel la rotire`)
  check(l.split === splitL && p.split === splitP, `${name}: coloane landscape ${l.split ? 2 : 1}, portret ${p.split ? 2 : 1}`)
  check(l.contentW === (tablet ? b - SIDE_NAV : b) && p.contentW === a, `${name}: lățimea conținutului`)
}
// fereastră îngustă pe tabletă (ecran împărțit): se poartă ca un telefon
check(!screenLayout(500, 1024).tablet, 'ecran împărțit îngust: mod telefon')

// harta mică mutată cu degetul: rămâne pe ecran și revine în același loc
const area = { x: 4, y: 44, w: 403, h: 800 }
const near = (a, b) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 0.01)
for (const r of [{ x: 4, y: 44, w: 150, h: 150 }, { x: 200, y: 500, w: 150, h: 150 }, { x: 257, y: 694, w: 150, h: 150 }])
  check(near(fromSpot(toSpot(r, area), area), r), `harta mică la ${r.x},${r.y}: salvată și citită la loc`)
check(near(keepInside({ x: -80, y: 2000, w: 150, h: 150 }, area), { x: 4, y: 694, w: 150, h: 150 }), 'harta mică trasă afară se oprește la margine')
const small = { x: 4, y: 4, w: 300, h: 120 }
const f = fromSpot(toSpot({ x: 257, y: 694, w: 150, h: 150 }, area), small)
check(f.x + f.w <= 304.01 && f.y >= 4 && f.y + f.h <= 124.01, 'pe un ecran mai mic, harta mică încape cu totul')
if (bad) process.exit(1)
