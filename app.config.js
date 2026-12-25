// app.json descrie IronGate Drive. Cu EXPO_PUBLIC_VARIANT=moto iese IronGate Moto (vezi src/lib/variant.ts
// și docs/moto.md): alt nume, alt id, altă iconiță, deci se instalează lângă cealaltă, cu datele ei.
const ro = require('./locales/ro.json')

const ID = 'com.dashcam.moto'

const renamed = (x) =>
  JSON.parse(
    JSON.stringify(x)
      .replaceAll('IronGate Drive', 'IronGate Moto')
      .replaceAll('records sound in the car', 'records sound on the bike')
      .replaceAll('sunetul din mașină', 'sunetul de pe motocicletă'),
  )

module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_VARIANT !== 'moto') return config
  const c = renamed(config)
  c.icon = './assets/moto/icon.png'
  c.ios.bundleIdentifier = ID
  // Offroad nu are Parcare
  c.ios.infoPlist.UIApplicationShortcutItems = c.ios.infoPlist.UIApplicationShortcutItems.filter((x) => x.UIApplicationShortcutItemType !== 'dashcam.parking')
  c.android.package = ID
  c.android.adaptiveIcon = {
    backgroundColor: '#1B1512',
    foregroundImage: './assets/moto/android-icon-foreground.png',
    monochromeImage: './assets/moto/android-icon-monochrome.png',
  }
  c.locales = { ro: renamed(ro) }
  return c
}
