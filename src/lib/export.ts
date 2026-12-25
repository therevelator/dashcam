import { Directory, File, Paths } from 'expo-file-system'
import * as Print from 'expo-print'
import { clipReportHtml, type ReportShot } from './clipReport'
import { type Journal, journalAround, placesOf } from './journal'
import { sliceJournal } from './journalSlice'
import { potholesBetween } from './potholes'
import { obdLogBetween } from './obd/history'
import { cleanRoute } from './routeStats'
import { journalHtml, routeTiles } from './tripReport'
import { obdCsv, obdRowsBetween } from './obd/obdLog'
import { Platform } from 'react-native'
import { TFLITE_SUPPORTED } from './device'
import { ensurePlatesModel } from './platesModel'

import {
  blurImageAvailable,
  blurPlatesImage,
  blurPlatesVideo,
  blurVideoAvailable,
  cancelExport,
  type EvidenceKey,
  evidenceSign,
  muteAvailable,
  muteVideo,
  onExportProgress,
  probeVideo,
  trimAvailable,
  trimVideo,
  videoThumbnail,
  zipFiles,
} from '../../modules/dashcam-storage/src'
import { debugLog } from './debugLog'
import { getSettings } from './settings'
import { terrainImage } from './offroadReport'
import { clipDurationSec, listImpactClips, listLoopClips, listSavedClips, toPath, toUri } from './storage'
import { gradesOf } from './overlay'
import { SIGNS } from './signs'
import { readTrack, type ClipTrack } from './track'
import { locale, t as tr } from '../i18n'
import Constants from 'expo-constants'
import { chainHead, entriesAround, findEntries, signingKey, type ChainEntry } from './integrity'
import { sha256Hex } from './sha256'
import { APP_NAME } from './variant'

/**
 * Exportul din listă: copie cu numerele pixelate (blur), sau pachetul de probă (ZIP cu clipul din
 * spate + față, traseul GPS, viteza și forța g, plus un raport cu amprentele SHA-256).
 * Totul se face într-un folder temporar din cache; originalele nu se ating.
 */

/**
 * Clipul gata de trimis în altă aplicație: originalele 4K sunt HEVC și des HDR, pe care Telegram /
 * WhatsApp le arată „unsupported format”. Dacă nu e deja H.264 SDR, facem o copie H.264 SDR
 * (rezoluția păstrată până la 4K). Eroarea conversiei urcă cu mesajul real.
 */
export async function shareableVideo(uri: string): Promise<string> {
  const src = toPath(uri)
  const p = probeVideo(src)
  if (!p || p.shareable || !trimAvailable()) return uri
  const dir = new Directory(Paths.cache, 'export')
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  const name = (src.split('/').pop() ?? 'clip').replace(/\.(mp4|mov)$/i, '')
  const out = new File(dir, `${name}_h264.mp4`)
  if (out.exists) out.delete()
  // H.264 are nevoie de ~1,4× bitrate-ul HEVC; fără bitrate citit, ~12 Mbps la 1080p scalat cu pixelii
  const px = Math.max(1, p.width * p.height)
  const guess = Math.round((12_000_000 * px) / (1920 * 1080))
  const bitrate = Math.min(60_000_000, Math.max(4_000_000, p.bitrate > 0 ? Math.round(p.bitrate * 1.4) : guess))
  try {
    await trimVideo(src, toPath(out.uri), 0, 0, 2160, bitrate)
  } catch (e) {
    throw new Error(tr('conversia la H.264 a eșuat ({0}{1}): {message}', { 0: p.mime ?? '?', 1: p.hdr ? tr(', HDR') : '', message: (e as Error).message }))
  }
  return out.uri
}

/** Clipul fără sunet, dacă omul a ales așa pentru exporturi; altfel (sau fără pistă audio) clipul primit. */
export async function withoutSound(uri: string): Promise<string> {
  if (!getSettings().privacy.muteExports || !muteAvailable()) return uri
  const src = toPath(uri)
  const p = probeVideo(src)
  if (p && !p.audioMime) return uri
  const out = cacheFile(`${(src.split('/').pop() ?? 'clip').replace(/\.(mp4|mov)$/i, '')}_${tr('fara_sunet')}.mp4`)
  await muteVideo(src, toPath(out.uri))
  debugLog('I', 'export', 'sunetul a fost scos', out.name)
  return out.uri
}

