// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică varianta IronGate Moto: textele și configurația, și că IronGate Drive rămâne neatinsă.
// node --experimental-strip-types tools/moto/check_moto.mts
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { en } from '../../src/i18n/en.ts'
import { motoText } from '../../src/i18n/moto.ts'

let bad = 0
const ok = (c, what, extra = '') => {
  if (!c) bad++
  console.log(c ? 'ok ' : 'RĂU', what, extra)
}
const both = (ro) => [motoText(ro, ro), motoText(ro, en[ro])].join(' | ')
const is = (ro, want) => ok(both(ro) === want, want, both(ro) === want ? '' : `<- ${both(ro)}`)

is('Înapoi la mașină', 'Înapoi la motocicletă | Back to the bike')
is('Înclinarea mașinii', 'Înclinarea motocicletei | Bike tilt')
is('Mașina (OBD-II)', 'Motocicleta (OBD-II) | Bike (OBD-II)')
is('IronGate Drive are nevoie de cameră', 'IronGate Moto are nevoie de cameră | IronGate Moto needs the camera')

const params = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join()
const all = Object.entries(en)
ok(all.every(([ro, e]) => params(motoText(ro, ro)) === params(ro) && params(motoText(ro, e)) === params(e)), 'parametrii {…} rămân neatinși')
ok(all.every(([ro, e]) => !/IronGate Drive/.test(motoText(ro, ro) + motoText(ro, e))), 'niciun text cu numele celeilalte aplicații')
const others = all.filter(([ro]) => /altor mașini/.test(ro))
ok(others.length && others.every(([ro, e]) => motoText(ro, e) === e), 'mașinile celorlalți rămân mașini', `${others.length} texte`)

const root = new URL('../../', import.meta.url)
const base = JSON.parse(readFileSync(new URL('app.json', root), 'utf8')).expo
const make = createRequire(import.meta.url)('../../app.config.js')
delete process.env.EXPO_PUBLIC_VARIANT
ok(JSON.stringify(make({ config: structuredClone(base) })) === JSON.stringify(base), 'fără variantă, configurația IronGate Drive e cea din app.json')
process.env.EXPO_PUBLIC_VARIANT = 'moto'
const c = make({ config: structuredClone(base) })
ok(c.name === 'IronGate Moto' && !/IronGate Drive/.test(JSON.stringify(c)), 'numele, peste tot în configurație')
ok(c.android.package === c.ios.bundleIdentifier && c.android.package !== base.android.package, 'id propriu', c.android.package)
ok(!JSON.stringify(c.ios.infoPlist).includes('dashcam.parking') && c.ios.infoPlist.UIApplicationShortcutItems.length === 2, 'fără scurtătura Parcare')
const icons = [c.icon, c.android.adaptiveIcon.foregroundImage, c.android.adaptiveIcon.monochromeImage]
ok(icons.every((f) => existsSync(new URL(f, root))), 'iconițele există')

console.log(bad ? `${bad} probleme` : 'totul e în regulă')
process.exit(bad ? 1 : 0)
