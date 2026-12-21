// Pagina Live (LivePage.kt), în română și engleză: scriptul ei trebuie să fie JS valid, iar fiecare
// text de tradus să existe în HTML. Un apostrof dintr-o traducere („didn't”) oprea toată pagina.
// Rulare: node tools/live-page/check_live_page.mjs [director în care scrie ro.html și en.html]
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const SRC = new URL('../../modules/dashcam-storage/android/src/main/java/expo/modules/dashcamstorage/LivePage.kt', import.meta.url)
const kt = fs.readFileSync(SRC, 'utf8')
const ro = kt.match(/val HTML = """([\s\S]*?)"""/)?.[1]
const list = kt.match(/val EN = listOf\(([\s\S]*?)\n  \)/)?.[1]
if (!ro || !list) throw new Error('LivePage.kt: nu găsesc HTML sau EN')

const pairs = list
  .split('\n')
  .filter((l) => l.trim() && !l.trim().startsWith('//'))
  .map((l) => {
    const m = l.match(/^\s*("(?:[^"\\]|\\.)*") to ("(?:[^"\\]|\\.)*"),?\s*$/)
    if (!m) throw new Error(`EN: linie pe care nu o înțeleg: ${l.trim()}`)
    return [JSON.parse(m[1]), JSON.parse(m[2])]
  })

const errors = []
let en = ro.replace('<html lang="ro">', '<html lang="en">')
for (const [a, b] of pairs) {
  if (!en.includes(a)) errors.push(`textul de tradus nu mai e în pagină: ${a}`)
  en = en.replaceAll(a, () => b)
}
for (const [lang, html] of Object.entries({ ro, en })) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  if (!scripts.length) errors.push(`${lang}: pagina nu are script`)
  for (const [, js] of scripts) {
    try {
      new vm.Script(js, { filename: `live-${lang}.js` })
    } catch (e) {
      errors.push(`${lang}: ${e.stack.split('\n').slice(0, 2).join(' ').slice(0, 300)}`)
    }
  }
  if (process.argv[2]) fs.writeFileSync(path.join(process.argv[2], `${lang}.html`), html)
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log(`OK: pagina Live, ro + en, ${pairs.length} texte`)