export const isVideoName = (name: string) => /\.(mp4|mov)$/i.test(name)

/** Blur pe poze și clipuri, pe orice versiune (pe telefoanele vechi clipurile merg doar mai încet). */
export function canBlur(isVideo: boolean): boolean {
  if (!isVideo) return blurImageAvailable()
  return blurVideoAvailable()
}

export interface ExportJob {
  id: string
  cancel: () => void
}

let jobCounter = 0
const newJobId = () => `exp_${Date.now()}_${++jobCounter}`

const exportDir = () => new Directory(Paths.cache, 'export')

function cacheFile(name: string): File {
  const dir = exportDir()
  try {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  } catch {}
  const f = new File(dir, name)
  try {
    if (f.exists) f.delete()
  } catch {}
  return f
}

/** Curăță exporturile vechi (rămân în cache după partajare); o facem când se deschide lista. */
export function cleanExports() {
  try {
    const dir = exportDir()
    if (dir.exists) dir.delete()
  } catch {}
}

const nameOf = (uri: string) => decodeURIComponent(uri.split('/').pop() ?? 'clip.mp4')

/**
 * Copie cu numerele pixelate. `onProgress` 0..1 (pozele nu au progres, sunt rapide).
 * Întoarce URI-ul copiei și câte numere a găsit.
 */
export function blurCopy(
  uri: string,
  onProgress: (p: number) => void,
): { job: ExportJob; result: Promise<{ uri: string; plates: number }> } {
  const id = newJobId()
  const name = nameOf(uri)
  const video = isVideoName(name)
  const out = cacheFile(name.replace(/\.(mp4|mov|jpe?g|png|heic)$/i, '') + (video ? '_blur.mp4' : '_blur.jpg'))
  const off = onExportProgress(id, onProgress)
  // detectorul de numere se descarcă singur la primul blur; fără el (fără internet) merge OCR-ul vechi
  // sub Android 8 LiteRT nu se poate încărca: direct OCR-ul
  const run = (TFLITE_SUPPORTED ? ensurePlatesModel() : Promise.resolve(null)).then((model) =>
    video ? blurPlatesVideo(toPath(uri), toPath(out.uri), id, model) : blurPlatesImage(toPath(uri), toPath(out.uri), model),
  )
  const result = run
    .then((plates) => {
      if (!out.exists || (out.size ?? 0) < 512) throw new Error(tr('fișierul rezultat e gol'))
      return { uri: out.uri, plates }
    })
    .finally(off)
  return { job: { id, cancel: () => cancelExport(id) }, result }
}

// ---- pachetul de probă ----

interface Interval {
  uri: string
  name: string
  start: number
  end: number
  front: boolean
}

function intervalOf(uri: string, name: string, modified: number): Interval | null {
  const front = /_FATA\.(mp4|mov)$/i.test(name)
  const t = readTrack(uri)
  if (t) return { uri, name, start: t.start, end: t.end, front }
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(name)
  const dur = clipDurationSec(name, modified)
  if (!m || dur == null) return null
  const start = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
  return { uri, name, start, end: start + dur * 1000, front }
}

/** Clipul pereche (față pentru spate și invers): cel care se suprapune cel mai mult în timp. */
export function findPair(uri: string): string | null {
  const all = [
    ...listImpactClips().filter((c) => c.isVideo),
    ...listSavedClips().filter((c) => c.isVideo),
    ...listLoopClips(),
  ]
  const me = all.find((c) => toPath(c.uri) === toPath(uri))
  const mine = me ? intervalOf(me.uri, me.name, me.modified) : null
  if (!mine) return null
  let best: { uri: string; overlap: number } | null = null
  for (const c of all) {
    if (toPath(c.uri) === toPath(uri)) continue
    const iv = intervalOf(c.uri, c.name, c.modified)
    if (!iv || iv.front === mine.front) continue
    const overlap = Math.min(iv.end, mine.end) - Math.max(iv.start, mine.start)
    if (overlap > 2000 && (!best || overlap > best.overlap)) best = { uri: c.uri, overlap }
  }
  return best?.uri ?? null
}

