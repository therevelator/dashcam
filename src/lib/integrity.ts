import { Directory, File, Paths } from 'expo-file-system'
import { type EvidenceKey, evidenceKey, evidenceSign } from '../../modules/dashcam-storage/src'
import { debugLog } from './debugLog'
import { getSettings } from './settings'
import { canonicalJson, sha256Hex } from './sha256'
import { toPath, toUri } from './storage-paths'

/**
 * Lanțul de amprente (tamper-evidence): la închiderea fiecărui segment calculăm SHA-256 pe clip
 * (nativ, în flux, pe alt fir) și adăugăm o intrare legată de cea dinainte:
 *   hash = SHA-256(prev + canonicalJson(intrarea fără hash))
 * Un clip modificat după înregistrare nu mai are amprenta din lanț; o intrare ștearsă sau schimbată
 * rupe legăturile de după ea. Amprenta fiecărei intrări e semnată cu cheia din cipul telefonului: un lanț
 * rescris în altă parte nu mai are semnătura lui.
 *
 * Un fișier pe zi (`integrity/chain-AAAALLZZ.jsonl`), plus `head.json` cu ultima intrare, ca lanțul
 * să continue peste zile. Fișierele sunt mici (~300 B pe minut de înregistrare pe cameră).
 */

export interface ChainEntry {
  v: 1
  seq: number
  /** numele clipului la înregistrare (ex. LOOP_20261218_081720.mp4) */
  file: string
  sha256: string
  size: number
  /** ceasul telefonului la începutul / sfârșitul segmentului, ms */
  t_start: number
  t_end: number
  /** momentul în care s-a scris intrarea, ms */
  t_logged: number
  prev: string
  hash: string
  /** semnătura telefonului (ECDSA P-256, DER base64) peste `hash`; lipsă = înainte de build 136 sau n-a mers */
  sig?: string
  /** cheia care a semnat (EvidenceKey.id) */
  kid?: string
}

export const GENESIS = '0'.repeat(64)

const dir = new Directory(Paths.document, 'integrity')
const headFile = () => new File(dir, 'head.json')

const ymd = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}
const dayFile = (ms: number) => new File(dir, `chain-${ymd(ms)}.jsonl`)

export function entryHash(e: Omit<ChainEntry, 'hash' | 'sig' | 'kid'>): string {
  return sha256Hex(e.prev + canonicalJson(e))
}

let head: { seq: number; hash: string } | null = null
function readHead(): { seq: number; hash: string } {
  if (head) return head
  try {
    const f = headFile()
    if (f.exists) {
      const h = JSON.parse(f.textSync()) as { seq: number; hash: string }
      if (typeof h.seq === 'number' && typeof h.hash === 'string') return (head = h)
    }
  } catch {}
  return (head = { seq: 0, hash: GENESIS })
}

function append(e: ChainEntry) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true })
  const f = dayFile(e.t_logged)
  const line = JSON.stringify(e) + '\n'
  // expo-file-system nu are append: rescriem fișierul zilei (mic, o linie pe segment)
  const prev = f.exists ? f.textSync() : ''
  f.writeSync(prev + line)
  head = { seq: e.seq, hash: e.hash }
  headFile().writeSync(JSON.stringify(head))
}

let key: EvidenceKey | null = null
/** Cheia de semnare a telefonului; null = telefonul nu poate semna (proba rămâne doar cu amprente). */
export async function signingKey(): Promise<EvidenceKey | null> {
  if (key) return key
  try {
    key = await evidenceKey()
    if (key) debugLog('I', 'probe', `cheie de semnare ${key.id}, în cip: ${key.hardware}, certificate: ${key.certs.length}`)
  } catch (e) {
    debugLog('W', 'probe', 'telefonul nu dă o cheie de semnare', e)
  }
  return key
}
async function signed(text: string): Promise<{ sig?: string; kid?: string }> {
  try {
    const k = await signingKey()
    const sig = k && (await evidenceSign(text))
    return k && sig ? { sig, kid: k.id } : {}
  } catch (e) {
    debugLog('W', 'probe', 'semnarea nu a mers', e)
    return {}
  }
}

