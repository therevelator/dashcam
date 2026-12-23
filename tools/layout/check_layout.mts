// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică alegerea modului telefon / tabletă pe dispozitive reale, în ambele orientări.
// node --experimental-strip-types tools/layout/check_layout.mts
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
if (bad) process.exit(1)