const iso = (ms: number) => new Date(ms).toISOString()
const localTime = (ms: number) => new Date(ms).toLocaleString(locale())
const mapsLink = (lat: number, lon: number) => `https://maps.google.com/?q=${lat.toFixed(6)},${lon.toFixed(6)}`

function gpx(track: ClipTrack, title: string): string {
  const pts = track.samples
    .map(
      ([ms, lat, lon, spd]) =>
        `      <trkpt lat="${lat}" lon="${lon}"><time>${iso(track.start + ms)}</time>${
          spd >= 0 ? `<extensions><speed>${spd}</speed></extensions>` : ''
        }</trkpt>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="${APP_NAME}" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${title}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`
}

/** Un rând pe secundă: oră, poziție, viteză, g maxim în secunda respectivă. */
function dataCsv(track: ClipTrack, mph: boolean): string {
  const unit = mph ? 'mph' : 'km/h'
  const g = track.g ?? []
  const rows = [
    tr('ora_locala;timp_utc;secunda_in_clip;latitudine;longitudine;viteza_{unit};g_max;altitudine_m;panta_procent;directie_grade;limita_kmh;semn', { unit: unit.replace('/', '_') }),
  ]
  const grades = gradesOf(track.samples)
  const signs = track.signs ?? []
  let si = 0
  let limit = 0
  let sign = ''
  let gi = 0
  for (let i = 0; i < track.samples.length; i++) {
    const [ms, lat, lon, spd] = track.samples[i]
    const next = i + 1 < track.samples.length ? track.samples[i + 1][0] : ms + 1000
    let gmax = -1
    while (gi < g.length && g[gi][0] < ms) gi++
    for (let k = gi; k < g.length && g[k][0] < next; k++) gmax = Math.max(gmax, g[k][1])
    const v = spd >= 0 ? (mph ? spd * 2.23694 : spd * 3.6).toFixed(1) : ''
    while (si < signs.length && signs[si][0] <= ms) {
      const info = SIGNS.find((x) => x.label === signs[si][1])
      if (info?.limit) limit = info.limit
      else {
        if (info?.endsLimit) limit = 0
        sign = signs[si][1]
      }
      si++
    }
    const alt = track.samples[i][4]
    const hdg = track.samples[i][5]
    // limita aplicată în proba asta (clipurile noi), altfel cea refăcută din semne
    const lim = track.samples[i][6] ?? limit
    const gr = grades[i]
    rows.push(
      [
        localTime(track.start + ms),
        iso(track.start + ms),
        (ms / 1000).toFixed(1),
        lat,
        lon,
        v,
        gmax >= 0 ? gmax.toFixed(2) : '',
        alt != null && alt !== -9999 ? alt.toFixed(0) : '',
        gr != null ? gr.toFixed(1) : '',
        hdg != null && hdg >= 0 ? String(hdg) : '',
        lim || '',
        sign && tr(sign),
      ].join(';'),
    )
  }
  return rows.join('\n') + '\n'
}

function gCsv(track: ClipTrack): string {
  const rows = [tr('timp_utc;secunda_in_clip;g')]
  for (const [ms, g] of track.g ?? []) rows.push([iso(track.start + ms), (ms / 1000).toFixed(2), g.toFixed(2)].join(';'))
  return rows.join('\n') + '\n'
}

function report(
  main: { name: string; sha: string; size: number },
  pair: { name: string; sha: string; size: number } | null,
  track: ClipTrack | null,
  mph: boolean,
  chain: Map<string, ChainEntry> = new Map(),
): string {
  const unit = mph ? 'mph' : 'km/h'
  const conv = (s: number) => (mph ? s * 2.23694 : s * 3.6)
  const L: string[] = []
  L.push(tr('PACHET DE PROBĂ — IronGate Drive'), '')
  if (track) {
    L.push(tr('Început:  {0}  ({1})', { 0: localTime(track.start), 1: iso(track.start) }))
    L.push(tr('Sfârșit:  {0}  ({1})', { 0: localTime(track.end), 1: iso(track.end) }))
    L.push(tr('Durată:   {0} s', { 0: Math.round((track.end - track.start) / 1000) }), '')
    const s = track.samples
    const speeds = s.filter((x) => x[3] >= 0)
    if (speeds.length) {
      const max = speeds.reduce((a, b) => (b[3] > a[3] ? b : a))
      L.push(tr('Viteză maximă: {0} {unit}, la {1}', { 0: conv(max[3]).toFixed(0), unit, 1: localTime(track.start + max[0]) }))
      L.push(tr('Viteză la final: {0} {unit}', { 0: conv(speeds[speeds.length - 1][3]).toFixed(0), unit }))
    }
    if (track.g?.length) {
      const gm = track.g.reduce((a, b) => (b[1] > a[1] ? b : a))
      L.push(tr('Forță g maximă: {0} g (peste gravitație), la {1}', { 0: gm[1].toFixed(2), 1: localTime(track.start + gm[0]) }))
    }
    if (s.length) {
      L.push('', tr('Poziție la început: {0}, {1}  {2}', { 0: s[0][1], 1: s[0][2], 2: mapsLink(s[0][1], s[0][2]) }))
      const e = s[s.length - 1]
      L.push(tr('Poziție la final:   {0}, {1}  {2}', { 0: e[1], 1: e[2], 2: mapsLink(e[1], e[2]) }))
    }
  } else {
    L.push(tr('Clipul nu are traseu GPS salvat.'))
  }
  L.push('', tr('Fișiere:'))
  L.push(tr('  {name}  {0} MB  SHA-256 {sha}', { name: main.name, 0: (main.size / 1024 ** 2).toFixed(1), sha: main.sha }))
  if (pair) L.push(tr('  {name}  {0} MB  SHA-256 {sha}', { name: pair.name, 0: (pair.size / 1024 ** 2).toFixed(1), sha: pair.sha }))
  if (track) {
    L.push(tr('  traseu.gpx — traseul GPS (se deschide în Google Earth, Strava etc.)'))
    L.push(tr('  date.csv — câte un rând pe secundă: oră, poziție, viteză ({unit}), g maxim', { unit }))
    if (track.g?.length) L.push(tr('  forta_g.csv — forța g de 4 ori pe secundă'))
    L.push(tr('  traseu.json — datele brute ale aplicației'))
    if (track.end > track.start && obdRowsBetween(track.start, track.end).length)
      L.push(tr('  obd.csv — fiecare răspuns OBD: timpul cererii și al răspunsului (ceas monoton, ns), latența, valoarea brută și cea decodată (câmp gol = lipsă)'))
  }
  const status = (sha: string) =>
    chain.get(sha)
      ? tr('    neschimbat de la înregistrare (lanțul de amprente, intrarea #{0})', { 0: chain.get(sha)!.seq }) + (chain.get(sha)!.sig ? tr(', semnată de telefon') : '')
      : tr('    nu apare în lanțul de amprente (clip vechi, lanț oprit sau fișier modificat după înregistrare)')
  L.splice(L.indexOf(tr('Fișiere:')) + 2, 0, status(main.sha))
  if (pair) L.splice(L.indexOf(tr('Fișiere:')) + 4, 0, status(pair.sha))
  L.push(
    '',
    tr('Amprentele tuturor fișierelor sunt în manifest.json; cum se verifică: VERIFICARE.txt.'),
    tr('Clipurile sunt originalele salvate de aplicație (fără overlay), ca amprentele să se potrivească.'),
    tr('Forța g e abaterea accelerației față de 1 g (telefon în repaus = 0), măsurată de accelerometrul telefonului.'),
    tr('Pachet creat la {0}.', { 0: localTime(Date.now()) }),
  )
  return L.join('\n') + '\n'
}

interface ManifestFile {
  path: string
  sha256: string
  size: number
  role: string
  /** numele clipului pe telefon */
  recorded_as?: string
  /** intrarea din lanț e semnată de telefon */
  signed?: boolean
  /** amprenta se potrivește cu intrarea din lanțul scris la înregistrare */
  original?: boolean
  chain_seq?: number
}

const utf8Len = (s: string) => {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4
      i++
    } else n += 3
  }
  return n
}

