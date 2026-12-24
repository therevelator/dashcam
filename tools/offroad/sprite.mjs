// Semnele de pe hartă (izvor, refugiu, vârf, vad, săgeata mașinii…) într-o singură imagine.
// node tools/offroad/sprite.mjs     cere Playwright cu Chromium; scrie assets/map/sprite.png și src/lib/map/sprite.json
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
/** o singură imagine, destul de deasă pentru orice ecran */
const SCALE = 3
const root = fileURLToPath(new URL('../../', import.meta.url))

/** semn alb pe un pătrat rotunjit, 24 × 24 */
const badge = (color, inner) =>
  `<rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="${color}" stroke="#fff" stroke-width="1.6"/><g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`
const solid = (d) => `<path d="${d}" fill="#fff" stroke="none"/>`
const waves = 'M6 9.5c1.5-1.5 2.5-1.5 4 0s2.5 1.5 4 0 2.5-1.5 4 0M6 14.5c1.5-1.5 2.5-1.5 4 0s2.5 1.5 4 0 2.5-1.5 4 0'

const icons = {
  water: badge('#1f78c8', solid('M12 5c3 4 4.6 6.2 4.6 8.6a4.6 4.6 0 0 1-9.2 0C7.4 11.2 9 9 12 5Z')),
  hut: badge('#8a4b1f', solid('M12 5.2 5.4 11h1.9v6.6h3.4v-4h2.6v4h3.4V11h1.9Z')),
  camp: badge('#2f8a45', solid('M12 5.6 5 18h5l2-4 2 4h5Z')),
  view: badge('#6a4fa3', `<circle cx="12" cy="12" r="2"/><path d="M5.5 12c3.5-5.4 9.5-5.4 13 0-3.5 5.4-9.5 5.4-13 0Z"/>`),
  fuel: badge('#2b5fa8', `<path d="M7.5 18V7.500a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V18M6.5 18h8M13.5 11h1.500a1 1 0 0 1 1 1v3a1.2 1.2 0 0 0 2.3 0V9.500L16.2 7.5"/>`),
  hospital: badge('#d3302f', `<path d="M8.5 7v10M15.5 7v10M8.5 12h7"/>`),
  ford: badge('#0f8fb3', `<path d="${waves}"/>`),
  gate: badge('#5b616a', `<path d="M6 8v9M18 8v9M6 10h12M6 14h12"/>`),
  cave: badge('#4a4038', solid('M5.5 17.500c0-7 3-11 6.5-11s6.5 4 6.5 11h-3.700c0-4-1.1-6-2.8-6s-2.8 2-2.8 6Z')),
  peak: `<path d="M12 4 21 19.500H3Z" fill="#7a4316" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>`,
  pass: `<path d="M5 5c4 4.5 4 9.5 0 14M19 5c-4 4.5-4 9.5 0 14" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/><path d="M5 5c4 4.5 4 9.5 0 14M19 5c-4 4.5-4 9.5 0 14" fill="none" stroke="#7a4316" stroke-width="2.8" stroke-linecap="round"/>`,
}
const big = {
  me: `<path d="M20 4 33 35 20 28 7 35Z" fill="#1f8fff" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>`,
  // drumul înapoi: vârful spre dreapta, că pe o linie semnul stă de-a lungul ei
  way: `<path d="M10 7h9l12 13-12 13h-9l12-13Z" fill="#8fe6ff" fill-opacity="0.95" stroke="#0b6fd0" stroke-width="1.6" stroke-linejoin="round"/>`,
  dot: `<circle cx="20" cy="20" r="10" fill="#1f8fff" stroke="#fff" stroke-width="4"/>`,
}

const cells = [...Object.entries(icons).map(([name, svg]) => ({ name, svg, s: 24 })), ...Object.entries(big).map(([name, svg]) => ({ name, svg, s: 40 }))]
let x = 0
for (const c of cells) {
  c.x = x
  x += c.s + 2
}
const W = x
const H = 40
const html = `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${cells.map((c) => `<g transform="translate(${c.x} 0)">${c.svg}</g>`).join('')}</svg>`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE })
await page.setContent(html)
await page.screenshot({ path: `${root}assets/map/sprite.png`, omitBackground: true })
await browser.close()
writeFileSync(`${root}src/lib/map/sprite.json`, JSON.stringify(Object.fromEntries(cells.map((c) => [c.name, { x: c.x * SCALE, y: 0, width: c.s * SCALE, height: c.s * SCALE, pixelRatio: SCALE }]))) + '\n')