/** amprentele în lucru, după cale: salvarea clipului (mutarea în Impact/Salvate) așteaptă după ele */
const pending = new Map<string, Promise<void>>()
let queue: Promise<void> = Promise.resolve()

/** Adaugă segmentul închis în lanț (în fundal, unul câte unul). */
export function chainSegment(clipPath: string, start: number, end: number): void {
  if (!getSettings().privacy?.integrity) return
  const path = toPath(clipPath)
  const job = queue.then(async () => {
    try {
      const f = new File(toUri(path))
      if (!f.exists) return
      const sha = await f.digest('SHA-256')
      const h = readHead()
      const body = {
        v: 1 as const,
        seq: h.seq + 1,
        file: path.split('/').pop() ?? path,
        sha256: sha,
        size: f.size ?? 0,
        t_start: start,
        t_end: end,
        t_logged: Date.now(),
        prev: h.hash,
      }
      const hash = entryHash(body)
      append({ ...body, hash, ...(await signed(hash)) })
    } catch (e) {
      console.warn('Lanțul de amprente: segmentul nu a putut fi adăugat', e)
    }
  })
  queue = job
  pending.set(path, job)
  void job.finally(() => {
    if (pending.get(path) === job) pending.delete(path)
  })
}

/** Așteaptă amprenta clipului (dacă se calculează acum), înainte să fie mutat sau re-encodat. */
export function whenHashed(clipPath: string): Promise<void> {
  return pending.get(toPath(clipPath)) ?? Promise.resolve()
}

function readDay(f: File): ChainEntry[] {
  try {
    return f
      .textSync()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as ChainEntry)
  } catch {
    return []
  }
}

/** Fișierele lanțului, cele mai noi întâi. */
function chainFiles(): File[] {
  if (!dir.exists) return []
  return dir
    .list()
    .filter((x): x is File => x instanceof File && /^chain-\d{8}\.jsonl$/.test(x.name))
    .sort((a, b) => (a.name < b.name ? 1 : -1))
}

/**
 * Intrările care au exact amprentele cerute (căutăm întâi în zilele din jurul `nearMs`, apoi peste
 * tot). Întoarce sha256 -> intrare.
 */
export function findEntries(shas: string[], nearMs?: number): Map<string, ChainEntry> {
  const want = new Set(shas.filter(Boolean))
  const found = new Map<string, ChainEntry>()
  if (!want.size) return found
  let files = chainFiles()
  if (nearMs) {
    const days = new Set([ymd(nearMs - 86_400_000), ymd(nearMs), ymd(nearMs + 86_400_000)].map((d) => `chain-${d}.jsonl`))
    files = [...files.filter((f) => days.has(f.name)), ...files.filter((f) => !days.has(f.name))]
  }
  for (const f of files) {
    for (const e of readDay(f)) if (want.has(e.sha256) && !found.has(e.sha256)) found.set(e.sha256, e)
    if (found.size === want.size) break
  }
  return found
}

/** Intrarea cu `seq` dat și următoarea (pentru extrasul din pachet: arată legătura mai departe). */
export function entriesAround(seqs: number[]): ChainEntry[] {
  const want = new Set<number>()
  for (const s of seqs) {
    want.add(s)
    want.add(s + 1)
  }
  const out: ChainEntry[] = []
  for (const f of chainFiles()) for (const e of readDay(f)) if (want.has(e.seq)) out.push(e)
  return out.sort((a, b) => a.seq - b.seq)
}

/** Ultima intrare din lanț (pentru manifest: cât de lung era lanțul la crearea pachetului). */
export function chainHead(): { seq: number; hash: string } {
  return readHead()
}

/** Verifică o intrare (amprenta ei proprie) — folosit și de testul din scripts/. */
export function entryValid(e: ChainEntry): boolean {
  const { hash, sig: _sig, kid: _kid, ...body } = e
  return entryHash(body) === hash
}
