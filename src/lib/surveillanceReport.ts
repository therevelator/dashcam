import * as Print from 'expo-print'
import { File, Paths } from 'expo-file-system'
import { fillPlaces, type Journal } from './journal'
import { scoreJournal, scoreWord } from './score'
import { terrainImage } from './offroadReport'
import { toPath } from './storage-paths'
import { routeMapsUrl } from './surveillance'
import { alertAsync } from './telegramQueue'
import { formatDuration, tripAvg } from './trip'
import { journalHtml, routeTiles } from './tripReport'
import { locale, t as tr } from '../i18n'

const hm = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

/** Textul raportului (fără PDF): traseu, scor, viteze, opriri, evenimente. Testabil fără telefon. */
export function surveillanceReportText(j: Journal, mph: boolean): string {
  const s = j.summary
  const spd = (v: number) => `${Math.round(mph ? v * 2.23694 : v * 3.6)} ${mph ? 'mph' : 'km/h'}`
  const dist = s ? (mph ? `${(s.distance / 1609.34).toFixed(1)} mi` : `${(s.distance / 1000).toFixed(1)} km`) : '–'
  const lines = [tr('📋 Supraveghere: drum încheiat ({0} – {1})', { 0: hm(j.start), 1: hm(j.end) })]
  if (j.places?.from || j.places?.to) lines.push(`📍 ${j.places?.from ?? '?'} → ${j.places?.to ?? '?'}`)
  lines.push(tr('Distanță: {dist} · Durată: {0}', { dist, 0: formatDuration(j.end - j.start) }))
  if (s) lines.push(tr('Viteză maximă: {0} · medie: {1}', { 0: spd(s.maxSpeed), 1: spd(tripAvg(s)) }))
  if (!j.offroad) {
    const score = scoreJournal(j).total
    lines.push(tr('Scor: {score}/100 ({0})', { score, 0: scoreWord(score) }))
  }
  const ev = [
    s?.impacts ? tr('{n} impact(uri)', { n: s.impacts }) : '',
    s?.brakes ? tr('{n} frânări bruște', { n: s.brakes }) : '',
    s?.accels ? tr('{n} accelerări bruște', { n: s.accels }) : '',
    s?.turns ? tr('{n} viraje strânse', { n: s.turns }) : '',
    s?.overLimitMs && s.overLimitMs > 5000 ? tr('peste limită {0} (max +{1} km/h)', { 0: formatDuration(s.overLimitMs), 1: Math.round(s.maxOverKmh ?? 0) }) : '',
  ].filter(Boolean)
  lines.push(ev.length ? `⚠️ ${ev.join(' · ')}` : tr('Fără evenimente bruște'))
  const halts = j.halts.filter((h) => h.end - h.start >= 60_000)
  if (halts.length) {
    lines.push(tr('🅿️ Opriri ({0}):', { 0: halts.length }))
    for (const h of halts.slice(0, 12)) {
      lines.push(`• ${hm(h.start)}–${hm(h.end)} (${formatDuration(h.end - h.start)}) https://maps.google.com/?q=${h.lat.toFixed(5)},${h.lon.toFixed(5)}`)
    }
    if (halts.length > 12) lines.push(tr('… încă {0}', { 0: halts.length - 12 }))
  } else lines.push(tr('Fără opriri mai lungi de 1 min'))
  const route = routeMapsUrl(j.route ?? [])
  if (route) lines.push(tr('🗺️ Traseul: {0}', { 0: route }))
  return lines.join('\n')
}

/** Raportul de la finalul drumului, pe Telegram: textul + PDF-ul drumului (hartă, grafice, evenimente). */
export async function sendSurveillanceReport(j: Journal, mph: boolean) {
  // de unde / până unde (geocodare; fără internet rămâne doar cu coordonatele din opriri / traseu)
  const full = (await fillPlaces(j).catch(() => null)) ?? j
  const text = surveillanceReportText(full, mph)
  let document: { path: string; mime: string } | undefined
  try {
    const { uri } = await Print.printToFileAsync({ html: journalHtml(full, mph, { tiles: await routeTiles(full), terrain: await terrainImage(full) }), width: 595, height: 842 })
    const stamp = new Date(full.start).toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const dest = new File(Paths.cache, `supraveghere_${stamp}.pdf`) // i18n-ignore: nume de fișier
    if (dest.exists) dest.delete()
    new File(uri).moveSync(dest)
    document = { path: toPath(dest.uri), mime: 'application/pdf' }
  } catch (e) {
    console.warn('Supraveghere: PDF-ul raportului nu a mers', e)
  }
  // nu depinde de bifa „rezumat călătorie” din Setări → Telegram: e raportul cerut de Supraveghere
  await alertAsync(text, undefined, { plain: true, document, force: true })
}