function localIso(ms: number): string {
  const d = new Date(ms)
  const off = -d.getTimezoneOffset()
  const p = (x: number) => String(Math.floor(Math.abs(x))).padStart(2, '0')
  const local = new Date(ms + off * 60000).toISOString().slice(0, 19)
  return `${local}${off >= 0 ? '+' : '-'}${p(off / 60)}:${p(off % 60)}`
}

function manifest(files: ManifestFile[], key: EvidenceKey | null) {
  const pc = Platform.constants as unknown as Record<string, unknown>
  const head = chainHead()
  return {
    schema: 'dashcam.evidence/1.0',
    created_wall: localIso(Date.now()),
    app: {
      version: Constants.expoConfig?.version ?? null,
      build: Constants.expoConfig?.android?.versionCode ?? Constants.expoConfig?.ios?.buildNumber ?? null,
      platform: Platform.OS,
    },
    device: {
      model: (pc.Model as string) ?? (pc.model as string) ?? null,
      manufacturer: (pc.Manufacturer as string) ?? null,
      os: `${Platform.OS} ${String(Platform.Version)}`,
    },
    time: { source: 'phone clock', note: 'wall clock of the phone; GPS time is in the track samples' },
    integrity: {
      method: 'sha256 hash chain written when each segment closed; entry.hash = sha256(prev + canonical_json(entry without hash))',
      chain_head: head,
      signed: !!key,
      ...(key && {
        signature: 'ECDSA P-256 / SHA-256, DER; manifest.sig over manifest.json, entry.sig (base64) over the text of entry.hash',
        key_id: key.id,
        key_in_hardware: key.hardware,
        public_key: key.publicKey,
      }),
    },
    files,
    anonymisation: null,
    notes: 'Original, unblurred recordings. Tamper-evidence only: it shows a file is unchanged since it was logged, not that the content is true.',
  }
}

