// @ts-nocheck (rulat doar cu Node, nu face parte din aplicație)
// Verifică locul alertei în modul doar text (în interiorul ecranului, lângă bara de butoane) și coada de alerte.
// node --experimental-strip-types tools/hud/check_hud.mts
import { ALERT_MAX_W, TEXT_RAIL, textAlertBox } from '../../src/components/hud/zones.ts'
import { iphoneHole, topHole, wingsOf } from '../../src/components/hud/dials/wings.ts'
import { dismiss, push, settle, visible } from '../../src/lib/hudAlerts.ts'

let bad = 0
const check = (ok: boolean, what: string) => {
  if (!ok) bad++
  console.log(ok ? 'ok ' : 'RĂU', what)
}

// ---- slotul de alertă: matricea de dispozitive (dp) ----
const screens = [
  ['iPhone 15 Pro Max portret', 430, 932, { top: 59, bottom: 34, left: 0, right: 0 }],
  ['iPhone 15 Pro Max landscape stânga', 932, 430, { top: 0, bottom: 21, left: 59, right: 0 }],
  ['iPhone 15 Pro Max landscape dreapta', 932, 430, { top: 0, bottom: 21, left: 0, right: 59 }],
  ['Z Fold pliat portret', 344, 882, { top: 32, bottom: 16, left: 0, right: 0 }],
  ['Z Fold pliat landscape', 882, 344, { top: 0, bottom: 16, left: 32, right: 0 }],
  ['Z Fold depliat portret', 760, 830, { top: 32, bottom: 16, left: 0, right: 0 }],
  ['Z Fold depliat landscape', 830, 760, { top: 32, bottom: 16, left: 0, right: 0 }],
  ['Android mic 360', 360, 740, { top: 24, bottom: 16, left: 0, right: 0 }],
  ['iPhone SE landscape', 667, 375, { top: 0, bottom: 0, left: 0, right: 0 }],
]
for (const [name, w, h, i] of screens) {
  const portrait = h > w
  const a = textAlertBox(w, i, portrait)
  const right = w - i.right - (portrait ? 0 : TEXT_RAIL)
  check(a.x >= i.left && a.x + a.w <= right && a.w >= 120 && a.w <= ALERT_MAX_W && a.y > i.top && a.y < h - i.bottom, `alerta · ${name}: ${Math.round(a.x)}+${Math.round(a.w)}`)
}

// ---- portret: pastilele de lângă decupajul camerei ----
const holes = [
  ['iPhone cu insulă 430', 430, 59, 1.1, iphoneHole(430, 59), 2, 2],
  ['iPhone cu insulă 393', 393, 59, 1, iphoneHole(393, 59), 2, 2],
  ['iPhone cu decupaj lat 390', 390, 47, 1, iphoneHole(390, 47), 1, 1],
  ['Android, cameră în mijloc', 360, 32, 0.92, topHole([[164, 0, 32, 32]], 360, 32), 2, 2],
  ['Android, cameră în stânga', 360, 32, 0.92, topHole([[14, 0, 34, 32]], 360, 32), 0, 4],
  ['Android, cameră în dreapta', 360, 32, 0.92, topHole([[312, 0, 34, 32]], 360, 32), 4, 0],
]
for (const [name, w, top, u, hole, l, r] of holes) {
  const g = wingsOf(hole, w, top, u)
  const n = (x) => x?.pills.length ?? 0
  const clear = g && (!g.left || g.left.x + g.left.w <= hole.x) && (!g.right || (g.right.x >= hole.x + hole.w && g.right.x + g.right.w < w))
  check(!!clear && n(g.left) === l && n(g.right) === r && l + r + g.row.length === 4 && g.bottom >= hole.y + hole.h && g.bottom <= top + 8, `pastile · ${name}: ${l}+${r}, butoanele de la ${g?.bottom}`)
}
check(wingsOf(topHole([], 360, 24), 360, 24, 0.92) === null, 'fără decupaj pastilele rămân sub butoane')
check(topHole([[0, 0, 360, 20]], 360, 20) === null, 'marginea curbată nu e decupaj')

// ---- coada de alerte ----
const A = (kind, at, ttlMs = 1000) => ({ id: kind + at, kind, short: kind, tone: 'neutral', ttlMs, at, shownMs: 0, shownSince: null })
let q = []
q = push(q, A('thermal_warn', 0, 8000), 0)
check(visible(q, 100)?.kind === 'thermal_warn', 'termic vizibil')
q = push(q, A('impact', 1000, 10000), 1000)
check(visible(q, 1100)?.kind === 'impact', 'impactul (80) preia slotul peste termic (60)')
check(visible(q, 10_900)?.kind === 'impact', 'impactul ține 10 s')
q = settle(q, 11_000) // în aplicație: tickAlerts la expirarea impactului
check(visible(q, 11_100)?.kind === 'thermal_warn', 'termicul revine după impact (cu timpul rămas)')
check(visible(q, 17_900)?.kind === 'thermal_warn', 'termicul nu și-a consumat timpul cât a fost acoperit')
check(visible(q, 18_100) == null, 'termicul expiră după 8 s vizibile în total')
// dedupe pe tip
q = push([], A('info', 0, 2500), 0)
q = push(q, A('info', 100, 2500), 100)
check(q.filter((a) => a.kind === 'info').length === 1, 'dedupe pe tip: ultimul câștigă')
// sticky + dismiss
q = push([], A('thermal_critical', 0, null), 0)
q = push(q, A('engine_stop', 10, null), 10)
check(visible(q, 99_999)?.kind === 'thermal_critical', 'termic critic (100) peste motor (90), ambele sticky')
q = dismiss(q, 'thermal_critical', 100_000)
check(visible(q, 100_001)?.kind === 'engine_stop', 'motorul apare după răcire')
// info vechi aruncat
q = push([], A('thermal_critical', 0, null), 0)
q = push(q, A('info', 0, 2500), 0)
q = dismiss(q, 'thermal_critical', 6000)
check(visible(q, 6000) == null, 'info care a așteptat > 5 s e aruncat')

process.exit(bad ? 1 : 0)
