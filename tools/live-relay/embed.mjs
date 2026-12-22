// Copiază Worker-ul (src/index.js) în aplicație, pentru configurarea automată Cloudflare din Setări.
// node tools/live-relay/embed.mjs           scrie src/lib/relayWorker.ts
// node tools/live-relay/embed.mjs --check   doar verifică (în CI)
import { createHash } from 'node:crypto'
import fs from 'node:fs'

const js = fs.readFileSync(new URL('src/index.js', import.meta.url), 'utf8')
const target = new URL('../../src/lib/relayWorker.ts', import.meta.url)
const version = createHash('sha256').update(js).digest('hex').slice(0, 12)
const out = `// GENERAT de tools/live-relay/embed.mjs din tools/live-relay/src/index.js. Nu edita aici.
/** se schimbă odată cu codul: aplicația republică singură Worker-ul când diferă */
export const WORKER_VERSION = '${version}'
export const WORKER_JS = ${JSON.stringify(js)} // i18n-ignore
`
if (process.argv.includes('--check')) {
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== out) {
    console.error('src/lib/relayWorker.ts nu e la zi: rulează node tools/live-relay/embed.mjs')
    process.exit(1)
  }
  console.log(`OK: Worker-ul din aplicație e la zi (${version})`)
} else fs.writeFileSync(target, out)