const pem = (what: string, b64: string) => `-----BEGIN ${what}-----\n${b64.replace(/.{64}(?=.)/g, '$&\n')}\n-----END ${what}-----\n`
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

function verifyReadme(): string {
  return [
    tr('CUM SE VERIFICĂ PACHETUL'),
    '',
    tr('1. Amprentele: fiecare fișier din arhivă are SHA-256 în manifest.json (câmpul files). Pe calculator:'),
    tr('     sha256sum spate.mp4        (Linux)'),
    tr('     shasum -a 256 spate.mp4    (macOS)'),
    tr('     certutil -hashfile spate.mp4 SHA256   (Windows)'),
    tr('   Rezultatul trebuie să fie identic cu cel din manifest.'),
    '',
    tr('2. Lanțul de amprente (lant_amprente.jsonl, dacă există): la închiderea fiecărui segment, telefonul a scris amprenta clipului într-un jurnal în care fiecare intrare conține amprenta celei dinainte (prev) și pe a ei (hash = SHA-256(prev + JSON-ul intrării cu cheile sortate, fără hash)). Un clip cu „original”: true în manifest are aceeași amprentă ca la înregistrare.'),
    '',
    tr('3. Semnătura (public_key.pem, manifest.sig, dacă există): telefonul semnează manifestul și fiecare intrare din lanț (câmpul sig) cu o cheie ECDSA P-256 ținută în cipul lui de securitate, din care nu poate fi scoasă. Cu OpenSSL:'),
    tr('     openssl dgst -sha256 -verify public_key.pem -signature manifest.sig manifest.json'),
    tr('   Cheia aceluiași telefon e mereu aceeași (key_id din manifest). Pe Android, attestation.pem conține certificatele prin care producătorul și Google confirmă că e o cheie din cipul unui telefon.'),
    '',
    tr('4. Automat: scriptul tools/evidence/verify.js din codul sursă al aplicației (Node.js, fără alte pachete):'),
    tr('     node verify.js PROBA_....zip-dezarhivat/'),
    '',
    tr('CE DOVEDEȘTE ȘI CE NU'),
    tr('- Dovedește că fișierele sunt identice cu cele din momentul în care au fost scrise în lanț (de obicei la sfârșitul segmentului, cu ceasul telefonului).'),
    tr('- Semnătura arată că lanțul și manifestul au fost scrise de telefonul care are cheia și nu au fost schimbate după aceea. Fără semnătură (clipuri mai vechi), lanțul poate fi rescris. Pe un telefon modificat (root / jailbreak) aplicația poate fi păcălită să semneze altceva. Nu dovedește că imaginea arată adevărul.'),
    tr('- Ora vine de la ceasul telefonului; ora GPS e în probele de traseu.'),
    tr('- Clipurile sunt originale, fără blur: conțin date personale (numere, persoane). Trimite pachetul doar poliției, asiguratorului sau avocatului.'),
    '',
  ].join('\n')
}

