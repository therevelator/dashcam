// Verifică textele din docs/play-listing.md: limitele Google Play și cuvintele care nu au voie în ele.
// Rulare: node tools/play/check_listing.mjs
import { readFileSync } from 'node:fs'

const LIMITS = {
  Name: 30, Nume: 30,
  'Short description': 80, 'Descriere scurtă': 80,
  'Full description': 4000, 'Descriere completă': 4000,
  "What's new (first release)": 500, 'Noutăți (prima versiune)': 500,
}
const BANNED = /(?<!\p{L})(free|gratis|gratuit\p{L}*|discount|sale|best|cea mai bună|cel mai bun|award|no\. ?1|nr\. ?1)(?!\p{L})|[€$]|\blei\b/giu

const text = readFileSync(new URL('../../docs/play-listing.md', import.meta.url), 'utf8')
let bad = 0, found = 0
for (const [, title, body] of text.matchAll(/^### (.+)\n\n```\n([\s\S]*?)\n```/gm)) {
  const max = LIMITS[title]
  if (!max) continue
  found++
  const words = body.match(BANNED) ?? []
  const ok = body.length <= max && !words.length
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'NU '} ${title}: ${body.length}/${max}${words.length ? ', cuvinte interzise: ' + words.join(', ') : ''}`)
}
if (found !== 8) { console.log(`NU  ${found} texte găsite din 8`); bad++ }
process.exit(bad ? 1 : 0)
