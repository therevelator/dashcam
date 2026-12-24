import { Asset } from 'expo-asset'
import { Directory, File, Paths } from 'expo-file-system'
import sprite from './sprite.json'
import { FONT } from './style'

/**
 * Fonturile și semnele hărții, scoase din aplicație în fișiere, ca harta să le citească fără internet.
 * Motorul hărții nu știe să ia litere din altă parte decât dintr-o adresă.
 */
const GLYPHS: Record<string, number> = {
  '0-255': require('../../../assets/map/fonts/0-255.pbf'),
  '256-511': require('../../../assets/map/fonts/256-511.pbf'),
  '512-767': require('../../../assets/map/fonts/512-767.pbf'),
  '1024-1279': require('../../../assets/map/fonts/1024-1279.pbf'),
  '8192-8447': require('../../../assets/map/fonts/8192-8447.pbf'),
}
const SPRITE: number = require('../../../assets/map/sprite.png')
/** de mărit când se schimbă ceva în assets/map */
const VERSION = 2

const dir = new Directory(Paths.document, 'offroad-map', `style-${VERSION}`)

/** Un set de litere gol. Dacă fișierul ar lipsi, placa întreagă ar rămâne fără nume din cauza unei litere. */
function emptyGlyphs(range: string): Uint8Array {
  const text = (tag: number, s: string) => [tag, s.length, ...Array.from(s, (c) => c.charCodeAt(0))]
  const stack = [...text(0x0a, FONT), ...text(0x12, range)]
  return new Uint8Array([0x0a, stack.length, ...stack])
}

async function unpack(module: number, to: File) {
  let a = Asset.fromModule(module)
  // pe Android, la o imagine expo-asset dă doar numele resursei din APK și zice că e gata; fără
  // dimensiuni o scoate într-un fișier, ca pe fonturi
  if (a.localUri && !a.localUri.includes(':')) a = new Asset({ name: a.name, type: a.type, hash: a.hash, uri: a.uri })
  await a.downloadAsync()
  if (!a.localUri) throw new Error(to.name)
  await new File(a.localUri).copy(to, { overwrite: true })
}

async function install(): Promise<string> {
  const uri = dir.uri.replace(/\/$/, '')
  const done = new File(dir, 'ok')
  if (done.exists) return uri
  const fonts = new Directory(dir, FONT)
  fonts.create({ intermediates: true, idempotent: true })
  for (const [range, module] of Object.entries(GLYPHS)) await unpack(module, new File(fonts, `${range}.pbf`))
  // până la alfabetele asiatice, pe care motorul le desenează cu fontul telefonului
  for (let from = 0; from < 0x3000; from += 256) {
    const range = `${from}-${from + 255}`
    if (!GLYPHS[range]) new File(fonts, `${range}.pbf`).writeSync(emptyGlyphs(range))
  }
  // motorul cere numele cu sau fără @2x, după ecran; imaginea e aceeași
  for (const name of ['sprite', 'sprite@2x']) {
    await unpack(SPRITE, new File(dir, `${name}.png`))
    new File(dir, `${name}.json`).writeSync(JSON.stringify(sprite))
  }
  done.writeSync('')
  return uri
}

let ready: Promise<string> | null = null
/** Adresa folderului cu fonturi și semne. */
export function mapAssets(): Promise<string> {
  ready ??= install().catch((e) => {
    ready = null
    throw e
  })
  return ready
}