/** Cadre din clip pentru raport: începutul, vârful de forță g și finalul (doar Android are miniaturi). */
function reportShots(clips: { uri: string; label: string }[], track: ClipTrack | null, id: string): ReportShot[] {
  const span = track ? track.end - track.start : 0
  const peak = (track?.g ?? []).reduce<[number, number] | null>((a, b) => (!a || b[1] > a[1] ? b : a), null)
  const at: [number, string][] = [[Math.min(1000, span / 2), tr('început')]]
  if (peak && peak[1] >= 0.3) at.push([peak[0], tr('forța g maximă')])
  if (span > 4000) at.push([span - 1000, tr('final')])
  const out: ReportShot[] = []
  for (const c of clips)
    for (const [ms, when] of at) {
      const f = cacheFile(`${id}_cadru.jpg`)
      try {
        if (!videoThumbnail(toPath(c.uri), toPath(f.uri), ms)) continue
        out.push({ src: `data:image/jpeg;base64,${f.base64Sync()}`, label: `${c.label}, ${when}` })
        f.delete()
      } catch {}
    }
  return out
}

const clipExists = (path: string) => {
  try {
    return new File(toUri(path)).exists
  } catch {
    return false
  }
}

/** Bucata de drum din clip, cu adresele de la capete; `trip` = drumul întreg, dacă s-a încheiat. */
async function tripSlice(track: ClipTrack, clipNames: string[]): Promise<{ journal: Journal; trip: { start: number; end: number } | null }> {
  const base = journalAround(track.start, track.end)
  const journal = sliceJournal(track, base, obdLogBetween(track.start, track.end), clipNames)
  const r = cleanRoute(journal.route ?? [])
  if (r.length > 1) {
    const at = (p: (typeof r)[number]) => ({ lat: p[1], lon: p[2] })
    // fără internet geocoderul poate aștepta mult: raportul pleacă și fără adrese
    const places = await Promise.race([
      placesOf(at(r[0]), at(r[r.length - 1])).catch(() => null),
      new Promise<null>((done) => setTimeout(() => done(null), 5000)),
    ])
    if (places) journal.places = places
  }
  return { journal, trip: base?.start != null && base.end != null ? { start: base.start, end: base.end } : null }
}

/**
 * Pachetul de probă: ZIP cu clipul ales + perechea lui (față/spate), traseul, datele de
 * viteză și g și un raport. Progres: amprentele ~10%, arhiva restul.
 */
export function buildEvidence(
  uri: string,
  onProgress: (p: number, stage: string) => void,
): { job: ExportJob; result: Promise<{ uri: string; withPair: boolean }> } {
  const id = newJobId()
  let cancelled = false
  const job: ExportJob = {
    id,
    cancel: () => {
      cancelled = true
      cancelExport(id)
    },
  }
  const result = (async () => {
    const mph = getSettings().speedUnit === 'mph'
    const pairUri = findPair(uri)
    const frontIsMain = /_FATA\.(mp4|mov)$/i.test(nameOf(uri))
    const backUri = frontIsMain ? pairUri : uri
    const frontUri = frontIsMain ? uri : pairUri
    const ext = (u: string) => (/\.mov$/i.test(u) ? 'mov' : 'mp4')

    onProgress(0, tr('Se calculează amprentele clipurilor'))
    const describe = async (u: string, name: string) => {
      const f = new File(u)
      return { name, sha: await f.digest('SHA-256'), size: f.size ?? 0, source: nameOf(u) }
    }
    const entries: { path: string; name: string }[] = []
    const main = backUri ? await describe(backUri, tr('spate.{ext}', { ext: ext(backUri) })) : null
    if (cancelled) throw new Error(tr('Anulat'))
    onProgress(0.05, tr('Se calculează amprentele clipurilor'))
    const front = frontUri ? await describe(frontUri, tr('fata.{ext}', { ext: ext(frontUri) })) : null
    if (cancelled) throw new Error(tr('Anulat'))
    if (backUri && main) entries.push({ path: toPath(backUri), name: main.name })
    if (frontUri && front) entries.push({ path: toPath(frontUri), name: front.name })

    // traseul: din clipul din spate; dacă nu are, din cel din față
    const track = (backUri && readTrack(backUri)) || (frontUri && readTrack(frontUri)) || null
    const stamp = nameOf(uri).replace(/\.(mp4|mov)$/i, '').replace(/_FATA$/, '')
    const hashes: ManifestFile[] = []
    const text = (name: string, body: string, role = 'data') => {
      const f = cacheFile(`${id}_${name}`)
      f.writeSync(body)
      entries.push({ path: toPath(f.uri), name })
      hashes.push({ path: name, sha256: sha256Hex(body), size: utf8Len(body), role })
    }
    const first = (main ?? front)!
    // amprentele clipurilor, căutate în lanțul scris la înregistrare: „original” = neschimbat de atunci
    const chain = findEntries([main?.sha ?? '', front?.sha ?? ''], track?.start)
    if (track) {
      text(tr('traseu.gpx'), gpx(track, stamp))
      text(tr('date.csv'), dataCsv(track, mph))
      if (track.g?.length) text(tr('forta_g.csv'), gCsv(track))
      if (track.signs?.length)
        text(tr('semne.csv'), [tr('timp_utc;secunda_in_clip;semn'), ...track.signs.map(([ms, l]) => `${iso(track.start + ms)};${(ms / 1000).toFixed(1)};${tr(l)}`)].join('\n') + '\n')
      if (track.plates?.length)
        text(tr('numere.csv'), [tr('timp_utc;secunda_in_clip;numar'), ...track.plates.map(([ms, p]) => `${iso(track.start + ms)};${(ms / 1000).toFixed(1)};${p}`)].join('\n') + '\n')
      text(tr('traseu.json'), JSON.stringify(track))
      // răspunsurile OBD brute din intervalul clipului (doar cât mai sunt în memorie: ~30–60 min)
      const obdRows = track.end > track.start ? obdRowsBetween(track.start, track.end) : []
      if (obdRows.length) text('obd.csv', obdCsv(obdRows))
    }
    const clipFiles: ManifestFile[] = []
    const key = await signingKey()
    for (const [c, role] of [
      [main, 'rear'],
      [front, 'front'],
    ] as const) {
      if (!c) continue
      const e = chain.get(c.sha)
      clipFiles.push({ path: c.name, sha256: c.sha, size: c.size, role, recorded_as: c.source, original: !!e, ...(e ? { chain_seq: e.seq, signed: !!e.sig } : {}) })
    }
    const excerpt = entriesAround([...chain.values()].map((e) => e.seq))
    if (excerpt.length) text(tr('lant_amprente.jsonl'), excerpt.map((e) => JSON.stringify(e)).join('\n') + '\n', 'chain')
    text(tr('VERIFICARE.txt'), verifyReadme(), 'readme')
    if (key?.certs.length) text('attestation.pem', key.certs.map((c) => pem('CERTIFICATE', c)).join(''), 'certificate')
    if (key) text('public_key.pem', pem('PUBLIC KEY', key.publicKey), 'public_key')
    // raportul PDF: după celelalte fișiere, ca să le aibă amprentele
    onProgress(0.08, tr('Fac raportul PDF'))
    const pc = Platform.constants as unknown as Record<string, unknown>
    /** un PDF făcut din HTML, pus în arhivă și în manifest */
    const pdf = async (name: string, html: string) => {
      const { uri: made } = await Print.printToFileAsync({ html, width: 595, height: 842 })
      const f = cacheFile(`${id}_${name}`)
      new File(made).moveSync(f)
      const done = new File(f.uri)
      hashes.push({ path: name, sha256: await done.digest('SHA-256'), size: done.size ?? 0, role: 'report' })
      entries.push({ path: toPath(done.uri), name })
    }
    // „Detalii călătorie” doar pentru bucata din clip (`bare` = nu știm intervalul clipului)
    const trip = track && track.end > track.start ? await tripSlice(track, [uri, pairUri].filter((u) => u != null).map(nameOf)) : null
    const tiles = trip ? await routeTiles(trip.journal) : null
    const terrain = trip ? await terrainImage(trip.journal) : null
    if (trip) {
      const html = (withMap: boolean) =>
        journalHtml(trip.journal, mph, {
          tiles: withMap ? tiles : null,
          terrain: withMap ? terrain : null,
          plates: (track?.plates ?? []).map(([ms, plate]) => ({ t: track!.start + ms, plate })),
          clipExists,
          clip: { trip: trip.trip },
        })
      try {
        // harta cu străzi cere mai multă memorie: dacă nu merge cu ea, măcar fără
        await pdf(tr('detalii_calatorie.pdf'), html(true)).catch((e) => {
          if (!tiles && !terrain) throw e
          return pdf(tr('detalii_calatorie.pdf'), html(false))
        })
      } catch (e) {
        console.warn('Pachet de probă: detaliile călătoriei nu au mers', e)
      }
    }
    if (cancelled) throw new Error(tr('Anulat'))
    try {
      const html = clipReportHtml({
        title: stamp,
        track,
        files: [
          ...clipFiles.map((c) => ({ name: c.path, sha: c.sha256, size: c.size, chainSeq: c.chain_seq ?? null, signed: !!c.signed })),
          ...hashes.map((h) => ({ name: h.path, sha: h.sha256, size: h.size })),
        ],
        events: trip?.journal.events ?? [],
        potholes: track && track.end > track.start ? potholesBetween(track.start, track.end) : [],
        shots: reportShots(
          [...(backUri ? [{ uri: backUri, label: tr('Spate') }] : []), ...(frontUri ? [{ uri: frontUri, label: tr('Față') }] : [])],
          track,
          id,
        ),
        tiles,
        mph,
        device: [pc.Manufacturer, pc.Model ?? pc.model, `${Platform.OS} ${String(Platform.Version)}`].filter(Boolean).join(' '),
        app: Constants.expoConfig?.version ?? '',
      })
      await pdf(tr('raport.pdf'), html)
    } catch (e) {
      // fără PDF (motorul de tipărire lipsește / memorie): pachetul pleacă măcar cu raportul text
      console.warn('Pachet de probă: PDF-ul nu a mers', e)
      text(tr('raport.txt'), report(first, main && front ? front : null, track, mph, chain), 'report')
    }
    if (cancelled) throw new Error(tr('Anulat'))
    // manifestul vine ultimul: are amprentele tuturor celorlalte fișiere din arhivă
    // semnătura întâi: dacă telefonul nu o dă acum, manifestul nu spune că e semnat
    let body = JSON.stringify(manifest([...clipFiles, ...hashes], key), null, 2)
    const sig = key && (await evidenceSign(body).catch(() => null))
    if (sig) {
      const f = cacheFile(`${id}_manifest.sig`)
      f.writeSync(fromBase64(sig))
      entries.push({ path: toPath(f.uri), name: 'manifest.sig' }) // i18n-ignore: nume de fișier
    } else if (key) body = JSON.stringify(manifest([...clipFiles, ...hashes], null), null, 2)
    text('manifest.json', body, 'manifest') // i18n-ignore: nume de fișier

    onProgress(0.1, tr('Fac arhiva'))
    const out = cacheFile(`${tr('PROBA')}_${stamp.replace(/^(OffRoad_)?(LOOP|IMPACT|PARCARE)_/, '$1')}.zip`)
    const off = onExportProgress(id, (p) => onProgress(0.1 + p * 0.9, tr('Fac arhiva')))
    try {
      await zipFiles(entries, toPath(out.uri), id)
    } finally {
      off()
      for (const e of entries) {
        if (e.path.includes(`/${id}_`)) {
          try {
            new File(toUri(e.path)).delete()
          } catch {}
        }
      }
    }
    return { uri: out.uri, withPair: !!(main && front) }
  })()
  return { job, result }
}
